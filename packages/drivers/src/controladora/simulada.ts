/**
 * Controladora e portão SIMULADOS.
 *
 * Serve para duas coisas: rodar o sistema inteiro sem hardware (é o que
 * permite testar a Fase 5 sem bancada) e, no dia do teste de bancada, ter um
 * comportamento de referência para comparar com o equipamento de verdade.
 *
 * O simulado imita a CENTRAL do automatizador, não o motor: o pulso é um
 * toque, e o que ele faz depende de onde o portão está — é o comportamento
 * comum dos automatizadores de condomínio:
 *
 *   fechado  + pulso → começa a abrir
 *   abrindo  + pulso → para no meio
 *   aberto   + pulso → começa a fechar
 *   fechando + pulso → volta a abrir
 *
 * Duas proteções do mundo real estão aqui porque mudam o resultado dos testes:
 * fechando com a fotocélula interrompida, o portão REVERTE; e, depois de um
 * tempo aberto, ele fecha sozinho (temporizador da central).
 */

import type { EntradasDoPortao } from '@sg/portao';

import { type ContextoDaControladora, type DriverDeControladora, FalhaDaControladora } from './tipos.js';

export interface OpcoesDoPortaoSimulado {
  /** Quanto tempo o portão leva de uma ponta à outra. */
  readonly tempoDeCursoMs?: number;
  /** Depois de aberto, a central fecha sozinha. 0 = não fecha. */
  readonly tempoAbertoMs?: number;
  /** Este portão tem sensor de posição? Sem ele, `ler` devolve `null`. */
  readonly comSensorDePosicao?: boolean;
  readonly comFotocelula?: boolean;
  readonly agora?: () => number;
}

type Movimento = 'PARADO' | 'ABRINDO' | 'FECHANDO';

/**
 * Um portão de mentira, com física simples: a posição é um número de 0
 * (fechado) a 1 (aberto) que anda com o tempo.
 */
export class PortaoSimulado {
  private posicao = 0;
  private movimento: Movimento = 'PARADO';
  private desde: number;
  private abertoDesde = 0;
  private readonly agora: () => number;
  private readonly cursoMs: number;
  private readonly abertoMs: number;

  /** Ligados à mão para simular problema de campo. */
  falha = false;
  manual = false;
  emergencia = false;
  fotocelulaInterrompida = false;
  borda = false;
  laco = false;
  /** A controladora não responde (rede, fonte, cabo). */
  mudo = false;
  /**
   * O relé funciona e a controladora responde, mas a CENTRAL do portão não
   * obedece (sem força, placa queimada, cabo do comando solto). É a falha que
   * o sensor de posição existe para pegar: o comando sai e nada se move.
   */
  ignorarPulso = false;

  constructor(private readonly o: OpcoesDoPortaoSimulado = {}) {
    this.agora = o.agora ?? Date.now;
    this.cursoMs = o.tempoDeCursoMs ?? 8_000;
    this.abertoMs = o.tempoAbertoMs ?? 15_000;
    this.desde = this.agora();
  }

  /**
   * Anda com o tempo até agora. Chamado por `pulso` e por `entradas`.
   *
   * O laço existe porque um salto de tempo pode atravessar mais de uma
   * transição: abrir inteiro, esperar o temporizador e já estar fechando. Cada
   * volta consome só até a próxima transição, para a posição ficar certa mesmo
   * quando ninguém lê o portão por um minuto.
   */
  private avancar(): void {
    const t = this.agora();
    for (let volta = 0; this.desde < t && volta < 8; volta += 1) {
      if (this.movimento === 'PARADO') {
        const fecha = this.abertoDesde + this.abertoMs;
        if (this.posicao >= 1 && this.abertoMs > 0 && fecha <= t) {
          this.movimento = 'FECHANDO';
          this.desde = Math.max(this.desde, fecha);
          continue;
        }
        break;
      }
      // Fotocélula interrompida fechando: a central reverte. Nunca prende.
      if (this.movimento === 'FECHANDO' && this.fotocelulaInterrompida) {
        this.movimento = 'ABRINDO';
        continue;
      }
      const passou = t - this.desde;
      const falta = (this.movimento === 'ABRINDO' ? 1 - this.posicao : this.posicao) * this.cursoMs;
      if (passou >= falta) {
        this.posicao = this.movimento === 'ABRINDO' ? 1 : 0;
        this.desde += falta;
        this.movimento = 'PARADO';
        if (this.posicao >= 1) this.abertoDesde = this.desde;
      } else {
        this.posicao += (this.movimento === 'ABRINDO' ? passou : -passou) / this.cursoMs;
        this.desde = t;
      }
    }
    this.desde = t;
  }

  pulso(): void {
    this.avancar();
    if (this.ignorarPulso) return;
    if (this.movimento === 'ABRINDO') this.movimento = 'PARADO';
    else if (this.movimento === 'FECHANDO') this.movimento = 'ABRINDO';
    else if (this.posicao >= 1) this.movimento = 'FECHANDO';
    else this.movimento = 'ABRINDO';
  }

  entradas(): Partial<EntradasDoPortao> {
    this.avancar();
    const posicao = !(this.o.comSensorDePosicao ?? true)
      ? null
      : this.posicao >= 1
        ? ('ABERTO' as const)
        : this.posicao <= 0
          ? ('FECHADO' as const)
          : ('INTERMEDIARIO' as const);
    return {
      posicao,
      laco: this.laco,
      fotocelula: (this.o.comFotocelula ?? true) ? (this.fotocelulaInterrompida ? 'INTERROMPIDA' : 'LIVRE') : null,
      borda: this.borda,
      falha: this.falha,
      emergencia: this.emergencia,
      manual: this.manual,
    };
  }

  /** Para o relatório do simulador: 0 = fechado, 1 = aberto. */
  get abertura(): number {
    this.avancar();
    return this.posicao;
  }
}

/**
 * Driver que fala com portões simulados. Um por saída de relé, para dar para
 * simular um condomínio com entrada e saída.
 */
export class ControladoraSimulada implements DriverDeControladora {
  readonly nome = 'simulada';
  readonly descricao = 'Portão simulado, para bancada e para teste automatizado';
  readonly verificado = true;
  /** Quantos pulsos saíram, por saída. O teste de bancada confere isto. */
  readonly pulsos: number[] = [];

  constructor(private readonly portoes: ReadonlyMap<number, PortaoSimulado>) {}

  private portao(ctx: ContextoDaControladora): PortaoSimulado {
    const p = this.portoes.get(ctx.saida);
    if (p == null) throw new FalhaDaControladora(this.nome, `não existe saída ${ctx.saida} nesta controladora`);
    return p;
  }

  async pulsar(ctx: ContextoDaControladora, duracaoMs: number): Promise<void> {
    const p = this.portao(ctx);
    if (p.mudo) throw new FalhaDaControladora(this.nome, 'a controladora não respondeu');
    this.pulsos.push(ctx.saida);
    p.pulso();
    await Promise.resolve();
    void duracaoMs;
  }

  async ler(ctx: ContextoDaControladora): Promise<Partial<EntradasDoPortao>> {
    const p = this.portao(ctx);
    if (p.mudo) throw new FalhaDaControladora(this.nome, 'a controladora não respondeu');
    await Promise.resolve();
    return p.entradas();
  }
}
