import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { Cifra } from '../../nucleo/seguranca/cifra.js';
import { ehCodigoDeRecuperacao, gerarCodigosDeRecuperacao, hashDoCodigoDeRecuperacao } from './codigos-de-recuperacao.js';

describe('códigos de recuperação', () => {
  it('gera dez códigos distintos no formato ABCD-2345, sem caracteres ambíguos', () => {
    const codigos = gerarCodigosDeRecuperacao();
    expect(new Set(codigos).size).toBe(10);
    for (const c of codigos) {
      expect(c).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
      expect(c).not.toMatch(/[01OIL]/);
    }
  });

  it('distingue código de recuperação dos 6 dígitos do aplicativo', () => {
    expect(ehCodigoDeRecuperacao('ABCD-2345')).toBe(true);
    expect(ehCodigoDeRecuperacao('abcd 2345')).toBe(true);
    expect(ehCodigoDeRecuperacao('123456')).toBe(false);
    expect(ehCodigoDeRecuperacao('12345678')).toBe(false);
  });

  it('o hash ignora maiúsculas, espaço e hífen, e depende da chave', () => {
    const cifra = new Cifra(randomBytes(32));
    expect(hashDoCodigoDeRecuperacao(cifra, 'abcd 2345')).toBe(hashDoCodigoDeRecuperacao(cifra, 'ABCD-2345'));
    expect(hashDoCodigoDeRecuperacao(new Cifra(randomBytes(32)), 'ABCD-2345')).not.toBe(hashDoCodigoDeRecuperacao(cifra, 'ABCD-2345'));
  });
});
