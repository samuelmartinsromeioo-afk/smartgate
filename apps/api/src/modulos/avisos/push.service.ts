import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';

import { BancoService } from '../../nucleo/banco/banco.service.js';
import { type Inscricao, type ParDeChavesVapid, cabecalhoVapid, cifrarParaAparelho } from './web-push.js';

/**
 * Envio dos avisos por push (§17).
 *
 * A caixa de avisos continua sendo a fonte da verdade: `notificar()` grava na
 * mesma transação do fato que gerou o aviso, e este serviço só **empurra** o
 * que está lá. Se o push falhar, o aviso continua na caixa e a pessoa o vê ao
 * abrir o aplicativo — nunca se perde um aviso porque o Google estava fora do
 * ar. `empurradaEm` é o que garante que ninguém recebe o mesmo aviso duas
 * vezes.
 *
 * **O que viaja no push é o mínimo** (§15 e §17): título, um texto curto e o
 * tipo. Placa, NUNCA — nem completa nem parcial. Um push aparece na tela
 * bloqueada, à vista de quem estiver por perto, e a placa de um morador na
 * tela bloqueada de outro é exatamente o que o §15 proíbe.
 *
 * Sem `VAPID_PUBLICA`/`VAPID_PRIVADA` no ambiente o envio fica desligado e diz
 * isso no log: é melhor o aviso ficar só na caixa do que a API subir fingindo
 * que empurra.
 */

/**
 * Placa brasileira dentro de um texto, nos dois formatos.
 *
 * O aviso guardado na caixa PODE ter a placa: ele fica atrás do login, e é a
 * placa do próprio morador. Um push, não: ele aparece na tela bloqueada, à
 * vista de quem estiver por perto, e o §15 é explícito — "notificações não
 * mostram a placa completa com a tela bloqueada sem necessidade". Para o
 * síndico, numa suspeita de clone, a placa é mesmo necessária; mas na tela
 * bloqueada não, ele abre o aplicativo.
 */
const PLACA_NO_TEXTO = /[A-Z]{3}[-\s]?(?:[0-9]{4}|[0-9][A-Z][0-9]{2})/g;

/**
 * Esconde a placa deixando só os dois últimos caracteres: o dono reconhece
 * qual dos carros dele é, quem está olhando por cima do ombro não lê a placa.
 */
export function esconderPlaca(texto: string): string {
  return texto.replace(PLACA_NO_TEXTO, (p) => {
    const limpa = p.replace(/[-\s]/g, '');
    return `${'•'.repeat(limpa.length - 2)}${limpa.slice(-2)}`;
  });
}

/** Quantas falhas seguidas antes de esquecer o aparelho. */
const FALHAS_ANTES_DE_ESQUECER = 5;
/** Quantos avisos cada passada empurra, para uma fila represada não travar a API. */
const POR_PASSADA = 200;
/**
 * De quanto em quanto tempo a fila é varrida.
 *
 * Dez segundos, e não dez minutos como a varredura de visitante por vencer: um
 * aviso de "seu visitante chegou" que chega dez minutos depois do visitante não
 * serve para nada. O custo é uma consulta por índice a cada dez segundos.
 */
const INTERVALO_MS = 10_000;

export interface ResultadoDoEnvio {
  readonly enviados: number;
  readonly falharam: number;
  readonly aparelhosEsquecidos: number;
}

