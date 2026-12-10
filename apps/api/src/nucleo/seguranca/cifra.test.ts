import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { Cifra } from './cifra.js';

const cifra = new Cifra(randomBytes(32));

describe('Cifra', () => {
  it('cifra e decifra', () => {
    const c = cifra.cifrar('123.456.789-09');
    expect(c.startsWith('v1:')).toBe(true);
    expect(c).not.toContain('123');
    expect(cifra.decifrar(c)).toBe('123.456.789-09');
  });

  it('o mesmo valor cifrado duas vezes dá textos diferentes', () => {
    expect(cifra.cifrar('JBSWY3DPEHPK3PXP')).not.toBe(cifra.cifrar('JBSWY3DPEHPK3PXP'));
  });

  it('valor adulterado não decifra', () => {
    const c = cifra.cifrar('segredo');
    const partes = c.split(':');
    partes[3] = Buffer.from('outra coisa').toString('base64url');
    expect(() => cifra.decifrar(partes.join(':'))).toThrow();
  });

  it('outra chave não decifra', () => {
    expect(() => new Cifra(randomBytes(32)).decifrar(cifra.cifrar('segredo'))).toThrow();
  });

  it('texto de antes da cifra passa como está (migração gradual)', () => {
    expect(cifra.decifrar('JBSWY3DPEHPK3PXP')).toBe('JBSWY3DPEHPK3PXP');
    expect(cifra.cifrarOpcional(null)).toBeNull();
    const c = cifra.cifrar('x');
    expect(cifra.cifrarOpcional(c)).toBe(c);
  });

  it('índice cego é determinístico e depende da chave', () => {
    expect(cifra.indiceCego('12345678909')).toBe(cifra.indiceCego('12345678909'));
    expect(cifra.indiceCego('12345678909')).not.toBe(cifra.indiceCego('12345678900'));
    expect(new Cifra(randomBytes(32)).indiceCego('12345678909')).not.toBe(cifra.indiceCego('12345678909'));
  });

  it('recusa chave de tamanho errado', () => {
    expect(() => new Cifra(randomBytes(16))).toThrow(RangeError);
    expect(Cifra.daChave(randomBytes(32).toString('base64'))).toBeInstanceOf(Cifra);
  });
});
