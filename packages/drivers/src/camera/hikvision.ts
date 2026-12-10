/**
 * Driver Hikvision ANPR (evento "HTTP Listening", corpo JSON).
 *
 * A câmera é configurada para avisar um servidor nosso
 * (`/ISAPI/Event/notification/httpHosts`) e manda o evento de placa com o
 * recorte e/ou a imagem completa.
 *   https://www.hikvision.com/content/dam/hikvision/uk/products/ip-/deepinview/anpr/ZatPark-Configuration-FAQ.pdf
 *
 * [NÃO VERIFICADO] Os nomes de campo abaixo vêm dessa documentação pública e
 * variam com modelo e firmware; alguns modelos mandam XML em multipart, não
 * JSON. Isto só vale depois de confirmado na bancada (Fase 5) com a câmera
 * comprada. Até lá, o caminho testado é o driver `generico`.
 *
 * Decisões de tradução, todas no lado seguro:
 *   - `confidenceLevel` vem de 0 a 100 → 0 a 1. Fora disso, é descartado;
 *   - sem confiança no evento, fica `null` (o reconhecimento trata como baixa);
 *   - evento que não é de placa é ignorado, não é erro.
 */

import type { QuadroDeCaptura } from '@sg/reconhecimento';
import { z } from 'zod';

import { type ContextoDaCamera, type DriverDeCamera, type Traducao, instante } from './tipos.js';

const anprSchema = z.object({
  licensePlate: z.string().max(20).nullish(),
  confidenceLevel: z.number().min(0).max(100).nullish(),
  vehicleType: z.string().max(40).nullish(),
  vehicleColor: z.string().max(40).nullish(),
  plateColor: z.string().max(40).nullish(),
  vehicleBrand: z.string().max(80).nullish(),
  /** Largura do recorte da placa, quando vem. */
  plateRect: z.object({ width: z.number().min(0).max(10_000).nullish() }).nullish(),
  picName: z.string().max(200).nullish(),
});

export const eventoHikvisionSchema = z.object({
  eventType: z.string().max(60).nullish(),
  dateTime: z.string().max(40).nullish(),
  channelID: z.union([z.number(), z.string()]).nullish(),
  /** Alguns firmwares usam `ANPR`, outros `AnprEvent`. */
  ANPR: anprSchema.nullish(),
  AnprEvent: anprSchema.nullish(),
});

export const cameraHikvision: DriverDeCamera = {
  nome: 'hikvision',
  descricao: 'Hikvision ANPR por HTTP Listening (JSON). NÃO VERIFICADO: confirmar na bancada.',
  traduzir(corpo: unknown, ctx: ContextoDaCamera): Traducao {
    const r = eventoHikvisionSchema.safeParse(corpo);
    if (!r.success) return { tipo: 'erro', motivo: 'evento não parece ser um ANPR da Hikvision em JSON' };
    const e = r.data;
    const anpr = e.ANPR ?? e.AnprEvent;
    if (anpr == null) return { tipo: 'ignorado', motivo: `evento "${e.eventType ?? 'sem tipo'}" sem dados de placa` };

    const em = instante(e.dateTime ?? undefined, ctx.recebidoEm);
    // Sem id próprio no corpo: a câmera não repete o mesmo nome de imagem no
    // mesmo instante, e o nome da imagem é o que ela usa para identificar o evento.
    const id = anpr.picName ?? `${e.channelID ?? '0'}:${em.toISOString()}:${anpr.licensePlate ?? 'sem-placa'}`;
    const placa = anpr.licensePlate?.trim();

    const quadro: QuadroDeCaptura = {
      id: `${ctx.nome}:${id}`,
      camera: ctx.nome,
      portaoId: ctx.portaoId,
      sentido: ctx.sentido,
      em,
      placaBruta: placa != null && placa.length > 0 ? placa : null,
      confianca: anpr.confidenceLevel == null ? null : anpr.confidenceLevel / 100,
      caracteres: null,
      corBruta: anpr.vehicleColor ?? null,
      categoriaBruta: anpr.vehicleType ?? null,
      marcaModelo: anpr.vehicleBrand ?? null,
      metricas: {
        larguraDaPlacaPx: anpr.plateRect?.width ?? null,
        // A câmera não informa nitidez nem luz neste evento.
        nitidez: null,
        luminancia: null,
      },
      infravermelho: ctx.infravermelhoPadrao ?? false,
      viaturaDetectada: false,
      imagem: anpr.picName ?? null,
    };
    return { tipo: 'quadro', quadro };
  },
};
