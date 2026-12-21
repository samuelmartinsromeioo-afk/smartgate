/**
 * Cliente da API da nuvem.
 *
 * Duas decisões de segurança moram aqui:
 *
 *  1. **O token de acesso fica só na memória**, com 15 minutos de validade.
 *     Nada de `localStorage`: um token em `localStorage` é legível por
 *     qualquer script que entre na página, e este painel administra o acesso
 *     às casas das pessoas.
 *  2. **A renovação é um cookie `HttpOnly`** que o navegador guarda e este
 *     código nunca vê (a API o define no login). Recarregar a página chama
 *     `renovar` e volta a ter acesso; fechar a sessão apaga o cookie.
 *
 * Quando o acesso vence no meio de um pedido, o cliente renova UMA vez e
 * repete o pedido. Duas renovações em sequência significam sessão morta, e aí
 * a tela volta para o login em vez de ficar tentando.
 */

import type { RegrasDoCondominio } from './regras.js';

export class ErroDaApi extends Error {
  constructor(
    readonly status: number,
    mensagem: string,
    readonly codigo?: string,
  ) {
    super(mensagem);
    this.name = 'ErroDaApi';
  }
}

let acesso: string | null = null;
let aoPerderSessao: (() => void) | null = null;

export function guardarAcesso(token: string | null): void {
  acesso = token;
}

export function avisarQuandoPerderSessao(f: () => void): void {
  aoPerderSessao = f;
}

export function temAcesso(): boolean {
  return acesso != null;
}

interface Opcoes {
  readonly metodo?: string;
  readonly corpo?: unknown;
  /** Interno: evita laço de renovação. */
  readonly jaRenovou?: boolean;
  readonly texto?: boolean;
}

