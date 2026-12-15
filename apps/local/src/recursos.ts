/**
 * Recursos da máquina do condomínio: disco, memória, carga e temperatura (§18).
 *
 * Por que isto existe, e por que no servidor LOCAL: o §19 pede o caso "disco
 * cheio" entre os de infraestrutura, e esse é o único recurso cuja falta
 * quebra o produto de um jeito silencioso e irreversível. Sem disco, o banco
 * local não grava — e o que não grava é a FILA DE EVENTOS. O portão continua
 * abrindo, a portaria continua funcionando, e as passagens somem. É o pior
 * tipo de defeito: tudo parece certo e o histórico tem buraco.
 *
 * A reação, então, não é "avisar quando acabar". É avisar MUITO antes, em dois
 * degraus:
 *
 *  - **ATENÇÃO** (abaixo de 15%): ainda dá para operar, mas alguém precisa
 *    olhar. Vira evento, que vira aviso para a gestão.
 *  - **CRÍTICO** (abaixo de 5%): a fila está perto de não caber. Além do
 *    evento, o servidor passa a recusar o que é DESCARTÁVEL (imagem de
 *    diagnóstico, log verboso) para preservar o que não é (a fila).
 *
 * O que ele NÃO faz: parar o portão. Disco cheio não é motivo para trancar
 * moradores do lado de fora — e a decisão de acesso nem precisa de disco, ela
 * roda sobre o cache em memória. O que se perde é o registro, e perder registro
 * é melhor do que prender gente na rua. Isso fica dito aqui porque é a pergunta
 * que alguém vai fazer olhando este arquivo.
 */

import { statfsSync } from 'node:fs';
import { freemem, loadavg, totalmem } from 'node:os';

export type Gravidade = 'NORMAL' | 'ATENCAO' | 'CRITICO';

export interface MedidaDeRecursos {
  /** Fração livre do disco onde ficam os dados locais, de 0 a 1. */
  readonly discoLivre: number;
  readonly discoLivreBytes: number;
  readonly discoTotalBytes: number;
  /** Fração livre da memória, de 0 a 1. */
  readonly memoriaLivre: number;
  /** Carga de 1 minuto dividida pelo número de núcleos; null onde o sistema não informa. */
  readonly cargaPorNucleo: number | null;
  /** Temperatura em graus Celsius, quando houver sensor; null quando não há. */
  readonly temperatura: number | null;
  readonly gravidade: Gravidade;
  /** Em português, pronto para virar mensagem de evento. */
  readonly resumo: string;
}

export interface LimitesDeRecursos {
  readonly discoAtencao: number;
  readonly discoCritico: number;
  readonly memoriaAtencao: number;
  readonly cargaAtencao: number;
  readonly temperaturaAtencao: number;
}

/**
 * Padrões.
 *
 * 15% e 5% de disco: num servidor de condomínio com 120 GB, isso dá 18 GB e
 * 6 GB. A fila de eventos de um condomínio movimentado ocupa alguns MB por dia,
 * então 6 GB ainda são semanas de margem — tempo de sobra para alguém ir lá.
 * Alertar só em 1% seria alertar quando já não há o que fazer.
 */
export const LIMITES_DE_RECURSOS_PADRAO: LimitesDeRecursos = {
  discoAtencao: 0.15,
  discoCritico: 0.05,
  memoriaAtencao: 0.1,
  // Acima de 4 processos esperando por núcleo, o reconhecimento começa a
  // atrasar o bastante para o carro passar antes da decisão.
  cargaAtencao: 4,
  // Mini-PC em guarita sem ventilação chega nisso; acima daqui o processador
  // reduz a frequência sozinho e a leitura fica lenta.
  temperaturaAtencao: 80,
};

const pct = (f: number): string => `${Math.round(f * 100)}%`;
const gb = (bytes: number): string => `${(bytes / 1024 ** 3).toFixed(1)} GB`;

/**
 * Mede os recursos agora.
 *
 * `lerTemperatura` é injetável porque não existe jeito portátil de ler
 * temperatura: em Linux é um arquivo em `/sys`, em Windows é WMI, e num
 * contêiner não existe. Sem ela, o campo fica nulo e nada mais muda — medir
 * temperatura é desejável (§18), não essencial.
 */
