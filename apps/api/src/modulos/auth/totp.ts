/**
 * TOTP (RFC 6238) para a autenticação multifator dos perfis administrativos.
 *
 * Implementado sobre `node:crypto` em vez de uma dependência externa por duas
 * razões concretas: o algoritmo é curto e inteiramente especificado, e os
 * vetores de teste oficiais do RFC permitem **provar** a correção — o que uma
 * dependência opaca não permite. Ver `totp.test.ts`.
 *
 * Parâmetros padrão (SHA-1, 6 dígitos, janela de 30 s) são os que Google
 * Authenticator, Authy, 1Password e Microsoft Authenticator realmente usam.
 * SHA-1 aqui não é fraqueza: o HMAC-SHA1 não depende da resistência a colisão
 * do SHA-1, e divergir do padrão inviabilizaria os aplicativos que as pessoas
 * já têm instalados.
 */

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export interface TotpOptions {
  /** Dígitos do código. Padrão 6. */
  readonly digits?: number;
  /** Duração da janela, em segundos. Padrão 30. */
  readonly stepSeconds?: number;
  /** Algoritmo do HMAC. Padrão `sha1`. */
  readonly algorithm?: 'sha1' | 'sha256' | 'sha512';
}

const DEFAULTS = { digits: 6, stepSeconds: 30, algorithm: 'sha1' } as const;

// -----------------------------------------------------------------------------
// Base32 (RFC 4648) — alfabeto usado pelos aplicativos autenticadores
// -----------------------------------------------------------------------------

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(data: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';

  for (const byte of data) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }

  return output;
}

export function base32Decode(encoded: string): Buffer {
  // Pessoas digitam o segredo manualmente quando não conseguem ler o QR, por
  // isso tolera-se minúscula, espaço e o '=' de preenchimento.
  const normalized = encoded.toUpperCase().replace(/[\s=]/g, '');

  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (const char of normalized) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index === -1) {
      throw new RangeError(`base32Decode: caractere inválido "${char}"`);
    }
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

// -----------------------------------------------------------------------------
// Geração e verificação
// -----------------------------------------------------------------------------

/**
 * Gera um segredo novo em Base32.
 *
 * 20 bytes (160 bits) é o que o RFC 4226 recomenda como mínimo e o que os
 * aplicativos autenticadores esperam.
 */
export function generateTotpSecret(byteLength = 20): string {
  if (byteLength < 16) {
    throw new RangeError('generateTotpSecret: use ao menos 16 bytes de entropia');
  }
  return base32Encode(randomBytes(byteLength));
}

/** Índice da janela de tempo para um instante dado. */
export function counterForTimestamp(unixSeconds: number, stepSeconds: number): number {
  return Math.floor(unixSeconds / stepSeconds);
}

/** HOTP (RFC 4226) — o código para um contador específico. */
export function hotpCode(
  secret: Buffer,
  counter: number,
  options: TotpOptions = {},
): string {
  const { digits, algorithm } = { ...DEFAULTS, ...options };

  // Contador em 8 bytes big-endian. BigInt evita o limite de 2^31 do
  // `writeUInt32BE`, que estouraria em datas distantes.
  const counterBuffer = Buffer.alloc(8);
  counterBuffer.writeBigUInt64BE(BigInt(counter));

  const digest = createHmac(algorithm, secret).update(counterBuffer).digest();

  // Truncagem dinâmica (RFC 4226 §5.3).
  const offset = (digest[digest.length - 1] as number) & 0x0f;
  const binary =
    (((digest[offset] as number) & 0x7f) << 24) |
    (((digest[offset + 1] as number) & 0xff) << 16) |
    (((digest[offset + 2] as number) & 0xff) << 8) |
    ((digest[offset + 3] as number) & 0xff);

  return (binary % 10 ** digits).toString().padStart(digits, '0');
}

/** Código TOTP válido no instante informado. */
export function totpCode(
  secretBase32: string,
  unixSeconds: number = Math.floor(Date.now() / 1000),
  options: TotpOptions = {},
): string {
  const { stepSeconds } = { ...DEFAULTS, ...options };
  return hotpCode(
    base32Decode(secretBase32),
    counterForTimestamp(unixSeconds, stepSeconds),
    options,
  );
}

