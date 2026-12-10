/**
 * Correção verificada contra os vetores de teste oficiais do RFC 6238,
 * Apêndice B. É a razão de implementar TOTP aqui em vez de confiar numa
 * dependência: pode-se demonstrar que está certo.
 */

import { describe, expect, it } from 'vitest';

import {
  base32Decode,
  base32Encode,
  buildOtpAuthUrl,
  generateTotpSecret,
  hotpCode,
  totpCode,
  verifyTotp,
} from './totp.js';

// Segredos dos vetores do RFC, em Base32 (o RFC os apresenta em ASCII).
const RFC_SECRET_SHA1 = base32Encode(Buffer.from('12345678901234567890', 'ascii'));
const RFC_SECRET_SHA256 = base32Encode(
  Buffer.from('12345678901234567890123456789012', 'ascii'),
);

describe('Base32 (RFC 4648)', () => {
  it.each([
    ['', ''],
    ['f', 'MY'],
    ['fo', 'MZXQ'],
    ['foo', 'MZXW6'],
    ['foob', 'MZXW6YQ'],
    ['fooba', 'MZXW6YTB'],
    ['foobar', 'MZXW6YTBOI'],
  ])('codifica "%s" como "%s"', (input, expected) => {
    expect(base32Encode(Buffer.from(input, 'ascii'))).toBe(expected);
  });

  it('faz a volta completa para entradas aleatórias de tamanhos variados', () => {
    for (let length = 1; length <= 64; length += 1) {
      const original = Buffer.from(
        Array.from({ length }, (_, i) => (i * 37 + 11) % 256),
      );
      expect(base32Decode(base32Encode(original))).toEqual(original);
    }
  });

  it('tolera minúsculas, espaços e preenchimento, porque gente digita à mão', () => {
    expect(base32Decode('mzxw 6ytb oi==')).toEqual(Buffer.from('foobar', 'ascii'));
  });

  it('recusa caractere fora do alfabeto', () => {
    // 0, 1, 8 e 9 não existem no Base32 justamente para não confundir com
    // O, I e B.
    expect(() => base32Decode('MZXW0')).toThrow(/inválido/);
  });
});

describe('vetores oficiais do RFC 6238 — SHA-1, 8 dígitos', () => {
  it.each([
    [59, '94287082'],
    [1_111_111_109, '07081804'],
    [1_111_111_111, '14050471'],
    [1_234_567_890, '89005924'],
    [2_000_000_000, '69279037'],
    [20_000_000_000, '65353130'],
  ])('T = %s segundos produz %s', (unixSeconds, expected) => {
    expect(totpCode(RFC_SECRET_SHA1, unixSeconds, { digits: 8 })).toBe(expected);
  });
});

describe('vetores oficiais do RFC 6238 — SHA-256, 8 dígitos', () => {
  it.each([
    [59, '46119246'],
    [1_111_111_109, '68084774'],
    [1_111_111_111, '67062674'],
    [1_234_567_890, '91819424'],
    [2_000_000_000, '90698825'],
    [20_000_000_000, '77737706'],
  ])('T = %s segundos produz %s', (unixSeconds, expected) => {
    expect(totpCode(RFC_SECRET_SHA256, unixSeconds, { digits: 8, algorithm: 'sha256' })).toBe(
      expected,
    );
  });
});

describe('vetores oficiais do RFC 4226 — HOTP, 6 dígitos', () => {
  it.each([
    [0, '755224'],
    [1, '287082'],
    [2, '359152'],
    [3, '969429'],
    [4, '338314'],
    [5, '254676'],
    [6, '287922'],
    [7, '162583'],
    [8, '399871'],
    [9, '520489'],
  ])('contador %s produz %s', (counter, expected) => {
    expect(hotpCode(Buffer.from('12345678901234567890', 'ascii'), counter)).toBe(expected);
  });
});

describe('generateTotpSecret()', () => {
  it('gera 20 bytes por padrão, o mínimo recomendado pelo RFC 4226', () => {
    expect(base32Decode(generateTotpSecret())).toHaveLength(20);
  });

  it('nunca repete', () => {
    const amostras = new Set(Array.from({ length: 200 }, () => generateTotpSecret()));
    expect(amostras.size).toBe(200);
  });

  it('recusa entropia insuficiente', () => {
    expect(() => generateTotpSecret(8)).toThrow(/entropia/);
  });
});

