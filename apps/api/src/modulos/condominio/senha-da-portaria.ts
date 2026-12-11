/**
 * Senha gerada para a tela da portaria.
 *
 * Ela é digitada várias vezes por dia, numa portaria, às vezes por quem não
 * tem familiaridade com teclado. Uma senha aleatória com maiúsculas, símbolos
 * e `l1I0O` acaba anotada num papel colado no monitor — o que é pior do que
 * uma senha um pouco mais curta que ninguém precisa anotar.
 *
 * Então: minúsculas e dígitos, sem os caracteres que se confundem
 * (`0O1lI`), em três grupos de quatro separados por hífen —
 * `k7m2-9qx4-vb3t`. São 12 caracteres de um alfabeto de 31, ou seja cerca de
 * 59 bits de entropia, bem acima de qualquer senha escolhida por pessoa, e
 * com o hash em argon2id do outro lado.
 */

import { randomInt } from 'node:crypto';

/** Sem 0, O, 1, l e I: na portaria, ninguém adivinha qual é qual. */
const ALFABETO = 'abcdefghjkmnpqrstuvwxyz23456789';

export function senhaDaPortariaGerada(): string {
  const grupos: string[] = [];
  for (let g = 0; g < 3; g += 1) {
    let grupo = '';
    for (let i = 0; i < 4; i += 1) grupo += ALFABETO[randomInt(ALFABETO.length)];
    grupos.push(grupo);
  }
  return grupos.join('-');
}
