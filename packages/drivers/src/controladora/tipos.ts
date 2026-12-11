/**
 * Contrato de uma CONTROLADORA de portão.
 *
 * O que uma controladora faz para nós é pouco de propósito:
 *
 *  - `pulsar(ms)`: fecha o contato seco da entrada de comando da central do
 *    automatizador por um tempo curto e abre de novo. É o equivalente a
 *    apertar o controle. Não existe "ligar o motor", "abrir" nem "fechar":
 *    quem faz isso é a central do portão, com as proteções dela.
 *  - `ler()`: lê as entradas (posição, laço, fotocélula, borda, falha,
 *    emergência, manual). O que o equipamento não tem volta `null` — nunca
 *    `false`, porque "não tenho o sensor" é diferente de "está tudo bem".
 *
 * Nenhum driver mantém contato fechado: `pulsar` tem que soltar o relé até
 * o fim do prazo, inclusive quando dá erro no meio.
 */

import type { EntradasDoPortao } from '@sg/portao';

export interface ContextoDaControladora {
  /** Endereço do equipamento (IP, URL ou porta serial), conforme o driver. */
  readonly endereco: string;
  /** Qual saída de relé deste equipamento comanda este portão (1, 2, 3...). */
  readonly saida: number;
  /** Segredo do equipamento, quando ele exige. Vem de variável de ambiente. */
  readonly segredo?: string | null;
  /** Prazo de rede por chamada. */
  readonly prazoMs?: number;
  readonly buscar?: typeof fetch;
}

export interface DriverDeControladora {
  readonly nome: string;
  /** Descrição curta, para o painel e para o log. */
  readonly descricao: string;
  /** `true` quando o equipamento já foi testado por nós na bancada. */
  readonly verificado: boolean;
  /**
   * Dá um toque na entrada de comando. Resolve quando o contato já voltou a
   * abrir. Lança se o equipamento não aceitou: quem chama registra a falha e
   * NÃO tenta de novo sozinho.
   */
  pulsar(ctx: ContextoDaControladora, duracaoMs: number): Promise<void>;
  /**
   * Lê as entradas. `null` num campo = este equipamento não informa.
   * Lança quando não consegue falar com a controladora.
   */
  ler(ctx: ContextoDaControladora): Promise<Partial<EntradasDoPortao>>;
}

/** Erro de equipamento: a mensagem vai para o histórico, sem dado pessoal. */
export class FalhaDaControladora extends Error {
  constructor(
    readonly driver: string,
    mensagem: string,
  ) {
    super(mensagem);
    this.name = 'FalhaDaControladora';
  }
}
