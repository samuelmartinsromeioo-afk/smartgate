import type { Cadastros } from '@sg/protocolo';
import { configuracaoLocalSchema } from '@sg/protocolo';

import type { Tx } from '../../nucleo/banco/banco.service.js';
import type { Cifra } from '../../nucleo/seguranca/cifra.js';
import { lerConfiguracao } from '../condominio/configuracao.js';

/** Da mais forte para a mais fraca: é a que a tela da portaria usa. */
const PAPEL_NA_PORTARIA = ['ADMIN_CONDOMINIO', 'SINDICO', 'PORTEIRO'] as const;

/** Liberações já vencidas continuam no pacote por este tempo (motivo "vencido" em vez de "desconhecido"). */
const MANTER_VENCIDAS_MS = 24 * 3_600_000;

/**
 * Tudo o que o servidor do condomínio precisa para decidir sem internet.
 * É uma fotografia completa a cada versão: simples de conferir e de aplicar.
 * Veículos REMOVIDOS e liberações canceladas ficam de fora — sem cadastro,
 * a decisão é negar.
 */
export async function montarCadastros(tx: Tx, condominioId: string, cifra: Cifra): Promise<Cadastros> {
  const agora = new Date();
  const c = await tx.condominio.findUniqueOrThrow({ where: { id: condominioId } });
  const cfg = lerConfiguracao(c.configuracao);
  const [portoes, veiculos, liberacoes, emergencias, senhasDaPortaria] = await Promise.all([
    tx.portao.findMany({ where: { condominioId, ativo: true }, select: { id: true, nome: true, sentido: true, abrePeloLaco: true } }),
    tx.veiculo.findMany({
      where: { condominioId, situacao: { not: 'REMOVIDO' } },
      include: { unidade: { select: { situacao: true } }, moradores: { select: { morador: { select: { situacao: true } } } } },
    }),
    tx.liberacaoDeVisitante.findMany({
      where: { condominioId, canceladaEm: null, placaCifrada: { not: null }, ate: { gt: new Date(agora.getTime() - MANTER_VENCIDAS_MS) } },
      include: { unidade: { select: { situacao: true } } },
    }),
    tx.emergencia.findMany({ where: { condominioId, encerradaEm: null, ate: { gt: agora } } }),
    // Quem entra na tela da portaria com a internet fora (Fase 6). Vai só o
    // hash da senha DA PORTARIA, nunca o da conta.
    tx.senhaDaPortaria.findMany({
      where: { condominioId, usuario: { situacao: 'ATIVO' } },
      include: { usuario: { select: { nome: true, papeis: { where: { condominioId }, select: { papel: true } } } } },
    }),
  ]);
  return {
    condominio: { id: c.id, nome: c.nome, fuso: c.fuso },
    configuracao: configuracaoLocalSchema.parse(cfg),
    portoes,
    veiculos: veiculos.map((v) => ({
      id: v.id,
      unidadeId: v.unidadeId,
      placa: cifra.decifrar(v.placaCifrada),
      cor: v.cor,
      categoria: v.categoria,
      situacao: v.situacao,
      bloqueadoAte: v.bloqueadoAte?.toISOString() ?? null,
      bloqueioPermanente: v.bloqueioPermanente,
      unidadeAtiva: v.unidade.situacao === 'ATIVA',
      moradoresAtivos: v.moradores.filter((m) => m.morador.situacao === 'ATIVO').length,
      horarios: Array.isArray(v.horarios) ? (v.horarios as Cadastros['veiculos'][number]['horarios']) : [],
    })),
    liberacoesDeVisitante: liberacoes.flatMap((l) => l.placaCifrada == null ? [] : [{
      id: l.id,
      unidadeId: l.unidadeId,
      placa: cifra.decifrar(l.placaCifrada),
      de: l.de.toISOString(),
      ate: l.ate.toISOString(),
      canceladaEm: null,
      unidadeAtiva: l.unidade.situacao === 'ATIVA',
      cor: l.cor,
      categoria: l.categoria,
    }]),
    emergencias: emergencias.map((e) => ({ id: e.id, unidadeId: e.unidadeId, de: e.de.toISOString(), ate: e.ate.toISOString() })),
    // Quem perdeu o papel de portaria mas ainda tem senha fica de fora: sem
    // papel, não entra. O papel mais forte é o que vale na tela.
    usuariosDaPortaria: senhasDaPortaria.flatMap((s) => {
      const papel = PAPEL_NA_PORTARIA.find((p) => s.usuario.papeis.some((x) => x.papel === p));
      return papel == null ? [] : [{ id: s.usuarioId, nome: s.usuario.nome, papel, senhaHash: s.senhaHash }];
    }),
  };
}
