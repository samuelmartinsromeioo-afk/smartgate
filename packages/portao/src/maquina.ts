/**
 * A máquina de estados de UM portão.
 *
 * Pura: não fala com a controladora, não lê relógio sozinha, não grava nada.
 * Recebe sinais e pedidos, devolve o veredito e a lista de ocorrências; quem
 * chama (o servidor local) é que pulsa o relé e grava os eventos. É por isso
 * que cada caso de campo aqui vira teste, sem bancada e sem portão.
 *
 * O estado NÃO é guardado como uma variável que vai mudando: ele é CALCULADO
 * a cada sinal, a partir do que os sensores dizem, com o que o software sabe
 * entrando só por último. Assim é impossível o software "achar" que o portão
 * está aberto enquanto o sensor diz outra coisa.
 */

import {
  type CodigoDeOcorrencia,
  type CodigoDeRecusa,
  type ConfiguracaoDoPortao,
  DURACAO_MAXIMA_DO_PULSO_MS,
  type EntradasDoPortao,
  type EstadoDoPortao,
  type FaseDaPassagem,
  type Gravidade,
  type OcorrenciaDoPortao,
  PORTAO_PADRAO,
  type PedidoDeAbertura,
  type RespostaDoPedido,
  SEM_ENTRADAS,
} from './tipos.js';

const MENSAGEM_DA_RECUSA: Record<CodigoDeRecusa, string> = {
  PORTAO_BLOQUEADO: 'O portão está bloqueado; nenhum comando automático sai enquanto alguém não liberar.',
  CENTRAL_EM_FALHA: 'A central do portão está sinalizando falha; o comando não foi enviado.',
  OPERACAO_MANUAL: 'O portão está em operação manual; o comando automático não entra no meio.',
  EMERGENCIA_ACIONADA: 'O dispositivo de emergência do portão está acionado; quem manda agora é ele.',
  PEDIDO_VENCIDO: 'O pedido de abertura venceu antes de chegar ao portão.',
  PEDIDO_REPETIDO: 'Este pedido de abertura já foi usado.',
  OBSTRUCAO_NO_PORTAO: 'A fotocélula está interrompida: há alguém ou algo no vão do portão.',
  BORDA_ACIONADA: 'A borda de segurança está acionada; o portão não recebe comando assim.',
  PORTAO_JA_ABERTO: 'O portão já está aberto; um pulso agora mandaria fechar.',
  COMANDO_EM_ANDAMENTO: 'Já há um comando em andamento neste portão.',
  PULSO_MUITO_SEGUIDO: 'O pulso anterior foi há pouco tempo; a central precisa de intervalo.',
  PULSOS_DEMAIS: 'Pulsos demais neste minuto: isso é defeito, não insistência.',
  ABRE_PELO_LACO: 'Este portão abre sozinho pelo laço; o software só registra a passagem.',
};

export interface OpcoesDaMaquina {
  readonly configuracao?: ConfiguracaoDoPortao;
  /** Estado de partida. O padrão é DESCONHECIDO: ninguém sabe nada ainda. */
  readonly entradas?: Partial<EntradasDoPortao>;
}

export class MaquinaDoPortao {
  private e: EntradasDoPortao = SEM_ENTRADAS;
  private cfg: ConfiguracaoDoPortao;

  private fase: FaseDaPassagem | null = null;
  private faseDesde = 0;
  private bloqueado = false;
  private bloqueioPor: string | null = null;
  /** Falha que fica presa até alguém resolver (portão travado). */
  private falhaPresa: CodigoDeOcorrencia | null = null;

  private ultimaPosicaoFirme: 'ABERTO' | 'FECHADO' | null = null;
  private sentidoDoMovimento: 'ABRINDO' | 'FECHANDO' = 'ABRINDO';

  private pulsos: number[] = [];
  private ultimoPulsoEm = 0;
  private pedidosUsados = new Map<string, number>();
  private comandoEmVoo: { pedidoId: string; desde: number } | null = null;
  private confirmacoesFalhadas = 0;

  private visivel: EstadoDoPortao;
  private visivelDesde = 0;
  private avisouAbertoDemais = false;

  constructor(
    readonly portaoId: string,
    o: OpcoesDaMaquina = {},
  ) {
    this.cfg = o.configuracao ?? PORTAO_PADRAO;
    if (o.entradas) this.e = { ...SEM_ENTRADAS, ...o.entradas };
    // Posição de partida conhecida: é dela que sai o sentido do movimento.
    if (this.e.posicao === 'ABERTO' || this.e.posicao === 'FECHADO') this.ultimaPosicaoFirme = this.e.posicao;
    this.visivel = this.calcular();
  }

