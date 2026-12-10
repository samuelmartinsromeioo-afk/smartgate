import { describe, expect, it } from 'vitest';

import { leituraDosArgumentos } from './simulador.js';

describe('simulador de câmera', () => {
  it('monta a leitura com segunda opinião igual por padrão', () => {
    expect(leituraDosArgumentos(['--placa', 'ABC1D23', '--cor', 'prata'])).toMatchObject({
      sentido: 'ENTRADA',
      camera: { placa: 'ABC1D23', confianca: 0.95 },
      servidor: { placa: 'ABC1D23', confianca: 0.95 },
      cor: 'prata',
      corConfiavel: true,
      portaoApto: true,
    });
  });

  it('permite simular divergência, noite, viatura e portão inapto', () => {
    const l = leituraDosArgumentos(['--placa', 'ABC1D23', '--placa2', 'ABC1D28', '--cor-noturna', '--viatura', '--portao-inapto', '--sentido', 'saida']);
    expect(l).toMatchObject({ servidor: { placa: 'ABC1D28' }, corConfiavel: false, viaturaDetectada: true, portaoApto: false, sentido: 'SAIDA' });
  });

  it('recusa valores fora do esperado', () => {
    expect(() => leituraDosArgumentos(['--placa', 'X', '--confianca', '2'])).toThrow();
    expect(() => leituraDosArgumentos(['--categoria', 'NAVE'])).toThrow();
  });
});
