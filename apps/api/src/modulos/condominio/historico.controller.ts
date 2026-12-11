import { Controller, Get, Header, Param, ParseUUIDPipe, Query, Req } from '@nestjs/common';
import type { EventoDeAcesso, Prisma } from '@prisma/client';
import type { Request } from 'express';
import { z } from 'zod';

import { auditar } from '../../nucleo/banco/auditoria.js';
import { UsuarioAtual, type UsuarioAutenticado } from '../../nucleo/http/guardas.js';
import { validar } from '../../nucleo/http/validar.js';
import type { Cifra } from '../../nucleo/seguranca/cifra.js';
import { CondominioService } from './condominio.service.js';
import { type Perfil, exigirGestao, exigirUnidade, unidadesVisiveis } from './perfil.js';
import { hashDaPlaca, prepararPlaca } from './placas.js';

const instante = z.iso.datetime({ offset: true });
const filtroSchema = z.object({
  de: instante.optional(),
  ate: instante.optional(),
  placa: z.string().max(20).optional(),
  unidadeId: z.uuid().optional(),
  tipo: z.enum(['MORADOR', 'VISITANTE', 'EMERGENCIA', 'DESCONHECIDO']).optional(),
  acao: z.enum(['ABRIR', 'CONSULTAR_PORTARIA', 'NEGAR', 'REGISTRAR']).optional(),
  sentido: z.enum(['ENTRADA', 'SAIDA']).optional(),
  limite: z.coerce.number().int().min(1).max(500).default(100),
});
const auditoriaSchema = z.object({
  de: instante.optional(),
  acao: z.string().max(60).optional(),
  limite: z.coerce.number().int().min(1).max(500).default(100),
});
const Id = new ParseUUIDPipe();
/** Marca UTF-8 para o Excel abrir acentos corretamente. */
const BOM = String.fromCharCode(0xfeff);

function mostrar(e: EventoDeAcesso, cifra: Cifra) {
  return {
    id: e.id,
    ocorridoEm: e.ocorridoEm,
    sentido: e.sentido,
    placa: e.placaCifrada ? cifra.decifrar(e.placaCifrada) : null,
    confianca: e.confianca,
    corLida: e.corLida,
    categoriaLida: e.categoriaLida,
    tipo: e.tipo,
    acao: e.acao,
    motivos: e.motivos,
    unidadeId: e.unidadeId,
    portaoId: e.portaoId,
    autorizacaoId: e.autorizacaoId,
    camera: e.camera,
    estadoDoPortao: e.estadoDoPortao,
  };
}

/** Só o que é seguro numa planilha: impede fórmula injetada (=, +, -, @). */
function celula(v: unknown): string {
  let s = v == null ? '' : v instanceof Date ? v.toISOString() : typeof v === 'object' ? JSON.stringify(v) : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

@Controller('condominios/:condominioId')
export class HistoricoController {
  constructor(private readonly cond: CondominioService) {}

  /** Gestão e portaria veem tudo; morador, só os acessos da(s) própria(s) unidade(s). */
  @Get('acessos')
  acessos(@Param('condominioId', Id) cid: string, @Query() q: unknown, @UsuarioAtual() u: UsuarioAutenticado) {
    const f = validar(filtroSchema, q);
    return this.cond.ler(cid, u, async (tx, p) => {
      const lista = await tx.eventoDeAcesso.findMany({ where: this.filtro(cid, p, f), orderBy: { ocorridoEm: 'desc' }, take: f.limite });
      return lista.map((e) => mostrar(e, this.cond.cifra));
    });
  }

  /** Exportação: só gestão, e fica na auditoria (é saída de dado pessoal). */
  @Get('acessos.csv')
  @Header('content-type', 'text/csv; charset=utf-8')
  @Header('content-disposition', 'attachment; filename="acessos.csv"')
  exportar(@Param('condominioId', Id) cid: string, @Query() q: unknown, @UsuarioAtual() u: UsuarioAutenticado, @Req() req: Request) {
    const f = validar(filtroSchema.extend({ limite: z.coerce.number().int().min(1).max(50_000).default(10_000) }), q);
    return this.cond.ler(cid, u, async (tx, p) => {
      exigirGestao(p);
      const lista = await tx.eventoDeAcesso.findMany({ where: this.filtro(cid, p, f), orderBy: { ocorridoEm: 'desc' }, take: f.limite });
      await auditar(tx, { acao: 'HISTORICO_EXPORTADO', condominioId: cid, autorId: u.id, depois: { linhas: lista.length, filtro: f }, ip: req.ip ?? null });
      const cabecalho = [
        'id', 'ocorrido_em', 'sentido', 'placa', 'cor_lida', 'categoria_lida', 'tipo',
        'resultado', 'motivos', 'unidade_id', 'portao_id', 'camera', 'estado_do_portao',
      ];
      const linhas = lista.map((e) => {
        const m = mostrar(e, this.cond.cifra);
        const motivos = (m.motivos as { mensagem: string }[]).map((x) => x.mensagem).join('; ');
        return [m.id, m.ocorridoEm, m.sentido, m.placa, m.corLida, m.categoriaLida, m.tipo, m.acao, motivos, m.unidadeId, m.portaoId, m.camera, m.estadoDoPortao]
          .map(celula)
          .join(',');
      });
      return `${BOM}${[cabecalho.join(','), ...linhas].join('\r\n')}\r\n`;
    });
  }

  @Get('auditoria')
  auditoria(@Param('condominioId', Id) cid: string, @Query() q: unknown, @UsuarioAtual() u: UsuarioAutenticado) {
    const f = validar(auditoriaSchema, q);
    return this.cond.ler(cid, u, (tx, p) => {
      exigirGestao(p);
      return tx.registroDeAuditoria.findMany({
        where: { condominioId: cid, ...(f.de ? { criadoEm: { gte: new Date(f.de) } } : {}), ...(f.acao ? { acao: f.acao } : {}) },
        orderBy: { criadoEm: 'desc' },
        take: f.limite,
      });
    });
  }

  private filtro(cid: string, p: Perfil, f: z.infer<typeof filtroSchema>): Prisma.EventoDeAcessoWhereInput {
    const so = unidadesVisiveis(p);
    if (f.unidadeId && so) exigirUnidade(p, f.unidadeId);
    let placaHash: string | undefined;
    if (f.placa) {
      try {
        placaHash = prepararPlaca(this.cond.cifra, f.placa).hash;
      } catch {
        placaHash = hashDaPlaca(this.cond.cifra, '-');
      }
    }
    return {
      condominioId: cid,
      ...(so ? { unidadeId: { in: [...so] } } : {}),
      ...(f.unidadeId ? { unidadeId: f.unidadeId } : {}),
      ...(f.de || f.ate ? { ocorridoEm: { ...(f.de ? { gte: new Date(f.de) } : {}), ...(f.ate ? { lt: new Date(f.ate) } : {}) } } : {}),
      ...(placaHash ? { placaHash } : {}),
      ...(f.tipo ? { tipo: f.tipo } : {}),
      ...(f.acao ? { acao: f.acao } : {}),
      ...(f.sentido ? { sentido: f.sentido } : {}),
    };
  }
}
