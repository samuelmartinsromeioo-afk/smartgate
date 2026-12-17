/**
 * O código do convite, entre o toque no link e a tela que o usa.
 *
 * Em memória de propósito: é um código de uso imediato, não um segredo para
 * guardar no aparelho. Se o app for fechado no meio, a pessoa toca no link de
 * novo — que é mais simples do que explicar por que um convite velho reapareceu.
 */
let convite: string | null = null;

export function guardarConvite(codigo: string): void {
  convite = codigo.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** Lê e esquece: o convite serve uma vez. */
export function pegarConvite(): string | null {
  const c = convite;
  convite = null;
  return c;
}
