/**
 * Registro de drivers de controladora.
 *
 * Trocar de fabricante é uma linha de configuração do servidor local, não uma
 * mudança no código do portão. Driver não verificado em bancada só entra com
 * autorização explícita de quem instala (ver `apps/local`).
 */

import { controladoraControlId } from './controlid.js';
import { controladoraReleHttp } from './rele-http.js';
import type { DriverDeControladora } from './tipos.js';

export const DRIVERS_DE_CONTROLADORA: readonly DriverDeControladora[] = [controladoraReleHttp, controladoraControlId()];

export function driverDeControladora(nome: string): DriverDeControladora | null {
  return DRIVERS_DE_CONTROLADORA.find((d) => d.nome === nome.toLowerCase()) ?? null;
}
