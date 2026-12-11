/**
 * Controladora genérica por HTTP: o NOSSO contrato de placa de relé.
 *
 * É o alvo para qualquer placa de relé de rede (as de 2, 4 ou 8 saídas que se
 * usa em portaria), com um firmware ou um script nosso na frente. Uma
 * controladora que não fale isto ganha o seu próprio driver.
 *
 * Duas chamadas, e nada além:
 *
 *   POST {endereco}/pulso   { "saida": 1, "duracaoMs": 400 }
 *   200  { "ok": true }
 *     Fecha o contato da saída e abre de novo depois de `duracaoMs`. É
 *     RESPONSABILIDADE DO EQUIPAMENTO soltar o relé sozinho, mesmo se a rede
 *     cair no meio: é a última barreira contra relé preso acionado.
 *
 *   GET  {endereco}/entradas
 *   200  { "posicao": "FECHADO", "laco": true, "fotocelula": "LIVRE",
 *          "borda": false, "falha": false, "emergencia": false, "manual": false }
 *     Campo ausente ou `null` = este equipamento não tem esse sensor.
 *
 * Autenticação: cabeçalho `authorization: Bearer <segredo>`, quando houver
 * segredo configurado (variável de ambiente, nunca no código).
 */

import type { EntradasDoPortao } from '@sg/portao';
import { z } from 'zod';

import { type ContextoDaControladora, type DriverDeControladora, FalhaDaControladora } from './tipos.js';

export const entradasDoReleSchema = z.object({
  posicao: z.enum(['ABERTO', 'FECHADO', 'INTERMEDIARIO']).nullish(),
  laco: z.boolean().nullish(),
  fotocelula: z.enum(['LIVRE', 'INTERROMPIDA']).nullish(),
  borda: z.boolean().nullish(),
  falha: z.boolean().nullish(),
  emergencia: z.boolean().nullish(),
  manual: z.boolean().nullish(),
});

const NOME = 'rele-http';

function cabecalhos(ctx: ContextoDaControladora): Record<string, string> {
  return {
    'content-type': 'application/json',
    ...(ctx.segredo != null && ctx.segredo !== '' ? { authorization: `Bearer ${ctx.segredo}` } : {}),
  };
}

/** `null` quando o equipamento não informa; `undefined` nunca sai daqui. */
function ou<T>(v: T | null | undefined): T | null {
  return v ?? null;
}

export const controladoraReleHttp: DriverDeControladora = {
  nome: NOME,
  descricao: 'Placa de relé de rede falando o contrato HTTP do SmartGate',
  verificado: true,

  async pulsar(ctx, duracaoMs) {
    const buscar = ctx.buscar ?? fetch;
    let r: Response;
    try {
      r = await buscar(new URL('/pulso', ctx.endereco), {
        method: 'POST',
        headers: cabecalhos(ctx),
        body: JSON.stringify({ saida: ctx.saida, duracaoMs }),
        signal: AbortSignal.timeout(ctx.prazoMs ?? 2_000),
      });
    } catch (e: unknown) {
      throw new FalhaDaControladora(NOME, e instanceof Error ? e.message : 'não foi possível falar com a controladora');
    }
    if (!r.ok) throw new FalhaDaControladora(NOME, `a controladora respondeu ${r.status}`);
  },

  async ler(ctx): Promise<Partial<EntradasDoPortao>> {
    const buscar = ctx.buscar ?? fetch;
    let r: Response;
    try {
      r = await buscar(new URL('/entradas', ctx.endereco), {
        method: 'GET',
        headers: cabecalhos(ctx),
        signal: AbortSignal.timeout(ctx.prazoMs ?? 2_000),
      });
    } catch (e: unknown) {
      throw new FalhaDaControladora(NOME, e instanceof Error ? e.message : 'não foi possível falar com a controladora');
    }
    if (!r.ok) throw new FalhaDaControladora(NOME, `a controladora respondeu ${r.status}`);
    const v = entradasDoReleSchema.safeParse(await r.json().catch(() => null));
    if (!v.success) throw new FalhaDaControladora(NOME, 'resposta da controladora fora do contrato');
    const d = v.data;
    return {
      posicao: ou(d.posicao),
      laco: ou(d.laco),
      fotocelula: ou(d.fotocelula),
      borda: ou(d.borda),
      falha: ou(d.falha),
      emergencia: ou(d.emergencia),
      manual: ou(d.manual),
    };
  },
};
