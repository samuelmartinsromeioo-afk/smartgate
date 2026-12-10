import { randomInt } from 'node:crypto';

import type { Cifra } from '../../nucleo/seguranca/cifra.js';

/**
 * Códigos de recuperação do 2FA: para entrar quando o celular com o
 * aplicativo autenticador se perdeu. Dez por vez, cada um vale uma vez.
 *
 * Formato `ABCD-2345`: 8 caracteres de um alfabeto sem os que se confundem
 * (0/O, 1/I/L), 40 bits de acaso. No banco fica só o HMAC com a chave da
 * cifra (índice cego): quem copiar o banco não consegue testar códigos
 * offline sem a chave.
 */

const ALFABETO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const QUANTOS_CODIGOS = 10;

export function gerarCodigosDeRecuperacao(quantos = QUANTOS_CODIGOS): string[] {
  const um = () => Array.from({ length: 8 }, () => ALFABETO[randomInt(ALFABETO.length)]).join('');
  const codigos = new Set<string>();
  while (codigos.size < quantos) {
    const c = um();
    codigos.add(`${c.slice(0, 4)}-${c.slice(4)}`);
  }
  return [...codigos];
}

function normalizar(codigo: string): string {
  return codigo.trim().toUpperCase().replace(/[\s-]/g, '');
}

/** Parece um código de recuperação (e não os 6 dígitos do aplicativo)? */
export function ehCodigoDeRecuperacao(codigo: string): boolean {
  return /^[A-Z0-9]{8}$/.test(normalizar(codigo)) && !/^\d+$/.test(normalizar(codigo));
}

export function hashDoCodigoDeRecuperacao(cifra: Cifra, codigo: string): string {
  return cifra.indiceCego(`recuperacao-2fa:${normalizar(codigo)}`);
}
