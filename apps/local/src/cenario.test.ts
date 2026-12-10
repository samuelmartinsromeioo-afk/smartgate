/**
 * Os cenários de `apps/local/cenarios` rodam aqui dentro, no pipeline puro do
 * reconhecimento: cada arquivo que descreve um caso de campo é também um teste.
 * Assim o arquivo que a gente usa na mão para conferir uma instalação é o
 * mesmo que o CI verifica.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

import { MontadorDePassagens, type Passagem, RECONHECIMENTO_PADRAO, Vigia } from '@sg/reconhecimento';
import { describe, expect, it } from 'vitest';

import { type Cenario, lerCenario, quadrosDoCenario } from './cenario.js';

// O vitest roda na raiz do repositório (vitest.config.ts).
const PASTA = resolve('apps/local/cenarios');
if (!existsSync(PASTA)) throw new Error(`pasta de cenários não encontrada em ${PASTA}; rode o vitest na raiz do repositório`);
const T0 = new Date('2026-12-10T12:00:00.000Z');

const cenario = (arquivo: string) => lerCenario(readFileSync(resolve(PASTA, arquivo), 'utf8'));

interface Rodada {
  readonly passagens: readonly Passagem[];
  readonly alertas: readonly string[][];
  readonly descartes: readonly string[];
}

/** Roda o cenário com relógio simulado, como o servidor local faria. */
function rodar(c: Cenario, cfg = RECONHECIMENTO_PADRAO): Rodada {
  const montador = new MontadorDePassagens(cfg);
  const vigia = new Vigia(cfg);
  const quadros = quadrosDoCenario(c, T0);
  const passagens: Passagem[] = [];
  const descartes: string[] = [];
  for (const q of quadros) {
    const r = montador.receber(q, q.em);
    if (r.descarte) descartes.push(r.descarte.codigo);
    passagens.push(...r.passagens);
  }
  const ultimo = quadros[quadros.length - 1]?.em ?? T0;
  passagens.push(...montador.fechar(new Date(ultimo.getTime() + cfg.silencioDaPassagemMs + 1)));
  const alertas = passagens.map((p) => [...p.observacoes, ...vigia.avaliar(p, p.fimEm)].map((o) => o.codigo));
  return { passagens, alertas, descartes };
}

describe('cenários de campo', () => {
  it('todos os arquivos de cenário são válidos', () => {
    const arquivos = readdirSync(PASTA).filter((a) => a.endsWith('.json'));
    expect(arquivos.length).toBeGreaterThan(0);
    for (const a of arquivos) expect(() => cenario(a), a).not.toThrow();
  });

  it('dia claro: uma passagem, placa lida, confiança alta e cor confiável', () => {
    const { passagens, alertas } = rodar(cenario('dia-claro.json'));
    expect(passagens).toHaveLength(1);
    expect(passagens[0]?.consenso.placa).toBe('ABC1D23');
    expect(passagens[0]?.consenso.confianca).toBeGreaterThanOrEqual(RECONHECIMENTO_PADRAO.larguraMinimaDaPlacaPx > 0 ? 0.9 : 0);
    expect(passagens[0]?.cor).toBe('PRATA');
    expect(passagens[0]?.corConfiavel).toBe(true);
    expect(alertas[0]).toEqual([]);
  });

  it('noite com chuva: cor não decide e a confiança cai da faixa alta', () => {
    const { passagens, alertas } = rodar(cenario('noite-chuva.json'));
    expect(passagens[0]?.cor).toBe('CINZA');
    expect(passagens[0]?.corConfiavel).toBe(false);
    expect(passagens[0]?.consenso.confianca).toBeLessThan(0.9);
    expect(alertas[0]).toContain('IMAGEM_SEM_NITIDEZ');
  });

  it('placa encoberta: nada é adivinhado e o motivo aparece', () => {
    const { passagens, alertas } = rodar(cenario('placa-encoberta.json'));
    expect(passagens).toHaveLength(1);
    expect(passagens[0]?.consenso.placa).toBeNull();
    expect(alertas[0]).toEqual(expect.arrayContaining(['PLACA_INCOMPLETA', 'SEM_PLACA']));
  });

  it('carona: duas passagens, e a segunda vem com o alerta', () => {
    const { passagens, alertas } = rodar(cenario('carona.json'));
    expect(passagens.map((p) => p.consenso.placa)).toEqual(['ABC1D23', 'XYZ9K88']);
    expect(alertas[0]).toEqual([]);
    expect(alertas[1]).toContain('POSSIVEL_CARONA');
  });

  it('ambiguidade: a diferença entre quadros é indício, não erro a corrigir', () => {
    const { passagens, alertas } = rodar(cenario('ambiguidade.json'));
    expect(passagens[0]?.consenso.placa).toBe('ABC1D23');
    expect(alertas[0]).toContain('AMBIGUIDADE_ENTRE_QUADROS');
  });

  it('carro parado: uma decisão só, o resto é leitura repetida', () => {
    const { passagens, descartes } = rodar(cenario('leitura-repetida.json'));
    expect(passagens).toHaveLength(1);
    expect(descartes.filter((d) => d === 'LEITURA_REPETIDA').length).toBeGreaterThan(0);
  });

  it('dois portões: a mesma placa em câmeras diferentes vira alerta', () => {
    const { passagens, alertas } = rodar(cenario('dois-portoes.json'));
    expect(passagens).toHaveLength(2);
    expect(alertas[1]).toContain('PLACA_EM_DOIS_PORTOES');
  });

  it('viatura: a passagem chega marcada, e quem decide é a regra de acesso', () => {
    const { passagens } = rodar(cenario('viatura.json'));
    expect(passagens[0]?.viaturaDetectada).toBe(true);
  });
});

describe('lerCenario', () => {
  it('cenário sem quadros ou com campo errado é recusado', () => {
    expect(() => lerCenario('{"nome":"x","quadros":[]}')).toThrow(/cenário inválido/);
    expect(() => lerCenario('{"nome":"x","quadros":[{"confianca":9}]}')).toThrow(/cenário inválido/);
  });

  it('o que o cenário não diz vale o caso fácil', () => {
    const q = quadrosDoCenario(lerCenario('{"nome":"mínimo","quadros":[{}]}'), T0)[0];
    expect(q?.placaBruta).toBe('ABC1D23');
    expect(q?.metricas.nitidez).toBeGreaterThan(0.5);
    expect(q?.em).toEqual(T0);
  });
});
