/**
 * Registro de drivers de câmera.
 *
 * A v1 suporta UMA câmera em produção, escolhida depois do teste de bancada
 * (docs/01 §5). O registro existe para a troca ser uma linha de configuração.
 */

import { cameraGenerica } from './generico.js';
import { cameraHikvision } from './hikvision.js';
import type { DriverDeCamera } from './tipos.js';

export const DRIVERS_DE_CAMERA: readonly DriverDeCamera[] = [cameraGenerica, cameraHikvision];

export function driverDeCamera(nome: string): DriverDeCamera | null {
  return DRIVERS_DE_CAMERA.find((d) => d.nome === nome.toLowerCase()) ?? null;
}
