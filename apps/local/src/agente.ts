import {
  type Cadastros,
  type ConteudoDoPacote,
  LOTE_MAXIMO_DE_EVENTOS,
  type MensagemDoLocal,
  TIPOS_DE_EVENTO,
  type TipoDeEvento,
  TAMANHO_MAXIMO_DA_MENSAGEM,
  assinar,
  lerMensagem,
  mensagemDaNuvemSchema,
  verificar,
} from '@sg/protocolo';
import { normalizarPlaca, type OrdemLocalDaPlaca } from '@sg/regras';
import { WebSocket } from 'ws';

import type { PrismaClient } from '../gerado/prisma/index.js';
import { type LeituraDoPortao, type ResultadoDoDecisor, decidirComPacote } from './decisor.js';
import { uuidv7 } from './uuidv7.js';

export const VERSAO_DO_SOFTWARE = '0.1.0';

export interface OpcoesDoAgente {
  readonly intervaloDoOutboxMs?: number;
  readonly prazoDaConfirmacaoMs?: number;
  readonly log?: (msg: string) => void;
  /**
   * Contingência (Fase 5): ordens dadas por pessoa no servidor local e
   * confiança no relógio. Opcional de propósito — sem ela o agente decide
   * exatamente como na Fase 3.
   */
  readonly contingencia?: ContextoDeContingencia;
}

/** O que a decisão precisa saber da contingência local. */
export interface ContextoDeContingencia {
  ordemLocal(placa: string | null, agora: Date): Promise<OrdemLocalDaPlaca | null>;
  relogioConfiavel(ultimaSincronizacaoEm: Date | null): Promise<boolean>;
}

type Identidade = NonNullable<Awaited<ReturnType<PrismaClient['identidade']['findUnique']>>>;

/**
 * Mantém o canal com a nuvem: prova a identidade, aplica pacotes assinados e
 * esvazia o outbox. Se a internet cair, o condomínio segue funcionando com o
 * último pacote; os eventos esperam na fila e saem quando o canal voltar.
 */
