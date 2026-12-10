import type { Prisma } from '@prisma/client';

import type { Tx } from './banco.service.js';

export interface RegistroDeAuditoria {
  readonly acao: string;
  readonly condominioId?: string | null;
  readonly autorId?: string | null;
  readonly entidade?: string;
  readonly entidadeId?: string;
  readonly antes?: Prisma.InputJsonValue;
  readonly depois?: Prisma.InputJsonValue;
  readonly ip?: string | null;
}

/**
 * Grava na trilha de auditoria, DENTRO da mesma transação da ação: se a ação
 * falhar, o registro some com ela; se o registro falhar, a ação não acontece.
 */
export async function auditar(tx: Tx, r: RegistroDeAuditoria): Promise<void> {
  await tx.registroDeAuditoria.create({
    data: {
      acao: r.acao,
      condominioId: r.condominioId ?? null,
      autorId: r.autorId ?? null,
      entidade: r.entidade ?? null,
      entidadeId: r.entidadeId ?? null,
      ...(r.antes !== undefined ? { antes: r.antes } : {}),
      ...(r.depois !== undefined ? { depois: r.depois } : {}),
      ip: r.ip ?? null,
    },
  });
}
