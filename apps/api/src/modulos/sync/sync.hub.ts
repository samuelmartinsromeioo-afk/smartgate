import { Injectable, Logger } from '@nestjs/common';
import type { WebSocket } from 'ws';

/** Conexões vivas dos servidores locais (uma por servidor). */
@Injectable()
export class SyncHub {
  private readonly log = new Logger('Sync');
  private readonly conexoes = new Map<string, { socket: WebSocket; condominioId: string; aoMudar: () => void }>();

  registrar(servidorLocalId: string, condominioId: string, socket: WebSocket, aoMudar: () => void): void {
    // Uma conexão por servidor: a nova vence, a antiga cai.
    this.desconectar(servidorLocalId, 'substituida');
    this.conexoes.set(servidorLocalId, { socket, condominioId, aoMudar });
  }

  remover(servidorLocalId: string, socket: WebSocket): void {
    if (this.conexoes.get(servidorLocalId)?.socket === socket) this.conexoes.delete(servidorLocalId);
  }

  conectado(servidorLocalId: string): boolean {
    return this.conexoes.has(servidorLocalId);
  }

  desconectar(servidorLocalId: string, motivo: string): void {
    const c = this.conexoes.get(servidorLocalId);
    if (c == null) return;
    this.conexoes.delete(servidorLocalId);
    this.log.log(`servidor ${servidorLocalId} desconectado: ${motivo}`);
    c.socket.close(4001, motivo);
  }

  /**
   * Condomínio suspenso ou desativado: as conexões dele caem agora.
   *
   * O portão do condomínio NÃO para por isso — o servidor local continua
   * decidindo com o último pacote, que vai envelhecendo até o prazo de
   * `diasMaximosSemSincronizar`. Deixar morador preso na rua por causa de
   * contrato não é uma decisão que o software pode tomar sozinho.
   */
  derrubarDoCondominio(condominioId: string): number {
    const ids = [...this.conexoes.entries()].filter(([, c]) => c.condominioId === condominioId).map(([id]) => id);
    for (const id of ids) this.desconectar(id, 'condominio-suspenso');
    return ids.length;
  }

  /** Cadastros do condomínio mudaram: os servidores conectados recebem o pacote novo. */
  avisarMudanca(condominioId: string): void {
    for (const c of this.conexoes.values()) if (c.condominioId === condominioId) c.aoMudar();
  }
}
