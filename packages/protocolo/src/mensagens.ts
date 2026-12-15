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
 *   nuvem → local   pronto           (identidade aceita)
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

/** A nuvem aceitou a identidade do servidor local. Também prova que o canal está vivo. */
export const prontoSchema = z.object({ tipo: z.literal('pronto'), em: instante });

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

/** Configuração que o servidor local precisa para decidir. */
export const janelaDeHorarioSchema = z.object({
  dias: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  inicio: z.number().int().min(0).max(1439),
  fim: z.number().int().min(0).max(1440),
});

export const configuracaoLocalSchema = z.object({
  /** Por quantos dias o servidor local pode decidir sem sincronizar. */
  diasMaximosSemSincronizar: z.number().int().min(1).max(30),
  visitantesPermitidos: z.boolean(),
  vagasDeVisitante: z.number().int().min(0).max(10_000),
  /**
   * Horários em que visitante pode ENTRAR (§12.2: "horários permitidos").
   *
   * Vazio = qualquer horário, que é o padrão: a maioria dos condomínios não
   * quer essa restrição, e ligá-la sozinha trancaria visitante na madrugada
   * sem ninguém ter pedido. Vale só para a ENTRADA — visitante que já está
   * dentro sai a qualquer hora, senão o portão prenderia gente lá dentro.
   */
  horariosDeVisitante: z.array(janelaDeHorarioSchema).max(14),
  minutosDoModoEmergencia: z.number().int().min(5).max(120),
  limitesDeConfianca: z
    .object({ alta: z.number().min(0).max(1), media: z.number().min(0).max(1) })
    .refine((l) => l.alta >= l.media, 'o limite alto não pode ser menor que o médio'),
  /** Abrir sozinho só quando câmera e servidor concordam. */
  exigirDuasLeituras: z.boolean(),
  /** A saída abre pelo laço; o software só registra. */
  saidaLivre: z.boolean(),
  /** Limites do reconhecimento (Fase 4). Ajustados com medição no local. */
  reconhecimento: z.object({
    larguraMinimaDaPlacaPx: z.number().int().min(0).max(4_000),
    nitidezMinima: z.number().min(0).max(1),
    confiancaMinimaDoCaractere: z.number().min(0).max(1),
    luminanciaMinimaParaCor: z.number().min(0).max(1),
    silencioDaPassagemMs: z.number().int().min(100).max(30_000),
    duracaoMaximaDaPassagemMs: z.number().int().min(500).max(120_000),
    quadrosMaximosPorPassagem: z.number().int().min(1).max(500),
    leituraRepetidaMs: z.number().int().min(0).max(600_000),
    caronaMs: z.number().int().min(0).max(120_000),
    doisPortoesMs: z.number().int().min(0).max(600_000),
    tentativasAntesDeAlertar: z.number().int().min(1).max(50),
    janelaDeTentativasMs: z.number().int().min(10_000).max(3_600_000),
    verificacaoReforcadaMs: z.number().int().min(0).max(86_400_000),
  }),
  /**
   * Limites do portão (Fase 5). São POLÍTICA, e por isso vêm da nuvem: a
   * fiação (driver, IP, saída de relé, qual entrada é qual sensor) é
   * instalação, e fica só no servidor local, em `dados-locais/portoes.json`.
   */
  portao: z.object({
    /** Teto absoluto no código é 2 s: o relé nunca fica acionado. */
    duracaoDoPulsoMs: z.number().int().min(100).max(2_000),
    intervaloMinimoEntrePulsosMs: z.number().int().min(0).max(60_000),
    pulsosMaximosPorMinuto: z.number().int().min(1).max(60),
    validadeDoPedidoMs: z.number().int().min(1_000).max(120_000),
    prazoDaConfirmacaoMs: z.number().int().min(500).max(60_000),
    prazoDaPortariaMs: z.number().int().min(10_000).max(1_800_000),
    prazoDaFaseMs: z.number().int().min(1_000).max(300_000),
    tempoMaximoAbertoMs: z.number().int().min(5_000).max(1_800_000),
    tempoMaximoDeTransitoMs: z.number().int().min(1_000).max(300_000),
  }),
});
export type ConfiguracaoLocal = z.infer<typeof configuracaoLocalSchema>;

export const CATEGORIAS = ['CARRO', 'MOTO', 'UTILITARIO', 'CAMINHAO', 'ONIBUS'] as const;
const categoria = z.enum(CATEGORIAS);
const placa = z.string().regex(/^[A-Z]{3}[0-9][A-Z][0-9]{2}$/, 'placa canônica (Mercosul)');

export const veiculoDoPacoteSchema = z.object({
  id: uuid,
  unidadeId: uuid,
  placa,
  cor: z.string().nullable(),
  categoria: categoria.nullable(),
  situacao: z.enum(['ATIVO', 'INATIVO', 'PENDENTE', 'REMOVIDO']),
  bloqueadoAte: instante.nullable(),
  bloqueioPermanente: z.boolean(),
  unidadeAtiva: z.boolean(),
  moradoresAtivos: z.number().int().min(0),
  horarios: z.array(janelaDeHorarioSchema),
});

