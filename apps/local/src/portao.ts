/**
 * O portão de verdade, no condomínio.
 *
 *   decisão (@sg/regras) → MaquinaDoPortao (@sg/portao) → driver → contato seco
 *                                      ↑
 *                          entradas lidas da controladora
 *
 * O que mora aqui e em nenhum outro lugar: o tempo real (ler as entradas de
 * tantos em tantos milissegundos, correr os prazos), o pulso no relé e a
 * escrita dos eventos. A regra de quando pode pulsar está toda no pacote puro
 * `@sg/portao`, que é testado sem portão nenhum.
 *
 * Três coisas que este arquivo garante, e que valem reler antes de mexer:
 *
 *  1. **O pulso é um toque.** O driver recebe uma duração com teto do
 *     `@sg/portao`; se a chamada demorar além disso, ela é abandonada e tratada
 *     como falha. Nunca existe caminho que deixe o relé acionado.
 *  2. **Controladora muda = portão não apto.** Se não dá para ler a
 *     fotocélula, não dá para afirmar que o vão está livre, e aí a decisão não
 *     abre sozinho (vai para a portaria).
 *  3. **Nenhum comando é reenviado sozinho.** Pulso que falhou fica registrado
 *     e para ali. Quem insiste é a pessoa, vendo o caso na portaria.
 */

import {
  type ConfiguracaoDoPortao,
  type EstadoDoPortao,
  type LimitesDoPortao,
  MaquinaDoPortao,
  type OcorrenciaDoPortao,
  type OrigemDoPedido,
  PORTAO_PADRAO,
  type Veredito,
} from '@sg/portao';
import type { Cadastros } from '@sg/protocolo';
import type { ContextoDaControladora, DriverDeControladora } from '@sg/drivers';

import type { Processada } from './reconhecimento.js';
import { uuidv7 } from './uuidv7.js';

/** Portão único do condomínio: o cadastro manda `portaoId` nulo. */
export const PORTAO_UNICO = 'unico';

export interface PortaoLigado {
  /** Chave interna: o id do cadastro, ou `unico`. */
  readonly chave: string;
  /** Id do cadastro, para o evento. `null` no portão único. */
  readonly portaoId: string | null;
  readonly nome: string;
  readonly driver: DriverDeControladora;
  readonly contexto: ContextoDaControladora;
  readonly maquina: MaquinaDoPortao;
  readonly intervaloDaLeituraMs: number;
}

/**
 * Só isto do agente é usado aqui. Tipar o mínimo deixa a bancada rodar sem
 * banco e sem nuvem: o simulador passa um registrador que imprime na tela.
 */
export interface RegistradorDeEventos {
  registrarEvento(tipo: 'estado_do_portao' | 'estado_do_equipamento' | 'operacao_manual', dados: Record<string, unknown>, ocorridoEm?: Date): Promise<string>;
}

export interface OpcoesDosPortoes {
  readonly log?: (msg: string) => void;
  /** Falhas seguidas de leitura antes de considerar a controladora muda. */
  readonly falhasAteMuda?: number;
  /**
   * Avisado de TODA ocorrência, inclusive as que não vão para a nuvem. É por
   * aqui que a tela da portaria (Fase 6) acompanha o portão ao vivo e que o
   * relatório de bancada vê o que aconteceu. Erro aqui não para o portão.
   */
  readonly aoOcorrer?: (oc: OcorrenciaDoPortao, portao: PortaoLigado) => void;
  /** Para teste: substitui o relógio. */
  readonly agora?: () => Date;
}

interface Saude {
  falhas: number;
  muda: boolean;
}

/**
 * Ocorrência que vale um evento para a nuvem. Mudança de estado comum (um
 * carro passando) fica só no log local: oito eventos por passagem encheriam a
 * fila sem ninguém olhar. Vai para a nuvem o que alguém precisa ver.
 */
const ESTADOS_QUE_IMPORTAM: readonly EstadoDoPortao[] = ['ABERTO', 'FALHA', 'BLOQUEADO', 'MANUAL', 'EMERGENCIA'];

export function vaiParaANuvem(oc: OcorrenciaDoPortao): boolean {
  if (oc.gravidade !== 'INFO') return true;
  if (oc.codigo === 'COMANDO_ACEITO') return true;
  if (oc.codigo === 'MUDOU_DE_ESTADO') return ESTADOS_QUE_IMPORTAM.includes(oc.estado);
  return false;
}

export class Portoes {
  private readonly ligados = new Map<string, PortaoLigado>();
  private readonly saude = new Map<string, Saude>();
  private readonly timers: NodeJS.Timeout[] = [];
  private readonly log: (msg: string) => void;
  private readonly agora: () => Date;
  /** Uma operação por vez por portão: nada de dois pulsos se cruzando. */
  private fila = new Map<string, Promise<unknown>>();

