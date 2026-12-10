/**
 * Cria o primeiro SUPERADMIN, se não houver nenhum. A senha é gerada na hora
 * e gravada em credenciais/superadmin.txt (fora do git). No primeiro login o
 * sistema exige configurar o MFA.
 */
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { PrismaClient } from '@prisma/client';

import { hashPassword } from '../src/modulos/auth/password.js';

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const email = (process.env.SEED_SUPERADMIN_EMAIL ?? 'admin@smartgate.local').toLowerCase();
  const feito = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('sg.escopo', 'plataforma', true)`;
    const existe = await tx.papelDoUsuario.findFirst({ where: { papel: 'SUPERADMIN' } });
    if (existe) return null;
    const senha = randomBytes(15).toString('base64url');
    const u = await tx.usuario.create({ data: { email, nome: 'Administrador da plataforma', senhaHash: await hashPassword(senha) } });
    await tx.papelDoUsuario.create({ data: { usuarioId: u.id, papel: 'SUPERADMIN', condominioId: null } });
    await tx.registroDeAuditoria.create({ data: { acao: 'SUPERADMIN_CRIADO_PELO_SEED', entidade: 'usuario', entidadeId: u.id } });
    return senha;
  });
  if (feito == null) {
    console.log('Já existe SUPERADMIN; nada a fazer.');
    return;
  }
  const pasta = join(process.cwd(), 'credenciais');
  mkdirSync(pasta, { recursive: true });
  writeFileSync(join(pasta, 'superadmin.txt'), `e-mail: ${email}\nsenha: ${feito}\n\nNo primeiro login, configure o MFA. Depois apague este arquivo.\n`, { mode: 0o600 });
  console.log('SUPERADMIN criado. Credenciais em credenciais/superadmin.txt (fora do git).');
}

main()
  .catch((e: unknown) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => void prisma.$disconnect());
