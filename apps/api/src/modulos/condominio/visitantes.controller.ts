import { BadRequestException, Body, ConflictException, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import type { LiberacaoDeVisitante } from '@prisma/client';
import { CATEGORIAS } from '@sg/protocolo';
import type { Request } from 'express';
import { z } from 'zod';

import { auditar } from '../../nucleo/banco/auditoria.js';
import { UsuarioAtual, type UsuarioAutenticado } from '../../nucleo/http/guardas.js';
import { validar } from '../../nucleo/http/validar.js';
import type { Cifra } from '../../nucleo/seguranca/cifra.js';
import { CondominioService } from './condominio.service.js';
import { lerConfiguracao } from './configuracao.js';
import { notificar } from './notificacoes.js';
import { exigirUnidade, unidadesVisiveis } from './perfil.js';
import { prepararPlaca } from './placas.js';

const DIA = 86_400_000;
/** Prazos prontos do app (§12.4): 1 dia, 2 dias, 10 dias, 1 mês. */
const DURACOES = { '1d': DIA, '2d': 2 * DIA, '10d': 10 * DIA, '1m': 30 * DIA } as const;
const instante = z.iso.datetime({ offset: true });

const novoSchema = z
  .object({
    unidadeId: z.uuid(),
    placa: z.string().max(20),
    nome: z.string().trim().min(1).max(120).optional(),
    cor: z.string().trim().min(1).max(30),
    marca: z.string().trim().min(1).max(40).optional(),
    modelo: z.string().trim().min(1).max(60).optional(),
    categoria: z.enum(CATEGORIAS).default('CARRO'),
    de: instante.optional(),
    ate: instante.optional(),
    duracao: z.enum(['1d', '2d', '10d', '1m']).optional(),
    avisarMorador: z.boolean().default(true),
  })
  .refine((d) => (d.ate == null) !== (d.duracao == null), 'informe a data final OU a duração');
const encurtarSchema = z.object({ ate: instante });
const filtroSchema = z.object({ periodo: z.enum(['vigentes', 'hoje', 'recentes']).default('vigentes'), unidadeId: z.uuid().optional() });
const Id = new ParseUUIDPipe();

const naoEncontrada = () => new NotFoundException({ codigo: 'NAO_ENCONTRADO', mensagem: 'Liberação não encontrada.' });

export function situacaoDaLiberacao(l: Pick<LiberacaoDeVisitante, 'de' | 'ate' | 'canceladaEm' | 'anonimizadaEm'>, agora = new Date()) {
  if (l.anonimizadaEm) return 'ANONIMIZADA';
  if (l.canceladaEm) return 'CANCELADA';
  if (l.ate <= agora) return 'VENCIDA';
  if (l.de > agora) return 'AGENDADA';
  return 'VIGENTE';
}

function mostrar(l: LiberacaoDeVisitante, cifra: Cifra) {
  return {
    id: l.id,
    unidadeId: l.unidadeId,
    placa: l.placaCifrada ? cifra.decifrar(l.placaCifrada) : null,
    nome: l.nomeCifrado ? cifra.decifrar(l.nomeCifrado) : null,
    cor: l.cor,
    marca: l.marca,
    modelo: l.modelo,
    categoria: l.categoria,
    de: l.de,
    ate: l.ate,
    situacao: situacaoDaLiberacao(l),
    /** A liberação já está no servidor da portaria? */
    naPortaria: l.entregueEm != null,
    entregueEm: l.entregueEm,
    canceladaEm: l.canceladaEm,
    avisarMorador: l.avisarMorador,
  };
}

@Controller('condominios/:condominioId/visitantes')
export class VisitantesController {
  constructor(private readonly cond: CondominioService) {}

  @Get()
  listar(@Param('condominioId', Id) cid: string, @Query() q: unknown, @UsuarioAtual() u: UsuarioAutenticado) {
    const f = validar(filtroSchema, q);
    return this.cond.ler(cid, u, async (tx, p) => {
      const so = unidadesVisiveis(p);
      if (f.unidadeId && so) exigirUnidade(p, f.unidadeId);
      const agora = new Date();
      const periodo =
        f.periodo === 'vigentes'
          ? { canceladaEm: null, ate: { gt: agora } }
          : f.periodo === 'hoje'
            ? { canceladaEm: null, ate: { gt: agora }, de: { lt: new Date(agora.getTime() + DIA) } }
            : { criadoEm: { gte: new Date(agora.getTime() - 30 * DIA) } };
      const lista = await tx.liberacaoDeVisitante.findMany({
        where: { condominioId: cid, ...periodo, ...(so ? { unidadeId: { in: [...so] } } : {}), ...(f.unidadeId ? { unidadeId: f.unidadeId } : {}) },
        orderBy: { de: 'asc' },
        take: 500,
      });
      return lista.map((l) => mostrar(l, this.cond.cifra));
    });
  }

  @Post()
  criar(@Param('condominioId', Id) cid: string, @Body() corpo: unknown, @UsuarioAtual() u: UsuarioAutenticado, @Req() req: Request) {
    const d = validar(novoSchema, corpo);
    const placa = prepararPlaca(this.cond.cifra, d.placa);
    const agora = new Date();
    const de = d.de ? new Date(d.de) : agora;
    const ate = d.ate ? new Date(d.ate) : new Date(de.getTime() + DURACOES[d.duracao ?? '1d']);
    if (ate <= de || ate <= agora) throw new BadRequestException({ codigo: 'PRAZO_INVALIDO', mensagem: 'A data final precisa ser depois do início e no futuro.' });

    return this.cond.alterarCadastros(cid, u, async (tx, p, versaoNova) => {
      exigirUnidade(p, d.unidadeId);
      const unidade = await tx.unidade.findFirst({ where: { id: d.unidadeId, condominioId: cid } });
      if (unidade == null || unidade.situacao !== 'ATIVA') throw new NotFoundException({ codigo: 'UNIDADE_INDISPONIVEL', mensagem: 'Unidade não encontrada ou inativa.' });
      const cfg = lerConfiguracao((await tx.condominio.findUniqueOrThrow({ where: { id: cid }, select: { configuracao: true } })).configuracao);
      if (!cfg.visitantesPermitidos) throw new ConflictException({ codigo: 'VISITANTES_NAO_PERMITIDOS', mensagem: 'O condomínio não está aceitando visitantes de carro.' });
      if (ate.getTime() - de.getTime() > cfg.prazoMaximoDeVisitanteDias * DIA) {
        throw new BadRequestException({ codigo: 'PRAZO_ACIMA_DO_LIMITE', mensagem: `O prazo máximo do condomínio é de ${cfg.prazoMaximoDeVisitanteDias} dias.` });
      }

      // Uma liberação por vez por unidade: o limite não estoura com dois pedidos simultâneos.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'visitantes:' + d.unidadeId}))`;
      const simultaneas = await tx.liberacaoDeVisitante.count({ where: { unidadeId: d.unidadeId, canceladaEm: null, ate: { gt: de }, de: { lt: ate } } });
      if (simultaneas >= cfg.visitantesSimultaneosPorUnidade) {
        throw new ConflictException({ codigo: 'LIMITE_DE_VISITANTES', mensagem: `A unidade já tem ${simultaneas} visitante(s) liberado(s) neste período (limite: ${cfg.visitantesSimultaneosPorUnidade}).` });
      }

      const versao = await versaoNova();
      const l = await tx.liberacaoDeVisitante.create({
        data: {
          condominioId: cid,
          unidadeId: d.unidadeId,
          criadoPor: u.id,
          nomeCifrado: d.nome ? this.cond.cifra.cifrar(d.nome) : null,
          placaCifrada: placa.cifrada,
          placaHash: placa.hash,
          cor: d.cor,
          marca: d.marca ?? null,
          modelo: d.modelo ?? null,
          categoria: d.categoria,
          de,
          ate,
          avisarMorador: d.avisarMorador,
          versaoDoPacote: versao,
        },
      });
      await auditar(tx, { acao: 'VISITANTE_LIBERADO', condominioId: cid, autorId: u.id, entidade: 'liberacao', entidadeId: l.id, depois: { unidadeId: l.unidadeId, de: de.toISOString(), ate: ate.toISOString() }, ip: req.ip ?? null });
      // A portaria é SEMPRE avisada (§17).
      await notificar(tx, {
        condominioId: cid,
        papeis: ['PORTEIRO'],
        tipo: 'VISITANTE_CADASTRADO',
        titulo: 'Novo visitante liberado',
        corpo: `Unidade ${unidade.bloco ? `${unidade.bloco}-` : ''}${unidade.numero}: ${placa.canonica} (${d.cor}${d.modelo ? `, ${d.modelo}` : ''})${d.nome ? `, ${d.nome}` : ''}. Até ${ate.toISOString()}.`,
        dados: { liberacaoId: l.id, unidadeId: l.unidadeId },
      });
      return mostrar(l, this.cond.cifra);
    });
  }

  @Post(':id/cancelar')
  cancelar(@Param('condominioId', Id) cid: string, @Param('id', Id) id: string, @UsuarioAtual() u: UsuarioAutenticado, @Req() req: Request) {
    return this.cond.alterarCadastros(cid, u, async (tx, p, versaoNova) => {
      const l = await tx.liberacaoDeVisitante.findFirst({ where: { id, condominioId: cid } });
      if (l == null) throw naoEncontrada();
      exigirUnidade(p, l.unidadeId);
      if (l.canceladaEm) return mostrar(l, this.cond.cifra);
      const nova = await tx.liberacaoDeVisitante.update({ where: { id }, data: { canceladaEm: new Date(), canceladaPor: u.id } });
      await versaoNova();
      await auditar(tx, { acao: 'VISITANTE_CANCELADO', condominioId: cid, autorId: u.id, entidade: 'liberacao', entidadeId: id, ip: req.ip ?? null });
      await notificar(tx, { condominioId: cid, papeis: ['PORTEIRO'], tipo: 'VISITANTE_CANCELADO', titulo: 'Visitante cancelado', corpo: `A liberação de ${this.cond.cifra.decifrar(l.placaCifrada ?? '')} foi cancelada.`, dados: { liberacaoId: id } });
      return mostrar(nova, this.cond.cifra);
    });
  }

  /** Encurtar (nunca estender: estender é uma liberação nova, que passa pelos limites). */
  @Patch(':id')
  encurtar(@Param('condominioId', Id) cid: string, @Param('id', Id) id: string, @Body() corpo: unknown, @UsuarioAtual() u: UsuarioAutenticado, @Req() req: Request) {
    const d = validar(encurtarSchema, corpo);
    const ate = new Date(d.ate);
    return this.cond.alterarCadastros(cid, u, async (tx, p, versaoNova) => {
      const l = await tx.liberacaoDeVisitante.findFirst({ where: { id, condominioId: cid } });
      if (l == null) throw naoEncontrada();
      exigirUnidade(p, l.unidadeId);
      if (l.canceladaEm || ate >= l.ate) throw new BadRequestException({ codigo: 'SO_ENCURTAR', mensagem: 'Só é possível encurtar uma liberação ativa.' });
      const novoFim = ate < new Date() ? new Date() : ate;
      if (novoFim <= l.de) throw new BadRequestException({ codigo: 'PRAZO_INVALIDO', mensagem: 'A data final precisa ser depois do início.' });
      const nova = await tx.liberacaoDeVisitante.update({ where: { id }, data: { ate: novoFim } });
      await versaoNova();
      await auditar(tx, { acao: 'VISITANTE_ENCURTADO', condominioId: cid, autorId: u.id, entidade: 'liberacao', entidadeId: id, antes: { ate: l.ate.toISOString() }, depois: { ate: novoFim.toISOString() }, ip: req.ip ?? null });
      return mostrar(nova, this.cond.cifra);
    });
  }
}