describe('verifyTotp()', () => {
  const agora = 1_700_000_000;
  const segredo = RFC_SECRET_SHA1;

  it('aceita o código da janela corrente', () => {
    const codigo = totpCode(segredo, agora);
    expect(verifyTotp(segredo, codigo, { unixSeconds: agora }).valid).toBe(true);
  });

  it('tolera relógio adiantado ou atrasado em uma janela', () => {
    const anterior = totpCode(segredo, agora - 30);
    const proxima = totpCode(segredo, agora + 30);

    expect(verifyTotp(segredo, anterior, { unixSeconds: agora }).valid).toBe(true);
    expect(verifyTotp(segredo, proxima, { unixSeconds: agora }).valid).toBe(true);
  });

  it('recusa fora da tolerância', () => {
    const muitoAntigo = totpCode(segredo, agora - 120);
    expect(verifyTotp(segredo, muitoAntigo, { unixSeconds: agora }).valid).toBe(false);
  });

  it('respeita janela de tolerância zero', () => {
    const anterior = totpCode(segredo, agora - 30);
    expect(verifyTotp(segredo, anterior, { unixSeconds: agora, window: 0 }).valid).toBe(false);
  });

  it('recusa código errado, vazio ou malformado', () => {
    for (const invalido of ['000000', '', '12345', '1234567', 'abcdef', '12 34 56']) {
      expect(verifyTotp(segredo, invalido, { unixSeconds: agora }).valid).toBe(false);
    }
  });

  it('devolve o contador que validou, para registro de uso', () => {
    const resultado = verifyTotp(segredo, totpCode(segredo, agora), { unixSeconds: agora });
    expect(resultado.counter).toBe(Math.floor(agora / 30));
  });

  it('impede reapresentação do mesmo código dentro da janela', () => {
    const codigo = totpCode(segredo, agora);
    const primeiro = verifyTotp(segredo, codigo, { unixSeconds: agora });
    expect(primeiro.valid).toBe(true);

    // Mesmo código, agora com o contador já registrado como consumido: um
    // código observado na tela não serve uma segunda vez.
    const segundo = verifyTotp(segredo, codigo, {
      unixSeconds: agora,
      lastUsedCounter: primeiro.counter ?? null,
    });
    expect(segundo.valid).toBe(false);
  });

  it('impede reapresentação de código de janela anterior já consumida', () => {
    const contadorAtual = Math.floor(agora / 30);
    const anterior = totpCode(segredo, agora - 30);

    expect(
      verifyTotp(segredo, anterior, {
        unixSeconds: agora,
        lastUsedCounter: contadorAtual,
      }).valid,
    ).toBe(false);
  });

  it('códigos de segredos diferentes não se confundem', () => {
    const outro = generateTotpSecret();
    const codigo = totpCode(segredo, agora);
    expect(verifyTotp(outro, codigo, { unixSeconds: agora }).valid).toBe(false);
  });
});

describe('buildOtpAuthUrl()', () => {
  it('monta URL que o aplicativo autenticador entende', () => {
    const url = buildOtpAuthUrl({
      secretBase32: 'JBSWY3DPEHPK3PXP',
      accountName: 'ana@exemplo.com.br',
      issuer: 'D&D CLUB',
    });

    expect(url).toContain('otpauth://totp/');
    expect(url).toContain('secret=JBSWY3DPEHPK3PXP');
    expect(url).toContain('algorithm=SHA1');
    expect(url).toContain('digits=6');
    expect(url).toContain('period=30');
  });

  it('escapa o rótulo, que contém "&" no nome da marca e ":" como separador', () => {
    const url = buildOtpAuthUrl({
      secretBase32: 'JBSWY3DPEHPK3PXP',
      accountName: 'ana@exemplo.com.br',
      issuer: 'D&D CLUB',
    });

    // Sem escape, o "&" de "D&D" truncaria o rótulo e o ":" seria lido como
    // separador de esquema pelo aplicativo.
    expect(url).toContain('D%26D%20CLUB%3Aana%40exemplo.com.br');
  });
});
