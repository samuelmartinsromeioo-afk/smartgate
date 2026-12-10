import type { Papel } from '@prisma/client';

import type { Tx } from '../../nucleo/banco/banco.service.js';

export interface NovaNotificacao {
  readonly condominioId: string;
  readonly tipo: string;
  readonly titulo: string;
  readonly corpo: string;
  readonly dados?: Record<string, unknown>;
  readonly prioridade?: 'NORMAL' | 'ALTA';
  /** Destinatários diretos. */
  readonly usuarios?: readonly string[];
  /** E/ou todos com estes papéis no condomínio. */
  readonly papeis?: readonly Papel[];
}

/**
 * Grava avisos na caixa de cada destinatário, na mesma transação do fato que
 * os gerou. (Envio por push/e-mail chega na Fase 6, lendo daqui.)
 */
export async function notificar(tx: Tx, n: NovaNotificacao): Promise<number> {
  const porPapel = n.papeis?.length
    ? await tx.papelDoUsuario.findMany({
        where: { condominioId: n.condominioId, papel: { in: [...n.papeis] }, usuario: { situacao: 'ATIVO' } },
        select: { usuarioId: true },
      })
    : [];
  const destinos = [...new Set([...(n.usuarios ?? []), ...porPapel.map((p) => p.usuarioId)])];
  if (destinos.length === 0) return 0;
  await tx.notificacao.createMany({
    data: destinos.map((usuarioId) => ({
      condominioId: n.condominioId,
      usuarioId,
      tipo: n.tipo,
      prioridade: n.prioridade ?? 'NORMAL',
      titulo: n.titulo,
      corpo: n.corpo,
      dados: (n.dados ?? {}) as object,
    })),
  });
  return destinos.length;
}
