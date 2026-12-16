/**
 * Cliente da API da nuvem.
 *
 * Duas coisas acontecem aqui e em nenhum outro lugar:
 *   1. renovação automática — um 401 dispara UMA renovação e repete o pedido
 *      uma vez; se nem assim, a sessão acabou;
 *   2. tradução de falha em frase de gente (ver erros.ts).
 *
 * Nada de placa, nome ou e-mail vai para o console, nem em desenvolvimento:
 * `console.log` do Metro aparece no terminal e fica no histórico de quem está
 * ao lado.
 */
import { ErroDaApi, erroDaResposta, erroDeRede } from './erros';
import { Sessao, cofreDoAparelho } from './sessao';

/** Vem de EXPO_PUBLIC_API_URL (ver .env.example e docs/31). */
export const ENDERECO_DA_API = (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/+$/, '');

export const SEM_ENDERECO =
  'O aplicativo não sabe o endereço do servidor. Quem instalou precisa informar o endereço da API.';

export interface Resposta<T> {
  readonly status: number;
  readonly corpo: T;
}

type Metodo = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface Pedido {
  readonly metodo?: Metodo;
  readonly corpo?: unknown;
  /** Rota pública: não manda token e não tenta renovar (ex.: /auth/entrar). */
  readonly publico?: boolean;
}

/** Trocado nos testes por um `fetch` de mentira. */
export type Buscador = typeof fetch;

export class Cliente {
  readonly sessao: Sessao;

  constructor(
    private readonly endereco: string = ENDERECO_DA_API,
    private readonly buscar: Buscador = fetch,
    cofre = cofreDoAparelho,
  ) {
    this.sessao = new Sessao(cofre, async (renovacao) => {
      const r = await this.cru('/auth/renovar', { metodo: 'POST', corpo: { renovacao }, publico: true });
      if (r.status !== 200) return null;
      const c = r.corpo as { etapa?: string; acesso?: string; renovacao?: string };
      if (c.etapa !== 'PRONTO' || typeof c.acesso !== 'string' || typeof c.renovacao !== 'string') return null;
      return { acesso: c.acesso, renovacao: c.renovacao };
    });
  }

  temEndereco(): boolean {
    return this.endereco !== '';
  }

  /** Pede, renova uma vez se precisar, e devolve o corpo já conferido. */
  async pedir<T>(rota: string, pedido: Pedido = {}): Promise<T> {
    if (!this.temEndereco()) throw new ErroDaApi(SEM_ENDERECO, null, 'SEM_ENDERECO', false);

    let r = await this.cru(rota, pedido);
    if (r.status === 401 && pedido.publico !== true) {
      const novo = await this.sessao.renovar();
      if (novo != null) r = await this.cru(rota, pedido);
    }
    if (r.status < 200 || r.status >= 300) throw erroDaResposta(r.status, r.corpo);
    return r.corpo as T;
  }

  private async cru(rota: string, pedido: Pedido): Promise<Resposta<unknown>> {
    const token = pedido.publico === true ? null : this.sessao.tokenDeAcesso();
    let resposta: Awaited<ReturnType<Buscador>>;
    try {
      resposta = await this.buscar(`${this.endereco}${rota}`, {
        method: pedido.metodo ?? 'GET',
        headers: {
          accept: 'application/json',
          ...(pedido.corpo !== undefined ? { 'content-type': 'application/json' } : {}),
          ...(token != null ? { authorization: `Bearer ${token}` } : {}),
        },
        ...(pedido.corpo !== undefined ? { body: JSON.stringify(pedido.corpo) } : {}),
      });
    } catch {
      // Falha de rede não traz status. Não registramos o erro: a mensagem do
      // `fetch` pode trazer a URL inteira, e a URL tem o endereço do condomínio.
      throw erroDeRede();
    }

    const texto = await resposta.text();
    let corpo: unknown = null;
    if (texto !== '') {
      try {
        corpo = JSON.parse(texto);
      } catch {
        // 502 de proxy costuma devolver HTML. Para a pessoa, é "fora do ar".
        corpo = null;
      }
    }
    return { status: resposta.status, corpo };
  }
}
