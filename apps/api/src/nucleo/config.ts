import { z } from 'zod';

/**
 * Configuração lida do ambiente. Falta ou valor fraco derruba a API na
 * partida, em vez de ela subir insegura.
 */
const base64DeBytes = (n: number) =>
  z.string().refine((v) => Buffer.from(v, 'base64').length === n, `precisa ter ${n} bytes em base64`);

const esquema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORTA: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z.string().startsWith('postgresql://'),
  JWT_SEGREDO: z.string().refine((v) => Buffer.from(v, 'base64').length >= 32, 'precisa de 32 bytes ou mais'),
  CHAVE_DE_CIFRA: base64DeBytes(32),
  NUVEM_CHAVE_PRIVADA: z.string().min(40),
  NUVEM_CHAVE_PUBLICA: z.string().min(40),
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  /**
   * Contas que entram SEM o segundo fator, separadas por vírgula.
   *
   * Existe para demonstração e desenvolvimento: ver o painel de síndica sem
   * precisar de um aplicativo autenticador do lado. Fora disso é um buraco, e
   * por isso a API SE RECUSA A SUBIR em produção com a lista preenchida (ver o
   * `superRefine` abaixo) — não é um aviso que dá para ignorar.
   *
   * Toda entrada por esse caminho vira registro de auditoria
   * (`LOGIN_SEM_SEGUNDO_FATOR_DISPENSADO`): dispensar o fator não dispensa a
   * trilha.
   */
  MFA_DISPENSADO_PARA: z
    .string()
    .default('')
    .transform((v) =>
      v
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter((e) => e !== ''),
    ),
}).superRefine((c, ctx) => {
  if (c.NODE_ENV === 'production' && c.MFA_DISPENSADO_PARA.length > 0) {
    ctx.addIssue({
      code: 'custom',
      path: ['MFA_DISPENSADO_PARA'],
      message:
        'tem de ficar vazio em produção — o segundo fator é obrigatório para síndico, administrador, suporte e superadmin (Fase 1)',
    });
  }
});

export type Config = z.infer<typeof esquema>;

export function lerConfig(ambiente: NodeJS.ProcessEnv = process.env): Config {
  const r = esquema.safeParse(ambiente);
  if (!r.success) {
    const campos = r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Configuração inválida — ${campos}`);
  }
  return r.data;
}

export const CONFIG = Symbol('CONFIG');
