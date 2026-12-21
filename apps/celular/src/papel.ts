/**
 * O que a pessoa vê, pelo papel dela.
 *
 * Isto é CONVENIÊNCIA, não segurança: quem decide é a API, que exige papel
 * naquele condomínio em toda rota e responde 403 sem ele. Esconder botão evita
 * que a pessoa toque em algo que vai recusar — não impede nada.
 */
import { PAPEIS_DE_GESTAO, type Eu, type MeuCondominio } from './tipos/smartgate';

export function ehGestao(c: MeuCondominio | null | undefined): boolean {
  return c?.papeis.some((p) => PAPEIS_DE_GESTAO.includes(p)) === true;
}

/** O condomínio em que a pessoa manda; `null` se não manda em nenhum. */
export function condominioDeGestao(lista: readonly MeuCondominio[]): MeuCondominio | null {
  return lista.find((c) => ehGestao(c)) ?? null;
}

/**
 * Conta da plataforma: superadministrador ou suporte.
 *
 * Este aplicativo é do condomínio — síndico e morador. Conta de plataforma não
 * tem papel em condomínio nenhum (de propósito: ver docs/30), então todas as
 * telas daqui responderiam 403 para ela. Mostrar as abas assim mesmo só rende
 * confusão: a pessoa toca em "Carros", não acontece nada, e ela conclui que o
 * aplicativo está quebrado.
 */
export function ehDaPlataforma(eu: Eu | null | undefined): boolean {
  return eu?.papeis.some((p) => p.papel === 'SUPERADMIN' || p.papel === 'SUPORTE') === true;
}