  get estado(): EstadoDoPortao {
    return this.calcular();
  }

  get entradas(): EntradasDoPortao {
    return this.e;
  }

  get configuracao(): ConfiguracaoDoPortao {
    return this.cfg;
  }

  /** Há comando esperando o portão se mexer. */
  get aguardandoConfirmacao(): boolean {
    return this.comandoEmVoo != null;
  }

  // --- estado calculado ------------------------------------------------------

  /**
   * A ordem aqui É a regra de precedência, da mais física para a mais
   * especulativa: emergência, falha, operação manual e bloqueio vêm antes de
   * tudo; depois o sensor de posição; só no fim entra o que o software sabe.
   */
  private calcular(): EstadoDoPortao {
    if (this.e.emergencia === true) return 'EMERGENCIA';
    if (this.e.falha === true || this.falhaPresa != null) return 'FALHA';
    if (this.e.manual === true) return 'MANUAL';
    if (this.bloqueado) return 'BLOQUEADO';
    if (this.e.posicao === 'ABERTO') return 'ABERTO';
    if (this.e.posicao === 'INTERMEDIARIO') return this.sentidoDoMovimento;
    if (this.e.posicao === 'FECHADO') return this.fase ?? 'FECHADO';
    // Sem sensor de posição: o software não afirma onde o portão está.
    return this.fase ?? 'DESCONHECIDO';
  }

  private nova(
    agora: Date,
    codigo: CodigoDeOcorrencia,
    mensagem: string,
    gravidade: Gravidade,
    extra: { pedidoId?: string; origem?: PedidoDeAbertura['origem']; quem?: string } = {},
  ): OcorrenciaDoPortao {
    const anterior = this.visivel;
    const estado = this.calcular();
    return { portaoId: this.portaoId, em: agora, codigo, mensagem, estado, estadoAnterior: anterior, gravidade, ...extra };
  }

  /** Fecha o passo: se o estado calculado mudou, isso também é uma ocorrência. */
  private fechar(agora: Date, ocorrencias: OcorrenciaDoPortao[]): readonly OcorrenciaDoPortao[] {
    const estado = this.calcular();
    if (estado !== this.visivel) {
      const anterior = this.visivel;
      ocorrencias.push({
        portaoId: this.portaoId,
        em: agora,
        codigo: 'MUDOU_DE_ESTADO',
        mensagem: `O portão passou de ${anterior} para ${estado}.`,
        estado,
        estadoAnterior: anterior,
        gravidade: estado === 'FALHA' ? 'ALERTA' : 'INFO',
      });
      this.visivel = estado;
      this.visivelDesde = agora.getTime();
      if (estado !== 'ABERTO') this.avisouAbertoDemais = false;
    }
    return ocorrencias;
  }

  // --- sinais do equipamento -------------------------------------------------

