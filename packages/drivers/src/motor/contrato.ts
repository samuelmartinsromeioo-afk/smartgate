/**
 * Contrato da SEGUNDA leitura (serviço de reconhecimento).
 *
 * Desenho aprovado na Fase 1 (docs/01 §3): a leitura principal é a da própria
 * câmera; o servidor pede uma segunda opinião a um motor nosso, e as duas
 * precisam concordar para o portão abrir sozinho. Isso derruba o risco de uma
 * leitura errada sem custo de licença.
 *
 * O serviço é separado de propósito (processo e linguagem próprios, Python +
 * ONNX no plano): ele cai, e o condomínio continua funcionando — só passa a
 * faltar a segunda leitura, o que a regra já trata como dúvida.
 *
 *   POST {RECONHECIMENTO_URL}/ler
 *   { "imagem": "<url ou caminho>", "placaDaCamera": "ABC1D23" }
 *   200 { "placa": "ABC1D23", "confianca": 0.93, "cor": "prata",
 *         "categoria": "carro", "motor": "fast-alpr-0.3" }
 *   200 { "placa": null, "confianca": 0, "motor": "..." }   não achou placa
 *
 * `placaDaCamera` vai só para o log do serviço comparar depois; o motor NÃO
 * pode usá-la para "confirmar" a leitura — seria uma segunda opinião falsa.
 */

import { z } from 'zod';

export const pedidoDeLeituraSchema = z.object({
  imagem: z.string().min(1).max(500),
  placaDaCamera: z.string().max(20).nullish(),
});
export type PedidoDeLeitura = z.infer<typeof pedidoDeLeituraSchema>;

export const respostaDeLeituraSchema = z.object({
  placa: z.string().max(20).nullable(),
  confianca: z.number().min(0).max(1),
  cor: z.string().max(40).nullish(),
  categoria: z.string().max(40).nullish(),
  motor: z.string().max(60).nullish(),
});
export type RespostaDeLeitura = z.infer<typeof respostaDeLeituraSchema>;
