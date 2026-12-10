import { describe, expect, it } from 'vitest';

import { corEhConfiavel, normalizarCategoria, normalizarCor } from './cor.js';
import { quadro } from './fabrica.js';
import { RECONHECIMENTO_PADRAO as CFG } from './tipos.js';

describe('normalizarCor', () => {
  it('traduz o que cada fabricante escreve', () => {
    expect(normalizarCor('Prata')).toBe('PRATA');
    expect(normalizarCor('silver')).toBe('PRATA');
    expect(normalizarCor('PRATA METÁLICO')).toBe('PRATA');
    expect(normalizarCor('cinza grafite')).toBe('CINZA');
    expect(normalizarCor('white')).toBe('BRANCO');
  });

  it('o que não dá para dizer fica nulo, não vira palpite', () => {
    expect(normalizarCor(null)).toBeNull();
    expect(normalizarCor('  ')).toBeNull();
    expect(normalizarCor('indefinido')).toBeNull();
  });
});

describe('normalizarCategoria', () => {
  it('reduz à categoria estável da v1', () => {
    expect(normalizarCategoria('motorcycle')).toBe('MOTO');
    expect(normalizarCategoria('Caminhonete')).toBe('UTILITARIO');
    expect(normalizarCategoria('SUV')).toBe('CARRO');
    expect(normalizarCategoria('xpto')).toBeNull();
  });
});

describe('corEhConfiavel', () => {
  it('de dia com boa luz, a cor serve de indício', () => {
    expect(corEhConfiavel(quadro({ infravermelho: false, metricas: { luminancia: 0.7 } }), CFG)).toBe(true);
  });

  it('com infravermelho, a cor nunca decide', () => {
    expect(corEhConfiavel(quadro({ infravermelho: true, metricas: { luminancia: 0.9 } }), CFG)).toBe(false);
  });

  it('cena escura também desqualifica a cor', () => {
    expect(corEhConfiavel(quadro({ metricas: { luminancia: 0.05 } }), CFG)).toBe(false);
  });
});
