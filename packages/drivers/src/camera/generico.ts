/**
 * Driver genérico: o NOSSO contrato de evento de placa.
 *
 * É o formato que o simulador usa e o alvo para qualquer câmera ou integração
 * que a gente mesmo escreva (um script na borda, um gateway Wiegand). Uma
 * câmera que não fale isto ganha o seu próprio driver.
 *
 * POST /camera/generico
 * {
 *   "id": "evt-1024",                  obrigatório: idempotência
 *   "em": "2026-12-10T12:00:00-03:00", opcional: senão vale a chegada
 *   "placa": "ABC1D23",                null = veículo sem placa legível
 *   "confianca": 0.95,                 0 a 1; ausente = tratada como baixa
 *   "caracteres": [{ "caractere": "A", "confianca": 0.99 }, ...],
 *   "cor": "prata", "categoria": "carro", "marcaModelo": "Fiat Argo",
 *   "larguraDaPlacaPx": 180, "nitidez": 0.8, "luminancia": 0.7,
 *   "infravermelho": false, "viatura": false,
 *   "imagem": "http://192.168.1.50/snap/1024.jpg"
 * }
 */

import type { QuadroDeCaptura } from '@sg/reconhecimento';
import { z } from 'zod';

import { type ContextoDaCamera, type DriverDeCamera, type Traducao, instante } from './tipos.js';

export const eventoGenericoSchema = z.object({
  id: z.string().min(1).max(120),
  em: z.string().max(40).optional(),
  placa: z.string().max(20).nullish(),
  confianca: z.number().min(0).max(1).nullish(),
  caracteres: z
    .array(z.object({ caractere: z.string().min(1).max(4), confianca: z.number().min(0).max(1) }))
    .max(12)
    .nullish(),
  cor: z.string().max(40).nullish(),
  categoria: z.string().max(40).nullish(),
  marcaModelo: z.string().max(80).nullish(),
  larguraDaPlacaPx: z.number().min(0).max(10_000).nullish(),
  nitidez: z.number().min(0).max(1).nullish(),
  luminancia: z.number().min(0).max(1).nullish(),
  infravermelho: z.boolean().nullish(),
  viatura: z.boolean().nullish(),
  imagem: z.string().max(500).nullish(),
});

export type EventoGenerico = z.infer<typeof eventoGenericoSchema>;

export const cameraGenerica: DriverDeCamera = {
  nome: 'generico',
  descricao: 'Contrato próprio do SmartGate (simulador, scripts de borda, gateways).',
  traduzir(corpo: unknown, ctx: ContextoDaCamera): Traducao {
    const r = eventoGenericoSchema.safeParse(corpo);
    if (!r.success) {
      return { tipo: 'erro', motivo: `evento fora do contrato: ${r.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}` };
    }
    const e = r.data;
    const quadro: QuadroDeCaptura = {
      id: `${ctx.nome}:${e.id}`,
      camera: ctx.nome,
      portaoId: ctx.portaoId,
      sentido: ctx.sentido,
      em: instante(e.em, ctx.recebidoEm),
      placaBruta: e.placa ?? null,
      confianca: e.confianca ?? null,
      caracteres: e.caracteres ?? null,
      corBruta: e.cor ?? null,
      categoriaBruta: e.categoria ?? null,
      marcaModelo: e.marcaModelo ?? null,
      metricas: {
        larguraDaPlacaPx: e.larguraDaPlacaPx ?? null,
        nitidez: e.nitidez ?? null,
        luminancia: e.luminancia ?? null,
      },
      infravermelho: e.infravermelho ?? ctx.infravermelhoPadrao ?? false,
      viaturaDetectada: e.viatura ?? false,
      imagem: e.imagem ?? null,
    };
    return { tipo: 'quadro', quadro };
  },
};
