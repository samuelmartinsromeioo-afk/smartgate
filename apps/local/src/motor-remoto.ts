/**
 * Cliente da segunda leitura.
 *
 * O serviço de reconhecimento é outro processo (Python + ONNX no plano da
 * Fase 1). Aqui valem três regras, todas pensadas para o portão:
 *
 *  1. PRAZO CURTO. Ninguém espera atrás do portão: passado o prazo, a segunda
 *     leitura simplesmente não existe, e a regra trata isso como dúvida.
 *  2. SEM TEMPESTADE. Serviço fora do ar não é motivo para tentar mil vezes:
 *     depois de algumas falhas seguidas, o cliente para de tentar por um tempo.
 *  3. SEM "CONFIRMAR" A CÂMERA. A placa da câmera vai no pedido só para o log
 *     do serviço; se o motor devolvesse ela de volta, a segunda opinião seria
 *     falsa. Por isso a resposta é validada e usada como leitura independente.
 */

import { type RespostaDeLeitura, respostaDeLeituraSchema } from '@sg/drivers';
import type { Leitura } from '@sg/regras';

export interface OpcoesDoMotor {
  readonly url: string;
  /** Segredo do serviço de reconhecimento (variável de ambiente). */
  readonly token?: string | null;
  readonly prazoMs?: number;
  readonly falhasAntesDePausar?: number;
  readonly pausaMs?: number;
  readonly log?: (msg: string) => void;
  /** Injetável para teste. */
  readonly buscar?: typeof fetch;
  readonly agora?: () => number;
}

export interface SegundaLeitura {
  readonly leitura: Leitura | null;
  readonly cor: string | null;
  readonly categoria: string | null;
  /** Por que não houve leitura, quando não houve. */
  readonly indisponivel: string | null;
}

const SEM = (motivo: string): SegundaLeitura => ({ leitura: null, cor: null, categoria: null, indisponivel: motivo });

export class MotorRemoto {
  private falhas = 0;
  private pausadoAte = 0;

  constructor(private readonly o: OpcoesDoMotor) {}

  private get log(): (msg: string) => void {
    return this.o.log ?? (() => undefined);
  }

  private get agora(): number {
    return (this.o.agora ?? Date.now)();
  }

  get pausado(): boolean {
    return this.agora < this.pausadoAte;
  }

  async ler(imagem: string | null, placaDaCamera: string | null): Promise<SegundaLeitura> {
    if (imagem == null) return SEM('a câmera não enviou imagem para a segunda leitura');
    if (this.pausado) return SEM('serviço de reconhecimento em pausa depois de falhas seguidas');

    const buscar = this.o.buscar ?? fetch;
    try {
      const r = await buscar(new URL('/ler', this.o.url), {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(this.o.token != null && this.o.token !== '' ? { authorization: `Bearer ${this.o.token}` } : {}),
        },
        body: JSON.stringify({ imagem, placaDaCamera }),
        signal: AbortSignal.timeout(this.o.prazoMs ?? 800),
      });
      if (!r.ok) return this.falhou(`serviço de reconhecimento respondeu ${r.status}`);
      const corpo: unknown = await r.json();
      const v = respostaDeLeituraSchema.safeParse(corpo);
      if (!v.success) return this.falhou('resposta do serviço de reconhecimento fora do contrato');
      this.falhas = 0;
      return this.traduzir(v.data);
    } catch (e: unknown) {
      return this.falhou(e instanceof Error ? e.message : 'falha ao falar com o serviço de reconhecimento');
    }
  }

  private traduzir(r: RespostaDeLeitura): SegundaLeitura {
    return {
      leitura: r.placa == null ? null : { placa: r.placa, confianca: r.confianca },
      cor: r.cor ?? null,
      categoria: r.categoria ?? null,
      indisponivel: r.placa == null ? 'o serviço de reconhecimento não achou placa na imagem' : null,
    };
  }

  private falhou(motivo: string): SegundaLeitura {
    this.falhas += 1;
    if (this.falhas >= (this.o.falhasAntesDePausar ?? 3)) {
      this.pausadoAte = this.agora + (this.o.pausaMs ?? 30_000);
      this.falhas = 0;
      this.log(`segunda leitura pausada por ${Math.round((this.o.pausaMs ?? 30_000) / 1000)} s: ${motivo}`);
    }
    return SEM(motivo);
  }
}
