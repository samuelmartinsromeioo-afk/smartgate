import { ForbiddenException } from '@nestjs/common';

import type { Tx } from '../../nucleo/banco/banco.service.js';
import type { UsuarioAutenticado } from '../../nucleo/http/guardas.js';

/**
 * O que o usuário pode fazer NESTE condomínio, conferido no servidor a cada
 * pedido (nunca a partir do que o cliente diz).
 */
export interface Perfil {
  readonly usuarioId: string;
  readonly condominioId: string;
  /** ADMIN_CONDOMINIO ou SINDICO. */
  readonly gestao: boolean;
  readonly sindico: boolean;
  readonly portaria: boolean;
  /** Unidades em que é morador ATIVO. */
  readonly unidades: readonly string[];
}

/**
 * "Você não tem papel NESTE condomínio" — distinto de "você não tem permissão
 * para esta ação".
 *
 * Tem classe própria porque é o sinal que a vigilância (§14) procura: tentar
 * abrir um condomínio alheio não acontece por engano de interface, só por
 * alguém trocando o id na URL. A resposta ao cliente continua idêntica, para
 * não dizer ao atacante que ele acertou um alvo interessante.
 */
export class SemAcessoAoCondominio extends ForbiddenException {
  constructor(readonly condominioId: string) {
    super({ codigo: 'SEM_PERMISSAO', mensagem: 'Você não tem acesso a este condomínio.' });
  }
}

export async function carregarPerfil(tx: Tx, u: UsuarioAutenticado, condominioId: string): Promise<Perfil> {
  const papeis = u.papeis.filter((p) => p.condominioId === condominioId).map((p) => p.papel);
  const moradias = papeis.includes('MORADOR')
    ? await tx.morador.findMany({
        where: { usuarioId: u.id, condominioId, situacao: 'ATIVO', unidade: { situacao: 'ATIVA' } },
        select: { unidadeId: true },
      })
    : [];
  const perfil: Perfil = {
    usuarioId: u.id,
    condominioId,
    gestao: papeis.includes('ADMIN_CONDOMINIO') || papeis.includes('SINDICO'),
    sindico: papeis.includes('SINDICO'),
    portaria: papeis.includes('PORTEIRO'),
    unidades: moradias.map((m) => m.unidadeId),
  };
  if (!perfil.gestao && !perfil.portaria && perfil.unidades.length === 0) {
    throw new SemAcessoAoCondominio(condominioId);
  }
  return perfil;
}

const proibido = (mensagem = 'Você não tem permissão para isso.') => new ForbiddenException({ codigo: 'SEM_PERMISSAO', mensagem });

export function exigirGestao(p: Perfil): void {
  if (!p.gestao) throw proibido();
}

export function exigirGestaoOuPortaria(p: Perfil): void {
  if (!p.gestao && !p.portaria) throw proibido();
}

/** Gestão vê qualquer unidade; morador, só as suas. */
export function exigirUnidade(p: Perfil, unidadeId: string): void {
  if (!p.gestao && !p.unidades.includes(unidadeId)) throw proibido('Você só pode agir na sua unidade.');
}

/** Filtro de unidade para listagens: null = todas (gestão/portaria). */
export function unidadesVisiveis(p: Perfil): readonly string[] | null {
  return p.gestao || p.portaria ? null : p.unidades;
}
