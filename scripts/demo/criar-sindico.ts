/**
 * Cria (ou atualiza) uma conta de SÍNDICO para olhar o painel, e a dispensa do
 * segundo fator — nada de aplicativo autenticador do lado para testar.
 *
 * Não é teste e não roda na CI.
 *
 *   npx tsx --env-file=.env scripts/demo/criar-sindico.ts
 *   npx tsx --env-file=.env scripts/demo/criar-sindico.ts eu@teste.local "Meu Nome" MinhaSenha@2026
 *
 * O que ele faz:
 *   1. acha o condomínio ATIVO mais recente (o da demonstração, se houver);
 *   2. cria a pessoa com papel SINDICO nele, ou atualiza a senha se já existir;
 *   3. põe o e-mail em `MFA_DISPENSADO_PARA` no .env.
 *
 * O passo 3 é o que tira o código. Ele só vale fora de produção: com
 * `NODE_ENV=production` e a lista preenchida a API se recusa a subir, e toda
 * entrada por esse caminho vira registro de auditoria. Para voltar ao normal,
 * apague o e-mail dessa linha do .env e reinicie a API — a conta continua de pé,
 * só volta a pedir o segundo fator (e aí ela configura um na primeira entrada).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { PrismaClient } from '@prisma/client';

import { hashPassword } from '../../apps/api/src/modulos/auth/password.js';

const [emailBruto, nomeBruto, senhaBruta] = process.argv.slice(2);
const EMAIL = (emailBruto ?? 'sindico.teste@demonstracao.local').trim().toLowerCase();
const NOME = nomeBruto ?? 'Síndico de teste';
const SENHA = senhaBruta ?? 'Demonstracao@2026';
/** Condomínio preferido; sem ele, o ATIVO mais recente. Mude com CONDOMINIO=... */
const CONDOMINIO = process.env.CONDOMINIO ?? 'Residencial Jardim das Acácias';

const prisma = new PrismaClient();

/** Acrescenta o e-mail a MFA_DISPENSADO_PARA sem mexer no resto do arquivo. */
function dispensarNoEnv(caminho: string, email: string): 'criada' | 'acrescentado' | 'já estava' {
  const texto = readFileSync(caminho, 'utf8');
  const linhas = texto.split(/\r?\n/);
  const i = linhas.findIndex((l) => l.startsWith('MFA_DISPENSADO_PARA='));

  if (i < 0) {
    const fim = texto.endsWith('\n') ? '' : '\n';
    writeFileSync(
      caminho,
      `${texto}${fim}\n# --- Demonstração: contas que entram sem o segundo fator ---\n` +
        `# Vazio em produção, senão a API não sobe. scripts/demo/criar-sindico.ts escreve aqui.\n` +
        `MFA_DISPENSADO_PARA=${email}\n`,
      'utf8',
    );
    return 'criada';
  }

  const atuais = linhas[i]!
    .slice('MFA_DISPENSADO_PARA='.length)
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e !== '');
  if (atuais.includes(email)) return 'já estava';
  linhas[i] = `MFA_DISPENSADO_PARA=${[...atuais, email].join(',')}`;
  writeFileSync(caminho, linhas.join('\n'), 'utf8');
  return 'acrescentado';
}

async function main(): Promise<void> {
  const { condominioId, condominio } = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('sg.escopo', 'plataforma', true), set_config('sg.condominio', '', true)`;

    // O da demonstração primeiro: o banco de desenvolvimento tem condomínios
    // deixados pela suíte de e2e, e o mais recente costuma ser um deles.
    const alvo =
      (await tx.condominio.findFirst({
        where: { situacao: 'ATIVO', nome: CONDOMINIO },
        orderBy: { criadoEm: 'desc' },
        select: { id: true, nome: true },
      })) ??
      (await tx.condominio.findFirst({
        where: { situacao: 'ATIVO' },
        orderBy: { criadoEm: 'desc' },
        select: { id: true, nome: true },
      }));
    if (alvo == null) {
      throw new Error('nenhum condomínio ATIVO no banco — rode antes: npx tsx --env-file=.env scripts/demo/popular.ts');
    }

    const senhaHash = await hashPassword(SENHA);
    const existente = await tx.usuario.findUnique({ where: { email: EMAIL }, select: { id: true } });
    const usuarioId =
      existente?.id ??
      (await tx.usuario.create({ data: { email: EMAIL, nome: NOME, senhaHash }, select: { id: true } })).id;

    if (existente != null) {
      // Senha nova e conta destravada: o roteiro é "entrar agora", não "lembrar da senha de antes".
      await tx.usuario.update({
        where: { id: usuarioId },
        data: { nome: NOME, senhaHash, situacao: 'ATIVO', falhasDeLogin: 0, bloqueadoAte: null },
      });
    }

    // Papel de síndico em OUTRO condomínio só confunde a tela (ela mostra os dois
    // e o primeiro pode ser um resto de e2e). Esta conta é de teste: um só.
    await tx.papelDoUsuario.deleteMany({ where: { usuarioId, papel: 'SINDICO', condominioId: { not: alvo.id } } });
    const jaTemPapel = await tx.papelDoUsuario.findFirst({
      where: { usuarioId, condominioId: alvo.id, papel: 'SINDICO' },
      select: { id: true },
    });
    if (jaTemPapel == null) {
      await tx.papelDoUsuario.create({ data: { usuarioId, condominioId: alvo.id, papel: 'SINDICO' } });
    }

    return { condominioId: alvo.id, condominio: alvo.nome };
  });

  const caminhoDoEnv = resolve(process.cwd(), '.env');
  const resultado = dispensarNoEnv(caminhoDoEnv, EMAIL);

  console.log('\nConta de síndico pronta.\n');
  console.log(`  Condomínio:  ${condominio}`);
  console.log(`  id:          ${condominioId}`);
  console.log(`  E-mail:      ${EMAIL}`);
  console.log(`  Senha:       ${SENHA}`);
  console.log(`  Código MFA:  dispensado (${resultado} em MFA_DISPENSADO_PARA no .env)\n`);
  console.log('  Reinicie a API para ela reler o .env, e entre em http://localhost:4000\n');
  console.log('  Para voltar a exigir o segundo fator: apague o e-mail dessa linha do .env.\n');
}

main()
  .catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => void prisma.$disconnect());