export const liberacaoDoPacoteSchema = z.object({
  id: uuid,
  unidadeId: uuid,
  placa,
  de: instante,
  ate: instante,
  canceladaEm: instante.nullable(),
  unidadeAtiva: z.boolean(),
  cor: z.string().nullable(),
  categoria: categoria.nullable(),
});

export const emergenciaDoPacoteSchema = z.object({
  id: uuid,
  unidadeId: uuid.nullable(),
  de: instante,
  ate: instante,
});

export const portaoDoPacoteSchema = z.object({
  id: uuid,
  nome: z.string(),
  sentido: z.enum(['ENTRADA', 'SAIDA']),
  /**
   * A central abre sozinha pelo laço (saída livre). Nestes portões o software
   * NÃO comanda: ele só registra a passagem.
   */
  abrePeloLaco: z.boolean(),
});

/**
 * Quem pode entrar na TELA DA PORTARIA, no servidor local (Fase 6).
 *
 * Por que a senha é outra, e não a do painel: o computador da portaria é a
 * máquina mais exposta do condomínio, e o servidor local guarda o pacote em
 * disco. Se esse hash vazasse e fosse o da conta, a credencial serviria
 * também para a nuvem, onde se mexe em cadastro. Com uma senha só da
 * portaria, o pior caso fica limitado à portaria — e ela é revogável sem
 * mexer na conta da pessoa.
 *
 * Por isso também não há MFA aqui: é um terminal compartilhado dentro da
 * portaria, na rede local. O painel da nuvem, que altera cadastros, continua
 * exigindo MFA.
 */
export const usuarioDaPortariaSchema = z.object({
  id: uuid,
  nome: z.string().max(120),
  papel: z.enum(['ADMIN_CONDOMINIO', 'SINDICO', 'PORTEIRO']),
  /** Hash argon2id da senha da portaria. Nunca a senha, nunca a da conta. */
  senhaHash: z.string().min(16).max(300),
});
export type UsuarioDaPortaria = z.infer<typeof usuarioDaPortariaSchema>;

export const cadastrosSchema = z.object({
  condominio: z.object({ id: uuid, nome: z.string(), fuso: z.string() }),
  configuracao: configuracaoLocalSchema,
  portoes: z.array(portaoDoPacoteSchema),
  /** Quem entra na tela da portaria sem internet (Fase 6). */
  usuariosDaPortaria: z.array(usuarioDaPortariaSchema).max(100).default([]),
  veiculos: z.array(veiculoDoPacoteSchema),
  liberacoesDeVisitante: z.array(liberacaoDoPacoteSchema),
  emergencias: z.array(emergenciaDoPacoteSchema),
});
export type Cadastros = z.infer<typeof cadastrosSchema>;
export type VeiculoDoPacote = z.infer<typeof veiculoDoPacoteSchema>;
export type LiberacaoDoPacote = z.infer<typeof liberacaoDoPacoteSchema>;

/** Conteúdo (`dados`) de um evento do tipo `acesso`. */
export const dadosDeAcessoSchema = z.object({
  portaoId: uuid.nullable(),
  sentido: z.enum(['ENTRADA', 'SAIDA']),
  placa: placa.nullable(),
  confianca: z.number().min(0).max(1).nullable(),
  cor: z.string().max(40).nullable(),
  categoria: categoria.nullable(),
  tipo: z.enum(['MORADOR', 'VISITANTE', 'EMERGENCIA', 'DESCONHECIDO']),
  acao: z.enum(['ABRIR', 'CONSULTAR_PORTARIA', 'NEGAR', 'REGISTRAR']),
  motivos: z.array(z.object({ codigo: z.string().max(60), mensagem: z.string().max(300) })).max(20),
  unidadeId: uuid.nullable(),
  autorizacaoId: uuid.nullable(),
  versaoDoPacote: z.number().int().min(0),
  // Fase 4: de onde saiu a leitura. Informativo, para medir a instalação.
  camera: z.string().max(60).nullish(),
  quadros: z.number().int().min(0).max(1_000).nullish(),
  quadrosLegiveis: z.number().int().min(0).max(1_000).nullish(),
  /** Confiança da segunda leitura (serviço de reconhecimento), quando houve. */
  confiancaDoServidor: z.number().min(0).max(1).nullish(),
  /**
   * Estado do portão no instante da decisão (§12.2 pede isso no histórico).
   * Vem do servidor local, que é quem sabe; `null` quando ele não comanda
   * portão nenhum.
   */
  estadoDoPortao: z.string().max(40).nullish(),
});
export type DadosDeAcesso = z.infer<typeof dadosDeAcessoSchema>;

/**
 * Conteúdo (`dados`) de um evento do tipo `reconhecimento`: captura que NÃO
 * virou decisão (evento repetido da câmera, leitura repetida do mesmo veículo,
 * corpo fora do contrato do driver). Serve para medir e ajustar a instalação —
 * nenhum deles abre ou nega nada.
 */