export function medirRecursos(
  pasta: string,
  limites: LimitesDeRecursos = LIMITES_DE_RECURSOS_PADRAO,
  lerTemperatura: () => number | null = () => null,
): MedidaDeRecursos {
  let discoLivreBytes = 0;
  let discoTotalBytes = 0;
  try {
    const fs = statfsSync(pasta);
    discoTotalBytes = Number(fs.blocks) * Number(fs.bsize);
    // `bavail` e não `bfree`: o que importa é o que um processo comum consegue
    // usar, não o que existe contando a reserva do superusuário.
    discoLivreBytes = Number(fs.bavail) * Number(fs.bsize);
  } catch {
    // Pasta inacessível é por si só um problema, mas não é deste módulo
    // resolver; devolve 0 e a gravidade cuida do resto.
  }
  const discoLivre = discoTotalBytes > 0 ? discoLivreBytes / discoTotalBytes : 0;
  const memoriaLivre = totalmem() > 0 ? freemem() / totalmem() : 1;

  // loadavg() devolve [0,0,0] no Windows; nesse caso não se afirma nada.
  const [carga1] = loadavg();
  const nucleos = Math.max(1, (globalThis.navigator as { hardwareConcurrency?: number } | undefined)?.hardwareConcurrency ?? 1);
  const cargaPorNucleo = carga1 != null && carga1 > 0 ? carga1 / nucleos : null;

  const temperatura = lerTemperatura();

  const problemas: string[] = [];
  let gravidade: Gravidade = 'NORMAL';
  const piorar = (g: Gravidade) => {
    if (g === 'CRITICO' || (g === 'ATENCAO' && gravidade === 'NORMAL')) gravidade = g;
  };

  if (discoTotalBytes === 0) {
    problemas.push('não foi possível medir o disco');
    piorar('ATENCAO');
  } else if (discoLivre < limites.discoCritico) {
    problemas.push(`disco quase cheio: ${pct(discoLivre)} livre (${gb(discoLivreBytes)})`);
    piorar('CRITICO');
  } else if (discoLivre < limites.discoAtencao) {
    problemas.push(`pouco disco: ${pct(discoLivre)} livre (${gb(discoLivreBytes)})`);
    piorar('ATENCAO');
  }

  if (memoriaLivre < limites.memoriaAtencao) {
    problemas.push(`pouca memória: ${pct(memoriaLivre)} livre`);
    piorar('ATENCAO');
  }
  if (cargaPorNucleo != null && cargaPorNucleo > limites.cargaAtencao) {
    problemas.push(`carga alta: ${cargaPorNucleo.toFixed(1)} por núcleo`);
    piorar('ATENCAO');
  }
  if (temperatura != null && temperatura > limites.temperaturaAtencao) {
    problemas.push(`temperatura alta: ${Math.round(temperatura)} °C`);
    piorar('ATENCAO');
  }

  const resumo =
    problemas.length > 0
      ? problemas.join('; ')
      : `disco ${pct(discoLivre)} livre (${gb(discoLivreBytes)} de ${gb(discoTotalBytes)}), memória ${pct(memoriaLivre)} livre${
          cargaPorNucleo != null ? `, carga ${cargaPorNucleo.toFixed(1)}/núcleo` : ''
        }${temperatura != null ? `, ${Math.round(temperatura)} °C` : ''}`;

  return { discoLivre, discoLivreBytes, discoTotalBytes, memoriaLivre, cargaPorNucleo, temperatura, gravidade, resumo };
}

/**
 * Vigia de recursos: mede de tempos em tempos e avisa quando a gravidade MUDA.
 *
 * Avisa na mudança, e não a cada medição, pelo mesmo motivo dos alertas da
 * nuvem: um aviso que se repete a cada cinco minutos é um aviso que a pessoa
 * aprende a ignorar. Voltar ao normal também é mudança, e também é avisado —
 * senão ninguém fica sabendo que o problema acabou.
 */
export class VigiaDeRecursos {
  private ultima: Gravidade | null = null;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly o: {
      readonly pasta: string;
      readonly intervaloMs?: number;
      readonly limites?: LimitesDeRecursos;
      readonly lerTemperatura?: () => number | null;
      /** Registra o evento na fila (vai para a nuvem e vira aviso). */
      readonly aoMudar: (m: MedidaDeRecursos) => void | Promise<void>;
      readonly log?: (msg: string) => void;
    },
  ) {}

  /** Mede agora, sem esperar o relógio. */
  medir(): MedidaDeRecursos {
    return medirRecursos(this.o.pasta, this.o.limites ?? LIMITES_DE_RECURSOS_PADRAO, this.o.lerTemperatura ?? (() => null));
  }

  /** Uma passada: mede e avisa se a gravidade mudou. Devolve a medida. */
  async passada(): Promise<MedidaDeRecursos> {
    const m = this.medir();
    if (m.gravidade !== this.ultima) {
      const log = this.o.log ?? ((t: string) => console.log(`[recursos] ${t}`));
      log(`${m.gravidade}: ${m.resumo}`);
      this.ultima = m.gravidade;
      await this.o.aoMudar(m);
    }
    return m;
  }

  iniciar(): void {
    void this.passada();
    this.timer = setInterval(() => void this.passada(), this.o.intervaloMs ?? 300_000);
    this.timer.unref();
  }

  parar(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /**
   * O servidor está sob pressão de disco a ponto de recusar o que é
   * descartável? Quem grava imagem de diagnóstico consulta isto antes.
   */
  get apertado(): boolean {
    return this.ultima === 'CRITICO';
  }
}
