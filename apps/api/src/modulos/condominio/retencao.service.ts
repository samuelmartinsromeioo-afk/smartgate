import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';

import { auditar } from '../../nucleo/banco/auditoria.js';
import { BancoService } from '../../nucleo/banco/banco.service.js';

const DIA = 86_400_000;
/** Dados de visitante: 30 dias depois do fim da liberação (aprovado na Fase 1). */
export const DIAS_DE_RETENCAO_DO_VISITANTE = 30;

/**
 * Retenção (LGPD): roda na partida e a cada hora.
 *  - Visitante: 30 dias após o fim, nome, placa, cor e modelo são apagados; a
 *    liberação fica como registro de que existiu, sem dado pessoal.
 *  - Histórico de acessos: 12 meses. A trava do banco só deixa apagar evento
 *    com mais de 12 meses, e só quando a transação declara a retenção.
 */
@Injectable()
export class RetencaoService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger('Retencao');
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly banco: BancoService) {}

  onApplicationBootstrap(): void {
    if (process.env.NODE_ENV === 'test') return;
    void this.executar();
    this.timer = setInterval(() => void this.executar(), 3_600_000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async executar(agora = new Date()): Promise<{ visitantes: number; acessos: number }> {
    try {
      return await this.banco.comPlataforma('retenção de dados pessoais (LGPD)', async (tx) => {
        const v = await tx.liberacaoDeVisitante.updateMany({
          where: { anonimizadaEm: null, ate: { lt: new Date(agora.getTime() - DIAS_DE_RETENCAO_DO_VISITANTE * DIA) } },
          data: { anonimizadaEm: agora, nomeCifrado: null, placaCifrada: null, placaHash: null, cor: null, marca: null, modelo: null },
        });
        await tx.$executeRaw`SELECT set_config('sg.retencao', 'acessos-12-meses', true)`;
        const a = await tx.$executeRaw`DELETE FROM access_events WHERE ocorrido_em < now() - interval '12 months'`;
        if (v.count + a > 0) {
          await auditar(tx, { acao: 'RETENCAO_APLICADA', depois: { visitantesAnonimizados: v.count, acessosApagados: a } });
          this.log.log(`retenção: ${v.count} visitante(s) anonimizado(s), ${a} acesso(s) antigo(s) apagado(s)`);
        }
        return { visitantes: v.count, acessos: a };
      });
    } catch (e) {
      this.log.error(`falha na retenção: ${e instanceof Error ? e.message : String(e)}`);
      return { visitantes: 0, acessos: 0 };
    }
  }
}
