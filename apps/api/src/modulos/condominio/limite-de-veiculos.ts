/**
 * Quantos carros uma unidade pode ter cadastrados.
 *
 * O limite existe porque vaga de garagem é finita, e um apartamento que cadastra
 * seis carros não é um apartamento com seis carros: é um morador emprestando o
 * acesso do condomínio. Mas o padrão é **sem limite**, de propósito — ligar o
 * limite é decisão do condomínio, e um valor padrão qualquer quebraria quem já
 * usa o sistema.
 *
 * Duas coisas que aprendi tarde em outro lugar e estão resolvidas aqui:
 *
 * 1. **Contam ATIVO e PENDENTE.** Se pendente não contasse, bastaria pedir dez
 *    de uma vez: cada pedido passaria pela conferência, e o síndico receberia
 *    dez para aprovar — o limite viraria sugestão.
 *
 * 2. **A conferência roda sob trava por unidade.** Dois pedidos ao mesmo tempo
 *    leriam "tem 1, cabe mais 1" os dois e gravariam os dois. `pg_advisory_xact_lock`
 *    é o mesmo recurso que os visitantes já usam, e ele solta sozinho no fim da
 *    transação.
 */
import { ConflictException } from '@nestjs/common';

import type { Tx } from '../../nucleo/banco/banco.service.js';
import type { ConfiguracaoDoCondominio } from './configuracao.js';

/** Situações que ocupam vaga no cadastro. */
const OCUPAM_VAGA = ['ATIVO', 'PENDENTE'] as const;

export interface LimiteDaUnidade {
  /** `null` = sem limite. */
  readonly limite: number | null;
  readonly usados: number;
  readonly cabem: number | null;
  /** De onde veio o limite: ajuda a tela a explicar. */
  readonly origem: 'SEM_LIMITE' | 'CONDOMINIO' | 'EXCECAO_DA_UNIDADE';
}

/**
 * Lê o limite que vale para esta unidade e quantos carros ela já tem.
 *
 * A exceção da unidade **substitui** o limite do condomínio, para mais ou para
 * menos: um apartamento de cobertura com 3 vagas num condomínio de 1 recebe 3, e
 * é isso que o síndico espera ao digitar o número.
 */
export async function lerLimite(
  tx: Tx,
  condominioId: string,
  unidadeId: string,
  cfg: ConfiguracaoDoCondominio,
): Promise<LimiteDaUnidade> {
  const unidade = await tx.unidade.findFirst({
    where: { id: unidadeId, condominioId },
    select: { limiteDeVeiculos: true },
  });

  const limite = unidade?.limiteDeVeiculos ?? cfg.veiculosPorUnidade ?? null;
  const origem: LimiteDaUnidade['origem'] =
    unidade?.limiteDeVeiculos != null ? 'EXCECAO_DA_UNIDADE' : cfg.veiculosPorUnidade != null ? 'CONDOMINIO' : 'SEM_LIMITE';

  const usados = await tx.veiculo.count({
    where: { condominioId, unidadeId, situacao: { in: [...OCUPAM_VAGA] } },
  });

  return { limite, usados, cabem: limite == null ? null : Math.max(0, limite - usados), origem };
}

/**
 * Trava a unidade e recusa se não couber mais um carro.
 *
 * Chamar em TODA rota que faz um carro passar a contar para a unidade:
 * cadastrar, reativar e transferir. `jaContado` é o id do veículo que já está
 * dentro da contagem (reativar conta o próprio; transferir, não, porque ele vem
 * de outra unidade).
 */
export async function exigirVagaNaUnidade(
  tx: Tx,
  condominioId: string,
  unidadeId: string,
  cfg: ConfiguracaoDoCondominio,
  jaContado: string | null = null,
): Promise<LimiteDaUnidade> {
  // A trava é por unidade, e não pelo condomínio inteiro: duas unidades
  // diferentes cadastrando ao mesmo tempo não têm por que esperar uma pela
  // outra. Mesmo prefixo dos visitantes, assunto diferente.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`veiculos:${unidadeId}`}))`;

  const estado = await lerLimite(tx, condominioId, unidadeId, cfg);
  if (estado.limite == null) return estado;

  const usados = jaContado == null ? estado.usados : estado.usados - 1;
  if (usados >= estado.limite) {
    throw new ConflictException({
      codigo: 'LIMITE_DE_VEICULOS',
      mensagem: mensagemDoLimite(estado.limite),
    });
  }
  return estado;
}

/** Em português de gente: é o que o morador lê na tela. */
export function mensagemDoLimite(limite: number): string {
  return limite === 1
    ? 'Seu apartamento pode ter até 1 carro cadastrado. Para cadastrar outro, peça ao síndico.'
    : `Seu apartamento pode ter até ${limite} carros cadastrados. Para cadastrar outro, peça ao síndico.`;
}
