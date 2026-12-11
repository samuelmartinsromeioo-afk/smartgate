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
 * Tipos de aviso que o §17 lista como configuráveis pela pessoa. O que não
 * está aqui não se desliga.
 */
export const AVISOS_OPCIONAIS = [
  'VEICULO_PASSOU',
  'VISITANTE_PASSOU',
  'VISITANTE_POR_VENCER',
  'VEICULO_APROVADO',
  'OPERACAO_MANUAL',
] as const;
export type AvisoOpcional = (typeof AVISOS_OPCIONAIS)[number];

export function avisoEhOpcional(tipo: string): boolean {
  return (AVISOS_OPCIONAIS as readonly string[]).includes(tipo);
}

/**
 * Grava avisos na caixa de cada destinatário, na mesma transação do fato que
 * os gerou. O envio por push lê daqui (Fase 7).
 *
 * As preferências da pessoa (§17) são respeitadas aqui, num lugar só — e
 * valem apenas para aviso de prioridade NORMAL. Emergência, indício de placa
 * clonada e falha de equipamento são ALTA e não se desligam: quem precisa
 * saber precisa saber, e deixar desligar isso seria oferecer um botão para
 * silenciar a segurança do condomínio.
 */
export async function notificar(tx: Tx, n: NovaNotificacao): Promise<number> {
  const porPapel = n.papeis?.length
    ? await tx.papelDoUsuario.findMany({
        where: { condominioId: n.condominioId, papel: { in: [...n.papeis] }, usuario: { situacao: 'ATIVO' } },
        select: { usuarioId: true },
      })
    : [];
  let destinos = [...new Set([...(n.usuarios ?? []), ...porPapel.map((p) => p.usuarioId)])];
  if (destinos.length === 0) return 0;

  if ((n.prioridade ?? 'NORMAL') === 'NORMAL' && avisoEhOpcional(n.tipo)) {
    const pessoas = await tx.usuario.findMany({
      where: { id: { in: destinos } },
      select: { id: true, preferenciasDeAviso: true },
    });
    const quer = new Map(
      pessoas.map((p) => {
        const prefs = p.preferenciasDeAviso;
        const desligado =
          typeof prefs === 'object' && prefs !== null && !Array.isArray(prefs) && (prefs as Record<string, unknown>)[n.tipo] === false;
        return [p.id, !desligado];
      }),
    );
    destinos = destinos.filter((id) => quer.get(id) !== false);
    if (destinos.length === 0) return 0;
  }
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
