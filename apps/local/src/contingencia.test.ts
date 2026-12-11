import { describe, expect, it } from 'vitest';

import { ErroDeOperacao, HORAS_MAXIMAS, conferirHoras, conferirMotivo, conferirPlaca } from './contingencia.js';

describe('motivo de uma ordem local', () => {
  it('recusa motivo com placa: ele é gravado em claro no histórico', () => {
    expect(() => conferirMotivo('bloquear o ABC1D23 por ordem do síndico')).toThrow(ErroDeOperacao);
    expect(() => conferirMotivo('carro abc1d23 fazendo barulho')).toThrow(/não pode conter placa/);
    expect(() => conferirMotivo('placa ABC-1234 de visitante')).toThrow(ErroDeOperacao);
  });

  it('aceita motivo normal e apara espaço', () => {
    expect(conferirMotivo('  mudança no bloco B  ')).toBe('mudança no bloco B');
  });

  it('recusa motivo vazio ou longo demais', () => {
    expect(() => conferirMotivo(' x ')).toThrow(/pelo menos 3/);
    expect(() => conferirMotivo('a'.repeat(301))).toThrow(/muito longo/);
  });
});

describe('placa e prazo de uma ordem local', () => {
  it('normaliza a placa e recusa o que não é placa', () => {
    expect(conferirPlaca('abc1d23')).toBe('ABC1D23');
    expect(conferirPlaca('ABC-1234')).toBe('ABC1C34');
    expect(() => conferirPlaca('nada')).toThrow(/formato brasileiro/);
  });

  it('o prazo tem teto: permissão sem validade é permissão esquecida', () => {
    expect(conferirHoras(12)).toBe(12);
    expect(() => conferirHoras(0)).toThrow(/maior que zero/);
    expect(() => conferirHoras(HORAS_MAXIMAS + 1)).toThrow(/prazo máximo/);
  });
});
