import { describe, expect, it } from 'vitest';

import { lerConfig } from './config.js';

/** O mínimo que a API exige para subir; cada teste muda só o que lhe interessa. */
const base = {
  DATABASE_URL: 'postgresql://sg:sg@127.0.0.1:5432/sg',
  JWT_SEGREDO: Buffer.alloc(32, 7).toString('base64'),
  CHAVE_DE_CIFRA: Buffer.alloc(32, 9).toString('base64'),
  NUVEM_CHAVE_PRIVADA: 'x'.repeat(64),
  NUVEM_CHAVE_PUBLICA: 'y'.repeat(64),
} satisfies NodeJS.ProcessEnv;

describe('MFA_DISPENSADO_PARA', () => {
  it('é uma lista vazia quando não vem no ambiente', () => {
    expect(lerConfig({ ...base }).MFA_DISPENSADO_PARA).toEqual([]);
  });

  it('separa por vírgula, tira espaço e baixa a caixa', () => {
    const c = lerConfig({ ...base, MFA_DISPENSADO_PARA: ' Sindico@Teste.Local , outra@teste.local ,, ' });
    expect(c.MFA_DISPENSADO_PARA).toEqual(['sindico@teste.local', 'outra@teste.local']);
  });

  it('derruba a API em produção se tiver alguém na lista', () => {
    expect(() => lerConfig({ ...base, NODE_ENV: 'production', MFA_DISPENSADO_PARA: 'sindico@teste.local' })).toThrow(
      /MFA_DISPENSADO_PARA/,
    );
  });

  it('deixa produção subir com a lista vazia ou só com vírgulas', () => {
    expect(lerConfig({ ...base, NODE_ENV: 'production', MFA_DISPENSADO_PARA: ' , ' }).MFA_DISPENSADO_PARA).toEqual([]);
  });
});
