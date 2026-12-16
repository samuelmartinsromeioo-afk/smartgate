import { describe, expect, it } from 'vitest';

import { mapearUnidades, rotuloDaUnidade } from './unidades';

const unidades = [
  { id: 'u1', bloco: 'C', numero: '101' },
  { id: 'u2', bloco: '', numero: '14' },
];

describe('traduzir unidadeId em nome', () => {
  const mapa = mapearUnidades(unidades);

  it('acha o bloco e o apartamento pelo identificador', () => {
    expect(rotuloDaUnidade(mapa, 'u1')).toBe('Bloco C, apartamento 101');
    expect(rotuloDaUnidade(mapa, 'u2')).toBe('Casa 14');
  });

  /**
   * A tela mostrava "unidade não informada" em TODO carro, porque esperava um
   * objeto `unidade` aninhado que a API nunca mandou. Não quebrava — só
   * escondia o dado que decide a aprovação.
   */
  it('não some com a informação quando a unidade não está no mapa', () => {
    expect(rotuloDaUnidade(mapa, 'nao-existe')).toBe('unidade não informada');
  });

  it('aguenta identificador ausente, como passagem sem unidade', () => {
    expect(rotuloDaUnidade(mapa, null)).toBe('unidade não informada');
    expect(rotuloDaUnidade(mapa, undefined)).toBe('unidade não informada');
  });

  it('mapa vazio não quebra: a busca de unidades pode ter falhado', () => {
    expect(rotuloDaUnidade(mapearUnidades([]), 'u1')).toBe('unidade não informada');
  });
});
