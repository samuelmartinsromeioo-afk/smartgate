/**
 * Vocabulário do portão (Fase 5).
 *
 * Três ideias comandam este pacote inteiro:
 *
 *  1. **O software não mexe no motor.** Ele dá um PULSO na entrada de comando
 *     da central do automatizador (contato seco), como um controle de portão.
 *     Nada aqui liga motor, inverte sentido ou mantém relé acionado.
 *
 *  2. **Estado é o que o equipamento diz, nunca o que o software espera.** Um
 *     comando enviado não significa portão aberto: enquanto o sensor de posição
 *     não falar, o estado é `COMANDO_ENVIADO` e, passado o prazo,
 *     `DESCONHECIDO`. Sem sensor de posição, o software NÃO afirma que abriu.
 *
 *  3. **Nenhum comando sai sem as verificações locais** (§10 do prompt mestre):
 *     portão bloqueado, central em falha, operação manual em curso, fotocélula
 *     interrompida, borda de segurança acionada, pedido vencido ou repetido,
 *     comando já em andamento, pulso muito seguido do anterior ou pulsos demais
 *     na janela. Qualquer uma recusa o comando e fica registrada.
 *
 * Privacidade (vale para o projeto inteiro): nenhuma mensagem daqui contém
 * placa — mensagens são gravadas em texto claro no histórico e no evento bruto.
 * A placa viaja só no campo próprio, que a nuvem cifra. Trava em
 * `privacidade.test.ts`.
 */

/**
 * Estados do portão. Os dez primeiros são o caminho normal de uma passagem,
 * na ordem do §10 do prompt mestre; os quatro seguintes são os estados à parte.
 *
 * `DESCONHECIDO` é nosso acréscimo, e é uma consequência da regra 2: quando não
 * há sensor de posição (ou ele ainda não falou desde que o servidor subiu), o
 * software não sabe se o portão está aberto ou fechado — e dizer "FECHADO"
 * seria inventar. Em `DESCONHECIDO` o portão aceita comando: é a situação de
 * uma instalação sem sensor de posição, que é comum.
 */
export const ESTADOS_DO_PORTAO = [
  'FECHADO',
  'VEICULO_DETECTADO',
  'PLACA_EM_PROCESSAMENTO',
  'AGUARDANDO_AUTORIZACAO',
  'AGUARDANDO_PORTARIA',
  'AUTORIZADO',
  'COMANDO_ENVIADO',
  'ABRINDO',
  'ABERTO',
  'FECHANDO',
  'BLOQUEADO',
  'FALHA',
  'MANUAL',
  'EMERGENCIA',
  'DESCONHECIDO',
] as const;
export type EstadoDoPortao = (typeof ESTADOS_DO_PORTAO)[number];

/** Estados em que o portão está em movimento ou aberto: não se pulsa de novo. */
export const ESTADOS_EM_MOVIMENTO: readonly EstadoDoPortao[] = ['ABRINDO', 'ABERTO', 'FECHANDO'];

/**
 * Fases que o SOFTWARE conhece de uma passagem, antes de qualquer sinal do
 * equipamento. Valem só enquanto o portão está parado e fechado (ou sem sensor):
 * se o equipamento diz que está abrindo, o sinal dele vence a fase.
 */
export const FASES = [
  'VEICULO_DETECTADO',
  'PLACA_EM_PROCESSAMENTO',
  'AGUARDANDO_AUTORIZACAO',
  'AGUARDANDO_PORTARIA',
  'AUTORIZADO',
  'COMANDO_ENVIADO',
] as const;
export type FaseDaPassagem = (typeof FASES)[number];

/**
 * Leitura das entradas da controladora. `null` = **este portão não tem esse
 * sensor** (ou ele ainda não foi lido): é diferente de `false`, e o código
 * nunca trata ausência de sensor como "está tudo bem".
 */
export interface EntradasDoPortao {
  /** Sensor de posição (fim de curso / encoder da central). */
  readonly posicao: 'ABERTO' | 'FECHADO' | 'INTERMEDIARIO' | null;
  /** Laço indutivo ou sensor de presença: há veículo sobre o portão. */
  readonly laco: boolean | null;
  /** Fotocélula: feixe interrompido = alguém ou algo no vão. */
  readonly fotocelula: 'LIVRE' | 'INTERROMPIDA' | null;
  /** Borda de segurança / antiesmagamento acionada. */
  readonly borda: boolean | null;
  /** Saída de falha da central. */
  readonly falha: boolean | null;
  /** Dispositivo de emergência (incêndio, evacuação) acionado. */
  readonly emergencia: boolean | null;
  /** Chave, botoeira ou destravamento manual em uso. */
  readonly manual: boolean | null;
}

export const SEM_ENTRADAS: EntradasDoPortao = {
  posicao: null,
  laco: null,
  fotocelula: null,
  borda: null,
  falha: null,
  emergencia: null,
  manual: null,
};

/** Teto absoluto do pulso: o relé nunca fica acionado além disto. */
export const DURACAO_MAXIMA_DO_PULSO_MS = 2_000;

