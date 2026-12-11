/**
 * Driver Control iD (linha iDAccess / iDBox), via API HTTP do equipamento.
 *
 * Por que este fabricante primeiro: foi a escolha da Fase 1 (docs/01 §5 e
 * docs/03) por ser o que o usuário já instala em BH, com documentação em
 * português e suporte local.
 *
 * [NÃO VERIFICADO] A sequência abaixo — `POST /login` devolvendo uma `session`,
 * e `POST /execute_actions` com a ação `set_relay` — vem da documentação
 * pública da API e MUDA entre linhas e versões de firmware (nome da ação,
 * nome dos parâmetros, se o tempo do relé vai em segundos ou milissegundos, e
 * se as entradas aparecem em `/get_system_information` ou num endpoint
 * próprio). Nada disto vale até ser confirmado na bancada com o equipamento
 * comprado, e por isso `verificado` é `false`: o servidor local RECUSA subir
 * com um driver não verificado se ninguém ligou `PERMITIR_CONTROLADORA_NAO_VERIFICADA`.
 *
 * O caminho testado de ponta a ponta é o `rele-http` (contrato nosso) e o
 * `simulada`. Este driver existe para a bancada ter de onde partir.
 *
 * Decisões de segurança, independentes do fabricante:
 *   - a sessão é renovada uma vez em caso de 401 e nada além: sem laço de
 *     login a cada erro;
 *   - o tempo do relé é o nosso pulso, com o teto do `@sg/portao` já aplicado
 *     por quem chama. O driver não inventa tempo nem usa "ficar acionado";
 *   - leitura de entradas que não dá para interpretar vira falha, não `false`.
 */

import type { EntradasDoPortao } from '@sg/portao';
import { z } from 'zod';

import { type ContextoDaControladora, type DriverDeControladora, FalhaDaControladora } from './tipos.js';

const NOME = 'controlid';

const loginSchema = z.object({ session: z.string().min(1).max(200) });

/** [NÃO VERIFICADO] Formato suposto da leitura das entradas do equipamento. */
const entradasSchema = z.object({
  /** 0 = contato aberto, 1 = fechado. Qual entrada é qual vem da configuração. */
  inputs: z.array(z.object({ id: z.number().int(), value: z.number().int().min(0).max(1) })).max(64),
});

/** Qual entrada física do equipamento corresponde a cada sensor nosso. */
export interface MapaDeEntradasControlId {
  readonly posicaoAberto?: number;
  readonly posicaoFechado?: number;
  readonly laco?: number;
  readonly fotocelula?: number;
  readonly borda?: number;
  readonly falha?: number;
  readonly emergencia?: number;
  readonly manual?: number;
}

const sessoes = new Map<string, string>();

async function pedir(ctx: ContextoDaControladora, caminho: string, corpo: unknown, sessao: string | null): Promise<Response> {
  const buscar = ctx.buscar ?? fetch;
  const url = new URL(caminho, ctx.endereco);
  if (sessao != null) url.searchParams.set('session', sessao);
  try {
    return await buscar(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(ctx.prazoMs ?? 2_000),
    });
  } catch (e: unknown) {
    throw new FalhaDaControladora(NOME, e instanceof Error ? e.message : 'não foi possível falar com a controladora');
  }
}

async function entrar(ctx: ContextoDaControladora): Promise<string> {
  if (ctx.segredo == null || ctx.segredo === '') throw new FalhaDaControladora(NOME, 'esta controladora exige segredo e nenhum foi configurado');
  const [login, senha] = ctx.segredo.includes(':') ? ctx.segredo.split(':', 2) : ['admin', ctx.segredo];
  const r = await pedir(ctx, '/login.fcgi', { login, password: senha }, null);
  if (!r.ok) throw new FalhaDaControladora(NOME, `login recusado pela controladora (${r.status})`);
  const v = loginSchema.safeParse(await r.json().catch(() => null));
  if (!v.success) throw new FalhaDaControladora(NOME, 'login da controladora respondeu fora do esperado');
  sessoes.set(ctx.endereco, v.data.session);
  return v.data.session;
}

/** Faz a chamada; se a sessão caiu (401/403), entra de novo UMA vez. */
async function comSessao(ctx: ContextoDaControladora, caminho: string, corpo: unknown): Promise<Response> {
  const sessao = sessoes.get(ctx.endereco) ?? (await entrar(ctx));
  const r = await pedir(ctx, caminho, corpo, sessao);
  if (r.status !== 401 && r.status !== 403) return r;
  sessoes.delete(ctx.endereco);
  return pedir(ctx, caminho, corpo, await entrar(ctx));
}

export function controladoraControlId(mapa: MapaDeEntradasControlId = {}): DriverDeControladora {
  return {
    nome: NOME,
    descricao: 'Control iD (iDAccess / iDBox) — [NÃO VERIFICADO], confirmar na bancada',
    verificado: false,

    async pulsar(ctx, duracaoMs) {
      const r = await comSessao(ctx, '/execute_actions.fcgi', {
        actions: [{ action: 'set_relay', parameters: `relay=${ctx.saida},value=1,timeout=${Math.round(duracaoMs)}` }],
      });
      if (!r.ok) throw new FalhaDaControladora(NOME, `a controladora recusou o comando (${r.status})`);
    },

    async ler(ctx): Promise<Partial<EntradasDoPortao>> {
      const r = await comSessao(ctx, '/get_inputs.fcgi', {});
      if (!r.ok) throw new FalhaDaControladora(NOME, `a controladora não devolveu as entradas (${r.status})`);
      const v = entradasSchema.safeParse(await r.json().catch(() => null));
      if (!v.success) throw new FalhaDaControladora(NOME, 'leitura de entradas fora do esperado');
      const valor = (id: number | undefined): boolean | null => {
        if (id == null) return null;
        const i = v.data.inputs.find((x) => x.id === id);
        return i == null ? null : i.value === 1;
      };
      const aberto = valor(mapa.posicaoAberto);
      const fechado = valor(mapa.posicaoFechado);
      const fotocelula = valor(mapa.fotocelula);
      return {
        // Os dois acionados ao mesmo tempo é defeito de sensor: não afirmamos nada.
        posicao:
          aberto === true && fechado !== true
            ? 'ABERTO'
            : fechado === true && aberto !== true
              ? 'FECHADO'
              : aberto === false && fechado === false
                ? 'INTERMEDIARIO'
                : null,
        laco: valor(mapa.laco),
        fotocelula: fotocelula == null ? null : fotocelula ? 'INTERROMPIDA' : 'LIVRE',
        borda: valor(mapa.borda),
        falha: valor(mapa.falha),
        emergencia: valor(mapa.emergencia),
        manual: valor(mapa.manual),
      };
    },
  };
}
