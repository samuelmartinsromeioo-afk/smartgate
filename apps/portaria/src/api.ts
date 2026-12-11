/**
 * Conversa com o servidor local — o mesmo que entregou esta tela.
 *
 * Nada aqui tem endereço: todo caminho é relativo, porque a portaria fala com
 * quem a serviu. É o que faz a tela funcionar sem internet.
 *
 * Duas coisas que todo pedido carrega:
 *  - `x-smartgate-portaria`, o cabeçalho próprio que o servidor exige em tudo
 *    que muda algo (anti-CSRF: outro site não consegue mandá-lo sem CORS);
 *  - `credentials: same-origin`, para o cookie da sessão ir junto.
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

  get semSessao(): boolean {
    return this.status === 401;
  }
}

async function pedir<T>(caminho: string, opcoes: { metodo?: string; corpo?: unknown } = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(caminho.startsWith('/') ? caminho : `/${caminho}`, {
      method: opcoes.metodo ?? 'GET',
      credentials: 'same-origin',
      headers: {
        'x-smartgate-portaria': '1',
        ...(opcoes.corpo !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      ...(opcoes.corpo !== undefined ? { body: JSON.stringify(opcoes.corpo) } : {}),
    });
  } catch {
    // O servidor da portaria está na mesma rede: se nem ele responde, o
    // problema é local, e dizer "sem internet" confundiria.
    throw new ErroDaApi(0, 'Sem resposta do servidor do condomínio. Confira o cabo de rede e chame o suporte.');
  }
  const texto = await r.text();
  const corpo: unknown = texto.length > 0 ? JSON.parse(texto) : {};
  const dados = corpo as { erro?: string; codigo?: string };
  if (!r.ok) throw new ErroDaApi(r.status, dados.erro ?? `Falha ${r.status}`, dados.codigo);
  return corpo as T;
}

export interface Pessoa {
  readonly id: string;
  readonly nome: string;
  readonly papel: 'PORTEIRO' | 'SINDICO' | 'ADMIN_CONDOMINIO';
}

export interface Caso {
  readonly id: string;
  readonly em: string;
  readonly vencEm: string;
  readonly camera: string;
  readonly portaoId: string | null;
  readonly sentido: 'ENTRADA' | 'SAIDA';
  readonly placa: string | null;
  readonly tipo: string;
  readonly motivos: readonly string[];
  readonly codigos: readonly string[];
  readonly confianca: number;
  readonly quadros: number;
  readonly quadrosLegiveis: number;
  readonly cor: string | null;
  readonly corConfiavel: boolean;
  readonly categoria: string | null;
  readonly imagem: string | null;
}

export interface EstadoDoPortao {
  /** Identifica o portão nos comandos (`unico` quando o condomínio tem um). */
  readonly chave: string;
  readonly portaoId: string | null;
  readonly nome: string;
  readonly estado: string;
  readonly muda: boolean;
}

export interface Estado {
  readonly pessoa: Pessoa;
  readonly condominio: string | null;
  readonly nuvem: { readonly conectado: boolean; readonly versaoDoPacote: number; readonly ultimaSincronizacao: string | null };
  readonly portoes: readonly EstadoDoPortao[];
  readonly fila: readonly Caso[];
  readonly resolvidos: readonly { readonly id: string; readonly em: string; readonly placa: string | null; readonly desfecho: string; readonly quem: string | null }[];
}

export interface Visitante {
  readonly id: string;
  readonly placa: string;
  readonly cor: string | null;
  readonly categoria: string | null;
  readonly de: string;
  readonly ate: string;
  readonly unidadeId: string;
  readonly valeAgora: boolean;
}

/** Resposta de uma ação que pode ter sido recusada pelo portão. */
export interface RespostaDoPortao {
  readonly ok?: boolean;
  readonly portao?: { readonly ok: boolean; readonly codigo?: string; readonly mensagem?: string } | null;
}

export const api = {
  pessoas: () => pedir<{ pessoas: Pessoa[] }>('portaria/pessoas'),
  entrar: (usuarioId: string, senha: string) =>
    pedir<{ pessoa: Pessoa; expiraEm: string }>('portaria/entrar', { metodo: 'POST', corpo: { usuarioId, senha } }),
  sair: () => pedir<unknown>('portaria/sair', { metodo: 'POST' }),
  estado: () => pedir<Estado>('portaria/estado'),
  visitantes: () => pedir<{ visitantes: Visitante[] }>('portaria/visitantes'),
  confirmar: (id: string, motivo: string) =>
    pedir<RespostaDoPortao>(`portaria/casos/${encodeURIComponent(id)}/confirmar`, { metodo: 'POST', corpo: { motivo } }),
  negar: (id: string, motivo: string) =>
    pedir<RespostaDoPortao>(`portaria/casos/${encodeURIComponent(id)}/negar`, { metodo: 'POST', corpo: { motivo } }),
  abrirPortao: (chave: string, motivo: string) =>
    pedir<RespostaDoPortao>(`portaria/portoes/${encodeURIComponent(chave)}/abrir`, { metodo: 'POST', corpo: { motivo } }),
  bloquearPortao: (chave: string, motivo: string) =>
    pedir<RespostaDoPortao>(`portaria/portoes/${encodeURIComponent(chave)}/bloquear`, { metodo: 'POST', corpo: { motivo } }),
  liberarPortao: (chave: string, motivo: string) =>
    pedir<RespostaDoPortao>(`portaria/portoes/${encodeURIComponent(chave)}/liberar`, { metodo: 'POST', corpo: { motivo } }),
  limparFalha: (chave: string, motivo: string) =>
    pedir<RespostaDoPortao>(`portaria/portoes/${encodeURIComponent(chave)}/limpar-falha`, { metodo: 'POST', corpo: { motivo } }),
  bloquearPlaca: (placa: string, motivo: string, horas: number) =>
    pedir<{ placa: string; validoAte: string }>('portaria/placas/bloquear', { metodo: 'POST', corpo: { placa, motivo, horas } }),
  liberarPlaca: (placa: string, motivo: string, horas: number) =>
    pedir<{ placa: string; validoAte: string }>('portaria/placas/liberar', { metodo: 'POST', corpo: { placa, motivo, horas } }),
};