/** Limites de um portão. Vêm do pacote da nuvem; estes são os padrões. */
export interface ConfiguracaoDoPortao {
  /** Quanto tempo o contato seco fica fechado. Um toque, como o controle. */
  readonly duracaoDoPulsoMs: number;
  /** Menor intervalo entre dois pulsos: protege a central e o motor. */
  readonly intervaloMinimoEntrePulsosMs: number;
  /** Teto de pulsos por minuto. Estourar não é insistência: é defeito. */
  readonly pulsosMaximosPorMinuto: number;
  /** Validade de um pedido de abertura. Depois disso, não vale mais. */
  readonly validadeDoPedidoMs: number;
  /** Prazo para o sensor de posição confirmar que o portão saiu do lugar. */
  readonly prazoDaConfirmacaoMs: number;
  /** Prazo para o porteiro responder antes de a fase ser descartada. */
  readonly prazoDaPortariaMs: number;
  /** Prazo das fases anteriores à decisão (veículo detectado, lendo placa). */
  readonly prazoDaFaseMs: number;
  /** Aberto além disto vira alerta: portão preso, calçado ou esquecido. */
  readonly tempoMaximoAbertoMs: number;
  /** Abrindo ou fechando além disto é portão travado: vira FALHA. */
  readonly tempoMaximoDeTransitoMs: number;
  /**
   * A central abre sozinha pelo laço (saída livre). Nestes portões o software
   * NÃO comanda: só registra a passagem.
   */
  readonly abrePeloLaco: boolean;
}

/**
 * Os limites que são POLÍTICA do condomínio e por isso vêm da nuvem, no
 * pacote. `abrePeloLaco` fica de fora porque é de cada portão, não do
 * condomínio.
 */
export type LimitesDoPortao = Omit<ConfiguracaoDoPortao, 'abrePeloLaco'>;

export const LIMITES_DO_PORTAO_PADRAO: LimitesDoPortao = {
  duracaoDoPulsoMs: 400,
  intervaloMinimoEntrePulsosMs: 3_000,
  pulsosMaximosPorMinuto: 6,
  validadeDoPedidoMs: 15_000,
  prazoDaConfirmacaoMs: 5_000,
  prazoDaPortariaMs: 120_000,
  prazoDaFaseMs: 30_000,
  tempoMaximoAbertoMs: 120_000,
  tempoMaximoDeTransitoMs: 30_000,
};

export const PORTAO_PADRAO: ConfiguracaoDoPortao = { ...LIMITES_DO_PORTAO_PADRAO, abrePeloLaco: false };

/** De onde veio o pedido de abertura. Entra no histórico como está. */
export const ORIGENS_DO_PEDIDO = ['DECISAO', 'PORTARIA', 'MANUAL', 'EMERGENCIA'] as const;
export type OrigemDoPedido = (typeof ORIGENS_DO_PEDIDO)[number];

/**
 * Um pedido de abertura. Tem id único, validade curta e uso único — é o que
 * impede que o mesmo pedido abra o portão duas vezes (repetição).
 */
export interface PedidoDeAbertura {
  readonly id: string;
  readonly origem: OrigemDoPedido;
  readonly criadoEm: Date;
  /** Quem pediu, quando foi pessoa (porteiro, síndico). */
  readonly quem?: string | null;
  /** Por que, quando a origem exige (manual, emergência). */
  readonly motivo?: string | null;
}

export const RECUSAS = [
  'PORTAO_BLOQUEADO',
  'CENTRAL_EM_FALHA',
  'OPERACAO_MANUAL',
  'EMERGENCIA_ACIONADA',
  'PEDIDO_VENCIDO',
  'PEDIDO_REPETIDO',
  'OBSTRUCAO_NO_PORTAO',
  'BORDA_ACIONADA',
  'PORTAO_JA_ABERTO',
  'COMANDO_EM_ANDAMENTO',
  'PULSO_MUITO_SEGUIDO',
  'PULSOS_DEMAIS',
  'ABRE_PELO_LACO',
] as const;
export type CodigoDeRecusa = (typeof RECUSAS)[number];

export type Veredito =
  | { readonly aceito: true; readonly pulsoMs: number; readonly pedidoId: string }
  | { readonly aceito: false; readonly codigo: CodigoDeRecusa; readonly mensagem: string };

export const OCORRENCIAS = [
  'MUDOU_DE_ESTADO',
  'COMANDO_ACEITO',
  'COMANDO_RECUSADO',
  'PULSO_ENVIADO',
  'PULSO_FALHOU',
  'ABERTURA_NAO_CONFIRMADA',
  'PORTAO_TRAVADO',
  'PORTAO_ABERTO_DEMAIS',
  'PORTARIA_NAO_RESPONDEU',
  'OBSTRUCAO_NO_PORTAO',
  'BORDA_ACIONADA',
  'CENTRAL_EM_FALHA',
  'CENTRAL_NORMALIZOU',
  'EMERGENCIA_ACIONADA',
  'EMERGENCIA_ENCERRADA',
  'OPERACAO_MANUAL',
  'PORTAO_BLOQUEADO',
  'PORTAO_LIBERADO',
  'PULSOS_DEMAIS',
  'FALHA_LIMPA',
] as const;
export type CodigoDeOcorrencia = (typeof OCORRENCIAS)[number];

/** O quanto alguém precisa olhar. ALERTA vira notificação de prioridade alta. */
export type Gravidade = 'INFO' | 'AVISO' | 'ALERTA';

/**
 * Algo que aconteceu no portão e precisa ficar registrado. A máquina é pura:
 * ela devolve ocorrências, e quem chama grava os eventos e manda à nuvem.
 */
export interface OcorrenciaDoPortao {
  readonly portaoId: string;
  readonly em: Date;
  readonly codigo: CodigoDeOcorrencia;
  /** Texto para o histórico. NUNCA contém placa. */
  readonly mensagem: string;
  readonly estado: EstadoDoPortao;
  readonly estadoAnterior: EstadoDoPortao;
  readonly gravidade: Gravidade;
  readonly pedidoId?: string;
  readonly origem?: OrigemDoPedido;
  readonly quem?: string;
}

export interface RespostaDoPedido {
  readonly veredito: Veredito;
  readonly ocorrencias: readonly OcorrenciaDoPortao[];
}
