/**
 * Mensagens trocadas no canal de sincronização (WebSocket sobre TLS).
 *
 * Toda mensagem recebida é validada por estes esquemas antes de qualquer uso:
 * o outro lado é tratado como não confiável até provar o contrário, e mesmo
 * depois disso uma mensagem malformada é recusada, não "aproveitada".
 *
 * Sequência:
 *   nuvem → local   desafio          (nonce aleatório)
 *   local → nuvem   resposta         (assinatura do nonce + versão do pacote que tem)
 *   nuvem → local   pacote           (cadastros assinados, se houver versão nova)
 *   local → nuvem   pacote_recebido  (versão aplicada)
 *   local → nuvem   eventos          (lote do outbox)
 *   nuvem → local   eventos_confirmados (ids gravados; reenvio é idempotente)
 */

import { z } from 'zod';

const uuid = z.uuid();
const instante = z.iso.datetime({ offset: true });

/** O que o servidor local assina para provar quem é. */
export interface ConteudoDoDesafio {
  readonly servidorLocalId: string;
  readonly nonce: string;
  readonly em: string;
}

/** Validade da resposta ao desafio: além disso, é recusada (anti-repetição). */
export const VALIDADE_DO_DESAFIO_MS = 30_000;

export const desafioSchema = z.object({
  tipo: z.literal('desafio'),
  nonce: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  em: instante,
});

export const respostaSchema = z.object({
  tipo: z.literal('resposta'),
  servidorLocalId: uuid,
  nonce: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  em: instante,
  versaoDoPacote: z.number().int().min(0),
  versaoDoSoftware: z.string().max(40),
  assinatura: z.string().max(200),
});

// --- Cadastros (o que a nuvem entrega ao servidor local) ---------------------

export const configuracaoLocalSchema = z.object({
  /** Por quantos dias o servidor local pode decidir sem sincronizar. */
  diasMaximosSemSincronizar: z.number().int().min(1).max(30),
  visitantesPermitidos: z.boolean(),
  vagasDeVisitante: z.number().int().min(0),
  minutosDoModoEmergencia: z.number().int().min(5).max(120),
  limitesDeConfianca: z.object({ alta: z.number().min(0).max(1), media: z.number().min(0).max(1) }),
});

export const cadastrosSchema = z.object({
  condominio: z.object({ id: uuid, nome: z.string(), fuso: z.string() }),
  configuracao: configuracaoLocalSchema,
  // Preenchidos a partir da Fase 3 (moradores, veículos, visitantes).
  veiculos: z.array(z.unknown()),
  liberacoesDeVisitante: z.array(z.unknown()),
});
export type Cadastros = z.infer<typeof cadastrosSchema>;

/** O que a nuvem assina num pacote. */
export interface ConteudoDoPacote {
  readonly servidorLocalId: string;
  readonly condominioId: string;
  readonly versao: number;
  readonly geradoEm: string;
  readonly cadastros: Cadastros;
}

export const pacoteSchema = z.object({
  tipo: z.literal('pacote'),
  servidorLocalId: uuid,
  condominioId: uuid,
  versao: z.number().int().min(1),
  geradoEm: instante,
  cadastros: cadastrosSchema,
  assinatura: z.string().max(200),
});

export const pacoteRecebidoSchema = z.object({
  tipo: z.literal('pacote_recebido'),
  versao: z.number().int().min(1),
});

// --- Eventos (o que o servidor local envia à nuvem) ---------------------------

export const TIPOS_DE_EVENTO = [
  'acesso',
  'reconhecimento',
  'estado_do_portao',
  'estado_do_equipamento',
  'operacao_manual',
  'diagnostico',
] as const;
export type TipoDeEvento = (typeof TIPOS_DE_EVENTO)[number];

export const eventoSchema = z.object({
  /** Gerado no servidor local; é a chave de idempotência. */
  id: uuid,
  tipo: z.enum(TIPOS_DE_EVENTO),
  ocorridoEm: instante,
  dados: z.record(z.string(), z.unknown()),
});
export type Evento = z.infer<typeof eventoSchema>;

export const LOTE_MAXIMO_DE_EVENTOS = 100;

export const eventosSchema = z.object({
  tipo: z.literal('eventos'),
  eventos: z.array(eventoSchema).min(1).max(LOTE_MAXIMO_DE_EVENTOS),
});

export const eventosConfirmadosSchema = z.object({
  tipo: z.literal('eventos_confirmados'),
  ids: z.array(uuid).max(LOTE_MAXIMO_DE_EVENTOS),
});

export const erroSchema = z.object({
  tipo: z.literal('erro'),
  codigo: z.string(),
  mensagem: z.string(),
});

/** Mensagens que a nuvem aceita do servidor local. */
export const mensagemDoLocalSchema = z.discriminatedUnion('tipo', [
  respostaSchema,
  pacoteRecebidoSchema,
  eventosSchema,
]);
export type MensagemDoLocal = z.infer<typeof mensagemDoLocalSchema>;

/** Mensagens que o servidor local aceita da nuvem. */
export const mensagemDaNuvemSchema = z.discriminatedUnion('tipo', [
  desafioSchema,
  pacoteSchema,
  eventosConfirmadosSchema,
  erroSchema,
]);
export type MensagemDaNuvem = z.infer<typeof mensagemDaNuvemSchema>;

/** Maior mensagem aceita, em bytes (lote de 100 eventos com folga). */
export const TAMANHO_MAXIMO_DA_MENSAGEM = 1024 * 1024;

/** Lê e valida uma mensagem; `null` se não for JSON válido ou não seguir o esquema. */
export function lerMensagem<T>(esquema: z.ZodType<T>, bruto: string): T | null {
  if (bruto.length > TAMANHO_MAXIMO_DA_MENSAGEM) return null;
  let json: unknown;
  try {
    json = JSON.parse(bruto);
  } catch {
    return null;
  }
  const r = esquema.safeParse(json);
  return r.success ? r.data : null;
}

// --- Inscrição (HTTP, uma vez por servidor) ------------------------------------

export const pedidoDeInscricaoSchema = z.object({
  token: z.string().min(32).max(128),
  chavePublica: z.string().max(200),
  nomeDaMaquina: z.string().max(100).optional(),
});

export interface RespostaDeInscricao {
  readonly servidorLocalId: string;
  readonly condominioId: string;
  /** Chave pública com que a nuvem assina os pacotes: o servidor local a fixa. */
  readonly chavePublicaDaNuvem: string;
}
