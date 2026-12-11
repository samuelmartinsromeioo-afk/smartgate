import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';

import { BancoService } from '../../nucleo/banco/banco.service.js';
import { notificar } from './notificacoes.js';

/** Quanto antes do fim o morador é avisado. */
export const MINUTOS_ANTES_DO_VENCIMENTO = 60;

/**
 * Avisos que dependem do TEMPO, não de um fato que acabou de acontecer.
 *
 * Hoje só um, e é um requisito do §17: "visitante perto de vencer". Ele não
 * pode sair de um evento, porque não há evento nenhum — o que aconteceu foi o
 * relógio andar. Então roda de dez em dez minutos.
 *
 * Cada liberação é avisada UMA vez (`avisadoDoVencimentoEm`): um aviso que se
 * repete a cada dez minutos é um aviso que a pessoa desliga.
 */
@Injectable()
export class AvisosService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger('Avisos');
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly banco: BancoService) {}

  onApplicationBootstrap(): void {
    if (process.env.NODE_ENV === 'test') return;
    void this.executar();
    this.timer = setInterval(() => void this.executar(), 600_000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Devolve quantos avisos saíram. */
  async executar(agora = new Date()): Promise<number> {
    try {
      return await this.banco.comPlataforma('avisar morador de visitante por vencer', async (tx) => {
        const limite = new Date(agora.getTime() + MINUTOS_ANTES_DO_VENCIMENTO * 60_000);
        const liberacoes = await tx.liberacaoDeVisitante.findMany({
          where: {
            canceladaEm: null,
            avisadoDoVencimentoEm: null,
            // Já começou e vence dentro da janela.
            de: { lte: agora },
            ate: { gt: agora, lte: limite },
          },
          select: { id: true, condominioId: true, criadoPor: true, ate: true, unidadeId: true },
          take: 500,
        });
        let enviados = 0;
        for (const l of liberacoes) {
          const minutos = Math.max(1, Math.round((l.ate.getTime() - agora.getTime()) / 60_000));
          // A placa NÃO entra no texto: ele é gravado em claro na caixa de
          // avisos. Quem precisa dela abre a liberação.
          const n = await notificar(tx, {
            condominioId: l.condominioId,
            usuarios: [l.criadoPor],
            tipo: 'VISITANTE_POR_VENCER',
            titulo: 'Sua liberação de visitante está acabando',
            corpo: `A liberação que você criou termina em cerca de ${minutos} min. Se o visitante ainda estiver aí, estenda o prazo pelo aplicativo.`,
            dados: { liberacaoId: l.id, unidadeId: l.unidadeId, ate: l.ate.toISOString() },
          });
          // Marca mesmo quando ninguém foi avisado (preferência desligada):
          // senão a varredura tentaria de novo a cada dez minutos.
          await tx.liberacaoDeVisitante.update({ where: { id: l.id }, data: { avisadoDoVencimentoEm: agora } });
          enviados += n;
        }
        if (enviados > 0) this.log.log(`${enviados} aviso(s) de visitante por vencer`);
        return enviados;
      });
    } catch (e: unknown) {
      // Uma varredura que falha não pode derrubar a API: ela tenta de novo em
      // dez minutos.
      this.log.error(`falha ao avisar: ${e instanceof Error ? e.message : String(e)}`);
      return 0;
    }
  }
}
