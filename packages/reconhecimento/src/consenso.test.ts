import { describe, expect, it } from 'vitest';

import { consensoDeQuadros, diferemSoPorAmbiguidade } from './consenso.js';
import { quadro } from './fabrica.js';
import { avaliarQuadro } from './qualidade.js';
import { RECONHECIMENTO_PADRAO as CFG } from './tipos.js';

const avaliar = (...quadros: Parameters<typeof quadro>[0][]) => quadros.map((q) => avaliarQuadro(quadro(q), CFG));
const codigos = (o: readonly { codigo: string }[]) => o.map((x) => x.codigo);

describe('consensoDeQuadros', () => {
  it('nenhum quadro legível: sem placa e sem confiança', () => {
    const c = consensoDeQuadros(avaliar({ placaBruta: null }, { placaBruta: 'AB' }));
    expect(c.placa).toBeNull();
    expect(c.confianca).toBe(0);
    expect(c.candidatos).toEqual([]);
  });

  it('quadros concordando: a confiança é a média dos dois melhores, nunca mais que o melhor', () => {
    const c = consensoDeQuadros(avaliar({ confianca: 0.9 }, { confianca: 0.8 }, { confianca: 0.5 }));
    expect(c.placa).toBe('ABC1D23');
    expect(c.confianca).toBeCloseTo(0.85);
    expect(c.confianca).toBeLessThanOrEqual(0.9);
    expect(c.quadrosLegiveis).toBe(3);
  });

  it('um quadro só: vale a confiança dele', () => {
    expect(consensoDeQuadros(avaliar({ confianca: 0.72 })).confianca).toBeCloseTo(0.72);
  });

  it('vence a placa que apareceu em mais quadros, e a divergência fica registrada', () => {
    const c = consensoDeQuadros(
      avaliar({ placaBruta: 'ABC1D23' }, { placaBruta: 'ABC1D23' }, { placaBruta: 'XYZ9K88', confianca: 0.99 }),
    );
    expect(c.placa).toBe('ABC1D23');
    expect(codigos(c.observacoes)).toContain('QUADROS_DIVERGENTES');
  });

  it('empate em quadros: vence a maior soma de confiança', () => {
    const c = consensoDeQuadros(avaliar({ placaBruta: 'ABC1D23', confianca: 0.6 }, { placaBruta: 'XYZ9K88', confianca: 0.95 }));
    expect(c.placa).toBe('XYZ9K88');
  });

  it('placa antiga e a mesma placa em Mercosul contam como uma só', () => {
    const c = consensoDeQuadros(avaliar({ placaBruta: 'ABC1234' }, { placaBruta: 'ABC1C34' }));
    expect(c.candidatos).toHaveLength(1);
    expect(c.placa).toBe('ABC1C34');
    expect(codigos(c.observacoes)).not.toContain('QUADROS_DIVERGENTES');
  });

  it('leituras que diferem só por caractere ambíguo são MAIS suspeitas', () => {
    const c = consensoDeQuadros(avaliar({ placaBruta: 'ABC1D23' }, { placaBruta: 'ABC1D28' }, { placaBruta: 'ABC1D23' }));
    expect(codigos(c.observacoes)).toContain('AMBIGUIDADE_ENTRE_QUADROS');
    // E o caractere nunca é "consertado" para o que a maioria viu.
    expect(c.placa).toBe('ABC1D23');
  });

  it('o resultado não depende da ordem dos quadros', () => {
    const a = consensoDeQuadros(avaliar({ placaBruta: 'ABC1D23', confianca: 0.8 }, { placaBruta: 'XYZ9K88', confianca: 0.8 }));
    const b = consensoDeQuadros(avaliar({ placaBruta: 'XYZ9K88', confianca: 0.8 }, { placaBruta: 'ABC1D23', confianca: 0.8 }));
    expect(a.placa).toBe(b.placa);
  });

  it('a qualidade dos quadros vencedores vai junto, uma vez cada', () => {
    const c = consensoDeQuadros(avaliar({ metricas: { nitidez: 0.1 } }, { metricas: { nitidez: 0.1 } }));
    expect(codigos(c.observacoes)).toEqual(['IMAGEM_SEM_NITIDEZ']);
  });
});

describe('diferemSoPorAmbiguidade', () => {
  it('reconhece os pares que o OCR troca', () => {
    expect(diferemSoPorAmbiguidade('ABC1D23', 'ABC1D28')).toBe(true);
    expect(diferemSoPorAmbiguidade('ABC1D23', 'ABC1023')).toBe(true);
    expect(diferemSoPorAmbiguidade('ABC1D23', 'XYZ9K88')).toBe(false);
    expect(diferemSoPorAmbiguidade('ABC1D23', 'ABC1D23')).toBe(false);
    expect(diferemSoPorAmbiguidade('ABC1D23', 'ABC1D2')).toBe(false);
  });
});
