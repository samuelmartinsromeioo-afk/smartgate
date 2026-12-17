import { LIMITES_DO_PORTAO_PADRAO } from '@sg/portao';
import { configuracaoLocalSchema } from '@sg/protocolo';
import { RECONHECIMENTO_PADRAO } from '@sg/reconhecimento';
import { z } from 'zod';

/**
 * Configuração do condomínio. Parte vai para o servidor local (decisão);
 * parte só vale na nuvem (limites de cadastro).
 * Padrões aprovados na Fase 1.
 */
export const configuracaoDoCondominioSchema = configuracaoLocalSchema.extend({
  /** Prazo máximo que o morador pode dar a um visitante. */
  prazoMaximoDeVisitanteDias: z.number().int().min(1).max(90),
  /** Liberações vigentes ao mesmo tempo por unidade. */
  visitantesSimultaneosPorUnidade: z.number().int().min(1).max(50),
  /** Veículo cadastrado pelo morador precisa de aprovação da gestão? */
  aprovacaoDeVeiculo: z.enum(['GESTAO', 'AUTOMATICA']),
  /** Acionamentos de emergência por unidade no mês antes de alertar o síndico. */
  emergenciasPorMesAntesDeAlertar: z.number().int().min(1).max(30),
  /**
   * Quantos carros cada unidade pode ter cadastrados. `null` = sem limite, e é
   * o padrão: ligar o limite é decisão do condomínio, e qualquer número padrão
   * mudaria o comportamento de quem já usa o sistema.
   *
   * Uma unidade pode ter exceção (`Unidade.limiteDeVeiculos`), para o
   * apartamento com duas vagas.
   */
  veiculosPorUnidade: z.number().int().min(1).max(20).nullable(),
  /**
   * Como o morador entra no condomínio.
   *
   * `AUTOMATICA` (padrão): quem abre o link e preenche **já vira morador**, sem
   * espera. É o que o condomínio costuma querer, e o que torna o convite por
   * link útil de verdade.
   *
   * `SINDICO`: o pedido fica numa fila e o síndico decide.
   *
   * A diferença não é de conveniência, é de risco, e está escrita aqui para
   * quem for mexer saber o que está mexendo: **morador libera visitante, e
   * liberar visitante abre o portão para uma placa escolhida por ele.** Com
   * entrada automática, quem tiver o link tem isso. O que segura o estrago é o
   * link ter prazo e número de usos (`codigoExpiraEm`, `codigoUsosRestantes`) —
   * não a boa vontade de quem recebeu.
   */
  aprovacaoDeMorador: z.enum(['AUTOMATICA', 'SINDICO']),
});
export type ConfiguracaoDoCondominio = z.infer<typeof configuracaoDoCondominioSchema>;

export const CONFIGURACAO_PADRAO: ConfiguracaoDoCondominio = {
  diasMaximosSemSincronizar: 7,
  visitantesPermitidos: true,
  vagasDeVisitante: 2,
  // Vazio = qualquer horário. Restringir visitante por horário é escolha do
  // condomínio, não padrão nosso.
  horariosDeVisitante: [],
  minutosDoModoEmergencia: 20,
  limitesDeConfianca: { alta: 0.9, media: 0.7 },
  exigirDuasLeituras: true,
  saidaLivre: true,
  // Ponto de partida do reconhecimento; os números finais vêm da medição no
  // local (docs/01 §3). O pacote @sg/reconhecimento é a fonte única deles.
  reconhecimento: RECONHECIMENTO_PADRAO,
  // Idem para o portão: o pacote @sg/portao é a fonte única dos limites, e o
  // teto do pulso ainda é aplicado no código, por cima desta configuração.
  portao: LIMITES_DO_PORTAO_PADRAO,
  prazoMaximoDeVisitanteDias: 30,
  visitantesSimultaneosPorUnidade: 3,
  aprovacaoDeVeiculo: 'GESTAO',
  emergenciasPorMesAntesDeAlertar: 3,
  // Sem limite: ver o comentário do campo. Não mudar sem decisão do produto.
  veiculosPorUnidade: null,
  // Decisão do produto de 16/12/2026: o convite por link entrega morador na
  // hora. O síndico pode voltar para a fila trocando para 'SINDICO'.
  aprovacaoDeMorador: 'AUTOMATICA',
};

/** Lê a configuração salva; o que faltar ou estiver inválido volta ao padrão aprovado. */
export function lerConfiguracao(salva: unknown): ConfiguracaoDoCondominio {
  const base = typeof salva === 'object' && salva != null ? salva : {};
  const r = configuracaoDoCondominioSchema.safeParse({ ...CONFIGURACAO_PADRAO, ...base });
  return r.success ? r.data : CONFIGURACAO_PADRAO;
}
