import { describe, expect, it } from 'vitest';

import { horaLocal } from './hora.js';

describe('horaLocal', () => {
  it('converte para o fuso do condomínio', () => {
    // 2026-12-10 é quinta; 02:30 UTC = 23:30 de quarta em São Paulo.
    expect(horaLocal(new Date('2026-12-10T02:30:00Z'), 'America/Sao_Paulo')).toEqual({ diaDaSemana: 3, minutos: 23 * 60 + 30 });
    expect(horaLocal(new Date('2026-12-10T15:00:00Z'), 'America/Sao_Paulo')).toEqual({ diaDaSemana: 4, minutos: 12 * 60 });
  });

  it('meia-noite é 0, não 24', () => {
    expect(horaLocal(new Date('2026-12-10T03:00:00Z'), 'America/Sao_Paulo').minutos).toBe(0);
  });

  it('recusa fuso inexistente', () => {
    expect(() => horaLocal(new Date(), 'Lugar/Nenhum')).toThrow();
  });
});
