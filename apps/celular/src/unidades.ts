/**
 * Dizer em que unidade o carro mora.
 *
 * A API devolve, no veículo e na liberação de visitante, apenas o `unidadeId` —
 * um identificador, que não serve para ninguém ler. Quem tem bloco e número é
 * `GET /condominios/:id/unidades`. Então as telas buscam as duas coisas e cruzam
 * aqui.
 *
 * Sem isto, a tela de Carros mostrava "unidade não informada" em todo carro: não
 * quebrava, mas tirava justamente o dado de que o síndico precisa para decidir.
 */
import { unidade as nomeDaUnidade } from './formato/texto';
import type { Unidade } from './tipos/smartgate';

export type MapaDeUnidades = ReadonlyMap<string, Unidade>;

export function mapearUnidades(lista: readonly Unidade[]): MapaDeUnidades {
  return new Map(lista.map((u) => [u.id, u]));
}

/** "Bloco C, apartamento 101". Unidade que sumiu não quebra a linha. */
export function rotuloDaUnidade(mapa: MapaDeUnidades, unidadeId: string | null | undefined): string {
  if (unidadeId == null) return nomeDaUnidade(null);
  return nomeDaUnidade(mapa.get(unidadeId) ?? null);
}
