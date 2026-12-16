/**
 * O que a pessoa vê, pelo papel dela.
 *
 * Isto é CONVENIÊNCIA, não segurança: quem decide é a API, que exige papel
 * naquele condomínio em toda rota e responde 403 sem ele. Esconder botão evita
 * que a pessoa toque em algo que vai recusar — não impede nada.
 */
import { PAPEIS_DE_GESTAO, type MeuCondominio } from './tipos/smartgate';

export function ehGestao(c: MeuCondominio | null | undefined): boolean {
  return c?.papeis.some((p) => PAPEIS_DE_GESTAO.includes(p)) === true;
}

/** O condomínio em que a pessoa manda; `null` se não manda em nenhum. */
export function condominioDeGestao(lista: readonly MeuCondominio[]): MeuCondominio | null {
  return lista.find((c) => ehGestao(c)) ?? null;
}
