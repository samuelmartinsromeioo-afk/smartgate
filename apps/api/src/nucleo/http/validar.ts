import { BadRequestException } from '@nestjs/common';
import type { z } from 'zod';

/** Valida o corpo; erro de validação vira 400 com os campos, nunca 500. */
export function validar<T>(esquema: z.ZodType<T>, valor: unknown): T {
  const r = esquema.safeParse(valor);
  if (!r.success) {
    throw new BadRequestException({
      codigo: 'DADOS_INVALIDOS',
      mensagem: 'Dados inválidos.',
      campos: r.error.issues.map((i) => ({ campo: i.path.join('.'), mensagem: i.message })),
    });
  }
  return r.data;
}
