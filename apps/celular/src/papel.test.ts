import { describe, expect, it } from 'vitest';

import { condominioDeGestao, ehGestao } from './papel';
import type { MeuCondominio } from './tipos/smartgate';

const condominio = (papeis: MeuCondominio['papeis']): MeuCondominio => ({
  id: 'c1',
  nome: 'Residencial Exemplo',
  papeis,
  unidades: [],
});

describe('quem manda neste app', () => {
  it('síndico e administração do condomínio mandam', () => {
    expect(ehGestao(condominio(['SINDICO']))).toBe(true);
    expect(ehGestao(condominio(['ADMIN_CONDOMINIO']))).toBe(true);
  });

  it('porteiro e morador não mandam (Etapa 1 é do síndico)', () => {
    expect(ehGestao(condominio(['PORTEIRO']))).toBe(false);
    expect(ehGestao(condominio(['MORADOR']))).toBe(false);
  });

  it('uma pessoa que é síndica E moradora manda', () => {
    expect(ehGestao(condominio(['MORADOR', 'SINDICO']))).toBe(true);
  });

  it('não quebra quando não há condomínio', () => {
    expect(ehGestao(null)).toBe(false);
    expect(ehGestao(undefined)).toBe(false);
  });
});

describe('qual condomínio abrir', () => {
  it('abre naquele em que a pessoa é síndica, e não no primeiro da lista', () => {
    const lista = [{ ...condominio(['MORADOR']), id: 'mora' }, { ...condominio(['SINDICO']), id: 'manda' }];
    expect(condominioDeGestao(lista)?.id).toBe('manda');
  });

  it('devolve nulo quando a pessoa não manda em nenhum', () => {
    expect(condominioDeGestao([condominio(['MORADOR'])])).toBeNull();
    expect(condominioDeGestao([])).toBeNull();
  });
});
