/**
 * Driver de câmera: traduz o evento de UM fabricante para o nosso quadro.
 *
 * Por que uma camada só para isso (docs/01 §5): cada fabricante tem o seu
 * formato, e o nosso reconhecimento não pode saber disso. Trocar de câmera
 * passa a ser escrever um driver, não mexer na decisão.
 *
 * Todo corpo que chega aqui é NÃO CONFIÁVEL: vem da rede. Cada driver valida
 * com esquema e devolve `erro` em vez de deixar passar o que não entendeu.
 */

import type { QuadroDeCaptura, Sentido } from '@sg/reconhecimento';

/** O que o servidor local sabe e a câmera não: onde ela está instalada. */
export interface ContextoDaCamera {
  /** Nome da câmera na configuração do servidor local. */
  readonly nome: string;
  readonly portaoId: string | null;
  readonly sentido: Sentido;
  /** Instante em que o evento chegou: vale quando a câmera não informa o seu. */
  readonly recebidoEm: Date;
  /** A câmera está com infravermelho ligado? Algumas não informam. */
  readonly infravermelhoPadrao?: boolean;
}

export type Traducao =
  | { readonly tipo: 'quadro'; readonly quadro: QuadroDeCaptura }
  /** Keep-alive, troca de estado, outro tipo de evento: nada a decidir. */
  | { readonly tipo: 'ignorado'; readonly motivo: string }
  | { readonly tipo: 'erro'; readonly motivo: string };

export interface DriverDeCamera {
  readonly nome: string;
  /** Descrição curta, para o painel e para o log. */
  readonly descricao: string;
  traduzir(corpo: unknown, ctx: ContextoDaCamera): Traducao;
}

/** Instante informado pela câmera, se der para confiar; senão, o da chegada. */
export function instante(texto: string | undefined, recebidoEm: Date): Date {
  if (texto == null) return recebidoEm;
  const d = new Date(texto);
  if (Number.isNaN(d.getTime())) return recebidoEm;
  // Relógio de câmera erra: mais de 1 h de diferença, vale o nosso.
  if (Math.abs(d.getTime() - recebidoEm.getTime()) > 3_600_000) return recebidoEm;
  return d;
}
