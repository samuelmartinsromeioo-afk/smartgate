/**
 * O caminho de um quadro até a decisão, dentro do servidor do condomínio.
 *
 *   câmera → driver → MontadorDePassagens → (segunda leitura) → Vigia
 *          → decisão (@sg/regras) → evento na fila → portaria/portão
 *
 * O que mora aqui e em nenhum outro lugar: o tempo real (timer que fecha
 * passagem por silêncio), a chamada ao serviço de reconhecimento e a escrita
 * dos eventos. Toda a lógica continua nos pacotes puros, testável sem isto.
 *
 * Nada aqui depende da internet: se a nuvem cair, o reconhecimento e a decisão
 * seguem com o último pacote aplicado, e os eventos esperam na fila.
 */

import type { Cadastros } from '@sg/protocolo';
import {
  type ConfiguracaoDoReconhecimento,
  MontadorDePassagens,
  type Passagem,
  type QuadroDeCaptura,
  RECONHECIMENTO_PADRAO,
  Vigia,
} from '@sg/reconhecimento';
import type { Decisao, Motivo } from '@sg/regras';

import type { Agente } from './agente.js';
import type { LeituraDoPortao } from './decisor.js';
import type { MotorRemoto } from './motor-remoto.js';

export interface OpcoesDoReconhecimento {
  /** De quanto em quanto tempo olhar se alguma passagem já pode fechar. */
  readonly intervaloDoTiqueMs?: number;
  readonly log?: (msg: string) => void;
  /** Estado do portão (Fase 5): controladora muda ou portão em falha = não apto. */
  readonly portaoApto?: (portaoId: string | null) => boolean;
  /** Estado do portão por extenso, só para o histórico (§12.2). */
  readonly estadoDoPortao?: (portaoId: string | null) => string | null;
  /**
   * Avisado quando um quadro é aceito e quando a decisão vai ser tomada. É o
   * que faz a máquina de estados do portão (Fase 5) andar pelas fases
   * VEICULO_DETECTADO → PLACA_EM_PROCESSAMENTO → AGUARDANDO_AUTORIZACAO sem o
   * reconhecimento precisar conhecer o portão. Erro aqui nunca para a decisão.
   */
  readonly aoCapturar?: (portaoId: string | null) => void;
  readonly aoAvaliar?: (portaoId: string | null) => void;
  /**
   * Avisado a cada passagem decidida. É por aqui que a Fase 5 vai comandar o
   * portão e a tela da portaria vai mostrar o caso ao porteiro. Erro no
   * ouvinte NUNCA interrompe a decisão: o portão não pode depender de quem
   * está só olhando.
   */
  readonly aoDecidir?: (p: Processada) => void;
}

export interface Processada {
  readonly passagem: Passagem;
  readonly acao: Decisao['acao'];
  readonly tipo: Decisao['tipo'];
  /** Placa que decidiu (canônica), quando houve. */
  readonly placa: string | null;
  readonly motivos: readonly string[];
  readonly codigos: readonly Decisao['motivos'][number]['codigo'][];
  readonly eventoId: string;
}

export class Reconhecimento {
  private montador: MontadorDePassagens;
  private vigia: Vigia;
  private cfg: ConfiguracaoDoReconhecimento;
  private timer: NodeJS.Timeout | null = null;
  /** Passagens tratadas uma por vez, na ordem: o vigia conta na ordem certa. */
  private fila: Promise<void> = Promise.resolve();
  private readonly log: (msg: string) => void;

  constructor(
    private readonly agente: Agente,
    private readonly motor: MotorRemoto | null,
    cfg: ConfiguracaoDoReconhecimento = RECONHECIMENTO_PADRAO,
    private readonly opcoes: OpcoesDoReconhecimento = {},
  ) {
    this.cfg = cfg;
    this.montador = new MontadorDePassagens(cfg);
    this.vigia = new Vigia(cfg);
    this.log = opcoes.log ?? ((m) => console.log(`[reconhecimento] ${m}`));
  }

  iniciar(): void {
    this.timer ??= setInterval(() => void this.tique(), this.opcoes.intervaloDoTiqueMs ?? 250);
  }

