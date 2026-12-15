/**
 * Cliente da API, do lado do morador.
 *
 * Mesmas duas decisões do painel, pelo mesmo motivo: o token de acesso fica
 * só na memória (15 min) e a renovação é um cookie `HttpOnly` que este código
 * nunca vê. Num aparelho compartilhado ou perdido, não há token de 30 dias
 * largado no armazenamento do navegador.
 */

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

interface Opcoes {
  readonly metodo?: string;
  readonly corpo?: unknown;
  readonly jaRenovou?: boolean;
}

async function pedir<T>(caminho: string, o: Opcoes = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`/${caminho}`, {
      method: o.metodo ?? 'GET',
      credentials: 'same-origin',
      headers: {
        ...(acesso != null ? { authorization: `Bearer ${acesso}` } : {}),
        ...(o.corpo !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      ...(o.corpo !== undefined ? { body: JSON.stringify(o.corpo) } : {}),
    });
  } catch {
    throw new ErroDaApi(0, 'Sem internet. Tente de novo quando a conexão voltar.');
  }
  if (r.status === 401 && o.jaRenovou !== true && caminho !== 'auth/renovar') {
    if (await renovar()) return pedir<T>(caminho, { ...o, jaRenovou: true });
    acesso = null;
    aoPerderSessao?.();
    throw new ErroDaApi(401, 'A sua sessão terminou. Entre de novo.', 'SEM_SESSAO');
  }
  const texto = await r.text();
  const corpo: unknown = texto.length > 0 ? JSON.parse(texto) : {};
  if (!r.ok) {
    const d = corpo as { mensagem?: string; erro?: string; message?: string; codigo?: string };
    throw new ErroDaApi(r.status, d.mensagem ?? d.erro ?? d.message ?? `Falha ${r.status}`, d.codigo);
  }
  return corpo as T;
}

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

export interface UnidadeDoMorador {
  readonly moradorId: string;
  readonly tipo: 'TITULAR' | 'DEPENDENTE';
  readonly id: string;
  readonly bloco: string | null;
  readonly numero: string;
  readonly situacao: string;
}

export interface MeuCondominio {
  readonly id: string;
  readonly nome: string;
  readonly papeis: readonly string[];
  readonly unidades: readonly UnidadeDoMorador[];
}

export interface MeuVeiculo {
  readonly id: string;
  readonly placa: string;
  readonly cor: string | null;
  readonly marca?: string | null;
  readonly modelo?: string | null;
  readonly categoria: string | null;
  readonly situacao: string;
  readonly unidadeId: string;
  readonly bloqueioPermanente: boolean;
  readonly bloqueadoAte: string | null;
  readonly avisarMe?: boolean;
}

export interface MinhaLiberacao {
  readonly id: string;
  readonly placa: string | null;
  readonly nome?: string | null;
  readonly cor: string | null;
  readonly categoria: string | null;
  readonly de: string;
  readonly ate: string;
  readonly situacao?: string;
  readonly naPortaria?: boolean;
  readonly canceladaEm: string | null;
  readonly unidadeId: string;
}

export interface MeuAcesso {
  readonly id: string;
  readonly ocorridoEm: string;
  readonly sentido: 'ENTRADA' | 'SAIDA';
  readonly placa: string | null;
  readonly tipo: string;
  readonly acao: string;
  readonly motivos: readonly { readonly codigo: string; readonly mensagem: string }[];
}

export interface Aviso {
  readonly id: string;
  readonly tipo: string;
  readonly titulo: string;
  readonly corpo: string;
  readonly prioridade: string;
  readonly criadaEm: string;
  readonly lidaEm: string | null;
}

export type Preferencias = Record<string, boolean>;

/** O login pode pedir código de duas etapas antes de terminar. */
export interface Login {
  readonly etapa: string;
  readonly acesso?: string;
  readonly desafio?: string;
  readonly codigosDeRecuperacao?: readonly string[];
}

export const api = {
  entrar: (email: string, senha: string) => pedir<Login>('auth/entrar', { metodo: 'POST', corpo: { email, senha } }),
  mfa: (desafio: string, codigo: string) =>
    pedir<Login>('auth/mfa', { metodo: 'POST', corpo: { desafio, codigo } }),
  sair: () => pedir<unknown>('auth/sair', { metodo: 'POST' }),
  eu: () => pedir<{ id: string; nome: string; email: string; mfaAtivo: boolean }>('auth/eu'),
  condominios: () => pedir<MeuCondominio[]>('eu/condominios'),
  avisos: () => pedir<Aviso[]>('eu/notificacoes'),
  marcarLido: (id: string) => pedir<unknown>(`eu/notificacoes/${id}/lida`, { metodo: 'POST' }),
  preferencias: () => pedir<Preferencias>('eu/preferencias'),
  salvarPreferencias: (p: Preferencias) => pedir<Preferencias>('eu/preferencias', { metodo: 'PUT', corpo: p }),
  chaveDePush: () => pedir<{ chave: string | null }>('eu/push/chave'),
  registrarAparelho: (inscricao: { token: string; p256dh: string; auth: string }) =>
    pedir<unknown>('eu/dispositivos', { metodo: 'POST', corpo: { plataforma: 'WEB', ...inscricao } }),
  esquecerAparelho: (token: string) => pedir<unknown>('eu/dispositivos', { metodo: 'DELETE', corpo: { token } }),

  veiculos: (c: string) => pedir<MeuVeiculo[]>(`condominios/${c}/veiculos`),
  criarVeiculo: (c: string, corpo: Record<string, unknown>) => pedir<MeuVeiculo>(`condominios/${c}/veiculos`, { metodo: 'POST', corpo }),
  pedirAviso: (c: string, veiculoId: string) => pedir<unknown>(`condominios/${c}/veiculos/${veiculoId}/aviso`, { metodo: 'POST' }),
  tirarAviso: (c: string, veiculoId: string) => pedir<unknown>(`condominios/${c}/veiculos/${veiculoId}/aviso`, { metodo: 'DELETE' }),

  liberacoes: (c: string, periodo = 'vigentes') => pedir<MinhaLiberacao[]>(`condominios/${c}/visitantes?periodo=${periodo}`),
  liberar: (c: string, corpo: Record<string, unknown>) => pedir<MinhaLiberacao>(`condominios/${c}/visitantes`, { metodo: 'POST', corpo }),
  cancelarLiberacao: (c: string, id: string) => pedir<unknown>(`condominios/${c}/visitantes/${id}/cancelar`, { metodo: 'POST' }),
  encurtarLiberacao: (c: string, id: string, ate: string) =>
    pedir<MinhaLiberacao>(`condominios/${c}/visitantes/${id}`, { metodo: 'PATCH', corpo: { ate } }),

  acessos: (c: string, unidadeId?: string) =>
    pedir<MeuAcesso[]>(`condominios/${c}/acessos?limite=100${unidadeId != null ? `&unidadeId=${unidadeId}` : ''}`),

  configuracao: (c: string) => pedir<Record<string, unknown>>(`condominios/${c}/configuracao`),
  acionarEmergencia: (c: string, corpo: Record<string, unknown>) =>
    pedir<{ id: string; ate: string }>(`condominios/${c}/emergencias`, { metodo: 'POST', corpo }),
  emergencias: (c: string) => pedir<{ id: string; de: string; ate: string; tipo: string; encerradaEm: string | null }[]>(`condominios/${c}/emergencias`),
  encerrarEmergencia: (c: string, id: string) => pedir<unknown>(`condominios/${c}/emergencias/${id}/encerrar`, { metodo: 'POST' }),
};
