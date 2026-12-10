import { Body, Controller, ForbiddenException, Get, NotFoundException, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';

import { auditar } from '../../nucleo/banco/auditoria.js';
import { UsuarioAtual, type UsuarioAutenticado } from '../../nucleo/http/guardas.js';
import { validar } from '../../nucleo/http/validar.js';
import { CondominioService } from './condominio.service.js';
import { lerConfiguracao } from './configuracao.js';
import { notificar } from './notificacoes.js';
import { exigirUnidade, unidadesVisiveis } from './perfil.js';

const acionarSchema = z.object({
  /** Obrigatória para morador; o síndico pode acionar sem unidade. */
  unidadeId: z.uuid().optional(),
  tipo: z.enum(['SAUDE', 'INCENDIO', 'POLICIA', 'GERAL']).default('GERAL'),
  observacao: z.string().trim().max(300).optional(),
});
const Id = new ParseUUIDPipe();
const JANELA_DO_LIMITE_MS = 30 * 86_400_000;

/**
 * "Chamei uma emergência" (§13). Abre uma janela curta em que o próximo
 * veículo identificado como de emergência entra. A aparência de viatura,
 * sozinha, nunca abre: é este acionamento, feito por uma pessoa autorizada,
 * que libera.
 *
 * Contra abuso: tudo auditado e, acima do limite mensal por unidade, o
 * síndico é alertado. O acionamento NUNCA é recusado por limite — negar uma
 * emergência real é o risco maior.
 */
@Controller('condominios/:condominioId/emergencias')
export class EmergenciasController {
  constructor(private readonly cond: CondominioService) {}

  @Get()
  listar(@Param('condominioId', Id) cid: string, @UsuarioAtual() u: UsuarioAutenticado) {
    return this.cond.ler(cid, u, (tx, p) => {
      const so = unidadesVisiveis(p);
      return tx.emergencia.findMany({
        where: { condominioId: cid, ...(so ? { unidadeId: { in: [...so] } } : {}) },
        orderBy: { de: 'desc' },
        take: 100,
      });
    });
  }

  @Post()
  acionar(@Param('condominioId', Id) cid: string, @Body() corpo: unknown, @UsuarioAtual() u: UsuarioAutenticado, @Req() req: Request) {
    const d = validar(acionarSchema, corpo);
    return this.cond.alterarCadastros(cid, u, async (tx, p, versaoNova) => {
      if (d.unidadeId) exigirUnidade(p, d.unidadeId);
      else if (!p.gestao) throw new ForbiddenException({ codigo: 'UNIDADE_OBRIGATORIA', mensagem: 'Informe a sua unidade.' });

      const cfg = lerConfiguracao((await tx.condominio.findUniqueOrThrow({ where: { id: cid }, select: { configuracao: true } })).configuracao);
      const agora = new Date();
      const e = await tx.emergencia.create({
        data: {
          condominioId: cid,
          unidadeId: d.unidadeId ?? null,
          acionadaPor: u.id,
          tipo: d.tipo,
          de: agora,
          ate: new Date(agora.getTime() + cfg.minutosDoModoEmergencia * 60_000),
          observacao: d.observacao ?? null,
        },
      });
      await versaoNova();
      await auditar(tx, { acao: 'EMERGENCIA_ACIONADA', condominioId: cid, autorId: u.id, entidade: 'emergencia', entidadeId: e.id, depois: { unidadeId: e.unidadeId, tipo: e.tipo, ate: e.ate.toISOString() }, ip: req.ip ?? null });

      const unidade = d.unidadeId ? await tx.unidade.findUnique({ where: { id: d.unidadeId }, select: { bloco: true, numero: true } }) : null;
      const onde = unidade ? `Unidade ${unidade.bloco ? `${unidade.bloco}-` : ''}${unidade.numero}` : 'Gestão do condomínio';
      // Alerta em cascata: portaria, síndico e administração, todos com prioridade alta.
      await notificar(tx, {
        condominioId: cid,
        papeis: ['PORTEIRO', 'SINDICO', 'ADMIN_CONDOMINIO'],
        prioridade: 'ALTA',
        tipo: 'EMERGENCIA',
        titulo: `EMERGÊNCIA (${d.tipo})`,
        corpo: `${onde} chamou uma emergência. Veículo de emergência será liberado até ${e.ate.toISOString()}.`,
        dados: { emergenciaId: e.id, unidadeId: e.unidadeId },
      });

      if (d.unidadeId) {
        const recentes = await tx.emergencia.count({ where: { unidadeId: d.unidadeId, de: { gte: new Date(agora.getTime() - JANELA_DO_LIMITE_MS) } } });
        if (recentes > cfg.emergenciasPorMesAntesDeAlertar) {
          await auditar(tx, { acao: 'EMERGENCIA_ACIMA_DO_LIMITE', condominioId: cid, autorId: u.id, entidade: 'unidade', entidadeId: d.unidadeId, depois: { acionamentosEm30Dias: recentes } });
          await notificar(tx, {
            condominioId: cid,
            papeis: ['SINDICO', 'ADMIN_CONDOMINIO'],
            tipo: 'EMERGENCIA_ACIMA_DO_LIMITE',
            titulo: 'Uso frequente do botão de emergência',
            corpo: `${onde} acionou a emergência ${recentes} vezes em 30 dias (limite de alerta: ${cfg.emergenciasPorMesAntesDeAlertar}).`,
            dados: { unidadeId: d.unidadeId, quantidade: recentes },
          });
        }
      }
      return e;
    });
  }

  @Post(':id/encerrar')
  encerrar(@Param('condominioId', Id) cid: string, @Param('id', Id) id: string, @UsuarioAtual() u: UsuarioAutenticado, @Req() req: Request) {
    return this.cond.alterarCadastros(cid, u, async (tx, p, versaoNova) => {
      const e = await tx.emergencia.findFirst({ where: { id, condominioId: cid } });
      if (e == null) throw new NotFoundException({ codigo: 'NAO_ENCONTRADO', mensagem: 'Emergência não encontrada.' });
      if (!p.gestao && !p.portaria && e.acionadaPor !== u.id) throw new ForbiddenException({ codigo: 'SEM_PERMISSAO', mensagem: 'Você não pode encerrar esta emergência.' });
      if (e.encerradaEm) return e;
      const agora = new Date();
      const nova = await tx.emergencia.update({ where: { id }, data: { encerradaEm: agora, encerradaPor: u.id, ...(e.ate > agora ? { ate: agora } : {}) } });
      await versaoNova();
      await auditar(tx, { acao: 'EMERGENCIA_ENCERRADA', condominioId: cid, autorId: u.id, entidade: 'emergencia', entidadeId: id, ip: req.ip ?? null });
      return nova;
    });
  }
}
