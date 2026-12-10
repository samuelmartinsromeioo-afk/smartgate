/**
 * Assinaturas Ed25519 entre a nuvem e o servidor local.
 *
 * Dois usos:
 *  - o servidor local prova quem é assinando um desafio aleatório da nuvem;
 *  - a nuvem assina cada pacote de cadastros, e o servidor local só aplica
 *    pacote com assinatura válida, mesmo que o canal TLS seja interceptado.
 *
 * O que se assina é a forma CANÔNICA do conteúdo (chaves em ordem alfabética,
 * sem espaços), precedida de um rótulo de domínio. O rótulo impede que uma
 * assinatura feita para um propósito (ex.: desafio) seja reaproveitada em
 * outro (ex.: pacote).
 */

import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign as assinarBruto,
  verify as verificarBruto,
} from 'node:crypto';

export type Dominio = 'sg/desafio/v1' | 'sg/pacote/v1';

/** JSON canônico: chaves ordenadas, sem undefined, sem espaços. */
export function jsonCanonico(valor: unknown): string {
  if (valor === null || typeof valor !== 'object') {
    if (typeof valor === 'number' && !Number.isFinite(valor)) {
      throw new Error('Número não finito não pode ser assinado.');
    }
    if (typeof valor === 'bigint') throw new Error('bigint não pode ser assinado; use string.');
    return JSON.stringify(valor);
  }
  if (Array.isArray(valor)) {
    return `[${valor.map((v) => jsonCanonico(v === undefined ? null : v)).join(',')}]`;
  }
  const entradas = Object.entries(valor as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entradas.map(([k, v]) => `${JSON.stringify(k)}:${jsonCanonico(v)}`).join(',')}}`;
}

function mensagem(dominio: Dominio, conteudo: unknown): Buffer {
  return Buffer.from(`${dominio}\n${jsonCanonico(conteudo)}`, 'utf8');
}

export interface ParDeChaves {
  /** SPKI DER em base64. Pode ser publicada. */
  readonly publica: string;
  /** PKCS#8 DER em base64. Nunca sai da máquina que a gerou. */
  readonly privada: string;
}

export function gerarParDeChaves(): ParDeChaves {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return {
    publica: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
    privada: privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'),
  };
}

export function assinar(chavePrivada: string, dominio: Dominio, conteudo: unknown): string {
  const chave = createPrivateKey({ key: Buffer.from(chavePrivada, 'base64'), format: 'der', type: 'pkcs8' });
  return assinarBruto(null, mensagem(dominio, conteudo), chave).toString('base64');
}

/**
 * Confere a assinatura. Devolve `false` para qualquer entrada malformada, em
 * vez de lançar: quem chama só precisa saber se pode confiar.
 */
export function verificar(chavePublica: string, dominio: Dominio, conteudo: unknown, assinatura: string): boolean {
  try {
    const chave = createPublicKey({ key: Buffer.from(chavePublica, 'base64'), format: 'der', type: 'spki' });
    if (chave.asymmetricKeyType !== 'ed25519') return false;
    const bytes = Buffer.from(assinatura, 'base64');
    if (bytes.length !== 64) return false;
    return verificarBruto(null, mensagem(dominio, conteudo), chave, bytes);
  } catch {
    return false;
  }
}

/** A chave pública é válida e é Ed25519? (Usado na inscrição do servidor local.) */
export function chavePublicaValida(chavePublica: string): boolean {
  try {
    const chave = createPublicKey({ key: Buffer.from(chavePublica, 'base64'), format: 'der', type: 'spki' });
    return chave.asymmetricKeyType === 'ed25519';
  } catch {
    return false;
  }
}
