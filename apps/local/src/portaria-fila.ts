/**
 * A fila da portaria: os casos que a regra mandou para uma PESSOA decidir.
 *
 * A regra de ouro do projeto é "na dúvida, não abre sozinho; o caso vai para
 * uma pessoa". Desde a Fase 3 a decisão já dizia `CONSULTAR_PORTARIA`; o que
 * faltava era o lugar onde esse caso espera, e é este.
 *
 * Duas decisões sobre o que NÃO fica aqui:
 *
 *  - a fila é de memória, não vai para o banco. Um caso é um carro parado no
 *    portão AGORA; depois de um reinício do servidor, ele é informação velha, e
 *    oferecer ao porteiro um botão de abrir para um carro que já foi embora é
 *    pior que não oferecer nada. O que precisa durar — a passagem e a decisão
 *    do porteiro — já vira evento na fila de saída, que é persistente;
 *  - o caso guarda a referência da imagem, não a imagem. Quem guarda imagem é
 *    a câmera (ou a pasta do serviço de reconhecimento); duplicar aqui seria
 *    guardar foto de morador na memória do servidor sem precisar.
 *
 * Privacidade: a placa fica no campo `placa`, nunca no texto dos motivos.
 */

import type { Decisao } from '@sg/regras';

import type { Processada } from './reconhecimento.js';

export type DesfechoDoCaso = 'CONFIRMADO' | 'NEGADO' | 'VENCIDO' | 'SUBSTITUIDO';

export interface CasoDaPortaria {
  /** É o id do evento de acesso: liga o caso ao histórico. */
  readonly id: string;
  readonly em: Date;
  readonly camera: string;
  readonly portaoId: string | null;
  readonly sentido: 'ENTRADA' | 'SAIDA';
  readonly placa: string | null;
  readonly tipo: Decisao['tipo'];
  /** Textos para a tela; nenhum contém placa. */
  readonly motivos: readonly string[];
  readonly codigos: readonly string[];
  readonly quadros: number;
  readonly quadrosLegiveis: number;
  readonly confianca: number;
  readonly cor: string | null;
  readonly corConfiavel: boolean;
  readonly categoria: string | null;
  /** Onde está a imagem do melhor quadro (URL ou caminho), se houver. */
  readonly imagem: string | null;
  readonly vencEm: Date;
}

export interface CasoResolvido {
  readonly caso: CasoDaPortaria;
  readonly desfecho: DesfechoDoCaso;
  readonly quem: string | null;
  readonly motivo: string | null;
  readonly em: Date;
}

export interface OpcoesDaFila {
  /** Quanto tempo um caso espera antes de vencer. */
  readonly prazoMs?: number;
  /** Teto de casos guardados; o mais velho sai primeiro. */
  readonly maximo?: number;
  /** Avisado a cada mudança, para a tela atualizar ao vivo. */
  readonly aoMudar?: (motivo: 'NOVO' | 'RESOLVIDO') => void;
}

export class FilaDaPortaria {
  private readonly casos = new Map<string, CasoDaPortaria>();
  private readonly resolvidos: CasoResolvido[] = [];

  constructor(private readonly o: OpcoesDaFila = {}) {}

  private get prazoMs(): number {
    return this.o.prazoMs ?? 120_000;
  }

  /** Casos esperando pessoa, do mais novo para o mais velho. */
  abertos(agora = new Date()): readonly CasoDaPortaria[] {
    this.vencer(agora);
    return [...this.casos.values()].sort((a, b) => b.em.getTime() - a.em.getTime());
  }

  /** Últimas decisões, para a tela mostrar o que acabou de acontecer. */
  ultimosResolvidos(quantos = 20): readonly CasoResolvido[] {
    return this.resolvidos.slice(-quantos).reverse();
  }

  caso(id: string): CasoDaPortaria | null {
    return this.casos.get(id) ?? null;
  }

  /**
   * Põe na fila a passagem que a regra mandou para uma pessoa. Devolve o caso,
   * ou `null` quando a decisão não era para a portaria.
   */
  receber(p: Processada, agora = new Date()): CasoDaPortaria | null {
    if (p.acao !== 'CONSULTAR_PORTARIA') return null;
    this.vencer(agora);
    // Mesmo veículo insistindo: o caso novo substitui o anterior, para o
    // porteiro não ver a mesma placa três vezes na tela.
    if (p.placa != null) {
      for (const [id, c] of this.casos) {
        if (c.placa === p.placa && c.portaoId === p.passagem.portaoId) this.encerrar(id, 'SUBSTITUIDO', null, null, agora);
      }
    }
    const caso: CasoDaPortaria = {
      id: p.eventoId,
      em: agora,
      camera: p.passagem.camera,
      portaoId: p.passagem.portaoId,
      sentido: p.passagem.sentido,
      placa: p.placa,
      tipo: p.tipo,
      motivos: p.motivos,
      codigos: [...p.codigos],
      quadros: p.passagem.quadros,
      quadrosLegiveis: p.passagem.consenso.quadrosLegiveis,
      confianca: p.passagem.consenso.confianca,
      cor: p.passagem.cor,
      corConfiavel: p.passagem.corConfiavel,
      categoria: p.passagem.categoria,
      imagem: p.passagem.imagem,
      vencEm: new Date(agora.getTime() + this.prazoMs),
    };
    this.casos.set(caso.id, caso);
    while (this.casos.size > (this.o.maximo ?? 50)) {
      const maisVelho = [...this.casos.values()].sort((a, b) => a.em.getTime() - b.em.getTime())[0];
      if (maisVelho == null) break;
      this.encerrar(maisVelho.id, 'VENCIDO', null, null, agora);
    }
    this.o.aoMudar?.('NOVO');
    return caso;
  }

  /** O porteiro decidiu. Devolve o caso resolvido, ou `null` se já não existia. */
  resolver(id: string, desfecho: 'CONFIRMADO' | 'NEGADO', quem: string, motivo: string | null, agora = new Date()): CasoResolvido | null {
    const r = this.encerrar(id, desfecho, quem, motivo, agora);
    if (r != null) this.o.aoMudar?.('RESOLVIDO');
    return r;
  }

  /** Tira da fila o que passou do prazo: ninguém atendeu. */
  vencer(agora = new Date()): readonly CasoResolvido[] {
    const vencidos: CasoResolvido[] = [];
    for (const [id, c] of this.casos) {
      if (c.vencEm <= agora) {
        const r = this.encerrar(id, 'VENCIDO', null, null, agora);
        if (r != null) vencidos.push(r);
      }
    }
    if (vencidos.length > 0) this.o.aoMudar?.('RESOLVIDO');
    return vencidos;
  }

  private encerrar(
    id: string,
    desfecho: DesfechoDoCaso,
    quem: string | null,
    motivo: string | null,
    em: Date,
  ): CasoResolvido | null {
    const caso = this.casos.get(id);
    if (caso == null) return null;
    this.casos.delete(id);
    const r: CasoResolvido = { caso, desfecho, quem, motivo, em };
    this.resolvidos.push(r);
    if (this.resolvidos.length > 100) this.resolvidos.shift();
    return r;
  }
}
