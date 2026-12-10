import { describe, expect, it } from 'vitest';

import { quadro } from './fabrica.js';
import { MontadorDePassagens } from './passagem.js';
import { RECONHECIMENTO_PADRAO, type ConfiguracaoDoReconhecimento } from './tipos.js';

const T0 = new Date('2026-12-10T12:00:00.000Z');
const mais = (ms: number) => new Date(T0.getTime() + ms);
const cfg = (o: Partial<ConfiguracaoDoReconhecimento> = {}): ConfiguracaoDoReconhecimento => ({ ...RECONHECIMENTO_PADRAO, ...o });
const codigos = (o: readonly { codigo: string }[]) => o.map((x) => x.codigo);

describe('MontadorDePassagens', () => {
  it('vários quadros do mesmo carro dão UMA passagem', () => {
    const m = new MontadorDePassagens(cfg());
    for (const ms of [0, 200, 400, 600]) m.receber(quadro({ em: mais(ms) }), mais(ms));
    expect(m.presencasAbertas).toBe(1);
    const [p, ...resto] = m.fechar(mais(2_500));
    expect(resto).toEqual([]);
    expect(p?.quadros).toBe(4);
    expect(p?.consenso.placa).toBe('ABC1D23');
    expect(p?.porque).toBe('SILENCIO');
    expect(m.presencasAbertas).toBe(0);
  });

  it('não fecha enquanto os quadros continuam chegando', () => {
    const m = new MontadorDePassagens(cfg());
    m.receber(quadro({ em: T0 }), T0);
    expect(m.fechar(mais(1_000))).toEqual([]);
    m.receber(quadro({ em: mais(1_000) }), mais(1_000));
    expect(m.fechar(mais(2_000))).toEqual([]);
    expect(m.fechar(mais(2_600))).toHaveLength(1);
  });

  it('veículo parado na frente da câmera não prende a decisão (duração máxima)', () => {
    const m = new MontadorDePassagens(cfg({ duracaoMaximaDaPassagemMs: 3_000 }));
    let fechada;
    let repetidas = 0;
    for (let ms = 0; ms <= 5_000; ms += 500) {
      const r = m.receber(quadro({ em: mais(ms) }), mais(ms));
      if (r.passagens[0]) fechada = r.passagens[0];
      if (r.descarte?.codigo === 'LEITURA_REPETIDA') repetidas += 1;
    }
    // A decisão sai no teto da duração, com os quadros até ali...
    expect(fechada?.porque).toBe('DURACAO');
    expect(fechada?.quadros).toBe(6);
    // ...e o carro que continua parado não gera decisão nova a cada quadro.
    expect(repetidas).toBe(5);
    expect(m.presencasAbertas).toBe(0);
  });

  it('o mesmo evento reenviado pela câmera conta uma vez só', () => {
    const m = new MontadorDePassagens(cfg());
    const q = quadro({ em: T0 });
    expect(m.receber(q, T0).aceito).toBe(true);
    const r = m.receber(q, mais(100));
    expect(r.aceito).toBe(false);
    expect(r.descarte?.codigo).toBe('EVENTO_DUPLICADO');
    expect(m.fechar(mais(2_000))[0]?.quadros).toBe(1);
  });

  it('outra placa no mesmo portão fecha a passagem anterior na hora', () => {
    const m = new MontadorDePassagens(cfg());
    m.receber(quadro({ em: T0, placaBruta: 'ABC1D23' }), T0);
    const r = m.receber(quadro({ em: mais(300), placaBruta: 'XYZ9K88' }), mais(300));
    expect(r.passagens).toHaveLength(1);
    expect(r.passagens[0]?.consenso.placa).toBe('ABC1D23');
    expect(r.passagens[0]?.porque).toBe('OUTRA_PLACA');
    expect(m.fechar(mais(2_500))[0]?.consenso.placa).toBe('XYZ9K88');
  });

  it('a mesma placa lida de novo no mesmo portão é leitura repetida, não passagem nova', () => {
    const m = new MontadorDePassagens(cfg());
    m.receber(quadro({ em: T0 }), T0);
    m.fechar(mais(2_000));
    const r = m.receber(quadro({ em: mais(3_000) }), mais(3_000));
    expect(r.aceito).toBe(false);
    expect(r.descarte?.codigo).toBe('LEITURA_REPETIDA');
    expect(m.presencasAbertas).toBe(0);
  });

  it('passado o prazo, a mesma placa vira passagem nova (o carro saiu e voltou)', () => {
    const m = new MontadorDePassagens(cfg({ leituraRepetidaMs: 1_000 }));
    m.receber(quadro({ em: T0 }), T0);
    m.fechar(mais(2_000));
    expect(m.receber(quadro({ em: mais(5_000) }), mais(5_000)).aceito).toBe(true);
  });

  it('entrada e saída são portões diferentes: uma passagem em cada', () => {
    const m = new MontadorDePassagens(cfg());
    m.receber(quadro({ em: T0, camera: 'cam-entrada', sentido: 'ENTRADA' }), T0);
    m.receber(quadro({ em: T0, camera: 'cam-saida', sentido: 'SAIDA' }), T0);
    expect(m.presencasAbertas).toBe(2);
    expect(m.fechar(mais(2_500))).toHaveLength(2);
  });

  it('veículo sem placa legível também vira passagem: o porteiro precisa ver', () => {
    const m = new MontadorDePassagens(cfg());
    m.receber(quadro({ em: T0, placaBruta: null }), T0);
    m.receber(quadro({ em: mais(200), placaBruta: 'AB' }), mais(200));
    const [p] = m.fechar(mais(2_500));
    expect(p?.consenso.placa).toBeNull();
    expect(p?.quadros).toBe(2);
    expect(codigos(p?.observacoes ?? [])).toContain('SEM_PLACA');
  });

  it('à noite com infravermelho, a cor é registrada mas não é confiável', () => {
    const m = new MontadorDePassagens(cfg());
    m.receber(quadro({ em: T0, corBruta: 'prata', infravermelho: true, metricas: { luminancia: 0.05 } }), T0);
    const [p] = m.fechar(mais(2_500));
    expect(p?.cor).toBe('PRATA');
    expect(p?.corConfiavel).toBe(false);
  });

  it('de dia, a cor da maioria dos quadros vale e é confiável', () => {
    const m = new MontadorDePassagens(cfg());
    m.receber(quadro({ em: T0, corBruta: 'prata' }), T0);
    m.receber(quadro({ em: mais(100), corBruta: 'prata metálico' }), mais(100));
    m.receber(quadro({ em: mais(200), corBruta: 'cinza' }), mais(200));
    const [p] = m.fechar(mais(2_500));
    expect(p?.cor).toBe('PRATA');
    expect(p?.corConfiavel).toBe(true);
  });

  it('viatura vista em qualquer quadro marca a passagem', () => {
    const m = new MontadorDePassagens(cfg());
    m.receber(quadro({ em: T0, viaturaDetectada: false }), T0);
    m.receber(quadro({ em: mais(100), viaturaDetectada: true }), mais(100));
    expect(m.fechar(mais(2_500))[0]?.viaturaDetectada).toBe(true);
  });

  it('a imagem guardada é a do melhor quadro da placa vencedora', () => {
    const m = new MontadorDePassagens(cfg());
    m.receber(quadro({ em: T0, confianca: 0.6, imagem: 'fraca.jpg' }), T0);
    m.receber(quadro({ em: mais(100), confianca: 0.95, imagem: 'boa.jpg' }), mais(100));
    expect(m.fechar(mais(2_500))[0]?.imagem).toBe('boa.jpg');
  });

  it('enxurrada de quadros não cresce sem limite', () => {
    const m = new MontadorDePassagens(cfg({ quadrosMaximosPorPassagem: 5, duracaoMaximaDaPassagemMs: 60_000 }));
    let descartados = 0;
    for (let i = 0; i < 20; i += 1) {
      const r = m.receber(quadro({ em: mais(i * 100) }), mais(i * 100));
      if (r.descarte?.codigo === 'QUADROS_DEMAIS') descartados += 1;
    }
    expect(descartados).toBe(15);
    expect(m.fechar(mais(60_000))[0]?.quadros).toBe(5);
  });

  it('encerrar fecha o que estava aberto: nenhum veículo fica sem registro', () => {
    const m = new MontadorDePassagens(cfg());
    m.receber(quadro({ em: T0 }), T0);
    const [p] = m.encerrar();
    expect(p?.porque).toBe('ENCERRAMENTO');
    expect(m.presencasAbertas).toBe(0);
  });
});