export class Agente {
  private ws: WebSocket | null = null;
  private parado = false;
  private tentativa = 0;
  private emVoo: { ids: string[]; desde: number } | null = null;
  private timerDoOutbox: NodeJS.Timeout | null = null;
  private timerDeReconexao: NodeJS.Timeout | null = null;
  private autenticado = false;
  /** Mensagens tratadas uma por vez, na ordem de chegada. */
  private fila: Promise<void> = Promise.resolve();
  private readonly log: (msg: string) => void;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly identidade: Identidade,
    private readonly chavePrivada: string,
    private readonly opcoes: OpcoesDoAgente = {},
  ) {
    this.log = opcoes.log ?? ((m) => console.log(`[agente] ${m}`));
  }

  iniciar(): void {
    this.parado = false;
    this.conectar();
    this.timerDoOutbox = setInterval(() => void this.enviarOutbox(), this.opcoes.intervaloDoOutboxMs ?? 2_000);
  }

  parar(): void {
    this.parado = true;
    if (this.timerDoOutbox) clearInterval(this.timerDoOutbox);
    if (this.timerDeReconexao) clearTimeout(this.timerDeReconexao);
    this.ws?.terminate();
  }

  get conectado(): boolean {
    return this.autenticado && this.ws?.readyState === WebSocket.OPEN;
  }

  /** Versão do pacote vigente (0 = nenhum ainda). */
  async versaoAtual(): Promise<number> {
    const p = await this.prisma.pacoteAplicado.findFirst({ orderBy: { versao: 'desc' }, select: { versao: true } });
    return p?.versao ?? 0;
  }

  /** Põe um evento na fila. É o único jeito de um evento sair daqui. */
  async registrarEvento(tipo: TipoDeEvento, dados: Record<string, unknown>, ocorridoEm = new Date()): Promise<string> {
    const id = uuidv7(ocorridoEm.getTime());
    await this.prisma.outbox.create({ data: { id, tipo, ocorridoEm, dados: dados as object } });
    return id;
  }

  private conectar(): void {
    if (this.parado) return;
    const url = new URL('/sync', this.identidade.apiUrl);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(url, { maxPayload: TAMANHO_MAXIMO_DA_MENSAGEM, handshakeTimeout: 10_000 });
    this.ws = ws;
    this.autenticado = false;
    this.emVoo = null;

    ws.on('message', (dados) => {
      const texto = dados.toString();
      this.fila = this.fila.then(() => this.tratar(texto)).catch((e: unknown) => this.log(`erro: ${String(e)}`));
    });
    ws.on('close', (codigo, motivo) => {
      this.autenticado = false;
      this.emVoo = null;
      if (this.parado) return;
      this.log(`canal fechado (${codigo} ${motivo.toString()}); reconectando`);
      this.agendarReconexao();
    });
    ws.on('error', (e) => this.log(`erro no canal: ${e.message}`));
    // O ping da nuvem a cada 30 s prova que o canal está vivo.
    ws.on('ping', () => {
      if (this.autenticado) void this.marcarSincronizado();
    });
  }

  private ultimaMarca = 0;

  /** Registra contato confirmado com a nuvem (no máximo uma escrita por minuto). */
  private async marcarSincronizado(agoraMesmo = false): Promise<void> {
    if (!agoraMesmo && Date.now() - this.ultimaMarca < 60_000) return;
    this.ultimaMarca = Date.now();
    await this.prisma.identidade.update({ where: { id: 1 }, data: { ultimaSincronizacaoEm: new Date() } });
  }

  /**
   * Uma passagem pelo portão: decide com o último pacote aplicado, atualiza o
   * estado da placa e põe o evento na fila. Funciona sem internet.
   *
   * O comando físico ao portão NÃO sai daqui: quem decide é esta função, e
   * quem comanda é o ouvinte `aoDecidir` do reconhecimento (Fase 5). Assim a
   * decisão continua testável sem equipamento nenhum.
   */
  async processarLeitura(leitura: LeituraDoPortao, agora = new Date()): Promise<ResultadoDoDecisor & { eventoId: string }> {
    const [pacote, identidade] = await Promise.all([
      this.prisma.pacoteAplicado.findFirst({ orderBy: { versao: 'desc' } }),
      this.prisma.identidade.findUniqueOrThrow({ where: { id: 1 } }),
    ]);
    const lidaCanonica = normalizarPlaca(leitura.camera?.placa ?? '');
    const placa = lidaCanonica.valida ? lidaCanonica.canonica : null;
    const [estadoDaPlaca, visitantesDentro, ordemLocal, relogioConfiavel] = await Promise.all([
      placa ? this.prisma.estadoDaPlaca.findUnique({ where: { placa } }) : null,
      this.prisma.estadoDaPlaca.count({ where: { tipo: 'VISITANTE', ultimoSentido: 'ENTRADA' } }),
      this.opcoes.contingencia?.ordemLocal(placa, agora) ?? null,
      this.opcoes.contingencia?.relogioConfiavel(identidade.ultimaSincronizacaoEm) ?? true,
    ]);
    const r = decidirComPacote(
      pacote ? { versao: pacote.versao, cadastros: pacote.cadastros as unknown as Cadastros } : null,
      leitura,
      {
        ultimoSentidoDaPlaca: (estadoDaPlaca?.ultimoSentido as 'ENTRADA' | 'SAIDA' | undefined) ?? null,
        visitantesDentro,
        ultimaSincronizacaoEm: identidade.ultimaSincronizacaoEm,
        ordemLocal,
        relogioConfiavel,
      },
      agora,
    );
    if (r.dados.placa && (r.decisao.acao === 'ABRIR' || r.decisao.acao === 'REGISTRAR')) {
      const tipo = r.decisao.acao === 'REGISTRAR' ? (estadoDaPlaca?.tipo ?? 'DESCONHECIDO') : r.dados.tipo;
      await this.prisma.estadoDaPlaca.upsert({
        where: { placa: r.dados.placa },
        create: { placa: r.dados.placa, ultimoSentido: leitura.sentido, tipo, em: agora },
        update: { ultimoSentido: leitura.sentido, tipo, em: agora },
      });
    }
    const eventoId = await this.registrarEvento('acesso', r.dados as unknown as Record<string, unknown>, agora);
    return { ...r, eventoId };
  }

  /** Espera crescente (1 s, 2 s, 4 s... até 60 s) com sorteio, para mil condomínios não voltarem juntos. */
  private agendarReconexao(): void {
    const base = Math.min(60_000, 1_000 * 2 ** this.tentativa);
    this.tentativa = Math.min(this.tentativa + 1, 10);
    const espera = base / 2 + Math.random() * (base / 2);
    this.timerDeReconexao = setTimeout(() => this.conectar(), espera);
  }

  private enviar(m: MensagemDoLocal): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  private async tratar(bruto: string): Promise<void> {
    const m = lerMensagem(mensagemDaNuvemSchema, bruto);
    if (m == null) {
      this.log('mensagem inválida da nuvem, ignorada');
      return;
    }
    switch (m.tipo) {
      case 'desafio': {
        const em = new Date().toISOString();
        const conteudo = { servidorLocalId: this.identidade.servidorLocalId, nonce: m.nonce, em };
        this.enviar({
          tipo: 'resposta',
          ...conteudo,
          versaoDoPacote: await this.versaoAtual(),
          versaoDoSoftware: VERSAO_DO_SOFTWARE,
          assinatura: assinar(this.chavePrivada, 'sg/desafio/v1', conteudo),
        });
        return;
      }
      case 'pronto':
        this.autenticado = true;
        this.tentativa = 0;
        return this.marcarSincronizado(true);
      case 'pacote':
        return this.aplicarPacote(m);
      case 'eventos_confirmados': {
        await this.prisma.outbox.deleteMany({ where: { id: { in: m.ids } } });
        this.emVoo = null;
        return this.marcarSincronizado();
      }
      case 'erro':
        this.log(`nuvem recusou: ${m.codigo}`);
    }
  }

  /**
   * Só aplica pacote assinado pela chave da nuvem FIXADA na inscrição, feito
   * para ESTE servidor e mais novo que o atual. Qualquer outro é descartado e
   * vira um evento de diagnóstico.
   */
  private async aplicarPacote(p: ConteudoDoPacote & { assinatura: string }): Promise<void> {
    const { assinatura, ...resto } = p;
    const conteudo: ConteudoDoPacote = {
      servidorLocalId: resto.servidorLocalId,
      condominioId: resto.condominioId,
      versao: resto.versao,
      geradoEm: resto.geradoEm,
      cadastros: resto.cadastros,
    };
    const problema =
      conteudo.servidorLocalId !== this.identidade.servidorLocalId || conteudo.condominioId !== this.identidade.condominioId
        ? 'PACOTE_DE_OUTRO_DESTINO'
        : !verificar(this.identidade.chavePublicaDaNuvem, 'sg/pacote/v1', conteudo, assinatura)
          ? 'ASSINATURA_INVALIDA'
          : conteudo.versao <= (await this.versaoAtual())
            ? 'VERSAO_ANTIGA'
            : null;
    if (problema != null) {
      this.log(`pacote recusado: ${problema}`);
      await this.registrarEvento('diagnostico', { problema: `PACOTE_RECUSADO:${problema}`, versao: conteudo.versao });
      return;
    }
    await this.prisma.pacoteAplicado.create({
      data: { versao: conteudo.versao, geradoEm: new Date(conteudo.geradoEm), cadastros: conteudo.cadastros as object, assinatura },
    });
    this.log(`pacote ${conteudo.versao} aplicado`);
    await this.marcarSincronizado(true);
    this.enviar({ tipo: 'pacote_recebido', versao: conteudo.versao });
  }

  /** Envia o lote mais antigo; um lote por vez. Sem confirmação no prazo, reenvia (é idempotente). */
  private async enviarOutbox(): Promise<void> {
    if (!this.conectado) return;
    if (this.emVoo && Date.now() - this.emVoo.desde < (this.opcoes.prazoDaConfirmacaoMs ?? 15_000)) return;
    const lote = await this.prisma.outbox.findMany({ orderBy: { id: 'asc' }, take: LOTE_MAXIMO_DE_EVENTOS });
    if (lote.length === 0) return;
    this.emVoo = { ids: lote.map((e) => e.id), desde: Date.now() };
    await this.prisma.outbox.updateMany({ where: { id: { in: this.emVoo.ids } }, data: { tentativas: { increment: 1 } } });
    this.enviar({
      tipo: 'eventos',
      eventos: lote.map((e) => ({
        id: e.id,
        tipo: (TIPOS_DE_EVENTO as readonly string[]).includes(e.tipo) ? (e.tipo as TipoDeEvento) : 'diagnostico',
        ocorridoEm: e.ocorridoEm.toISOString(),
        dados: e.dados as Record<string, unknown>,
      })),
    });
  }
}
