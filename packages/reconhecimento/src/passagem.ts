/**
 * De quadros soltos a UMA passagem.
 *
 * A câmera manda um evento por quadro aproveitável: um carro entrando rende
 * 3, 10, 30 eventos. Decidir por quadro abriria o portão várias vezes e
 * encheria o histórico. Então agrupamos:
 *
 *   - quadros seguidos, no mesmo portão, da mesma placa → uma PRESENÇA;
 *   - a presença fecha quando para de chegar quadro (silêncio), quando estoura
 *     a duração máxima, ou quando aparece OUTRA placa no mesmo portão;
 *   - a presença fechada é uma PASSAGEM: uma decisão, um evento.
 *
 * Fechar por tempo exige que alguém chame `fechar()` de fora (o servidor local
 * tem um timer). Esta classe não tem relógio próprio de propósito: o teste
 * controla o tempo e os casos de campo ficam reprodutíveis.
 */

import { type Consenso, consensoDeQuadros, pareceMesmaLeitura } from './consenso.js';
import { type Cor, corEhConfiavel, normalizarCategoria, normalizarCor } from './cor.js';
import { type AvaliacaoDoQuadro, avaliarQuadro } from './qualidade.js';
import {
  type CategoriaDeVeiculo,
  type ConfiguracaoDoReconhecimento,
  type Descarte,
  type Observacao,
  type QuadroDeCaptura,
  RECONHECIMENTO_PADRAO,
  type Sentido,
} from './tipos.js';

export interface Passagem {
  /** Id do primeiro quadro: o mesmo veículo reenviado não gera passagem nova. */
  readonly referencia: string;
  readonly camera: string;
  readonly portaoId: string | null;
  readonly sentido: Sentido;
  readonly inicioEm: Date;
  readonly fimEm: Date;
  readonly quadros: number;
  readonly consenso: Consenso;
  readonly cor: Cor | null;
  /** Falso à noite com infravermelho: a cor não decide (§8 do prompt). */
  readonly corConfiavel: boolean;
  readonly categoria: CategoriaDeVeiculo | null;
  /** Informativo; a v1 não decide por marca e modelo. */
  readonly marcaModelo: string | null;
  readonly viaturaDetectada: boolean;
  /** Imagem do melhor quadro, para a segunda leitura. */
  readonly imagem: string | null;
  /** Qualidade e consenso. O vigia de fraude acrescenta as dele. */
  readonly observacoes: readonly Observacao[];
  readonly porque: 'SILENCIO' | 'DURACAO' | 'OUTRA_PLACA' | 'ENCERRAMENTO';
}

export interface Ingestao {
  readonly aceito: boolean;
  readonly descarte: Descarte | null;
  /** Passagens que este quadro fechou (normalmente nenhuma ou uma). */
  readonly passagens: readonly Passagem[];
}

interface Presenca {
  readonly camera: string;
  readonly portaoId: string | null;
  readonly sentido: Sentido;
  readonly inicioEm: Date;
  ultimoEm: Date;
  readonly avaliacoes: AvaliacaoDoQuadro[];
  /** Placa canônica do primeiro quadro legível: muda de placa, muda de veículo. */
  placa: string | null;
}

/** Mais frequente; empate fica com o primeiro que apareceu. */
function moda<T>(valores: readonly T[]): T | null {
  const contas = new Map<T, number>();
  for (const v of valores) contas.set(v, (contas.get(v) ?? 0) + 1);
  let melhor: T | null = null;
  let maior = 0;
  for (const [v, n] of contas) {
    if (n > maior) {
      melhor = v;
      maior = n;
    }
  }
  return melhor;
}

export class MontadorDePassagens {
  /** Uma presença por portão e sentido (duas faixas = dois portões). */
  private readonly presencas = new Map<string, Presenca>();
  /** Ids de quadro já vistos, com o instante: idempotência da câmera. */
  private readonly vistos = new Map<string, number>();
  /** Última passagem fechada de cada placa por portão: detecta leitura repetida. */
  private readonly ultimaPassagem = new Map<string, number>();

