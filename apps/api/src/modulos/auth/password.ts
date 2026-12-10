/**
 * Senhas — hash e política.
 *
 * Argon2id, não bcrypt: é a recomendação atual do OWASP e resiste a ataque com
 * GPU e ASIC por exigir memória, não só tempo. bcrypt usa 4 KB fixos e se
 * tornou barato de atacar em paralelo.
 */

import { hash, verify, needsRehash } from 'argon2';
import { argon2id } from 'argon2';

/**
 * Parâmetros alinhados à recomendação do OWASP (2ª opção: 19 MiB, t=2, p=1),
 * com folga de memória.
 *
 * Trocar estes números invalida nada: o hash armazenado carrega os próprios
 * parâmetros, e {@link passwordNeedsRehash} detecta credencial antiga para
 * reforço transparente no próximo login.
 */
const ARGON2_OPTIONS = {
  type: argon2id,
  memoryCost: 19_456, // 19 MiB
  timeCost: 2,
  parallelism: 1,
} as const;

/**
 * Tamanho máximo aceito.
 *
 * Argon2 custa memória e tempo por construção; aceitar entrada ilimitada
 * transformaria o próprio hash em vetor de negação de serviço — bastaria enviar
 * senhas de megabytes para consumir a CPU do servidor.
 */
const MAX_PASSWORD_BYTES = 1024;

export class PasswordTooLongError extends Error {
  constructor() {
    super(`A senha excede o limite de ${MAX_PASSWORD_BYTES} bytes.`);
    this.name = 'PasswordTooLongError';
  }
}

function assertWithinSizeLimit(plain: string): void {
  if (Buffer.byteLength(plain, 'utf8') > MAX_PASSWORD_BYTES) {
    throw new PasswordTooLongError();
  }
}

export async function hashPassword(plain: string): Promise<string> {
  assertWithinSizeLimit(plain);
  return hash(plain, ARGON2_OPTIONS);
}

/**
 * Confere a senha. Devolve `false` em vez de lançar quando o hash armazenado
 * está corrompido ou em formato desconhecido — um registro defeituoso não deve
 * virar erro 500 que informa ao atacante que aquela conta é especial.
 */
export async function verifyPassword(storedHash: string, plain: string): Promise<boolean> {
  if (plain.length === 0 || Buffer.byteLength(plain, 'utf8') > MAX_PASSWORD_BYTES) {
    return false;
  }
  try {
    return await verify(storedHash, plain);
  } catch {
    return false;
  }
}

/** Indica se o hash foi gerado com parâmetros mais fracos que os atuais. */
export function passwordNeedsRehash(storedHash: string): boolean {
  try {
    return needsRehash(storedHash, ARGON2_OPTIONS);
  } catch {
    // Formato irreconhecível: tratar como necessitando reforço é a escolha
    // segura.
    return true;
  }
}

// -----------------------------------------------------------------------------
// Política de senha
// -----------------------------------------------------------------------------

export interface PasswordPolicyResult {
  readonly valid: boolean;
  readonly problems: readonly string[];
}

/**
 * Comprimento mínimo de 10. O NIST SP 800-63B desencoraja exigências de
 * composição (um símbolo, um número, uma maiúscula) porque empurram as pessoas
 * para `Senha@123` — previsível e, ainda assim, "forte" pela régua. Comprimento
 * e recusa de senha obviamente conhecida protegem mais.
 */
const MIN_LENGTH = 10;

/**
 * Senhas recusadas por serem as primeiras que qualquer ataque de dicionário
 * tenta. A lista é curta de propósito: a defesa real contra credencial vazada é
 * o MFA e o bloqueio progressivo, não uma lista local de milhares de termos.
 */
const OBVIOUS_PASSWORDS: ReadonlySet<string> = new Set([
  'senha', 'senha123', 'senha1234', '123456', '1234567', '12345678', '123456789',
  '1234567890', 'password', 'password123', 'qwerty', 'qwerty123', 'abc123',
  'admin', 'admin123', 'brasil', 'brasil123', 'smartgate', 'smartgate123', 'condominio', 'portaria',
  'iloveyou', '000000', '111111', 'mudar123', 'trocar123',
]);

