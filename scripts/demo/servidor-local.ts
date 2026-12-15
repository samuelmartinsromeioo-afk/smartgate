/**
 * Token de instalação para ligar um servidor local de verdade ao condomínio de
 * demonstração — é o mesmo que `POST /plataforma/condominios/:id/servidores-locais`
 * faz, sem precisar do MFA do superadministrador. Só para demonstração.
 *
 *   npx tsx --env-file=.env scripts/demo/servidor-local.ts
 */
import { createHash, randomBytes } from 'node:crypto';

import { PrismaClient } from '@prisma/client';

const NOME_DO_CONDOMINIO = 'Residencial Jardim das Acácias';
const prisma = new PrismaClient();

async function main(): Promise<void> {
  const token = randomBytes(32).toString('base64url');
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('sg.escopo', 'plataforma', true), set_config('sg.condominio', '', true)`;
    const c = await tx.condominio.findFirst({ where: { nome: NOME_DO_CONDOMINIO } });
    if (c == null) throw new Error('Rode scripts/demo/popular.ts primeiro.');
    const autor = await tx.papelDoUsuario.findFirstOrThrow({ where: { papel: 'SUPERADMIN' } });
    const s = await tx.servidorLocal.create({ data: { condominioId: c.id, nome: 'Servidor da bancada' } });
    await tx.tokenDeInscricao.create({
      data: {
        condominioId: c.id,
        servidorLocalId: s.id,
        tokenHash: createHash('sha256').update(token).digest('base64url'),
        expiraEm: new Date(Date.now() + 24 * 3_600_000),
        criadoPor: autor.usuarioId,
      },
    });
  });
  console.log(`npm run inscrever -w @sg/local -- --api http://127.0.0.1:4000 --token ${token}`);
}

main()
  .catch((e: unknown) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => void prisma.$disconnect());
