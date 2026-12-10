/**
 * Simulador de câmera por cenário.
 *
 * A Fase 5 valida em bancada e a Fase 8 em campo; até lá, é assim que se
 * reproduz noite, chuva, placa encoberta, carona e leitura repetida sem
 * hardware. Um cenário é um arquivo JSON com quadros e o tempo entre eles:
 *
 * {
 *   "nome": "noite com infravermelho e placa suja",
 *   "camera": "cam-entrada",
 *   "sentido": "ENTRADA",
 *   "quadros": [
 *     { "apos": 0,   "placa": "ABC1D23", "confianca": 0.62, "nitidez": 0.2, "infravermelho": true },
 *     { "apos": 300, "placa": "ABC1D28", "confianca": 0.58, "nitidez": 0.2, "infravermelho": true }
 *   ]
 * }
 *
 * `apos` é em milissegundos, contados do início do cenário. O relógio é
 * simulado: o mesmo arquivo dá sempre o mesmo resultado, no teste e na mão.
 */

import { type QuadroDeCaptura, quadro } from '@sg/reconhecimento';
import { z } from 'zod';

const quadroDoCenarioSchema = z.object({
  /** Milissegundos desde o início do cenário. */
  apos: z.number().int().min(0).max(3_600_000).default(0),
  id: z.string().max(80).optional(),
  camera: z.string().max(40).optional(),
  portaoId: z.uuid().nullish(),
  sentido: z.enum(['ENTRADA', 'SAIDA']).optional(),
  placa: z.string().max(20).nullish(),
  confianca: z.number().min(0).max(1).nullish(),
  caracteres: z.array(z.object({ caractere: z.string().min(1).max(4), confianca: z.number().min(0).max(1) })).max(12).optional(),
  cor: z.string().max(40).nullish(),
  categoria: z.string().max(40).nullish(),
  marcaModelo: z.string().max(80).nullish(),
  larguraDaPlacaPx: z.number().min(0).max(10_000).nullish(),
  nitidez: z.number().min(0).max(1).nullish(),
  luminancia: z.number().min(0).max(1).nullish(),
  infravermelho: z.boolean().optional(),
  viatura: z.boolean().optional(),
  imagem: z.string().max(500).nullish(),
});

export const cenarioSchema = z.object({
  nome: z.string().min(1).max(120),
  descricao: z.string().max(500).optional(),
  camera: z.string().max(40).default('cam-entrada'),
  portaoId: z.uuid().nullable().default(null),
  sentido: z.enum(['ENTRADA', 'SAIDA']).default('ENTRADA'),
  quadros: z.array(quadroDoCenarioSchema).min(1).max(500),
});
export type Cenario = z.infer<typeof cenarioSchema>;

export function lerCenario(texto: string): Cenario {
  const r = cenarioSchema.safeParse(JSON.parse(texto));
  if (!r.success) {
    throw new Error(`cenário inválido: ${r.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`);
  }
  return r.data;
}

/**
 * Os quadros do cenário, com instante e identificação prontos.
 *
 * O que o cenário NÃO diz vale o caso fácil (dia claro, placa grande e
 * nítida, confiança alta), conforme a fábrica de @sg/reconhecimento: cada
 * arquivo descreve só o que é difícil nele.
 */
export function quadrosDoCenario(c: Cenario, inicio: Date): readonly QuadroDeCaptura[] {
  return c.quadros.map((q, i) => {
    const metricas = semVazios({
      larguraDaPlacaPx: q.larguraDaPlacaPx,
      nitidez: q.nitidez,
      luminancia: q.luminancia,
    });
    return quadro({
      id: q.id ?? `${c.nome}#${i + 1}`,
      camera: q.camera ?? c.camera,
      portaoId: q.portaoId === undefined ? c.portaoId : q.portaoId,
      sentido: q.sentido ?? c.sentido,
      em: new Date(inicio.getTime() + q.apos),
      ...semVazios({
        placaBruta: q.placa,
        confianca: q.confianca,
        caracteres: q.caracteres,
        corBruta: q.cor,
        categoriaBruta: q.categoria,
        marcaModelo: q.marcaModelo,
        infravermelho: q.infravermelho,
        viaturaDetectada: q.viatura,
        imagem: q.imagem,
      }),
      ...(Object.keys(metricas).length > 0 ? { metricas } : {}),
    });
  });
}

/** Tira as chaves que o cenário não escreveu, para a fábrica usar o padrão dela. */
function semVazios<T extends object>(o: T): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], undefined>;
  };
}