  /**
   * Leitura das entradas da controladora. É o ÚNICO caminho pelo qual o estado
   * físico muda. Campos ausentes não mexem no que já se sabia.
   */
  aplicarEntradas(leitura: Partial<EntradasDoPortao>, agora: Date): readonly OcorrenciaDoPortao[] {
    const antes = this.e;
    const e: EntradasDoPortao = { ...antes, ...leitura };
    this.e = e;
    const oc: OcorrenciaDoPortao[] = [];

    // Posição: guarda de onde o portão saiu, para saber se abre ou fecha.
    if (e.posicao !== antes.posicao) {
      if (e.posicao === 'ABERTO' || e.posicao === 'FECHADO') {
        if (e.posicao !== this.ultimaPosicaoFirme) this.sentidoDoMovimento = e.posicao === 'ABERTO' ? 'ABRINDO' : 'FECHANDO';
        this.ultimaPosicaoFirme = e.posicao;
      } else if (e.posicao === 'INTERMEDIARIO') {
        this.sentidoDoMovimento = this.ultimaPosicaoFirme === 'ABERTO' ? 'FECHANDO' : 'ABRINDO';
      }
      // O portão se mexeu: o comando chegou, e a fase de software acabou.
      if (e.posicao !== 'FECHADO') {
        this.comandoEmVoo = null;
        this.confirmacoesFalhadas = 0;
        this.fase = null;
      }
    }

    if (antes.emergencia !== true && e.emergencia === true) {
      oc.push(this.nova(agora, 'EMERGENCIA_ACIONADA', 'O dispositivo de emergência do portão foi acionado.', 'ALERTA'));
      this.fase = null;
    }
    if (antes.emergencia === true && e.emergencia === false) {
      oc.push(this.nova(agora, 'EMERGENCIA_ENCERRADA', 'O dispositivo de emergência do portão voltou ao normal.', 'AVISO'));
    }
    if (antes.falha !== true && e.falha === true) {
      oc.push(this.nova(agora, 'CENTRAL_EM_FALHA', 'A central do portão passou a sinalizar falha.', 'ALERTA'));
      this.fase = null;
    }
    if (antes.falha === true && e.falha === false) {
      oc.push(this.nova(agora, 'CENTRAL_NORMALIZOU', 'A central do portão parou de sinalizar falha.', 'AVISO'));
    }
    if (antes.manual !== true && e.manual === true) {
      oc.push(this.nova(agora, 'OPERACAO_MANUAL', 'O portão passou a ser operado manualmente (chave, botoeira ou destravamento).', 'AVISO'));
      this.fase = null;
    }
    if (antes.fotocelula !== 'INTERROMPIDA' && e.fotocelula === 'INTERROMPIDA') {
      oc.push(this.nova(agora, 'OBSTRUCAO_NO_PORTAO', 'A fotocélula do portão foi interrompida.', 'INFO'));
    }
    if (antes.borda !== true && e.borda === true) {
      oc.push(this.nova(agora, 'BORDA_ACIONADA', 'A borda de segurança do portão foi acionada.', 'ALERTA'));
    }
    return this.fechar(agora, oc);
  }

  // --- fases que o software conhece -------------------------------------------

  /**
   * O reconhecimento avisa em que ponto da passagem está. Vale só enquanto o
   * portão está parado: se o equipamento disser que está se mexendo, ele vence.
   */
  informarFase(fase: FaseDaPassagem, agora: Date): readonly OcorrenciaDoPortao[] {
    const estado = this.calcular();
    const paradoEFechado = estado === 'FECHADO' || estado === 'DESCONHECIDO' || this.fase != null;
    if (!paradoEFechado) return [];
    // Uma fase nunca volta atrás sozinha dentro da mesma passagem.
    this.fase = fase;
    this.faseDesde = agora.getTime();
    return this.fechar(agora, []);
  }

  /** A passagem terminou sem comando (negada, ou o porteiro recusou). */
  encerrarFase(agora: Date): readonly OcorrenciaDoPortao[] {
    this.fase = null;
    return this.fechar(agora, []);
  }

  // --- pedido de abertura ------------------------------------------------------

  /**
   * As verificações locais, na ordem. Nenhuma delas é opinião: ou o sensor
   * diz, ou o relógio diz, ou o pedido diz.
   */
  private examinar(p: PedidoDeAbertura, agora: Date): CodigoDeRecusa | null {
    const t = agora.getTime();
    const estado = this.calcular();
    if (estado === 'EMERGENCIA') return 'EMERGENCIA_ACIONADA';
    if (estado === 'FALHA') return 'CENTRAL_EM_FALHA';
    if (estado === 'MANUAL') return 'OPERACAO_MANUAL';
    // Bloqueio e laço não valem para abertura manual registrada nem emergência:
    // quem está no portão, com motivo registrado, manda mais que a automação.
    const automatico = p.origem === 'DECISAO';
    if (estado === 'BLOQUEADO' && p.origem !== 'EMERGENCIA') return 'PORTAO_BLOQUEADO';
    if (this.cfg.abrePeloLaco && automatico) return 'ABRE_PELO_LACO';
    if (this.pedidosUsados.has(p.id)) return 'PEDIDO_REPETIDO';
    if (t - p.criadoEm.getTime() > this.cfg.validadeDoPedidoMs || t < p.criadoEm.getTime() - 1_000) return 'PEDIDO_VENCIDO';
    if (this.e.borda === true) return 'BORDA_ACIONADA';
    if (this.e.fotocelula === 'INTERROMPIDA') return 'OBSTRUCAO_NO_PORTAO';
    if (this.e.posicao === 'ABERTO') return 'PORTAO_JA_ABERTO';
    if (this.e.posicao === 'INTERMEDIARIO') return 'COMANDO_EM_ANDAMENTO';
    if (this.comandoEmVoo != null && t - this.comandoEmVoo.desde < this.cfg.prazoDaConfirmacaoMs) return 'COMANDO_EM_ANDAMENTO';
    if (this.ultimoPulsoEm !== 0 && t - this.ultimoPulsoEm < this.cfg.intervaloMinimoEntrePulsosMs) return 'PULSO_MUITO_SEGUIDO';
    if (this.pulsos.filter((x) => t - x < 60_000).length >= this.cfg.pulsosMaximosPorMinuto) return 'PULSOS_DEMAIS';
    return null;
  }