  constructor(private readonly cfg: ConfiguracaoDoReconhecimento = RECONHECIMENTO_PADRAO) {}

  private static chave(q: Pick<QuadroDeCaptura, 'camera' | 'portaoId' | 'sentido'>): string {
    return `${q.camera}|${q.portaoId ?? '-'}|${q.sentido}`;
  }

  receber(q: QuadroDeCaptura, agora: Date = q.em): Ingestao {
    this.limparVistos(agora);

    if (this.vistos.has(q.id)) {
      return {
        aceito: false,
        descarte: { codigo: 'EVENTO_DUPLICADO', mensagem: `A câmera reenviou o evento ${q.id}: contado uma vez só.`, placa: null },
        passagens: [],
      };
    }
    this.vistos.set(q.id, agora.getTime());

    const avaliacao = avaliarQuadro(q, this.cfg);
    const chave = MontadorDePassagens.chave(q);
    const fechadas: Passagem[] = [];
    let presenca = this.presencas.get(chave);

    // Silêncio ou duração estourada: o que havia já é outra passagem.
    if (presenca != null) {
      const motivo = this.motivoDeFechar(presenca, q.em);
      if (motivo != null) {
        fechadas.push(this.fecharPresenca(chave, presenca, motivo));
        presenca = undefined;
      }
    }

    // OUTRO veículo no mesmo portão fecha a passagem anterior na hora (é o
    // sinal de carona). Leitura parecida é o mesmo carro lido de outro jeito:
    // continua na mesma passagem e a divergência vira dúvida.
    if (
      presenca != null &&
      avaliacao.placa != null &&
      presenca.placa != null &&
      !pareceMesmaLeitura(avaliacao.placa, presenca.placa)
    ) {
      fechadas.push(this.fecharPresenca(chave, presenca, 'OUTRA_PLACA'));
      presenca = undefined;
    }

    // Mesma placa outra vez no mesmo portão, pouco depois: o veículo continua na
    // frente da câmera. Não é passagem nova; o porteiro não precisa ver de novo.
    if (presenca == null && avaliacao.placa != null) {
      const antes = this.ultimaPassagem.get(`${chave}|${avaliacao.placa}`);
      if (antes != null && q.em.getTime() - antes < this.cfg.leituraRepetidaMs) {
        return {
          aceito: false,
          descarte: {
            codigo: 'LEITURA_REPETIDA',
            mensagem: `A mesma placa foi lida outra vez no mesmo portão em menos de ${Math.round(this.cfg.leituraRepetidaMs / 1000)} s.`,
            placa: avaliacao.placa,
          },
          passagens: fechadas,
        };
      }
    }

    if (presenca == null) {
      presenca = {
        camera: q.camera,
        portaoId: q.portaoId,
        sentido: q.sentido,
        inicioEm: q.em,
        ultimoEm: q.em,
        avaliacoes: [],
        placa: null,
      };
      this.presencas.set(chave, presenca);
    }

    if (presenca.avaliacoes.length >= this.cfg.quadrosMaximosPorPassagem) {
      presenca.ultimoEm = q.em;
      return {
        aceito: false,
        descarte: {
          codigo: 'QUADROS_DEMAIS',
          mensagem: `Mais de ${this.cfg.quadrosMaximosPorPassagem} quadros na mesma passagem: os excedentes não entram na conta.`,
          placa: avaliacao.placa,
        },
        passagens: fechadas,
      };
    }

    presenca.avaliacoes.push(avaliacao);
    presenca.ultimoEm = q.em;
    if (presenca.placa == null) presenca.placa = avaliacao.placa;

    return { aceito: true, descarte: null, passagens: fechadas };
  }

  /** Fecha o que já pode ser decidido. O servidor local chama isto por timer. */
  fechar(agora: Date): readonly Passagem[] {
    const fechadas: Passagem[] = [];
    for (const [chave, p] of [...this.presencas]) {
      const motivo = this.motivoDeFechar(p, agora);
      if (motivo != null) fechadas.push(this.fecharPresenca(chave, p, motivo));
    }
    return fechadas;
  }