  constructor(
    private readonly agente: RegistradorDeEventos,
    private readonly opcoes: OpcoesDosPortoes = {},
  ) {
    this.log = opcoes.log ?? ((m) => console.log(`[portão] ${m}`));
    this.agora = opcoes.agora ?? (() => new Date());
  }

  get portoes(): readonly PortaoLigado[] {
    return [...this.ligados.values()];
  }

  /** Liga um portão. A chave vem do cadastro; `null` é o portão único. */
  ligar(p: {
    portaoId: string | null;
    nome: string;
    driver: DriverDeControladora;
    contexto: ContextoDaControladora;
    configuracao?: ConfiguracaoDoPortao;
    intervaloDaLeituraMs?: number;
  }): PortaoLigado {
    const chave = p.portaoId ?? PORTAO_UNICO;
    const ligado: PortaoLigado = {
      chave,
      portaoId: p.portaoId,
      nome: p.nome,
      driver: p.driver,
      contexto: p.contexto,
      maquina: new MaquinaDoPortao(chave, { configuracao: p.configuracao ?? PORTAO_PADRAO }),
      intervaloDaLeituraMs: p.intervaloDaLeituraMs ?? 300,
    };
    this.ligados.set(chave, ligado);
    this.saude.set(chave, { falhas: 0, muda: false });
    return ligado;
  }

  /** Bloqueios que estavam guardados no banco: portão bloqueado continua bloqueado. */
  aplicarBloqueios(bloqueios: ReadonlyMap<string, { motivo: string; quem: string }>): void {
    for (const [chave, b] of bloqueios) {
      const p = this.ligados.get(chave);
      if (p == null) continue;
      void this.registrar(p, p.maquina.bloquear(b.quem, b.motivo, this.agora()));
      this.log(`${p.nome}: bloqueado desde antes do reinício (${b.motivo})`);
    }
  }

  /** Limites novos vindos do pacote, e quais portões abrem pelo laço. */
  aplicarCadastros(cadastros: Cadastros | null): void {
    const limites: LimitesDoPortao = cadastros?.configuracao.portao ?? PORTAO_PADRAO;
    for (const p of this.ligados.values()) {
      const doCadastro = cadastros?.portoes.find((x) => x.id === p.portaoId);
      const abrePeloLaco = doCadastro?.abrePeloLaco ?? PORTAO_PADRAO.abrePeloLaco;
      p.maquina.aplicarConfiguracao({ ...limites, abrePeloLaco });
    }
  }

  iniciar(): void {
    for (const p of this.ligados.values()) {
      this.timers.push(setInterval(() => void this.lerEntradas(p), p.intervaloDaLeituraMs));
    }
    this.timers.push(setInterval(() => void this.tique(), 250));
  }

  async parar(): Promise<void> {
    for (const t of this.timers) clearInterval(t);
    this.timers.length = 0;
    await Promise.allSettled([...this.fila.values()]);
  }

  /**
   * O portão pode receber comando agora? É isto que a decisão usa em
   * `portaoApto`. Controladora muda conta como não apto: sem ler os sensores,
   * não se afirma que o vão está livre.
   */
  aptoPara(portaoId: string | null): boolean {
    const p = this.ligados.get(portaoId ?? PORTAO_UNICO);
    if (p == null) return true; // portão sem controladora nossa: a regra não depende daqui
    if (this.saude.get(p.chave)?.muda === true) return false;
    const e = p.maquina.estado;
    return e !== 'BLOQUEADO' && e !== 'FALHA' && e !== 'MANUAL' && e !== 'EMERGENCIA';
  }

  /**
   * Estado de cada portão: para o log, para a bancada e para a tela da
   * portaria. A `chave` é o que identifica o portão nos comandos — sem ela, a
   * tela não saberia em qual portão está mandando abrir.
   */
  estados(): readonly { chave: string; portaoId: string | null; nome: string; estado: EstadoDoPortao; muda: boolean }[] {
    return [...this.ligados.values()].map((p) => ({
      chave: p.chave,
      portaoId: p.portaoId,
      nome: p.nome,
      estado: p.maquina.estado,
      muda: this.saude.get(p.chave)?.muda === true,
    }));
  }

  // --- o caminho da decisão até o relé ----------------------------------------

