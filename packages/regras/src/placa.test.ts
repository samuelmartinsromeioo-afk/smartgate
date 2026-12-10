import { describe, expect, it } from 'vitest';

import { mesmaPlaca, normalizarPlaca, paraMercosul } from './placa.js';

describe('normalizarPlaca', () => {
  it('aceita Mercosul e antiga, limpando espaço, hífen e minúsculas', () => {
    expect(normalizarPlaca(' abc-1d23 ')).toEqual({ valida: true, placa: 'ABC1D23', formato: 'MERCOSUL', canonica: 'ABC1D23' });
    expect(normalizarPlaca('ABC 1234')).toEqual({ valida: true, placa: 'ABC1234', formato: 'ANTIGA', canonica: 'ABC1C34' });
  });

  it('NUNCA corrige caractere ambíguo: O no lugar de 0 é inválido', () => {
    expect(normalizarPlaca('ABC1D2O')).toMatchObject({ valida: false });
    // Na 5ª posição a letra é legítima (Mercosul): ABC1O23 é OUTRA placa, válida.
    expect(normalizarPlaca('ABC1O23')).toMatchObject({ valida: true, placa: 'ABC1O23' });
    expect(normalizarPlaca('A8C1D23')).toMatchObject({ valida: false, motivo: 'FORMATO' });
    expect(normalizarPlaca('ABCID23')).toMatchObject({ valida: false, motivo: 'FORMATO' });
  });

  it('recusa vazia, tamanho errado e caracteres estranhos', () => {
    expect(normalizarPlaca('')).toMatchObject({ valida: false, motivo: 'VAZIA' });
    expect(normalizarPlaca('ABC12')).toMatchObject({ valida: false, motivo: 'TAMANHO' });
    expect(normalizarPlaca('ABC1Ç23')).toMatchObject({ valida: false, motivo: 'CARACTERE' });
  });
});

describe('conversão oficial antiga → Mercosul', () => {
  it('troca o segundo dígito pela letra correspondente (0=A ... 9=J)', () => {
    expect(paraMercosul('ABC1034')).toBe('ABC1A34');
    expect(paraMercosul('ABC1934')).toBe('ABC1J34');
  });

  it('reconhece a mesma placa nos dois formatos, e só ela', () => {
    expect(mesmaPlaca('ABC1234', 'ABC1C34')).toBe(true);
    expect(mesmaPlaca('ABC1234', 'ABC1D34')).toBe(false);
    expect(mesmaPlaca('ABC1034', 'ABC1O34')).toBe(false);
  });
});
