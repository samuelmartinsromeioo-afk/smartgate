/**
 * Placas brasileiras: normalização e validação.
 *
 * Dois formatos:
 *   - antigo (cinza):  LLL9999   ex.: ABC1234
 *   - Mercosul:        LLL9L99   ex.: ABC1D23 (carros e motos)
 *
 * Regra de ouro desta função: ela NUNCA troca um caractere por outro
 * "parecido" (O↔0, I↔1, B↔8, S↔5...). Uma leitura com letra onde deveria haver
 * número é inválida, e o caso vai para a portaria. Corrigir automaticamente
 * para conceder acesso é exatamente como uma placa vizinha passaria.
 *
 * A única equivalência aceita é a conversão OFICIAL do formato antigo para o
 * Mercosul: o segundo dígito vira letra (0=A, 1=B, ..., 9=J). É determinística
 * e é a mesma placa do mesmo veículo, não um palpite.
 */

export type FormatoDePlaca = 'ANTIGA' | 'MERCOSUL';

export type PlacaNormalizada =
  | { readonly valida: true; readonly placa: string; readonly formato: FormatoDePlaca; readonly canonica: string }
  | { readonly valida: false; readonly motivo: 'VAZIA' | 'TAMANHO' | 'CARACTERE' | 'FORMATO' };

const ANTIGA = /^[A-Z]{3}[0-9]{4}$/;
const MERCOSUL = /^[A-Z]{3}[0-9][A-Z][0-9]{2}$/;

/** Remove espaço, hífen e ponto; põe em maiúsculas. Não troca caracteres. */
export function limparPlaca(texto: string): string {
  return texto.normalize('NFKC').toUpperCase().replace(/[\s\-.·]/g, '');
}

export function normalizarPlaca(texto: string): PlacaNormalizada {
  const p = limparPlaca(texto);
  if (p.length === 0) return { valida: false, motivo: 'VAZIA' };
  if (p.length !== 7) return { valida: false, motivo: 'TAMANHO' };
  if (!/^[A-Z0-9]+$/.test(p)) return { valida: false, motivo: 'CARACTERE' };
  if (ANTIGA.test(p)) return { valida: true, placa: p, formato: 'ANTIGA', canonica: paraMercosul(p) };
  if (MERCOSUL.test(p)) return { valida: true, placa: p, formato: 'MERCOSUL', canonica: p };
  return { valida: false, motivo: 'FORMATO' };
}

/** ABC1234 → ABC1C34. Placa já Mercosul volta igual. */
export function paraMercosul(placa: string): string {
  if (!ANTIGA.test(placa)) return placa;
  const digito = Number(placa[4]);
  return `${placa.slice(0, 4)}${String.fromCharCode(65 + digito)}${placa.slice(5)}`;
}

/** As duas leituras são da mesma placa (considerando a conversão oficial)? */
export function mesmaPlaca(a: string, b: string): boolean {
  const na = normalizarPlaca(a);
  const nb = normalizarPlaca(b);
  return na.valida && nb.valida && na.canonica === nb.canonica;
}