  /** Fecha o que está aberto antes de desligar: nenhum veículo fica sem registro. */
  async parar(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const p of this.montador.encerrar()) await this.processar(p);
    await this.fila;
  }

  /**
   * Troca os limites quando a nuvem manda configuração nova. Só vale quando
   * não há passagem em andamento: trocar no meio perderia quadros.
   */
  aplicarConfiguracao(nova: ConfiguracaoDoReconhecimento): boolean {
    if (JSON.stringify(nova) === JSON.stringify(this.cfg)) return true;
    if (this.montador.presencasAbertas > 0) return false;
    this.cfg = nova;
    this.montador = new MontadorDePassagens(nova);
    this.vigia = new Vigia(nova);
    this.log('limites do reconhecimento atualizados');
    return true;
  }

  /** Um quadro da câmera. Devolve as passagens que ele fechou, já decididas. */
  async receber(quadro: QuadroDeCaptura, agora = new Date()): Promise<readonly Processada[]> {
    const r = this.montador.receber(quadro, agora);
    if (!r.aceito && r.descarte != null) {
      // Descarte não decide nada, mas fica registrado: é com isto que se mede
      // se a câmera está mal posicionada ou repetindo evento.
      await this.agente.registrarEvento(
        'reconhecimento',
        {
          camera: quadro.camera,
          portaoId: quadro.portaoId,
          sentido: quadro.sentido,
          codigo: r.descarte.codigo,
          mensagem: r.descarte.mensagem,
          // Campo `placa`: a nuvem guarda só o índice cego no evento bruto.
          placa: r.descarte.placa,
        },
        agora,
      );
    }
    if (r.aceito) this.avisar(() => this.opcoes.aoCapturar?.(quadro.portaoId), 'aoCapturar');
    const processadas: Processada[] = [];
    for (const p of r.passagens) processadas.push(await this.processar(p, agora));
    return processadas;
  }

  /** Ouvinte é quem está olhando: se ele falhar, a passagem segue. */
  private avisar(chamar: () => void, qual: string): void {
    try {
      chamar();
    } catch (e: unknown) {
      this.log(`ouvinte ${qual} falhou (a passagem segue): ${String(e)}`);
    }
  }

  /** Chamado pelo timer: fecha passagem por silêncio ou duração. */
  async tique(agora = new Date()): Promise<readonly Processada[]> {
    const processadas: Processada[] = [];
    for (const p of this.montador.fechar(agora)) processadas.push(await this.processar(p, agora));
    return processadas;
  }

  /** Uma passagem por vez, na ordem em que aconteceram. */
  private processar(p: Passagem, agora = new Date()): Promise<Processada> {
    const resultado = this.fila.then(() => this.decidir(p, agora));
    // A fila segue mesmo se uma passagem falhar: o portão não pode travar.
    this.fila = resultado.then(
      () => undefined,
      (e: unknown) => {
        this.log(`falha ao decidir passagem ${p.referencia}: ${String(e)}`);
      },
    );
    return resultado;
  }

  private async decidir(p: Passagem, agora: Date): Promise<Processada> {
    // 1. Segunda leitura: prazo curto, e a falta dela já é tratada como dúvida.
    const segunda = this.motor == null ? null : await this.motor.ler(p.imagem, p.consenso.placa);

    // 2. O que só se vê comparando com as passagens anteriores.
    const alertas: Motivo[] = [...p.observacoes, ...this.vigia.avaliar(p, agora)];

    // 3. Decisão, com o último pacote aplicado.
    this.avisar(() => this.opcoes.aoAvaliar?.(p.portaoId), 'aoAvaliar');
    const leitura = montarLeitura(
      p,
      segunda?.leitura ?? null,
      alertas,
      this.opcoes.portaoApto?.(p.portaoId) ?? true,
      this.opcoes.estadoDoPortao?.(p.portaoId) ?? null,
    );
    const r = await this.agente.processarLeitura(leitura, agora);

    this.vigia.registrarDesfecho(p, r.decisao.acao === 'ABRIR' || r.decisao.acao === 'REGISTRAR' ? 'ABRIU' : 'NAO_ABRIU', agora);
    this.log(`${p.consenso.placa ?? 'placa não lida'} (${p.quadros} quadros): ${r.decisao.acao}`);
    const processada: Processada = {
      passagem: p,
      acao: r.decisao.acao,
      motivos: r.decisao.motivos.map((m) => m.mensagem),
      codigos: r.decisao.motivos.map((m) => m.codigo),
      tipo: r.decisao.tipo,
      placa: r.decisao.placa,
      eventoId: r.eventoId,
    };
    this.avisar(() => this.opcoes.aoDecidir?.(processada), 'da decisão');
    return processada;
  }
}

/** Passagem + segunda leitura → a entrada que a decisão espera. */
export function montarLeitura(
  p: Passagem,
  servidor: LeituraDoPortao['servidor'],
  alertas: readonly Motivo[],
  portaoApto: boolean,
  estadoDoPortao: string | null = null,
): LeituraDoPortao {
  return {
    portaoId: p.portaoId,
    sentido: p.sentido,
    camera: p.consenso.placa == null ? null : { placa: p.consenso.placa, confianca: p.consenso.confianca },
    servidor,
    cor: p.cor,
    corConfiavel: p.corConfiavel,
    categoria: p.categoria,
    viaturaDetectada: p.viaturaDetectada,
    portaoApto,
    alertas,
    nomeDaCamera: p.camera,
    estadoDoPortao,
    quadros: p.quadros,
    quadrosLegiveis: p.consenso.quadrosLegiveis,
  };
}

/** Limites do pacote aplicado (ou os padrões, quando ainda não há pacote). */
export function configuracaoDoPacote(cadastros: Cadastros | null): ConfiguracaoDoReconhecimento {
  return cadastros?.configuracao.reconhecimento ?? RECONHECIMENTO_PADRAO;
}
