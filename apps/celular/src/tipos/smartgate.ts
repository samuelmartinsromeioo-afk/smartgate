/**
 * Os tipos da API da nuvem, só o que este app usa.
 *
 * São ESCRITOS AQUI, e não importados de packages/regras, por um motivo: este
 * app está fora dos workspaces (outro React, outro TypeScript), então importar
 * do monorepo traria junto a resolução de módulos dele. Tipo é barato de
 * repetir; componente de navegador é que não se reaproveita.
 *
 * Se a API mudar, é aqui que o TypeScript vai reclamar primeiro.
 *
 * CUIDADO, e isto já custou uma tela branca: estes tipos descrevem o que a API
 * DEVOLVE, não o que o banco tem. Veículo e liberação de visitante trazem
 * `unidadeId`, e NÃO um objeto `unidade` aninhado — quem tem bloco e número é
 * `GET /condominios/:id/unidades`. Ao acrescentar campo aqui, confira em
 * `apps/api/.../mostrarVeiculo` (ou equivalente) se ele existe mesmo; campo
 * inventado vira `undefined` em tempo de execução, e `undefined.getTime()`
 * derruba a tela inteira.
 */

import type { RegrasDoCondominio } from '../regras';

export type Papel = 'SUPERADMIN' | 'SUPORTE' | 'ADMIN_CONDOMINIO' | 'SINDICO' | 'PORTEIRO' | 'MORADOR';

export interface Eu {
  readonly id: string;
  readonly nome: string;
  readonly email: string;
  readonly mfaAtivo: boolean;
  readonly papeis: readonly { readonly papel: Papel; readonly condominioId: string | null }[];
}

export interface MeuCondominio {
  readonly id: string;
  readonly nome: string;
  readonly papeis: readonly Papel[];
  readonly unidades: readonly { readonly id: string; readonly bloco: string; readonly numero: string }[];
}

export type Login =
  | { readonly etapa: 'PRONTO'; readonly acesso: string; readonly renovacao: string }
  | { readonly etapa: 'MFA' | 'CONFIGURAR_MFA'; readonly desafio: string };

export interface Painel {
  readonly moradoresAtivos: number;
  readonly veiculosAtivos: number;
  readonly veiculosAguardandoAprovacao: number;
  readonly visitantesLiberadosAgora: number;
  readonly ultimas24h: {
    readonly entradas: number;
    readonly saidas: number;
    readonly negados: number;
    readonly paraAPortaria: number;
  };
  readonly emergenciasAtivas: number;
}

export interface Unidade {
  readonly id: string;
  readonly bloco: string;
  readonly numero: string;
  /** Exceção de limite de carros. Só vem para a gestão, e só para leitura. */
  readonly limiteDeVeiculos?: number | null;
}

export interface Veiculo {
  readonly id: string;
  readonly placa: string;
  readonly cor: string;
  readonly marca?: string | null;
  readonly modelo?: string | null;
  readonly situacao: 'ATIVO' | 'PENDENTE' | 'INATIVO' | 'REMOVIDO';
  readonly unidadeId: string;
  /** Pode faltar: só existe em API a partir da correção de dezembro de 2026. */
  readonly criadoEm?: string | null;
}

export interface Visitante {
  readonly id: string;
  /** Liberação por nome, sem carro, tem placa nula. */
  readonly placa: string | null;
  readonly cor: string | null;
  readonly de: string;
  readonly ate: string;
  readonly canceladaEm: string | null;
  readonly unidadeId: string;
}

export interface Passagem {
  readonly id: string;
  readonly ocorridoEm: string;
  readonly sentido: 'ENTRADA' | 'SAIDA';
  readonly acao: 'ABRIR' | 'NEGAR' | 'CONSULTAR_PORTARIA';
  /** Nula quando a câmera não conseguiu ler. */
  readonly placa: string | null;
  readonly unidadeId: string | null;
}

export interface Aviso {
  readonly id: string;
  readonly tipo: string;
  readonly prioridade: string;
  readonly titulo: string;
  readonly corpo: string;
  readonly criadaEm: string;
  readonly lidaEm: string | null;
}

export interface Emergencia {
  readonly id: string;
  readonly tipo: 'SAUDE' | 'INCENDIO' | 'POLICIA' | 'GERAL';
  readonly de: string;
  readonly ate: string;
  readonly encerradaEm: string | null;
}

export interface PedidoDeCadastro {
  readonly id: string;
  readonly situacao: 'PENDENTE' | 'APROVADO' | 'RECUSADO';
  readonly tipo: 'TITULAR' | 'DEPENDENTE';
  readonly motivo: string | null;
  readonly criadoEm: string;
  readonly decididoEm: string | null;
  readonly condominio?: { readonly id: string; readonly nome: string };
  readonly unidade?: Unidade | null;
  readonly unidadeId?: string;
  readonly usuario?: { readonly id: string; readonly nome: string; readonly email: string };
}

/** O que o condomínio achado pelo código devolve: nome e unidades, nada mais. */
export interface CondominioPeloCodigo {
  readonly condominioId: string;
  readonly nome: string;
  readonly unidades: readonly Unidade[];
}

/** O que ESTA pessoa pode fazer, com números prontos para a tela. */
export interface Posso extends RegrasDoCondominio {
  readonly gestao: boolean;
  readonly portaria: boolean;
  readonly unidades: readonly {
    readonly unidadeId: string;
    readonly limite: number | null;
    readonly usados: number;
    readonly cabem: number | null;
    readonly origem: 'SEM_LIMITE' | 'CONDOMINIO' | 'EXCECAO_DA_UNIDADE';
  }[];
}

export interface CodigoDeEntrada {
  readonly codigo: string | null;
  /** O endereço que o síndico manda no grupo. */
  readonly link: string | null;
  /** Texto pronto para colar, com o link e as instruções. */
  readonly mensagemParaCompartilhar: string | null;
  /** Por que este link ainda não serve para mandar a ninguém, se for o caso. */
  readonly avisoSobreOLink: string | null;
  readonly geradoEm: string | null;
  readonly expiraEm: string | null;
  readonly usosRestantes: number | null;
  readonly pedidosAbertos: boolean;
  /** Falso quando venceu, esgotou ou os pedidos estão fechados. */
  readonly valendo: boolean;
  /** Se quem preencher já vira morador, sem passar pelo síndico. */
  readonly entradaAutomatica: boolean;
  readonly pendentes: number;
}

export interface Morador {
  readonly id: string;
  readonly nome: string;
  readonly email?: string | null;
  readonly tipo: 'TITULAR' | 'DEPENDENTE';
  readonly situacao: string;
  readonly unidadeId: string;
}

/** Só o síndico/administração manda neste app. Ver src/papel.ts. */
export const PAPEIS_DE_GESTAO: readonly Papel[] = ['SINDICO', 'ADMIN_CONDOMINIO'];