@Injectable()
export class PushService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger('Push');
  private readonly chaves: ParDeChavesVapid | null;
  private readonly contato: string;
  private timer: NodeJS.Timeout | null = null;
  /** Uma passada por vez: a anterior pode estar esperando a rede. */
  private rodando = false;

  constructor(private readonly banco: BancoService) {
    const publica = process.env.VAPID_PUBLICA;
    const privada = process.env.VAPID_PRIVADA;
    this.chaves = publica != null && privada != null && publica.length > 80 ? { publica, privada } : null;
    this.contato = process.env.VAPID_CONTATO ?? 'mailto:suporte@smartgate.local';
    if (this.chaves == null) {
      this.log.warn('sem VAPID_PUBLICA/VAPID_PRIVADA: o push está desligado (os avisos ficam só na caixa)');
    }
  }

  onApplicationBootstrap(): void {
    if (process.env.NODE_ENV === 'test' || this.chaves == null) return;
    this.timer = setInterval(() => {
      if (this.rodando) return;
      this.rodando = true;
      void this.empurrarPendentes().finally(() => (this.rodando = false));
    }, INTERVALO_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  get ligado(): boolean {
    return this.chaves != null;
  }

  /** A chave pública que o navegador precisa para criar a inscrição. */
  get chavePublica(): string | null {
    return this.chaves?.publica ?? null;
  }

  /**
   * Empurra os avisos ainda não empurrados.
   *
   * Chamado pelo agendamento de manutenção e pela rota de manutenção da
   * plataforma. Não lança: falha de rede não pode derrubar quem chamou.
   */
  async empurrarPendentes(): Promise<ResultadoDoEnvio> {
    if (this.chaves == null) return { enviados: 0, falharam: 0, aparelhosEsquecidos: 0 };

    // `notifications` tem condominium_id e está sob RLS com FORCE, então ela só
    // se lê com escopo definido. Pelo cliente cru a consulta devolveria ZERO
    // linhas, sem erro — o isolamento falha fechado de propósito, e é por isso
    // que a leitura precisa vir de comPlataforma: empurrar é tarefa da
    // plataforma, que atravessa todos os condomínios.
    const pendentes = await this.banco.comPlataforma('listar avisos a empurrar', (tx) =>
      tx.notificacao.findMany({
        where: { empurradaEm: null },
        orderBy: { criadaEm: 'asc' },
        take: POR_PASSADA,
        select: { id: true, usuarioId: true, tipo: true, titulo: true, corpo: true, prioridade: true },
      }),
    );
    if (pendentes.length === 0) return { enviados: 0, falharam: 0, aparelhosEsquecidos: 0 };

    // `devices` é por usuário e fica fora do RLS por condomínio; mesmo assim a
    // leitura vai junto, numa transação só.
    const aparelhos = await this.banco.comPlataforma('listar aparelhos para push', (tx) =>
      tx.dispositivo.findMany({
        where: { usuarioId: { in: [...new Set(pendentes.map((n) => n.usuarioId))] }, chaveP256dh: { not: null } },
        select: { id: true, usuarioId: true, token: true, chaveP256dh: true, chaveAuth: true, falhas: true },
      }),
    );
    const porPessoa = new Map<string, typeof aparelhos>();
    for (const a of aparelhos) {
      const lista = porPessoa.get(a.usuarioId) ?? [];
      lista.push(a);
      porPessoa.set(a.usuarioId, lista);
    }

    let enviados = 0;
    let falharam = 0;
    const esquecer = new Set<string>();
    const falhaPorAparelho = new Map<string, number>();

    for (const aviso of pendentes) {
      for (const aparelho of porPessoa.get(aviso.usuarioId) ?? []) {
        if (aparelho.chaveP256dh == null || aparelho.chaveAuth == null) continue;
        const r = await this.enviarUm(
          { endpoint: aparelho.token, p256dh: aparelho.chaveP256dh, auth: aparelho.chaveAuth },
          {
            tipo: aviso.tipo,
            // A placa sai do push, mas continua na caixa: ver `esconderPlaca`.
            titulo: esconderPlaca(aviso.titulo),
            corpo: esconderPlaca(aviso.corpo),
            prioridade: aviso.prioridade,
          },
        );
        if (r === 'ok') {
          enviados += 1;
        } else if (r === 'morto') {
          // 404/410: a inscrição não existe mais. Apagar é o certo — insistir
          // só gasta rede e mantém dado de aparelho que a pessoa já descartou.
          esquecer.add(aparelho.id);
        } else {
          falharam += 1;
          falhaPorAparelho.set(aparelho.id, (falhaPorAparelho.get(aparelho.id) ?? 0) + 1);
        }
      }
    }

    const agora = new Date();
    await this.banco.comPlataforma('marcar avisos como empurrados', async (tx) => {
      // Marca TODOS os da passada: os de quem não tem aparelho nenhum (não há o
      // que empurrar) e também os que FALHARAM. Não há nova tentativa, e é
      // escolha: o aviso continua na caixa, então a pessoa o vê ao abrir o
      // aplicativo e nada se perde; já uma fila que nunca esvazia empurraria os
      // avisos novos para fora do `take` e atrasaria justamente quem espera
      // aviso agora. Falha seguida do mesmo aparelho é tratada abaixo, pelo
      // contador — é lá que um aparelho morto é esquecido.
      await tx.notificacao.updateMany({ where: { id: { in: pendentes.map((n) => n.id) } }, data: { empurradaEm: agora } });
      for (const [id, quantas] of falhaPorAparelho) {
        const atual = aparelhos.find((a) => a.id === id);
        const total = (atual?.falhas ?? 0) + quantas;
        if (total >= FALHAS_ANTES_DE_ESQUECER) esquecer.add(id);
        else await tx.dispositivo.update({ where: { id }, data: { falhas: total } });
      }
      if (esquecer.size > 0) await tx.dispositivo.deleteMany({ where: { id: { in: [...esquecer] } } });
      // Entrega bem-sucedida zera o contador: uma queda de rede passageira não
      // pode somar com a da semana que vem até o aparelho ser esquecido à toa.
      const entregues = [...porPessoa.values()].flat().filter((a) => !esquecer.has(a.id) && !falhaPorAparelho.has(a.id) && a.falhas > 0);
      if (entregues.length > 0) {
        await tx.dispositivo.updateMany({ where: { id: { in: entregues.map((a) => a.id) } }, data: { falhas: 0, ultimoUsoEm: agora } });
      }
    });

    if (enviados > 0 || falharam > 0 || esquecer.size > 0) {
      this.log.log(`push: ${enviados} entregue(s), ${falharam} falha(s), ${esquecer.size} aparelho(s) esquecido(s)`);
    }
    return { enviados, falharam, aparelhosEsquecidos: esquecer.size };
  }

  /**
   * Uma entrega. Devolve `morto` quando o serviço de push diz que a inscrição
   * acabou, para o chamador apagar o registro.
   */
  private async enviarUm(
    inscricao: Inscricao,
    aviso: { tipo: string; titulo: string; corpo: string; prioridade: string },
  ): Promise<'ok' | 'falhou' | 'morto'> {
    if (this.chaves == null) return 'falhou';
    try {
      const corpo = cifrarParaAparelho(inscricao, JSON.stringify(aviso));
      const r = await fetch(inscricao.endpoint, {
        method: 'POST',
        headers: {
          authorization: cabecalhoVapid(this.chaves, inscricao.endpoint, this.contato),
          'content-encoding': 'aes128gcm',
          'content-type': 'application/octet-stream',
          // Aviso de prioridade ALTA acorda o aparelho; o resto espera a
          // próxima vez que ele acordar sozinho, para não gastar bateria.
          urgency: aviso.prioridade === 'ALTA' ? 'high' : 'normal',
          ttl: aviso.prioridade === 'ALTA' ? '3600' : '86400',
        },
        body: new Uint8Array(corpo),
        signal: AbortSignal.timeout(10_000),
      });
      if (r.status === 404 || r.status === 410) return 'morto';
      if (!r.ok) {
        this.log.warn(`serviço de push respondeu ${r.status}`);
        return 'falhou';
      }
      return 'ok';
    } catch (e: unknown) {
      this.log.warn(`falha ao empurrar: ${e instanceof Error ? e.message : String(e)}`);
      return 'falhou';
    }
  }
}