export const dadosDeReconhecimentoSchema = z.object({
  camera: z.string().max(60),
  portaoId: uuid.nullable(),
  sentido: z.enum(['ENTRADA', 'SAIDA']).nullable(),
  codigo: z.string().max(60),
  mensagem: z.string().max(300),
  /** Sai daqui cifrada: a nuvem guarda só o índice cego no evento bruto. */
  placa: placa.nullish(),
  quadros: z.number().int().min(0).max(1_000).nullish(),
});
export type DadosDeReconhecimento = z.infer<typeof dadosDeReconhecimentoSchema>;

/**
 * Conteúdo (`dados`) de um evento `estado_do_portao` (Fase 5): o que a
 * máquina de estados do portão viu. Vai inteiro para o evento bruto e, quando
 * é alerta, vira aviso para a gestão. Mensagem NUNCA contém placa.
 */
export const dadosDeEstadoDoPortaoSchema = z.object({
  portaoId: uuid.nullable(),
  codigo: z.string().max(60),
  mensagem: z.string().max(300),
  estado: z.string().max(40),
  estadoAnterior: z.string().max(40),
  gravidade: z.enum(['INFO', 'AVISO', 'ALERTA']),
  /** Id do pedido de abertura, quando a ocorrência veio de um. */
  pedidoId: z.string().max(60).nullish(),
  origem: z.enum(['DECISAO', 'PORTARIA', 'MANUAL', 'EMERGENCIA']).nullish(),
  /** Quem operou, quando foi pessoa. Identificação interna, não nome. */
  quem: z.string().max(80).nullish(),
});
export type DadosDeEstadoDoPortao = z.infer<typeof dadosDeEstadoDoPortaoSchema>;

export const ACOES_MANUAIS = [
  'ABRIR_PORTAO',
  /** A portaria resolveu um caso que a regra mandou para uma pessoa (Fase 6). */
  'CONFIRMAR_ACESSO',
  'NEGAR_ACESSO',
  'BLOQUEAR_PORTAO',
  'LIBERAR_PORTAO',
  'LIMPAR_FALHA',
  'BLOQUEAR_PLACA',
  'LIBERAR_PLACA',
] as const;

/**
 * Conteúdo (`dados`) de um evento `operacao_manual` (Fase 5): alguém com
 * autorização mandou algo direto no servidor local — abrir o portão, bloquear
 * ou liberar uma placa enquanto a internet está fora. Sempre com quem e por quê.
 */
export const dadosDeOperacaoManualSchema = z.object({
  acao: z.enum(ACOES_MANUAIS),
  portaoId: uuid.nullish(),
  /** Identificação de quem operou (usuário do painel ou da portaria). */
  quem: z.string().max(80),
  motivo: z.string().max(300),
  /** Sai daqui cifrada: a nuvem guarda só o índice cego no evento bruto. */
  placa: placa.nullish(),
  validoAte: instante.nullish(),
  /** `false` quando a verificação local recusou o comando. */
  atendido: z.boolean(),
  /** Evento de acesso que a portaria estava resolvendo, quando for o caso. */
  acessoId: uuid.nullish(),
});
export type DadosDeOperacaoManual = z.infer<typeof dadosDeOperacaoManualSchema>;

/**
 * Conteúdo (`dados`) de um evento `diagnostico` com o INVENTÁRIO do servidor
 * local (Fase 6). Ele relata o que tem instalado ao subir; é a única forma de
 * a nuvem saber, porque câmera e controladora são configuração local.
 */
export const dadosDoInventarioSchema = z.object({
  problema: z.literal('INVENTARIO'),
  versaoDoSoftware: z.string().max(40),
  cameras: z
    .array(z.object({ nome: z.string().max(40), driver: z.string().max(40), sentido: z.enum(['ENTRADA', 'SAIDA']), portaoId: uuid.nullish() }))
    .max(20),
  controladoras: z
    .array(
      z.object({
        nome: z.string().max(40),
        driver: z.string().max(40),
        verificado: z.boolean(),
        portaoId: uuid.nullish(),
        /** `false` quando o driver foi recusado e o portão não subiu. */
        ativo: z.boolean(),
      }),
    )
    .max(10),
  /** Serviço de segunda leitura configurado? */
  segundaLeitura: z.boolean(),
});
export type DadosDoInventario = z.infer<typeof dadosDoInventarioSchema>;

export const EQUIPAMENTOS = ['CONTROLADORA', 'CAMERA', 'MOTOR_DE_LEITURA', 'SERVIDOR'] as const;

/**
 * Conteúdo (`dados`) de um evento `estado_do_equipamento` (Fase 5): peça
 * que parou de responder ou voltou. É o que permite alertar sem esperar
 * alguém reclamar no portão.
 */
export const dadosDeEstadoDoEquipamentoSchema = z.object({
  equipamento: z.enum(EQUIPAMENTOS),
  nome: z.string().max(80),
  situacao: z.enum(['NORMAL', 'FALHA', 'SEM_RESPOSTA']),
  mensagem: z.string().max(300),
  portaoId: uuid.nullish(),
});
export type DadosDeEstadoDoEquipamento = z.infer<typeof dadosDeEstadoDoEquipamentoSchema>;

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
  prontoSchema,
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