  /**
   * Ouvinte do reconhecimento: é por aqui que a decisão chega ao portão.
   * Nunca lança: o reconhecimento não pode travar por causa do portão.
   */
  aoDecidir(p: Processada): void {
    const chave = (p.passagem.portaoId ?? PORTAO_UNICO);
    const ligado = this.ligados.get(chave);
    if (ligado == null) return;
    const agora = this.agora();
    if (p.acao === 'ABRIR') {
      void this.enfileirar(ligado, () => this.pedirAbertura(ligado, 'DECISAO', {}, agora));
      return;
    }
    if (p.acao === 'CONSULTAR_PORTARIA') {
      void this.registrar(ligado, ligado.maquina.informarFase('AGUARDANDO_PORTARIA', agora));
      return;
    }
    // NEGAR e REGISTRAR (saída livre): a passagem terminou sem comando.
    void this.registrar(ligado, ligado.maquina.encerrarFase(agora));
  }

  /**
   * Um quadro da câmera foi aceito. O primeiro é "veículo detectado"; os
   * seguintes, "placa em processamento". Quem decide qual é o estado atual do
   * portão, não um contador aqui: assim funciona igual se a câmera repetir.
   */
  informarCaptura(portaoId: string | null): void {
    const p = this.ligados.get(portaoId ?? PORTAO_UNICO);
    if (p == null) return;
    const e = p.maquina.estado;
    if (e === 'FECHADO' || e === 'DESCONHECIDO') this.informarFase(portaoId, 'VEICULO_DETECTADO');
    else if (e === 'VEICULO_DETECTADO') this.informarFase(portaoId, 'PLACA_EM_PROCESSAMENTO');
  }

  /** A passagem fechou e vai ser decidida. */
  informarAvaliacao(portaoId: string | null): void {
    const p = this.ligados.get(portaoId ?? PORTAO_UNICO);
    if (p == null) return;
    const e = p.maquina.estado;
    if (e === 'VEICULO_DETECTADO' || e === 'PLACA_EM_PROCESSAMENTO' || e === 'FECHADO' || e === 'DESCONHECIDO') {
      this.informarFase(portaoId, 'AGUARDANDO_AUTORIZACAO');
    }
  }

  /** Avisa o portão de que há veículo e placa sendo lida (fases de software). */
  informarFase(portaoId: string | null, fase: 'VEICULO_DETECTADO' | 'PLACA_EM_PROCESSAMENTO' | 'AGUARDANDO_AUTORIZACAO' | 'AUTORIZADO'): void {
    const p = this.ligados.get(portaoId ?? PORTAO_UNICO);
    if (p == null) return;
    void this.registrar(p, p.maquina.informarFase(fase, this.agora()));
  }

  /**
   * Pede a abertura de um portão. Devolve o veredito da máquina: aceito NÃO
   * quer dizer aberto — quer dizer que o pulso saiu e que agora se espera o
   * sensor.
   */
  async abrir(
    portaoId: string | null,
    origem: OrigemDoPedido,
    extras: { quem?: string; motivo?: string } = {},
  ): Promise<Veredito> {
    const p = this.ligados.get(portaoId ?? PORTAO_UNICO);
    if (p == null) return { aceito: false, codigo: 'CENTRAL_EM_FALHA', mensagem: 'Não há controladora configurada para este portão.' };
    return this.enfileirar(p, () => this.pedirAbertura(p, origem, extras, this.agora()));
  }

  async bloquear(portaoId: string | null, quem: string, motivo: string): Promise<void> {
    const p = this.ligados.get(portaoId ?? PORTAO_UNICO);
    if (p == null) return;
    await this.registrar(p, p.maquina.bloquear(quem, motivo, this.agora()));
  }

  async liberar(portaoId: string | null, quem: string): Promise<void> {
    const p = this.ligados.get(portaoId ?? PORTAO_UNICO);
    if (p == null) return;
    await this.registrar(p, p.maquina.liberar(quem, this.agora()));
  }

  async limparFalha(portaoId: string | null, quem: string, motivo: string): Promise<void> {
    const p = this.ligados.get(portaoId ?? PORTAO_UNICO);
    if (p == null) return;
    await this.registrar(p, p.maquina.limparFalha(quem, motivo, this.agora()));
  }

