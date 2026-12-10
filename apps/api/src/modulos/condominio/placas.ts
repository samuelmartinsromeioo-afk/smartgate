import { BadRequestException } from '@nestjs/common';
import { normalizarPlaca } from '@sg/regras';

import type { Cifra } from '../../nucleo/seguranca/cifra.js';

export interface PlacaPreparada {
  /** Forma canônica (Mercosul): ABC1234 e ABC1C34 são a mesma placa. */
  readonly canonica: string;
  readonly cifrada: string;
  /** Índice cego da forma canônica: busca e unicidade sem guardar a placa legível. */
  readonly hash: string;
}

export function hashDaPlaca(cifra: Cifra, canonica: string): string {
  return cifra.indiceCego(`placa:${canonica}`);
}

/** Valida e prepara para gravar. Placa fora do padrão brasileiro: 400. */
export function prepararPlaca(cifra: Cifra, texto: string): PlacaPreparada {
  const p = normalizarPlaca(texto);
  if (!p.valida) {
    throw new BadRequestException({ codigo: 'PLACA_INVALIDA', mensagem: 'Placa inválida. Use o formato ABC1D23 (Mercosul) ou ABC1234.' });
  }
  return { canonica: p.canonica, cifrada: cifra.cifrar(p.canonica), hash: hashDaPlaca(cifra, p.canonica) };
}