  /**
   * Pede a abertura. Devolve o veredito e o que registrar. Aceito não quer
   * dizer aberto: quem chama ainda precisa pulsar e esperar o sensor.
   */
  pedir(p: PedidoDeAbertura, agora: Date): RespostaDoPedido {
    this.limparUsados(agora);
    const recusa = this.examinar(p, agora);
    const oc: OcorrenciaDoPortao[] = [];
    const quem = p.quem != null ? { quem: p.quem } : {};

    if (recusa != null) {
      const grave = recusa === 'PULSOS_DEMAIS' || recusa === 'BORDA_ACIONADA';
      if (recusa === 'PULSOS_DEMAIS') this.falhaPresa = 'PULSOS_DEMAIS';
      oc.push(
        this.nova(agora, 'COMANDO_RECUSADO', MENSAGEM_DA_RECUSA[recusa], grave ? 'ALERTA' : 'AVISO', {
          pedidoId: p.id,
          origem: p.origem,
          ...quem,
        }),
      );
      return { veredito: { aceito: false, codigo: recusa, mensagem: MENSAGEM_DA_RECUSA[recusa] }, ocorrencias: this.fechar(agora, oc) };
    }

    const t = agora.getTime();
    // A trilha do §10 passa por AUTORIZADO antes de COMANDO_ENVIADO. Só aqui,
    // depois de todas as verificações: pedido recusado não muda fase nenhuma.
    this.fase = 'AUTORIZADO';
    this.faseDesde = t;
    this.fechar(agora, oc);
    this.pedidosUsados.set(p.id, t);
    this.pulsos.push(t);
    this.ultimoPulsoEm = t;
    this.comandoEmVoo = { pedidoId: p.id, desde: t };
    this.fase = 'COMANDO_ENVIADO';
    this.faseDesde = t;
    const pulsoMs = Math.min(this.cfg.duracaoDoPulsoMs, DURACAO_MAXIMA_DO_PULSO_MS);
    oc.push(
      this.nova(agora, 'COMANDO_ACEITO', `Comando de abertura aceito (${p.origem.toLowerCase()}), pulso de ${pulsoMs} ms.`, 'INFO', {
        pedidoId: p.id,
        origem: p.origem,
        ...quem,
      }),
    );
    return { veredito: { aceito: true, pulsoMs, pedidoId: p.id }, ocorrencias: this.fechar(agora, oc) };
  }

  /** O driver confirmou que o contato abriu e fechou. */
  pulsoEnviado(pedidoId: string, agora: Date): readonly OcorrenciaDoPortao[] {
    return this.fechar(agora, [this.nova(agora, 'PULSO_ENVIADO', 'O pulso saiu para a central do portão.', 'INFO', { pedidoId })]);
  }

  /** O driver não conseguiu pulsar: o portão não recebeu nada. */
  pulsoFalhou(pedidoId: string, motivo: string, agora: Date): readonly OcorrenciaDoPortao[] {
    this.comandoEmVoo = null;
    this.fase = null;
    // O pulso não saiu: não conta para o intervalo nem para o teto por minuto.
    this.pulsos.pop();
    this.ultimoPulsoEm = this.pulsos[this.pulsos.length - 1] ?? 0;
    return this.fechar(agora, [
      this.nova(agora, 'PULSO_FALHOU', `A controladora não aceitou o comando: ${motivo}`, 'ALERTA', { pedidoId }),
    ]);
  }

  // --- tempo ------------------------------------------------------------------

