/**
 * O relógio do servidor local.
 *
 * Por que isto existe: a validade de um visitante é uma data. Com a internet
 * fora, o único relógio disponível é o da máquina — e relógio de PC erra. Falta
 * de luz com bateria de placa-mãe velha faz a data voltar para 2000; NTP
 * malconfigurado puxa o horário para trás; e quem quisesse entrar com uma
 * liberação vencida só precisaria mexer na hora da máquina.
 *
 * A defesa é simples e não depende de internet: guardamos o MAIOR instante já
 * visto. Se o relógio aparecer atrás disso, ele não serve mais para conferir
 * prazo, e o visitante passa a ir para a portaria (morador não depende de
 * prazo e continua normal).
 *
 * E a volta: o relógio recupera a confiança quando a nuvem confirma contato —
 * ou seja, quando existe uma fonte de hora externa de novo. É o mesmo carimbo
 * que o agente já grava (`ultimaSincronizacaoEm`).
 */

import type { PrismaClient } from '../gerado/prisma/index.js';

/** Folga para ajuste normal de NTP: isto não é relógio mexido. */
export const TOLERANCIA_MS = 60_000;

export class Relogio {
  private maiorVisto = 0;
  private suspeitoEm: Date | null = null;
  private ultimaEscrita = 0;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly log: (msg: string) => void = (m) => console.log(`[relógio] ${m}`),
  ) {}

  /** Lê o estado guardado e confere o relógio de agora contra ele. */
  async iniciar(agora = new Date()): Promise<void> {
    const r = await this.prisma.relogio.findUnique({ where: { id: 1 } });
    if (r == null) {
      await this.prisma.relogio.create({ data: { id: 1, maiorVisto: agora } });
      this.maiorVisto = agora.getTime();
      return;
    }
    this.maiorVisto = r.maiorVisto.getTime();
    this.suspeitoEm = r.suspeitoEm;
    await this.marcar(agora);
    if (this.suspeitoEm != null) {
      this.log('o relógio da máquina está atrás do maior instante já visto: validade de visitante vai para a portaria');
    }
  }

  /**
   * Carimba o instante atual. Chamado a cada passagem e de minuto em minuto;
   * escreve no banco no máximo uma vez por minuto.
   */
  async marcar(agora = new Date()): Promise<void> {
    const t = agora.getTime();
    if (t + TOLERANCIA_MS < this.maiorVisto) {
      if (this.suspeitoEm == null) {
        this.suspeitoEm = agora;
        await this.prisma.relogio.update({ where: { id: 1 }, data: { suspeitoEm: agora } });
        this.log(`relógio andou para trás (${Math.round((this.maiorVisto - t) / 1000)} s): prazo de visitante não confiável`);
      }
      return;
    }
    if (t <= this.maiorVisto) return;
    this.maiorVisto = t;
    if (t - this.ultimaEscrita < 60_000) return;
    this.ultimaEscrita = t;
    await this.prisma.relogio.update({ where: { id: 1 }, data: { maiorVisto: agora } });
  }

  /**
   * O relógio merece confiança? Contato confirmado com a nuvem DEPOIS da
   * desconfiança limpa a suspeita: existe fonte de hora externa de novo.
   */
  async confiavel(ultimaSincronizacaoEm: Date | null): Promise<boolean> {
    if (this.suspeitoEm == null) return true;
    if (ultimaSincronizacaoEm == null || ultimaSincronizacaoEm <= this.suspeitoEm) return false;
    this.suspeitoEm = null;
    await this.prisma.relogio.update({ where: { id: 1 }, data: { suspeitoEm: null } });
    this.log('a nuvem confirmou a hora: relógio confiável de novo');
    return true;
  }

  get suspeito(): boolean {
    return this.suspeitoEm != null;
  }
}
