/**
 * Câmeras instaladas neste condomínio.
 *
 * Fica em `dados-locais/cameras.json`, na própria máquina: é informação de
 * instalação (onde a câmera está, por qual portão ela olha), definida na
 * vistoria. O SEGREDO não mora aqui — o arquivo diz o NOME da variável de
 * ambiente que o guarda (§21 do prompt mestre), uma por câmera.
 *
 * Exemplo:
 * [
 *   { "nome": "cam-entrada", "driver": "generico", "portaoId": null, "sentido": "ENTRADA",
 *     "segredoEm": "CAM_ENTRADA_SEGREDO" },
 *   { "nome": "cam-saida",   "driver": "hikvision", "portaoId": null, "sentido": "SAIDA",
 *     "segredoEm": "CAM_SAIDA_SEGREDO", "infravermelhoSempre": true }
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
  /**
   * NOME da variável de ambiente com o segredo DESTA câmera, como em
   * `portoes.json`. O segredo nunca mora no arquivo (§21).
   *
   * Ausente: a câmera cai no `CAMERAS_TOKEN` comum, e o receptor avisa. O §14
   * proíbe senha compartilhada entre equipamentos, então instalação nova define
   * um por câmera — com um segredo só, arrancar uma câmera do poste e ler a
   * configuração dela daria o direito de falar em nome de todas.
   */
  segredoEm: z
    .string()
    .max(60)
    .regex(/^[A-Z][A-Z0-9_]*$/, 'use o NOME de uma variável de ambiente')
    .optional(),
});

export const camerasSchema = z.array(cameraSchema).max(20).refine(
  (cs) => new Set(cs.map((c) => c.nome)).size === cs.length,
  'duas câmeras com o mesmo nome',
);

export function arquivoDeCameras(): string {
  return join(pastaDeDados(), 'cameras.json');
}

/** Lê e valida a configuração. Arquivo ausente = nenhuma câmera (o receptor não sobe). */
export function lerCameras(ambiente: NodeJS.ProcessEnv = process.env): readonly CameraConfigurada[] {
  const caminho = arquivoDeCameras();
  if (!existsSync(caminho)) return [];
  const r = camerasSchema.safeParse(JSON.parse(readFileSync(caminho, 'utf8')));
  if (!r.success) {
    throw new Error(
      `cameras.json inválido: ${r.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`,
    );
  }
  // Resolve o segredo de cada câmera agora, na partida: segredo apontado mas
  // ausente do ambiente é erro aqui, e não 401 misterioso quando a câmera
  // tentar mandar a primeira leitura.
  return r.data.map((c) => {
    if (c.segredoEm == null) return c;
    const segredo = ambiente[c.segredoEm];
    if (segredo == null || segredo.length < 32) {
      throw new Error(
        `a câmera "${c.nome}" aponta para ${c.segredoEm}, mas essa variável de ambiente não existe ou tem menos de 32 caracteres`,
      );
    }
    return { ...c, segredo };
  });
}
