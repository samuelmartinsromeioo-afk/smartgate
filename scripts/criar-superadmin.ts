/**
 * Acrescenta um administrador da plataforma (papel SUPERADMIN).
 *
 * NÃO é por aqui que nasce o primeiro: numa instalação nova quem faz isso é
 * `npm run db:seed`, que cria um SUPERADMIN com senha sorteada em
 * `credenciais/superadmin.txt` — e só age se ainda não houver nenhum.
 *
 * Este script é para os casos que o seed não cobre, e que apareceram no uso:
 *
 *   - acrescentar outro administrador a uma instalação que já tem um (o seed
 *     não faz nada nesse caso, de propósito);
 *   - escolher o e-mail, o nome e a senha em vez de aceitar os do seed;
 *   - dispensar o aplicativo autenticador, com `--sem-codigo`, para olhar o
 *     painel da plataforma em desenvolvimento.
 *
 *   npx tsx --env-file=.env scripts/criar-superadmin.ts admin@suaempresa.com.br "Nome de Quem Administra"
 *   npx tsx --env-file=.env scripts/criar-superadmin.ts admin@suaempresa.com.br "Nome" --sem-codigo
 *
 * Sem senha no comando, ele sorteia uma forte e a imprime UMA vez.
 *
 * O segundo fator é obrigatório para SUPERADMIN (decisão da Fase 1): na primeira
 * entrada a conta é levada a configurar um aplicativo autenticador. Em
 * desenvolvimento, `--sem-codigo` dispensa esse passo — e o script se recusa a
 * fazer isso com NODE_ENV=production.
 */
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';

import { PrismaClient } from '@prisma/client';

import { hashPassword } from '../apps/api/src/modulos/auth/password.js';
import { auditar } from '../apps/api/src/nucleo/banco/auditoria.js';
import { dispensarNoEnv, recusarEmProducao } from './dispensar-mfa.js';

const argumentos = process.argv.slice(2);
const semCodigo = argumentos.includes('--sem-codigo');
const [emailBruto, nomeBruto, senhaBruta] = argumentos.filter((a) => !a.startsWith('--'));

if (emailBruto == null || emailBruto.trim() === '') {
  console.error(
    'Falta o e-mail.\n\n' +
      '  npx tsx --env-file=.env scripts/criar-superadmin.ts admin@suaempresa.com.br "Nome de Quem Administra"\n\n' +
      'Opções: --sem-codigo (só fora de produção) dispensa o aplicativo autenticador.\n' +
      'Sem senha no comando, uma forte é sorteada e impressa uma vez.',
  );
  process.exit(2);
}

const EMAIL = emailBruto.trim().toLowerCase();
const NOME = nomeBruto ?? EMAIL.split('@')[0]!;
/** 24 bytes em base64url: entropia de sobra e dá para ditar por telefone. */
const SENHA = senhaBruta ?? `Sg-${randomBytes(18).toString('base64url')}`;
const SENHA_FOI_SORTEADA = senhaBruta == null;

const prisma = new PrismaClient();

async function main(): Promise<void> {
  if (semCodigo) recusarEmProducao();

  const r = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('sg.escopo', 'plataforma', true), set_config('sg.condominio', '', true)`;

    const quantosJaExistem = await tx.papelDoUsuario.count({ where: { papel: 'SUPERADMIN' } });
    const existente = await tx.usuario.findUnique({ where: { email: EMAIL }, select: { id: true, nome: true } });

    const usuarioId =
      existente?.id ??
      (await tx.usuario.create({ data: { email: EMAIL, nome: NOME, senhaHash: await hashPassword(SENHA) }, select: { id: true } })).id;

    // Conta que já existia só tem a senha trocada se veio uma no comando: senão
    // acrescentar o papel a quem já entra trocaria a senha dela sem avisar.
    if (existente != null && senhaBruta != null) {
      await tx.usuario.update({
        where: { id: usuarioId },
        data: { senhaHash: await hashPassword(SENHA), situacao: 'ATIVO', falhasDeLogin: 0, bloqueadoAte: null },
      });
    }

    const jaEra = await tx.papelDoUsuario.findFirst({ where: { usuarioId, condominioId: null, papel: 'SUPERADMIN' }, select: { id: true } });
    if (jaEra == null) {
      await tx.papelDoUsuario.create({ data: { usuarioId, condominioId: null, papel: 'SUPERADMIN' } });
    }

    // O primeiro administrador nasce sem ninguém para autorizá-lo; o registro é
    // o que sobra, e é o que uma auditoria futura vai querer encontrar.
    await auditar(tx, {
      acao: 'SUPERADMIN_CRIADO_POR_SCRIPT',
      autorId: usuarioId,
      entidade: 'usuario',
      entidadeId: usuarioId,
      depois: { email: EMAIL, jaExistia: existente != null, jaTinhaOPapel: jaEra != null, semCodigo },
    });

    return { usuarioId, quantosJaExistem, contaNova: existente == null, papelNovo: jaEra == null, nomeAntigo: existente?.nome };
  });

  let dispensa: string | null = null;
  if (semCodigo) {
    dispensa = dispensarNoEnv(resolve(process.cwd(), '.env'), EMAIL);
  }

  console.log('\nAdministrador da plataforma pronto.\n');
  console.log(`  E-mail:  ${EMAIL}`);
  console.log(`  Nome:    ${r.contaNova ? NOME : (r.nomeAntigo ?? NOME)}`);
  if (r.contaNova || senhaBruta != null) {
    console.log(`  Senha:   ${SENHA}${SENHA_FOI_SORTEADA ? '   <-- sorteada agora; anote, não é impressa de novo' : ''}`);
  } else {
    console.log('  Senha:   a que a conta já tinha (nenhuma senha veio no comando)');
  }
  console.log(
    `  Código:  ${semCodigo ? `dispensado (${dispensa} em MFA_DISPENSADO_PARA no .env)` : 'EXIGIDO — a primeira entrada configura o aplicativo autenticador'}`,
  );

  if (!r.papelNovo) console.log('\n  (esta conta já era SUPERADMIN; nada mudou no papel)');
  if (r.quantosJaExistem > 0 && r.papelNovo) {
    console.log(`\n  Atenção: já havia ${r.quantosJaExistem} administrador(es) da plataforma antes deste.`);
  }

  console.log('\n  Com ela: criar condomínios, criar o primeiro usuário da gestão de cada um,');
  console.log('  inscrever servidores locais e revogá-los. É a conta de maior alcance do');
  console.log('  sistema — toda ação dela fica na auditoria da plataforma.\n');
  if (semCodigo) console.log('  Reinicie a API para ela reler o .env.\n');
}

main()
  .catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => void prisma.$disconnect());