/**
 * Indica se o valor armazenado é um segredo TOTP utilizável.
 *
 * Um segredo nulo, vazio ou em formato inválido significa MFA mal configurado.
 * Precisa ser detectado antes do desafio: emitir um desafio que nenhum código
 * jamais satisfaria trancaria a pessoa fora da própria conta sem explicação.
 */
export function totpSecretIsValid(secret: string | null | undefined): secret is string {
  if (secret == null || secret.trim().length === 0) return false;
  try {
    return base32Decode(secret).length >= 16;
  } catch {
    return false;
  }
}

export interface TotpVerification {
  readonly valid: boolean;
  /**
   * Contador que validou o código. Precisa ser persistido: um código TOTP vale
   * por ~30 s, e sem registrar o contador já usado o mesmo código funcionaria
   * de novo dentro da janela — um código capturado por quem olha a tela ou lê
   * um log serviria uma segunda vez.
   */
  readonly counter?: number;
}

/**
 * Verifica um código, tolerando relógio dessincronizado.
 *
 * @param window quantas janelas antes e depois aceitar. Padrão 1, isto é,
 *   ±30 s. Tolerância maior aumenta a chance de acerto por força bruta de
 *   forma diretamente proporcional e não deve ser ampliada sem motivo.
 * @param lastUsedCounter último contador já consumido por esta conta. Códigos
 *   dessa janela ou anteriores são recusados, o que impede reapresentação.
 */
export function verifyTotp(
  secretBase32: string,
  code: string,
  options: TotpOptions & {
    readonly unixSeconds?: number;
    readonly window?: number;
    readonly lastUsedCounter?: number | null;
  } = {},
): TotpVerification {
  const { digits, stepSeconds } = { ...DEFAULTS, ...options };
  const {
    unixSeconds = Math.floor(Date.now() / 1000),
    window = 1,
    lastUsedCounter = null,
  } = options;

  const candidate = code.replace(/\s/g, '');
  if (!new RegExp(`^\\d{${digits}}$`).test(candidate)) {
    return { valid: false };
  }

  const secret = base32Decode(secretBase32);
  const current = counterForTimestamp(unixSeconds, stepSeconds);

  for (let drift = -window; drift <= window; drift += 1) {
    const counter = current + drift;
    if (counter < 0) continue;

    // Reapresentação: código de janela já consumida não vale de novo.
    if (lastUsedCounter !== null && counter <= lastUsedCounter) continue;

    const expected = hotpCode(secret, counter, options);
    if (constantTimeEquals(expected, candidate)) {
      return { valid: true, counter };
    }
  }

  return { valid: false };
}

/**
 * Compara sem revelar, pelo tempo de execução, quantos dígitos coincidiram.
 *
 * Com 6 dígitos e tolerância a dessincronização, a diferença de tempo é
 * pequena — mas comparar segredo com `===` é um hábito que, replicado em
 * tokens longos, vira vazamento mensurável. Melhor não ter o hábito.
 */
function constantTimeEquals(a: string, b: string): boolean {
  const bufferA = Buffer.from(a, 'utf8');
  const bufferB = Buffer.from(b, 'utf8');
  if (bufferA.length !== bufferB.length) return false;
  return timingSafeEqual(bufferA, bufferB);
}

/**
 * URL `otpauth://` para o QR Code de cadastro no aplicativo autenticador.
 *
 * O rótulo leva emissor e conta porque é assim que o aplicativo distingue
 * "SmartGate (ana@...)" de outras contas na mesma lista.
 */
export function buildOtpAuthUrl(params: {
  readonly secretBase32: string;
  readonly accountName: string;
  readonly issuer: string;
  readonly options?: TotpOptions;
}): string {
  const { digits, stepSeconds, algorithm } = { ...DEFAULTS, ...params.options };
  const label = `${params.issuer}:${params.accountName}`;

  const query = new URLSearchParams({
    secret: params.secretBase32,
    issuer: params.issuer,
    algorithm: algorithm.toUpperCase(),
    digits: String(digits),
    period: String(stepSeconds),
  });

  return `otpauth://totp/${encodeURIComponent(label)}?${query.toString()}`;
}
