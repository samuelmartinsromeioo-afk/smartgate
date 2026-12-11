/**
 * Controladoras instaladas neste condomínio.
 *
 * Fica em `dados-locais/portoes.json`, na própria máquina, pelo mesmo motivo
 * do `cameras.json`: isto é FIAÇÃO (qual equipamento, em que IP, qual saída de
 * relé comanda qual portão, qual entrada é qual sensor), definida na vistoria.
 * Os LIMITES (duração do pulso, intervalos, prazos) são política e vêm da
 * nuvem, no pacote.
 *
 * O segredo do equipamento NUNCA mora aqui: o arquivo diz o NOME da variável
 * de ambiente que o guarda (§21 do prompt mestre).
 *
 * Exemplo:
 * [
 *   {
 *     "nome": "portao-entrada",
 *     "portaoId": null,
 *     "driver": "rele-http",
 *     "endereco": "http://192.168.1.60",
 *     "saida": 1,
 *     "segredoEm": "PORTAO_ENTRADA_SEGREDO",
 *     "intervaloDaLeituraMs": 300
 *   },
 *   {
 *     "nome": "portao-social",
 *     "portaoId": "6f1c...",
 *     "driver": "controlid",
 *     "endereco": "http://192.168.1.61",
 *     "saida": 2,
 *     "segredoEm": "PORTAO_SOCIAL_SEGREDO",
 *     "entradas": { "posicaoAberto": 1, "posicaoFechado": 2, "fotocelula": 3 }
 *   }
 * ]
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  DRIVERS_DE_CONTROLADORA,
  type DriverDeControladora,
  type MapaDeEntradasControlId,
  controladoraControlId,
  driverDeControladora,
} from '@sg/drivers';
import { z } from 'zod';

import { pastaDeDados } from './chaves.js';

const entradasSchema = z.object({
  posicaoAberto: z.number().int().min(0).max(63).optional(),
  posicaoFechado: z.number().int().min(0).max(63).optional(),
  laco: z.number().int().min(0).max(63).optional(),
  fotocelula: z.number().int().min(0).max(63).optional(),
  borda: z.number().int().min(0).max(63).optional(),
  falha: z.number().int().min(0).max(63).optional(),
  emergencia: z.number().int().min(0).max(63).optional(),
  manual: z.number().int().min(0).max(63).optional(),
});

const portaoSchema = z.object({
  nome: z
    .string()
    .min(1)
    .max(40)
    .regex(/^[a-z0-9-]+$/, 'use só letras minúsculas, números e hífen'),
  portaoId: z.uuid().nullable().default(null),
  driver: z.enum(DRIVERS_DE_CONTROLADORA.map((d) => d.nome) as [string, ...string[]]),
  endereco: z.string().min(1).max(200),
  saida: z.number().int().min(1).max(64),
  /** Nome da variável de ambiente com o segredo do equipamento. */
  segredoEm: z
    .string()
    .max(60)
    .regex(/^[A-Z][A-Z0-9_]*$/, 'use o NOME de uma variável de ambiente')
    .optional(),
  intervaloDaLeituraMs: z.number().int().min(100).max(10_000).optional(),
  prazoMs: z.number().int().min(200).max(10_000).optional(),
  entradas: entradasSchema.optional(),
});
export type PortaoDoArquivo = z.infer<typeof portaoSchema>;

export const portoesSchema = z
  .array(portaoSchema)
  .max(10)
  .refine((ps) => new Set(ps.map((p) => p.nome)).size === ps.length, 'dois portões com o mesmo nome')
  .refine((ps) => new Set(ps.map((p) => p.portaoId ?? 'unico')).size === ps.length, 'dois portões com o mesmo portaoId');

export function arquivoDePortoes(): string {
  return join(pastaDeDados(), 'portoes.json');
}

/** Lê e valida o arquivo. Ausente = nenhuma controladora (o portão não sobe). */
export function lerPortoes(): readonly PortaoDoArquivo[] {
  const caminho = arquivoDePortoes();
  if (!existsSync(caminho)) return [];
  const r = portoesSchema.safeParse(JSON.parse(readFileSync(caminho, 'utf8')));
  if (!r.success) {
    throw new Error(`portoes.json inválido: ${r.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`);
  }
  return r.data;
}

export interface PortaoMontado {
  readonly nome: string;
  readonly portaoId: string | null;
  readonly driver: DriverDeControladora;
  readonly contexto: { endereco: string; saida: number; segredo: string | null; prazoMs?: number };
  readonly intervaloDaLeituraMs: number;
}

/**
 * Transforma o arquivo em driver + contexto, aplicando duas travas:
 *
 *  - driver NÃO VERIFICADO em bancada só entra com `PERMITIR_CONTROLADORA_NAO_VERIFICADA=1`.
 *    Sem isso, o portão desse equipamento simplesmente não sobe: é melhor o
 *    condomínio abrir na portaria do que o software comandar um equipamento
 *    cujo protocolo ninguém conferiu;
 *  - segredo exigido e ausente é erro na hora de subir, não na hora do pulso.
 */
export function montarPortoes(
  arquivo: readonly PortaoDoArquivo[],
  ambiente: NodeJS.ProcessEnv = process.env,
): { montados: readonly PortaoMontado[]; recusados: readonly { nome: string; motivo: string }[] } {
  const montados: PortaoMontado[] = [];
  const recusados: { nome: string; motivo: string }[] = [];
  const permitido = ambiente.PERMITIR_CONTROLADORA_NAO_VERIFICADA === '1';

  for (const p of arquivo) {
    const base = driverDeControladora(p.driver);
    if (base == null) {
      recusados.push({ nome: p.nome, motivo: `driver desconhecido: ${p.driver}` });
      continue;
    }
    if (!base.verificado && !permitido) {
      recusados.push({
        nome: p.nome,
        motivo: `o driver ${p.driver} ainda não foi verificado em bancada; para usar assim mesmo, defina PERMITIR_CONTROLADORA_NAO_VERIFICADA=1`,
      });
      continue;
    }
    const segredo = p.segredoEm != null ? (ambiente[p.segredoEm] ?? null) : null;
    if (p.segredoEm != null && (segredo == null || segredo.length === 0)) {
      recusados.push({ nome: p.nome, motivo: `a variável de ambiente ${p.segredoEm} está vazia` });
      continue;
    }
    // O Control iD precisa saber qual entrada física é qual sensor.
    const driver = p.driver === 'controlid' ? controladoraControlId((p.entradas ?? {}) as MapaDeEntradasControlId) : base;
    montados.push({
      nome: p.nome,
      portaoId: p.portaoId,
      driver,
      contexto: { endereco: p.endereco, saida: p.saida, segredo, ...(p.prazoMs != null ? { prazoMs: p.prazoMs } : {}) },
      intervaloDaLeituraMs: p.intervaloDaLeituraMs ?? 300,
    });
  }
  return { montados, recusados };
}