export function checkPasswordPolicy(
  plain: string,
  context: { readonly email?: string; readonly fullName?: string } = {},
): PasswordPolicyResult {
  const problems: string[] = [];

  if (plain.length < MIN_LENGTH) {
    problems.push(`A senha precisa ter ao menos ${MIN_LENGTH} caracteres.`);
  }

  if (Buffer.byteLength(plain, 'utf8') > MAX_PASSWORD_BYTES) {
    problems.push('A senha é longa demais.');
  }

  if (plain.trim().length === 0) {
    problems.push('A senha não pode ser composta apenas de espaços.');
  }

  const normalized = normalizeForComparison(plain);

  if (isObviousPassword(normalized)) {
    problems.push('Essa senha é amplamente conhecida. Escolha outra.');
  }

  // Senha só de dígitos é, na prática, uma data de nascimento, um CPF parcial
  // ou um telefone — adivinhável por quem conhece a pessoa, e com espaço de
  // busca pequeno o bastante para força bruta.
  if (/^\d+$/.test(normalized) && normalized.length > 0) {
    problems.push('A senha não pode ser composta apenas de números.');
  }

  if (/^(.)\1+$/.test(plain)) {
    problems.push('A senha não pode ser um único caractere repetido.');
  }

  if (isSequential(plain)) {
    problems.push('A senha não pode ser uma sequência de caracteres.');
  }

  // Senha derivada do próprio e-mail ou nome é adivinhável por quem conhece a
  // pessoa — o cenário mais comum de acesso indevido, não o atacante remoto.
  const emailLocalPart = context.email?.split('@')[0];
  if (emailLocalPart != null && emailLocalPart.length >= 4) {
    if (normalized.includes(normalizeForComparison(emailLocalPart))) {
      problems.push('A senha não pode conter o seu e-mail.');
    }
  }

  if (context.fullName != null) {
    const longNameParts = context.fullName
      .split(/\s+/)
      .map(normalizeForComparison)
      .filter((part) => part.length >= 4);

    if (longNameParts.some((part) => normalized.includes(part))) {
      problems.push('A senha não pode conter o seu nome.');
    }
  }

  return { valid: problems.length === 0, problems };
}

/**
 * Reconhece senha obviamente conhecida, inclusive disfarçada.
 *
 * A comparação por igualdade exata era insuficiente: `senha123456` não está na
 * lista e passaria, embora seja a mesma senha de `senha` com dígitos no fim —
 * exatamente o padrão que um ataque de dicionário com mutação tenta primeiro.
 * Remover o sufixo numérico antes de comparar cobre a família inteira sem
 * precisar enumerá-la.
 */
function isObviousPassword(normalized: string): boolean {
  if (normalized.length === 0) return true;
  if (OBVIOUS_PASSWORDS.has(normalized)) return true;

  const withoutTrailingDigits = normalized.replace(/\d+$/, '');
  if (withoutTrailingDigits.length >= 4 && OBVIOUS_PASSWORDS.has(withoutTrailingDigits)) {
    return true;
  }

  return false;
}

/**
 * Símbolos usados no lugar de letras ("leetspeak").
 *
 * Mapeiam-se apenas **símbolos**, nunca dígitos. Descartar o símbolo em vez de
 * traduzi-lo perderia a letra que ele representa — `P@ssword` viraria
 * `pssword`, que não casa com nada, e a senha passaria. Já traduzir dígitos
 * (`1`→`i`, `3`→`e`) destruiria o sufixo numérico que a remoção de dígitos
 * finais precisa reconhecer, trocando um falso negativo por outro.
 */
const LEET_SYMBOLS: ReadonlyMap<string, string> = new Map([
  ['@', 'a'],
  ['$', 's'],
  ['!', 'i'],
  ['|', 'l'],
  ['+', 't'],
  ['*', 'a'],
]);

function normalizeForComparison(value: string): string {
  const withoutAccents = value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  let translated = '';
  for (const char of withoutAccents) {
    translated += LEET_SYMBOLS.get(char) ?? char;
  }

  return translated.replace(/[^a-z0-9]/g, '');
}

function isSequential(value: string): boolean {
  if (value.length < 4) return false;

  let ascending = true;
  let descending = true;

  for (let i = 1; i < value.length; i += 1) {
    const delta = (value.codePointAt(i) ?? 0) - (value.codePointAt(i - 1) ?? 0);
    if (delta !== 1) ascending = false;
    if (delta !== -1) descending = false;
  }

  return ascending || descending;
}