  private async pedirAbertura(
    p: PortaoLigado,
    origem: OrigemDoPedido,
    extras: { quem?: string; motivo?: string },
    agora: Date,
  ): Promise<Veredito> {
    const pedido = {
      id: uuidv7(agora.getTime()),
      origem,
      criadoEm: agora,
      ...(extras.quem != null ? { quem: extras.quem } : {}),
      ...(extras.motivo != null ? { motivo: extras.motivo } : {}),
    };
    const r = p.maquina.pedir(pedido, agora);
    await this.registrar(p, r.ocorrencias);
    if (!r.veredito.aceito) {
      this.log(`${p.nome}: comando recusado (${r.veredito.codigo})`);
      return r.veredito;
    }
    const { pulsoMs } = r.veredito;
    try {
      // Prazo de desistência: nunca ficar preso esperando a controladora.
      await Promise.race([
        p.driver.pulsar(p.contexto, pulsoMs),
        new Promise((_, rejeitar) => setTimeout(() => rejeitar(new Error('a controladora não respondeu no prazo')), pulsoMs + 3_000)),
      ]);
      await this.registrar(p, p.maquina.pulsoEnviado(pedido.id, this.agora()));
      this.log(`${p.nome}: pulso de ${pulsoMs} ms enviado`);
    } catch (e: unknown) {
      const motivo = e instanceof Error ? e.message : 'falha ao falar com a controladora';
      await this.registrar(p, p.maquina.pulsoFalhou(pedido.id, motivo, this.agora()));
      await this.marcarEquipamento(p, 'SEM_RESPOSTA', motivo);
    }
    return r.veredito;
  }

  // --- tempo real -----------------------------------------------------------------

  private async lerEntradas(p: PortaoLigado): Promise<void> {
    try {
      const entradas = await p.driver.ler(p.contexto);
      await this.registrar(p, p.maquina.aplicarEntradas(entradas, this.agora()));
      const s = this.saude.get(p.chave);
      if (s != null && (s.muda || s.falhas > 0)) {
        const voltou = s.muda;
        s.falhas = 0;
        s.muda = false;
        if (voltou) await this.marcarEquipamento(p, 'NORMAL', 'A controladora voltou a responder.');
      }
    } catch (e: unknown) {
      const s = this.saude.get(p.chave);
      if (s == null) return;
      s.falhas += 1;
      if (!s.muda && s.falhas >= (this.opcoes.falhasAteMuda ?? 3)) {
        s.muda = true;
        await this.marcarEquipamento(p, 'SEM_RESPOSTA', e instanceof Error ? e.message : 'a controladora não respondeu');
      }
    }
  }

  /**
   * Uma volta do laço: lê as entradas de todos os portões e corre os prazos.
   * É o que a bancada chama com relógio simulado, para o teste ser igual ao
   * que roda em produção, só sem esperar o tempo de verdade.
   */
  async passo(): Promise<void> {
    for (const p of this.ligados.values()) await this.lerEntradas(p);
    await this.tique();
  }

  async tique(): Promise<void> {
    const agora = this.agora();
    for (const p of this.ligados.values()) await this.registrar(p, p.maquina.tique(agora));
  }

  // --- registro ------------------------------------------------------------------

  private async registrar(p: PortaoLigado, ocorrencias: readonly OcorrenciaDoPortao[]): Promise<void> {
    for (const oc of ocorrencias) {
      this.log(`${p.nome}: ${oc.codigo} — ${oc.mensagem}`);
      try {
        this.opcoes.aoOcorrer?.(oc, p);
      } catch (e: unknown) {
        this.log(`${p.nome}: ouvinte das ocorrências falhou — ${String(e)}`);
      }
      if (!vaiParaANuvem(oc)) continue;
      await this.agente.registrarEvento(
        'estado_do_portao',
        {
          portaoId: p.portaoId,
          codigo: oc.codigo,
          mensagem: oc.mensagem,
          estado: oc.estado,
          estadoAnterior: oc.estadoAnterior,
          gravidade: oc.gravidade,
          ...(oc.pedidoId != null ? { pedidoId: oc.pedidoId } : {}),
          ...(oc.origem != null ? { origem: oc.origem } : {}),
          ...(oc.quem != null ? { quem: oc.quem } : {}),
        },
        oc.em,
      );
    }
  }

  private async marcarEquipamento(p: PortaoLigado, situacao: 'NORMAL' | 'FALHA' | 'SEM_RESPOSTA', mensagem: string): Promise<void> {
    this.log(`${p.nome}: controladora ${situacao} — ${mensagem}`);
    await this.agente.registrarEvento(
      'estado_do_equipamento',
      { equipamento: 'CONTROLADORA', nome: `${p.driver.nome}:${p.nome}`, situacao, mensagem, portaoId: p.portaoId },
      this.agora(),
    );
  }

  /** Uma operação por vez por portão. */
  private enfileirar<T>(p: PortaoLigado, tarefa: () => Promise<T>): Promise<T> {
    const anterior = this.fila.get(p.chave) ?? Promise.resolve();
    const minha = anterior.then(tarefa, tarefa);
    this.fila.set(
      p.chave,
      minha.then(
        () => undefined,
        (e: unknown) => this.log(`${p.nome}: falha na operação — ${String(e)}`),
      ),
    );
    return minha;
  }
}
