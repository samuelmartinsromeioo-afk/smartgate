import { randomBytes } from 'node:crypto';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';

import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { type MensagemDaNuvem, TAMANHO_MAXIMO_DA_MENSAGEM, lerMensagem, mensagemDoLocalSchema } from '@sg/protocolo';
import { WebSocket, WebSocketServer } from 'ws';

import { SyncHub } from './sync.hub.js';
import { type ServidorAutenticado, SyncService } from './sync.service.js';

const CAMINHO = '/sync';
const PRAZO_PARA_AUTENTICAR_MS = 10_000;
const INTERVALO_DO_PING_MS = 30_000;

/**
 * Canal WebSocket com os servidores locais. O servidor local é quem conecta
 * (saída na porta 443): o condomínio não abre porta nenhuma.
 *
 * Autenticação a cada conexão, dentro do TLS: a nuvem manda um nonce
 * aleatório; o servidor local devolve a assinatura Ed25519 dele. Sem
 * assinatura válida em 10 s, a conexão cai.
 */
@Injectable()
export class SyncGateway implements OnModuleDestroy {
  private readonly log = new Logger('Sync');
  private readonly wss = new WebSocketServer({ noServer: true, maxPayload: TAMANHO_MAXIMO_DA_MENSAGEM });
  private ping: NodeJS.Timeout | null = null;
  private readonly vivos = new WeakSet<WebSocket>();

  constructor(
    private readonly sync: SyncService,
    private readonly hub: SyncHub,
  ) {}

  anexar(http: Server): void {
    http.on('upgrade', (req: IncomingMessage, socket: Duplex, cabeca: Buffer) => {
      const caminho = (req.url ?? '').split('?')[0];
      if (caminho !== CAMINHO) {
        socket.destroy();
        return;
      }
      this.wss.handleUpgrade(req, socket, cabeca, (ws) => this.atender(ws));
    });
    this.ping = setInterval(() => {
      for (const ws of this.wss.clients) {
        if (!this.vivos.has(ws)) {
          ws.terminate();
          continue;
        }
        this.vivos.delete(ws);
        ws.ping();
      }
    }, INTERVALO_DO_PING_MS);
  }

  onModuleDestroy(): void {
    if (this.ping) clearInterval(this.ping);
    for (const ws of this.wss.clients) ws.terminate();
    this.wss.close();
  }

  private atender(ws: WebSocket): void {
    const nonce = randomBytes(32).toString('base64url');
    let servidor: ServidorAutenticado | null = null;
    let versaoEnviada = 0;
    let fila: Promise<void> = Promise.resolve();

    this.vivos.add(ws);
    ws.on('pong', () => this.vivos.add(ws));
    const enviar = (m: MensagemDaNuvem) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
    };
    const encerrar = (codigo: number, motivo: string) => {
      enviar({ tipo: 'erro', codigo: motivo, mensagem: motivo });
      ws.close(codigo, motivo);
    };
    const prazo = setTimeout(() => servidor == null && encerrar(4003, 'NAO_AUTENTICADO'), PRAZO_PARA_AUTENTICAR_MS);

    const enviarPacote = async (versaoDoServidor: number) => {
      if (servidor == null) return;
      const p = await this.sync.pacoteSeNecessario(servidor, Math.max(versaoDoServidor, versaoEnviada));
      if (p == null) return;
      versaoEnviada = p.versao;
      enviar({ tipo: 'pacote', ...p });
    };

    const tratar = async (bruto: string) => {
      const m = lerMensagem(mensagemDoLocalSchema, bruto);
      if (m == null) return encerrar(1008, 'MENSAGEM_INVALIDA');

      if (servidor == null) {
        if (m.tipo !== 'resposta') return encerrar(4003, 'NAO_AUTENTICADO');
        const s = await this.sync.autenticar(nonce, m);
        if (s == null) {
          this.log.warn('servidor local recusado no desafio');
          return encerrar(4003, 'NAO_AUTENTICADO');
        }
        servidor = s;
        clearTimeout(prazo);
        this.hub.registrar(s.id, s.condominioId, ws, () => {
          fila = fila.then(() => enviarPacote(0)).catch((e: unknown) => this.falha(ws, e));
        });
        await this.sync.registrarContato(s, m.versaoDoSoftware);
        enviar({ tipo: 'pronto', em: new Date().toISOString() });
        await enviarPacote(m.versaoDoPacote);
        return;
      }

      switch (m.tipo) {
        case 'resposta':
          return encerrar(1008, 'JA_AUTENTICADO');
        case 'pacote_recebido':
          return this.sync.confirmarPacote(servidor, m.versao);
        case 'eventos': {
          const ids = await this.sync.gravarEventos(servidor, m.eventos);
          await this.sync.registrarContato(servidor, null);
          enviar({ tipo: 'eventos_confirmados', ids });
        }
      }
    };

    // Mensagens tratadas uma por vez, na ordem em que chegam.
    ws.on('message', (dados, binario) => {
      if (binario) return encerrar(1003, 'SOMENTE_TEXTO');
      const texto = Array.isArray(dados) ? Buffer.concat(dados).toString('utf8') : Buffer.from(dados as ArrayBuffer).toString('utf8');
      fila = fila.then(() => tratar(texto)).catch((e: unknown) => this.falha(ws, e));
    });
    ws.on('close', () => {
      clearTimeout(prazo);
      if (servidor) this.hub.remover(servidor.id, ws);
    });
    ws.on('error', () => ws.terminate());

    enviar({ tipo: 'desafio', nonce, em: new Date().toISOString() });
  }

  private falha(ws: WebSocket, e: unknown): void {
    this.log.error(`erro no canal de sincronização: ${e instanceof Error ? e.message : String(e)}`);
    if (ws.readyState === WebSocket.OPEN) ws.close(1011, 'ERRO_INTERNO');
  }
}
