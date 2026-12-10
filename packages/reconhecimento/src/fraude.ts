/**
 * Vigia: o que só se vê comparando uma passagem com as anteriores.
 *
 * Cada item aqui atende um caso do §8 do prompt mestre:
 *
 *   CARONA                  segundo veículo entrando colado no primeiro;
 *   PLACA_EM_DOIS_PORTOES   a mesma placa indo para o MESMO lado em dois
 *                           portões quase junto — ou é clone, ou é leitura
 *                           errada; nos dois casos não abre sozinho. Sair por
 *                           um portão e entrar por outro é movimento possível
 *                           e não gera alerta;
 *   TENTATIVAS_REPETIDAS    a mesma placa (ou o mesmo portão, sem placa)
 *                           insistindo depois de não conseguir;
 *   VERIFICACAO_REFORCADA   depois do alerta, a placa passa um tempo sem abrir
 *                           sozinha, mesmo que o cadastro esteja em ordem.
 *
 * Nenhum destes NEGA acesso por conta própria: todos levam o caso a uma
 * pessoa. Negar automático por suspeita prenderia morador do lado de fora, e a
 * regra de ouro diz o contrário. "Entrou duas vezes sem sair" continua em
 * @sg/regras, que já tem o último sentido de cada placa.
 */

import type { Passagem } from './passagem.js';
import { type ConfiguracaoDoReconhecimento, type Observacao, RECONHECIMENTO_PADRAO, obs } from './tipos.js';

/** O que aconteceu com a passagem, para contar tentativa. */
export type Desfecho = 'ABRIU' | 'NAO_ABRIU';

interface PassagemRecente {
  readonly portao: string;
  readonly placa: string | null;
  readonly sentido: Passagem['sentido'];
  readonly em: number;
}

interface Tentativas {
  readonly instantes: number[];
  alertadaAte: number;
}

export class Vigia {
  private readonly recentes: PassagemRecente[] = [];
  private readonly tentativas = new Map<string, Tentativas>();

  constructor(private readonly cfg: ConfiguracaoDoReconhecimento = RECONHECIMENTO_PADRAO) {}

  /**
   * Observações para esta passagem. Chamar UMA vez por passagem, na ordem em
   * que elas acontecem: o vigia guarda o que viu.
   */
  avaliar(p: Passagem, agora: Date = p.fimEm): readonly Observacao[] {
    const t = agora.getTime();
    this.limpar(t);
    const observacoes: Observacao[] = [];
    const portao = `${p.camera}|${p.portaoId ?? '-'}`;
    const placa = p.consenso.placa;

    // 1. Carona: outro veículo passou neste portão agora mesmo.
    if (p.sentido === 'ENTRADA') {
      const colado = this.recentes.find(
        (r) => r.portao === portao && r.sentido === 'ENTRADA' && t - r.em <= this.cfg.caronaMs && r.placa !== placa,
      );
      if (colado != null) {
        observacoes.push(
          obs('POSSIVEL_CARONA', `Outro veículo passou neste portão ${Math.round((t - colado.em) / 1000)} s antes: possível carona.`),
        );
      }
    }

    // 2. Mesma placa entrando (ou saindo) por dois portões quase junto: um
    //    carro não está em dois lugares. Já entrar depois de sair, ou sair
    //    depois de entrar, é o carro circulando — não é indício de nada.
    if (placa != null) {
      const outroPortao = this.recentes.find(
        (r) => r.placa === placa && r.portao !== portao && r.sentido === p.sentido && t - r.em <= this.cfg.doisPortoesMs,
      );
      if (outroPortao != null) {
        observacoes.push(
          obs(
            'PLACA_EM_DOIS_PORTOES',
            `Esta mesma placa foi lida em outro portão ${Math.round((t - outroPortao.em) / 1000)} s antes: possível clone ou leitura errada.`,
          ),
        );
      }
    }

    // 3. Insistência: tentativas que não abriram, da mesma placa ou do mesmo
    //    portão quando não há placa (quem cobre a placa também insiste).
    const chave = placa ?? `SEM_PLACA|${portao}`;
    const reg = this.tentativas.get(chave);
    if (reg != null) {
      if (reg.instantes.length >= this.cfg.tentativasAntesDeAlertar) {
        reg.alertadaAte = t + this.cfg.verificacaoReforcadaMs;
        observacoes.push(
          obs(
            'TENTATIVAS_REPETIDAS',
            `${reg.instantes.length} tentativas sem sucesso ${placa == null ? 'de veículo sem placa legível ' : ''}neste portão em ${Math.round(this.cfg.janelaDeTentativasMs / 60000)} min.`,
          ),
        );
      } else if (reg.alertadaAte > t) {
        observacoes.push(
          obs(
            'VERIFICACAO_REFORCADA',
            `Esta placa está em verificação pela portaria por mais ${Math.ceil((reg.alertadaAte - t) / 60000)} min, por tentativas repetidas.`,
          ),
        );
      }
    }

    this.recentes.push({ portao, placa, sentido: p.sentido, em: t });
    return observacoes;
  }

  /**
   * Fecha o ciclo da passagem: só quem NÃO abriu conta como tentativa, e um
   * acesso que abriu zera a contagem (o morador que voltou a ser reconhecido
   * não fica marcado).
   */
  registrarDesfecho(p: Passagem, desfecho: Desfecho, agora: Date = p.fimEm): void {
    const t = agora.getTime();
    const portao = `${p.camera}|${p.portaoId ?? '-'}`;
    const chave = p.consenso.placa ?? `SEM_PLACA|${portao}`;
    if (desfecho === 'ABRIU') {
      this.tentativas.delete(chave);
      return;
    }
    const reg = this.tentativas.get(chave) ?? { instantes: [], alertadaAte: 0 };
    reg.instantes.push(t);
    this.tentativas.set(chave, reg);
  }

  private limpar(t: number): void {
    const janela = Math.max(this.cfg.doisPortoesMs, this.cfg.caronaMs);
    while (this.recentes.length > 0 && t - (this.recentes[0] as PassagemRecente).em > janela) this.recentes.shift();
    for (const [chave, reg] of this.tentativas) {
      const vivos = reg.instantes.filter((i) => t - i <= this.cfg.janelaDeTentativasMs);
      reg.instantes.length = 0;
      reg.instantes.push(...vivos);
      if (vivos.length === 0 && reg.alertadaAte <= t) this.tentativas.delete(chave);
    }
  }
}