async function bruto(caminho: string, o: Opcoes): Promise<Response> {
  return fetch(caminho.startsWith('/') ? caminho : `/${caminho}`, {
    method: o.metodo ?? 'GET',
    credentials: 'same-origin',
    headers: {
      ...(acesso != null ? { authorization: `Bearer ${acesso}` } : {}),
      ...(o.corpo !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    ...(o.corpo !== undefined ? { body: JSON.stringify(o.corpo) } : {}),
  });
}

async function pedir<T>(caminho: string, o: Opcoes = {}): Promise<T> {
  let r: Response;
  try {
    r = await bruto(caminho, o);
  } catch {
    throw new ErroDaApi(0, 'Sem resposta do servidor. Confira a sua conexão.');
  }

  if (r.status === 401 && !o.jaRenovou && caminho !== 'auth/renovar') {
    const renovou = await renovar();
    if (renovou) return pedir<T>(caminho, { ...o, jaRenovou: true });
    acesso = null;
    aoPerderSessao?.();
    throw new ErroDaApi(401, 'A sua sessão terminou. Entre de novo.', 'SEM_SESSAO');
  }

  if (o.texto === true) {
    const texto = await r.text();
    if (!r.ok) throw new ErroDaApi(r.status, texto.slice(0, 200));
    return texto as unknown as T;
  }

  const corpoTexto = await r.text();
  const corpo: unknown = corpoTexto.length > 0 ? JSON.parse(corpoTexto) : {};
  if (!r.ok) {
    const d = corpo as { mensagem?: string; erro?: string; codigo?: string; message?: string };
    throw new ErroDaApi(r.status, d.mensagem ?? d.erro ?? d.message ?? `Falha ${r.status}`, d.codigo);
  }
  return corpo as T;
}

/** Troca o cookie de renovação por um acesso novo. `false` = sessão morta. */
export async function renovar(): Promise<boolean> {
  try {
    const r = await pedir<{ etapa: string; acesso?: string }>('auth/renovar', { metodo: 'POST', corpo: {}, jaRenovou: true });
    if (r.etapa !== 'PRONTO' || r.acesso == null) return false;
    acesso = r.acesso;
    return true;
  } catch {
    return false;
  }
}

// --- tipos que as telas usam ------------------------------------------------

export type Papel = 'SUPERADMIN' | 'SUPORTE' | 'ADMIN_CONDOMINIO' | 'SINDICO' | 'PORTEIRO' | 'MORADOR';

export interface PedidoDeCadastro {
  readonly id: string;
  readonly situacao: 'PENDENTE' | 'APROVADO' | 'RECUSADO';
  readonly tipo: 'TITULAR' | 'DEPENDENTE';
  readonly motivo: string | null;
  readonly criadoEm: string;
  readonly unidadeId: string;
  readonly unidade: { readonly id: string; readonly bloco: string; readonly numero: string } | null;
  readonly usuario: { readonly id: string; readonly nome: string; readonly email: string };
}

export interface CodigoDeEntrada {
  readonly codigo: string | null;
  readonly link: string | null;
  readonly mensagemParaCompartilhar: string | null;
  readonly avisoSobreOLink: string | null;
  readonly geradoEm: string | null;
  readonly expiraEm: string | null;
  readonly usosRestantes: number | null;
  readonly pedidosAbertos: boolean;
  readonly valendo: boolean;
  readonly entradaAutomatica: boolean;
  readonly pendentes: number;
}

export interface Eu {
  readonly id: string;
  readonly email: string;
  readonly nome: string;
  readonly mfaAtivo: boolean;
  readonly papeis: readonly { readonly papel: Papel; readonly condominioId: string | null }[];
}

export type Login =
  | { readonly etapa: 'PRONTO'; readonly acesso: string; readonly renovacao: string; readonly codigosDeRecuperacao?: string[] }
  | { readonly etapa: 'MFA' | 'CONFIGURAR_MFA'; readonly desafio: string };

export interface CondominioDaLista {
  readonly id: string;
  readonly nome: string;
  readonly situacao: string;
}

export interface LinhaDaVisaoGeral {
  readonly id: string;
  readonly nome: string;
  readonly situacao: string;
  readonly versaoDosCadastros: number;
  readonly saudavel: boolean;
  readonly semServidor: boolean;
  readonly servidores: readonly {
    readonly id: string;
    readonly nome: string;
    readonly ultimoContatoEm: string | null;
    readonly versaoAplicada: number;
    readonly versaoDoSoftware: string | null;
    readonly minutosSemContato: number | null;
    readonly online: boolean;
    readonly atualizado: boolean;
    readonly inventario: Inventario | null;
    readonly inventarioEm: string | null;
  }[];
}

export interface Inventario {
  readonly versaoDoSoftware: string;
  readonly cameras: readonly { nome: string; driver: string; sentido: string; portaoId: string | null }[];
  readonly controladoras: readonly { nome: string; driver: string; verificado: boolean; ativo: boolean }[];
  readonly segundaLeitura: boolean;
}

export interface Painel {
  readonly moradoresAtivos: number;
  readonly veiculosAtivos: number;
  readonly veiculosAguardandoAprovacao: number;
  readonly visitantesLiberadosAgora: number;
  readonly ultimas24h: { readonly entradas: number; readonly saidas: number; readonly negados: number; readonly paraAPortaria: number };
  readonly emergenciasAtivas: number;
  readonly sincronizacao: {
    readonly versaoDosCadastros: number;
    readonly servidores: readonly { readonly id: string; readonly nome: string; readonly ultimoContatoEm: string | null; readonly versaoAplicada: number; readonly atualizado: boolean }[];
  };
}

export interface Acesso {
  readonly id: string;
  readonly ocorridoEm: string;
  readonly sentido: 'ENTRADA' | 'SAIDA';
  readonly placa: string | null;
  readonly corLida: string | null;
  readonly categoriaLida: string | null;
  readonly tipo: string;
  readonly acao: string;
  readonly motivos: readonly { readonly codigo: string; readonly mensagem: string }[];
  readonly unidadeId: string | null;
  readonly portaoId: string | null;
  readonly confianca: number | null;
  readonly camera: string | null;
  readonly estadoDoPortao: string | null;
}

export interface Veiculo {
  readonly id: string;
  readonly placa: string;
  readonly cor: string | null;
  readonly categoria: string | null;
  readonly situacao: string;
  readonly unidadeId: string;
  readonly bloqueadoAte: string | null;
  readonly bloqueioPermanente: boolean;
  readonly observacoes?: string | null;
  readonly marca?: string | null;
  readonly modelo?: string | null;
}

/** `GET /condominios/:id/posso`: o que esta pessoa pode fazer, com as regras. */
export interface Posso extends RegrasDoCondominio {
  readonly gestao: boolean;
  readonly portaria: boolean;
  /** Só para morador: o limite da unidade dele, já descontado o que usou. */
  readonly unidades: readonly {
    readonly unidadeId: string;
    readonly limite: number | null;
    readonly usados: number;
    readonly cabem: number | null;
    readonly origem: 'SEM_LIMITE' | 'CONDOMINIO' | 'EXCECAO_DA_UNIDADE';
  }[];
}

export interface Unidade {
  readonly id: string;
  readonly bloco: string | null;
  readonly numero: string;
  readonly situacao: string;
  /**
   * Exceção de limite de carros desta unidade. Só vem para a gestão, e só
   * para leitura: quem muda é a plataforma.
   */
  readonly limiteDeVeiculos?: number | null;
}

export interface Morador {
  readonly id: string;
  readonly nome?: string;
  readonly situacao: string;
  readonly tipo: string;
  readonly unidadeId: string;
  readonly usuario?: { readonly nome: string; readonly email: string } | null;
}

export interface Liberacao {
  readonly id: string;
  readonly placa: string | null;
  readonly de: string;
  readonly ate: string;
  readonly canceladaEm: string | null;
  readonly unidadeId: string;
  readonly nomeDoVisitante?: string | null;
  readonly entregueEm?: string | null;
}

export interface Registro {
  readonly id: string;
  readonly criadoEm: string;
  readonly acao: string;
  readonly autorId: string | null;
  readonly entidade: string | null;
  readonly entidadeId: string | null;
  readonly antes: unknown;
  readonly depois: unknown;
  readonly ip: string | null;
  readonly condominioId?: string | null;
}

export interface Portao {
  readonly id: string;
  readonly nome: string;
  readonly sentido: string;
  readonly ativo: boolean;
  /** A central abre sozinha pelo laço: o software só registra a passagem. */
  readonly abrePeloLaco: boolean;
}

export interface PessoaDaPortaria {
  readonly id: string;
  readonly nome: string;
  readonly email: string;
  readonly papeis: readonly string[];
  readonly senhaDefinidaEm: string | null;
}

export interface Equipamentos {
  readonly portoes: readonly {
    readonly id: string;
    readonly nome: string;
    readonly sentido: string;
    readonly ativo: boolean;
    readonly abrePeloLaco: boolean;
    readonly ultimo: { readonly estado: string; readonly codigo: string; readonly mensagem: string; readonly gravidade: string; readonly em: string } | null;
  }[];
  readonly equipamentos: readonly { readonly equipamento: string; readonly nome: string; readonly situacao: string; readonly mensagem: string; readonly em: string }[];
  readonly servidores: readonly {
    readonly id: string;
    readonly nome: string;
    readonly ultimoContatoEm: string | null;
    readonly versaoAplicada: number;
    readonly versaoDoSoftware: string | null;
    readonly inventario: Inventario | null;
    readonly inventarioEm: string | null;
  }[];
}

const q = (p: Record<string, string | number | undefined>) => {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== '') u.set(k, String(v));
  const s = u.toString();
  return s.length > 0 ? `?${s}` : '';
};

export const api = {
  // --- conta ---
  entrar: (email: string, senha: string) => pedir<Login>('auth/entrar', { metodo: 'POST', corpo: { email, senha } }),
  mfa: (desafio: string, codigo: string) => pedir<Login>('auth/mfa', { metodo: 'POST', corpo: { desafio, codigo } }),
  configurarMfa: (desafio: string) => pedir<{ segredo: string; url: string }>('auth/mfa/configurar', { metodo: 'POST', corpo: { desafio } }),
  ativarMfa: (desafio: string, codigo: string) => pedir<Login>('auth/mfa/ativar', { metodo: 'POST', corpo: { desafio, codigo } }),
  sair: () => pedir<unknown>('auth/sair', { metodo: 'POST' }),
  eu: () => pedir<Eu>('auth/eu'),
  meusCondominios: () => pedir<CondominioDaLista[]>('eu/condominios'),
  notificacoes: () => pedir<{ id: string; tipo: string; titulo: string; corpo: string; prioridade: string; criadoEm: string; lidaEm: string | null }[]>('eu/notificacoes'),
  marcarLida: (id: string) => pedir<unknown>(`eu/notificacoes/${id}/lida`, { metodo: 'POST' }),

  // --- plataforma ---
  visaoGeral: () => pedir<LinhaDaVisaoGeral[]>('plataforma/visao-geral'),
  condominios: () => pedir<CondominioDaLista[]>('plataforma/condominios'),
  criarCondominio: (nome: string, fuso: string) => pedir<CondominioDaLista>('plataforma/condominios', { metodo: 'POST', corpo: { nome, fuso } }),
  alterarSituacao: (id: string, situacao: string, motivo: string) =>
    pedir<CondominioDaLista>(`plataforma/condominios/${id}`, { metodo: 'PATCH', corpo: { situacao, motivo } }),
  criarUsuario: (condominioId: string, email: string, nome: string, papel: string) =>
    pedir<{ usuarioId: string; papel: string; senhaInicial?: string }>(`plataforma/condominios/${condominioId}/usuarios`, {
      metodo: 'POST',
      corpo: { email, nome, papel },
    }),
  servidores: (condominioId: string) =>
    pedir<{ id: string; nome: string; inscritoEm: string | null; revogadoEm: string | null; ultimoContatoEm: string | null; versaoAplicada: number }[]>(
      `plataforma/condominios/${condominioId}/servidores-locais`,
    ),
  criarServidor: (condominioId: string, nome: string) =>
    pedir<{ servidorLocalId: string; token: string; expiraEm: string }>(`plataforma/condominios/${condominioId}/servidores-locais`, {
      metodo: 'POST',
      corpo: { nome },
    }),
  revogarServidor: (id: string) => pedir<unknown>(`plataforma/servidores-locais/${id}/revogar`, { metodo: 'POST' }),
  /** Portão é instalação e entra no contrato: só a plataforma cadastra. */
  portoesDaPlataforma: (condominioId: string) => pedir<Portao[]>(`plataforma/condominios/${condominioId}/portoes`),
  alterarPortao: (condominioId: string, portaoId: string, mudanca: { nome?: string; ativo?: boolean }) =>
    pedir<unknown>(`plataforma/condominios/${condominioId}/portoes/${portaoId}`, { metodo: 'PATCH', corpo: mudanca }),
  criarPortao: (condominioId: string, nome: string, sentido: string, abrePeloLaco: boolean) =>
    pedir<Portao>(`plataforma/condominios/${condominioId}/portoes`, { metodo: 'POST', corpo: { nome, sentido, abrePeloLaco } }),
  auditoriaDaPlataforma: () => pedir<Registro[]>('plataforma/auditoria'),

  // --- condomínio ---
  painel: (c: string) => pedir<Painel>(`condominios/${c}/painel`),
  equipamentos: (c: string) => pedir<Equipamentos>(`condominios/${c}/equipamentos`),
  unidades: (c: string) => pedir<Unidade[]>(`condominios/${c}/unidades`),
  /**
   * As regras deste condomínio, com os números prontos. Rota que já existia
   * para o aplicativo não oferecer botão que vai dar erro; o painel usa a
   * mesma para mostrar cada regra na tela em que ela vale.
   */
  posso: (c: string) => pedir<Posso>(`condominios/${c}/posso`),
  criarUnidade: (c: string, bloco: string | null, numero: string) =>
    pedir<Unidade>(`condominios/${c}/unidades`, { metodo: 'POST', corpo: { bloco, numero } }),
  alterarUnidade: (c: string, id: string, situacao: string) =>
    pedir<Unidade>(`condominios/${c}/unidades/${id}`, { metodo: 'PATCH', corpo: { situacao } }),
  moradores: (c: string) => pedir<Morador[]>(`condominios/${c}/moradores`),

  // --- pedidos de cadastro (autocadastro do morador) ---------------------
  pedidos: (c: string, situacao = 'PENDENTE') =>
    pedir<PedidoDeCadastro[]>(`condominios/${c}/pedidos?situacao=${situacao}`),
  aprovarPedido: (c: string, id: string, unidadeId?: string) =>
    pedir<unknown>(`condominios/${c}/pedidos/${id}/aprovar`, { metodo: 'POST', corpo: unidadeId != null ? { unidadeId } : {} }),
  recusarPedido: (c: string, id: string, motivo: string) =>
    pedir<unknown>(`condominios/${c}/pedidos/${id}/recusar`, { metodo: 'POST', corpo: { motivo } }),
  codigoDeEntrada: (c: string) => pedir<CodigoDeEntrada>(`condominios/${c}/codigo-de-entrada`),
  /** O QR vem da própria API: o código não sai da rede para virar desenho. */
  qrDoConvite: (c: string) => pedir<string>(`condominios/${c}/codigo-de-entrada/qr.svg`, { texto: true }),
  girarCodigo: (c: string, diasDeValidade: number | null = 30, usos: number | null = null) =>
    pedir<{ codigo: string; link: string | null }>(`condominios/${c}/codigo-de-entrada`, {
      metodo: 'POST',
      corpo: { diasDeValidade, usos },
    }),
  abrirPedidos: (c: string, pedidosAbertos: boolean) =>
    pedir<{ pedidosAbertos: boolean }>(`condominios/${c}/codigo-de-entrada/abertura`, { metodo: 'POST', corpo: { pedidosAbertos } }),
  criarMorador: (c: string, corpo: { unidadeId: string; nome: string; email: string; tipo: string }) =>
    pedir<{ id: string; senhaInicial?: string }>(`condominios/${c}/moradores`, { metodo: 'POST', corpo }),
  alterarMorador: (c: string, id: string, situacao: string) =>
    pedir<Morador>(`condominios/${c}/moradores/${id}`, { metodo: 'PATCH', corpo: { situacao } }),
  veiculos: (c: string) => pedir<Veiculo[]>(`condominios/${c}/veiculos`),
  criarVeiculo: (c: string, corpo: Record<string, unknown>) => pedir<Veiculo>(`condominios/${c}/veiculos`, { metodo: 'POST', corpo }),
  acaoNoVeiculo: (c: string, id: string, acao: string, corpo: Record<string, unknown> = {}) =>
    pedir<Veiculo>(`condominios/${c}/veiculos/${id}/${acao}`, { metodo: 'POST', corpo }),
  visitantes: (c: string) => pedir<Liberacao[]>(`condominios/${c}/visitantes`),
  cancelarVisitante: (c: string, id: string) => pedir<unknown>(`condominios/${c}/visitantes/${id}/cancelar`, { metodo: 'POST' }),
  acessos: (c: string, f: Record<string, string | number | undefined> = {}) => pedir<Acesso[]>(`condominios/${c}/acessos${q({ limite: 200, ...f })}`),
  acessosCsv: (c: string, f: Record<string, string | number | undefined> = {}) =>
    pedir<string>(`condominios/${c}/acessos.csv${q(f)}`, { texto: true }),
  auditoria: (c: string) => pedir<Registro[]>(`condominios/${c}/auditoria`),
  configuracao: (c: string) => pedir<Record<string, unknown>>(`condominios/${c}/configuracao`),
  /** A configuração é alterada pela PLATAFORMA, com a origem do pedido. */
  configuracaoDaPlataforma: (c: string) =>
    pedir<{ nome: string; configuracao: Record<string, unknown> }>(`plataforma/condominios/${c}/configuracao`),
  salvarConfiguracaoDaPlataforma: (c: string, configuracao: Record<string, unknown>, pedidoPor: string) =>
    pedir<unknown>(`plataforma/condominios/${c}/configuracao`, { metodo: 'PUT', corpo: { configuracao, pedidoPor } }),
  salvarConfiguracao: (c: string, corpo: Record<string, unknown>) =>
    pedir<Record<string, unknown>>(`condominios/${c}/configuracao`, { metodo: 'PUT', corpo }),
  /** Só leitura para a gestão: quem cadastra portão é a plataforma. */
  portoes: (c: string) => pedir<Portao[]>(`condominios/${c}/portoes`),
  pessoasDaPortaria: (c: string) => pedir<PessoaDaPortaria[]>(`condominios/${c}/portaria/usuarios`),
  definirSenhaDaPortaria: (c: string, usuarioId: string, senha?: string) =>
    pedir<{ usuarioId: string; nome: string; senha?: string }>(`condominios/${c}/portaria/usuarios/${usuarioId}/senha`, {
      metodo: 'PUT',
      corpo: senha != null ? { senha } : {},
    }),
  revogarSenhaDaPortaria: (c: string, usuarioId: string) =>
    pedir<unknown>(`condominios/${c}/portaria/usuarios/${usuarioId}/senha`, { metodo: 'DELETE' }),
};