  /** Chamado de tempos em tempos: é aqui que prazo vencido vira ocorrência. */
  tique(agora: Date): readonly OcorrenciaDoPortao[] {
    const t = agora.getTime();
    const oc: OcorrenciaDoPortao[] = [];
    this.limparUsados(agora);
    this.pulsos = this.pulsos.filter((x) => t - x < 60_000);

    if (this.comandoEmVoo != null && t - this.comandoEmVoo.desde >= this.cfg.prazoDaConfirmacaoMs) {
      const temSensor = this.e.posicao != null;
      this.comandoEmVoo = null;
      this.fase = null;
      if (temSensor) {
        this.confirmacoesFalhadas += 1;
        oc.push(
          this.nova(
            agora,
            'ABERTURA_NAO_CONFIRMADA',
            'O comando saiu, mas o sensor de posição não acusou movimento no prazo.',
            'ALERTA',
          ),
        );
        if (this.confirmacoesFalhadas >= 3) this.falhaPresa = 'ABERTURA_NAO_CONFIRMADA';
      } else {
        oc.push(
          this.nova(
            agora,
            'ABERTURA_NAO_CONFIRMADA',
            'O comando saiu, mas este portão não tem sensor de posição: o sistema não afirma que abriu.',
            'INFO',
          ),
        );
      }
    }

    const estado = this.calcular();
    if ((estado === 'ABRINDO' || estado === 'FECHANDO') && t - this.visivelDesde >= this.cfg.tempoMaximoDeTransitoMs) {
      this.falhaPresa = 'PORTAO_TRAVADO';
      oc.push(this.nova(agora, 'PORTAO_TRAVADO', 'O portão ficou tempo demais em movimento: está travado ou a central não responde.', 'ALERTA'));
    }
    if (estado === 'ABERTO' && !this.avisouAbertoDemais && t - this.visivelDesde >= this.cfg.tempoMaximoAbertoMs) {
      this.avisouAbertoDemais = true;
      oc.push(this.nova(agora, 'PORTAO_ABERTO_DEMAIS', 'O portão está aberto há mais tempo que o previsto.', 'ALERTA'));
    }
    if (this.fase === 'AGUARDANDO_PORTARIA' && t - this.faseDesde >= this.cfg.prazoDaPortariaMs) {
      this.fase = null;
      oc.push(this.nova(agora, 'PORTARIA_NAO_RESPONDEU', 'A portaria não respondeu no prazo; o caso saiu da fila do portão.', 'AVISO'));
    } else if (
      this.fase != null &&
      this.fase !== 'AGUARDANDO_PORTARIA' &&
      this.fase !== 'COMANDO_ENVIADO' &&
      t - this.faseDesde >= this.cfg.prazoDaFaseMs
    ) {
      this.fase = null;
    }
    return this.fechar(agora, oc);
  }

  private limparUsados(agora: Date): void {
    const t = agora.getTime();
    const limite = this.cfg.validadeDoPedidoMs * 4;
    for (const [id, em] of this.pedidosUsados) if (t - em > limite) this.pedidosUsados.delete(id);
  }

  // --- operação por pessoa -------------------------------------------------------

  bloquear(quem: string, motivo: string, agora: Date): readonly OcorrenciaDoPortao[] {
    this.bloqueado = true;
    this.bloqueioPor = quem;
    this.fase = null;
    return this.fechar(agora, [this.nova(agora, 'PORTAO_BLOQUEADO', `Portão bloqueado: ${motivo}`, 'ALERTA', { quem })]);
  }

  liberar(quem: string, agora: Date): readonly OcorrenciaDoPortao[] {
    this.bloqueado = false;
    this.bloqueioPor = null;
    return this.fechar(agora, [this.nova(agora, 'PORTAO_LIBERADO', 'Portão liberado para operar de novo.', 'AVISO', { quem })]);
  }

  get bloqueadoPor(): string | null {
    return this.bloqueado ? this.bloqueioPor : null;
  }

  /**
   * Tira o portão da falha presa. Só por pessoa, com motivo: uma falha que se
   * limpa sozinha é uma falha que ninguém conserta.
   */
  limparFalha(quem: string, motivo: string, agora: Date): readonly OcorrenciaDoPortao[] {
    if (this.falhaPresa == null) return [];
    this.falhaPresa = null;
    this.confirmacoesFalhadas = 0;
    this.pulsos = [];
    return this.fechar(agora, [this.nova(agora, 'FALHA_LIMPA', `Falha do portão encerrada por pessoa: ${motivo}`, 'AVISO', { quem })]);
  }

  get emFalhaPresa(): CodigoDeOcorrencia | null {
    return this.falhaPresa;
  }

  /** Limites novos vindos do pacote da nuvem. */
  aplicarConfiguracao(nova: ConfiguracaoDoPortao): void {
    this.cfg = nova;
  }
}
