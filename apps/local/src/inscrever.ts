import type { RespostaDeInscricao } from '@sg/protocolo';

import { PrismaClient } from '../gerado/prisma/index.js';
import { criarChaves, lerChaves } from './chaves.js';

/**
 * Instala este servidor: gera o par de chaves, manda a pública com o token de
 * uso único e guarda quem ele é e a chave da nuvem.
 */
export async function inscrever(prisma: PrismaClient, apiUrl: string, token: string): Promise<RespostaDeInscricao> {
  if ((await prisma.identidade.findUnique({ where: { id: 1 } })) != null) {
    throw new Error('Este servidor já está inscrito.');
  }
  const url = new URL(apiUrl);
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new Error('A API precisa ser https (http só para localhost em desenvolvimento).');
  }
  const par = lerChaves() ?? criarChaves();
  const r = await fetch(new URL('/sync/inscricao', url), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token, chavePublica: par.publica }),
  });
  if (!r.ok) throw new Error(`Inscrição recusada (${r.status}): ${await r.text()}`);
  const d = (await r.json()) as RespostaDeInscricao;
  await prisma.identidade.create({
    data: { servidorLocalId: d.servidorLocalId, condominioId: d.condominioId, apiUrl: url.origin, chavePublicaDaNuvem: d.chavePublicaDaNuvem },
  });
  return d;
}