  /** Fecha tudo (desligando o servidor): nenhum veículo fica sem registro. */
  encerrar(): readonly Passagem[] {
    const fechadas: Passagem[] = [];
    for (const [chave, p] of [...this.presencas]) fechadas.push(this.fecharPresenca(chave, p, 'ENCERRAMENTO'));
    return fechadas;
  }

  get presencasAbertas(): number {
    return this.presencas.size;
  }

  private motivoDeFechar(p: Presenca, agora: Date): 'SILENCIO' | 'DURACAO' | null {
    if (agora.getTime() - p.ultimoEm.getTime() >= this.cfg.silencioDaPassagemMs) return 'SILENCIO';
    if (agora.getTime() - p.inicioEm.getTime() >= this.cfg.duracaoMaximaDaPassagemMs) return 'DURACAO';
    return null;
  }

  private fecharPresenca(chave: string, p: Presenca, porque: Passagem['porque']): Passagem {
    this.presencas.delete(chave);
    const consenso = consensoDeQuadros(p.avaliacoes);
    const observacoes: Observacao[] = [...consenso.observacoes];

    // Nenhum quadro legível: as observações dos quadros explicam o motivo.
    if (consenso.placa == null) {
      const vistas = new Set<string>();
      for (const a of p.avaliacoes) {
        for (const o of a.observacoes) {
          if (!vistas.has(o.codigo)) {
            vistas.add(o.codigo);
            observacoes.push(o);
          }
        }
      }
    }

    if (consenso.placa != null) this.ultimaPassagem.set(`${chave}|${consenso.placa}`, p.ultimoEm.getTime());

    // Cor: vale a moda dos quadros em que a cor PODE ser usada. Se nenhum
    // serve (noite com IR), registra a cor vista e marca como não confiável.
    const confiaveis = p.avaliacoes.filter((a) => corEhConfiavel(a.quadro, this.cfg));
    const base = confiaveis.length > 0 ? confiaveis : p.avaliacoes;
    const cor = moda(base.map((a) => normalizarCor(a.quadro.corBruta)).filter((c): c is Cor => c != null));
    const categoria = moda(
      p.avaliacoes.map((a) => normalizarCategoria(a.quadro.categoriaBruta)).filter((c): c is CategoriaDeVeiculo => c != null),
    );

    const doVencedor = p.avaliacoes.filter((a) => a.placa != null && a.placa === consenso.placa);
    const melhor = (doVencedor.length > 0 ? doVencedor : p.avaliacoes).reduce<AvaliacaoDoQuadro | null>(
      (a, b) => (a == null || b.confianca > a.confianca ? b : a),
      null,
    );

    return {
      referencia: p.avaliacoes[0]?.quadro.id ?? `${chave}|${p.inicioEm.toISOString()}`,
      camera: p.camera,
      portaoId: p.portaoId,
      sentido: p.sentido,
      inicioEm: p.inicioEm,
      fimEm: p.ultimoEm,
      quadros: p.avaliacoes.length,
      consenso,
      cor,
      corConfiavel: confiaveis.length > 0 && cor != null,
      categoria,
      marcaModelo: moda(p.avaliacoes.map((a) => a.quadro.marcaModelo).filter((m): m is string => m != null)),
      viaturaDetectada: p.avaliacoes.some((a) => a.quadro.viaturaDetectada),
      imagem: melhor?.quadro.imagem ?? null,
      observacoes,
      porque,
    };
  }

  /** Esquece ids antigos: a idempotência só precisa valer por alguns minutos. */
  private limparVistos(agora: Date): void {
    const limite = agora.getTime() - Math.max(this.cfg.leituraRepetidaMs, 300_000);
    for (const [id, em] of this.vistos) if (em < limite) this.vistos.delete(id);
    for (const [k, em] of this.ultimaPassagem) if (em < limite) this.ultimaPassagem.delete(k);
  }
}
