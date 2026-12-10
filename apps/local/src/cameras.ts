/**
 * Câmeras instaladas neste condomínio.
 *
 * Fica em `dados-locais/cameras.json`, na própria máquina: é informação de
 * instalação (onde a câmera está, por qual portão ela olha), definida na
 * vistoria. O SEGREDO que as câmeras usam não mora aqui — vem da variável de
 * ambiente `CAMERAS_TOKEN` (§21 do prompt mestre).
 *
 * Exemplo:
 * [
 *   { "nome": "cam-entrada", "driver": "generico", "portaoId": null, "sentido": "ENTRADA" },
 *   { "nome": "cam-saida",   "driver": "hikvision", "portaoId": null, "sentido": "SAIDA",
 *     "infravermelhoSempre": true }
 * ]
 *
 * `portaoId` é o id do portão no cadastro da nuvem (aparece no pacote); fica
 * `null` enquanto o condomínio tem um portão só.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { DRIVERS_DE_CAMERA } from '@sg/drivers';
import { z } from 'zod';

import { pastaDeDados } from './chaves.js';
import type { CameraConfigurada } from './receptor.js';

const cameraSchema = z.object({
  nome: z
    .string()
    .min(1)
    .max(40)
    .regex(/^[a-z0-9-]+$/, 'use só letras minúsculas, números e hífen'),
  driver: z.enum(DRIVERS_DE_CAMERA.map((d) => d.nome) as [string, ...string[]]),
  portaoId: z.uuid().nullable().default(null),
  sentido: z.enum(['ENTRADA', 'SAIDA']),
  infravermelhoSempre: z.boolean().optional(),
});

export const camerasSchema = z.array(cameraSchema).max(20).refine(
  (cs) => new Set(cs.map((c) => c.nome)).size === cs.length,
  'duas câmeras com o mesmo nome',
);

export function arquivoDeCameras(): string {
  return join(pastaDeDados(), 'cameras.json');
}

/** Lê e valida a configuração. Arquivo ausente = nenhuma câmera (o receptor não sobe). */
export function lerCameras(): readonly CameraConfigurada[] {
  const caminho = arquivoDeCameras();
  if (!existsSync(caminho)) return [];
  const r = camerasSchema.safeParse(JSON.parse(readFileSync(caminho, 'utf8')));
  if (!r.success) {
    throw new Error(
      `cameras.json inválido: ${r.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`,
    );
  }
  return r.data;
}
