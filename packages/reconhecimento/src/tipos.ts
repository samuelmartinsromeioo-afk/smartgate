/**
 * Reconhecimento: o que chega do portão e como ele é descrito.
 *
 * Vocabulário desta camada:
 *
 *   QUADRO    uma captura: um evento de placa da câmera (ou do simulador).
 *             Uma passagem de carro gera vários, um por quadro aproveitável.
 *   PRESENÇA  quadros seguidos do mesmo veículo, ainda chegando.
 *   PASSAGEM  a presença fechada: UMA decisão por passagem, nunca uma por quadro.
 *
 * Nada aqui fala com banco, rede ou relógio: o instante vem de fora. Assim
 * cada caso de campo (noite, chuva, carona, placa suja) vira teste de unidade.
 */

import type { CategoriaDeVeiculo, Motivo, Sentido } from '@sg/regras';

/** Métricas da captura. O que a câmera não informa fica `null` e não vira motivo. */
export interface MetricasDaCaptura {
  /** Largura da placa na imagem, em pixels. Abaixo do mínimo, o OCR não é confiável. */
  readonly larguraDaPlacaPx: number | null;
  /** 0 a 1, como a câmera informa (foco/contraste). */
  readonly nitidez: number | null;
  /** 0 a 1: luz da cena. Baixa + infravermelho = cor não confiável. */
  readonly luminancia: number | null;
}

export const SEM_METRICAS: MetricasDaCaptura = { larguraDaPlacaPx: null, nitidez: null, luminancia: null };

export interface CaractereLido {
  readonly caractere: string;
  readonly confianca: number;
}

/** Uma captura, já no nosso formato (os drivers traduzem cada fabricante). */
export interface QuadroDeCaptura {
  /** Id do evento NA CÂMERA: é a chave de idempotência, o mesmo id nunca conta duas vezes. */
  readonly id: string;
  /** Qual câmera (nome configurado no servidor local). */
  readonly camera: string;
  readonly portaoId: string | null;
  readonly sentido: Sentido;
  readonly em: Date;
  /** Texto do OCR da câmera, sem normalizar. `null` = capturou veículo sem placa legível. */
  readonly placaBruta: string | null;
  /** 0 a 1, como o motor informa. Ausente = não dá para afirmar nada: trata-se como baixa. */
  readonly confianca: number | null;
  /** Confiança por caractere, quando a câmera informa. */
  readonly caracteres: readonly CaractereLido[] | null;
  readonly corBruta: string | null;
  readonly categoriaBruta: string | null;
  /** Marca e modelo: informativo na v1, não decide nada (docs/01 §4). */
  readonly marcaModelo: string | null;
  readonly metricas: MetricasDaCaptura;
  /** Infravermelho ligado: a cor lida não é confiável. */
  readonly infravermelho: boolean;
  readonly viaturaDetectada: boolean;
  /** Onde buscar a imagem para a segunda leitura. Sem imagem, não há segunda leitura. */
  readonly imagem: string | null;
}

export type CodigoDoReconhecimento = Extract<
  Motivo['codigo'],
  | 'SEM_PLACA'
  | 'PLACA_PEQUENA'
  | 'IMAGEM_SEM_NITIDEZ'
  | 'PLACA_INCOMPLETA'
  | 'FORMATO_INVALIDO'
  | 'CONFIANCA_AUSENTE'
  | 'CARACTERE_DUVIDOSO'
  | 'QUADROS_DIVERGENTES'
  | 'AMBIGUIDADE_ENTRE_QUADROS'
  | 'POSSIVEL_CARONA'
  | 'PLACA_EM_DOIS_PORTOES'
  | 'TENTATIVAS_REPETIDAS'
  | 'VERIFICACAO_REFORCADA'
>;

/** Observação do reconhecimento. Mesma forma dos motivos da decisão: vai direto para o porteiro. */
export interface Observacao extends Motivo {
  readonly codigo: CodigoDoReconhecimento;
}

export const obs = (codigo: CodigoDoReconhecimento, mensagem: string): Observacao => ({ codigo, mensagem });

/** Quadros descartados antes de virar passagem (não geram decisão). */
export type CodigoDeDescarte = 'EVENTO_DUPLICADO' | 'LEITURA_REPETIDA' | 'QUADROS_DEMAIS';

export interface Descarte {
  readonly codigo: CodigoDeDescarte;
  /** Sem placa dentro: a mensagem é gravada em texto claro (ver qualidade.ts). */
  readonly mensagem: string;
  /** Placa canônica envolvida, em campo próprio: a nuvem a cifra. */
  readonly placa: string | null;
}

/**
 * Limites do reconhecimento. Todos configuráveis por condomínio: os valores
 * abaixo são ponto de partida, a serem ajustados com medições no local
 * (docs/01 §3: número de fabricante e de artigo não valem para a instalação).
 */
export interface ConfiguracaoDoReconhecimento {
  /** Placa menor que isto na imagem: leitura não confiável. */
  readonly larguraMinimaDaPlacaPx: number;
  readonly nitidezMinima: number;
  /** Caractere abaixo disto puxa a confiança do quadro para baixo. */
  readonly confiancaMinimaDoCaractere: number;
  /** Abaixo desta luz, a cor não é usada para decidir. */
  readonly luminanciaMinimaParaCor: number;
  /** Sem quadro novo por este tempo, a passagem fecha. */
  readonly silencioDaPassagemMs: number;
  /** Teto de duração: veículo parado na frente da câmera não prende a decisão. */
  readonly duracaoMaximaDaPassagemMs: number;
  /** Quadros por passagem (defesa de memória). */
  readonly quadrosMaximosPorPassagem: number;
  /** Mesma placa no mesmo portão outra vez dentro disto: leitura repetida, não é passagem nova. */
  readonly leituraRepetidaMs: number;
  /** Outro veículo logo atrás, no mesmo portão: possível carona. */
  readonly caronaMs: number;
  /** Mesma placa em dois portões dentro disto: impossível, alerta. */
  readonly doisPortoesMs: number;
  /** Tentativas sem sucesso da mesma placa antes de exigir verificação. */
  readonly tentativasAntesDeAlertar: number;
  readonly janelaDeTentativasMs: number;
  /** Depois do alerta, por quanto tempo a placa não abre sozinha. */
  readonly verificacaoReforcadaMs: number;
}

export const RECONHECIMENTO_PADRAO: ConfiguracaoDoReconhecimento = {
  larguraMinimaDaPlacaPx: 90,
  nitidezMinima: 0.35,
  confiancaMinimaDoCaractere: 0.5,
  luminanciaMinimaParaCor: 0.25,
  silencioDaPassagemMs: 1_500,
  duracaoMaximaDaPassagemMs: 6_000,
  quadrosMaximosPorPassagem: 60,
  leituraRepetidaMs: 30_000,
  caronaMs: 4_000,
  doisPortoesMs: 60_000,
  tentativasAntesDeAlertar: 3,
  janelaDeTentativasMs: 300_000,
  verificacaoReforcadaMs: 900_000,
};

export type { CategoriaDeVeiculo, Motivo, Sentido };
