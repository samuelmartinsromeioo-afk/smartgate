import { randomBytes } from 'node:crypto';

import { Body, ConflictException, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';

import { auditar } from '../../nucleo/banco/auditoria.js';
import { UsuarioAtual, type UsuarioAutenticado } from '../../nucleo/http/guardas.js';
import { validar } from '../../nucleo/http/validar.js';
import { hashPassword } from '../auth/password.js';
import { CondominioService } from './condominio.service.js';
import { exigirGestao } from './perfil.js';

const moradorSchema = z.object({
  email: z.email().max(200),
  nome: z.string().trim().min(2).max(120),
  unidadeId: z.uuid(),
  tipo: z.enum(['TITULAR', 'DEPENDENTE']).default('TITULAR'),
});
const alterarSchema = z.object({ situacao: z.enum(['ATIVO', 'INATIVO']) });
const Id = new ParseUUIDPipe();

@Controller('condominios/:condominioId/moradores')
export class MoradoresController {
  constructor(private readonly cond: CondominioService) {}

  /**
   * Gestão e portaria veem todos. Morador TITULAR vê os moradores da própria
   * unidade; DEPENDENTE vê só a si mesmo (privacidade dentro da unidade).
   */
  @Get()
  listar(@Param('condominioId', Id) cid: string, @UsuarioAtual() u: UsuarioAutenticado) {
    return this.cond.ler(cid, u, async (tx, p) => {
      let filtro = {};
      if (!p.gestao && !p.portaria) {
        const meus = await tx.morador.findMany({ where: { usuarioId: u.id, condominioId: cid, situacao: 'ATIVO' }, select: { unidadeId: true, tipo: true } });
        const titularDe = meus.filter((m) => m.tipo === 'TITULAR').map((m) => m.unidadeId);
        filtro = { OR: [{ unidadeId: { in: titularDe } }, { usuarioId: u.id }] };
      }
      const lista = await tx.morador.findMany({
        where: { condominioId: cid, ...filtro },
        include: { usuario: { select: { nome: true, email: true } }, unidade: { select: { bloco: true, numero: true } } },
        orderBy: { criadoEm: 'asc' },
      });
      return lista.map((m) => ({
        id: m.id,
        nome: m.usuario.nome,
        // E-mail é dado pessoal: só a gestão vê.
        ...(p.gestao ? { email: m.usuario.email } : {}),
        unidadeId: m.unidadeId,
        unidade: m.unidade,
        tipo: m.tipo,
        situacao: m.situacao,
      }));
    });
  }

  /**
   * Vincula uma pessoa a uma unidade. Se a pessoa ainda não tem conta, ela é
   * criada e a senha inicial volta UMA vez nesta resposta.
   * (Convite por e-mail entra na Fase 6.)
   */
  @Post()
  async criar(@Param('condominioId', Id) cid: string, @Body() corpo: unknown, @UsuarioAtual() u: UsuarioAutenticado, @Req() req: Request) {
    const d = validar(moradorSchema, corpo);
    const senhaInicial = randomBytes(12).toString('base64url');
    const senhaHash = await hashPassword(senhaInicial);
    return this.cond.alterarCadastros(cid, u, async (tx, p, versaoNova) => {
      exigirGestao(p);
      const unidade = await tx.unidade.findFirst({ where: { id: d.unidadeId, condominioId: cid } });
      if (unidade == null) throw new NotFoundException({ codigo: 'NAO_ENCONTRADO', mensagem: 'Unidade não encontrada.' });
      const email = d.email.toLowerCase();
      const existente = await tx.usuario.findUnique({ where: { email }, select: { id: true } });
      const usuario = existente ?? (await tx.usuario.create({ data: { email, nome: d.nome, senhaHash }, select: { id: true } }));
      if (await tx.morador.findUnique({ where: { usuarioId_unidadeId: { usuarioId: usuario.id, unidadeId: d.unidadeId } } })) {
        throw new ConflictException({ codigo: 'JA_E_MORADOR', mensagem: 'Esta pessoa já está vinculada a esta unidade.' });
      }
      const m = await tx.morador.create({ data: { condominioId: cid, usuarioId: usuario.id, unidadeId: d.unidadeId, tipo: d.tipo } });
      const temPapel = await tx.papelDoUsuario.findFirst({ where: { usuarioId: usuario.id, condominioId: cid, papel: 'MORADOR' } });
      if (!temPapel) await tx.papelDoUsuario.create({ data: { usuarioId: usuario.id, condominioId: cid, papel: 'MORADOR' } });
      await versaoNova();
      await auditar(tx, { acao: 'MORADOR_VINCULADO', condominioId: cid, autorId: u.id, entidade: 'morador', entidadeId: m.id, depois: { unidadeId: d.unidadeId, tipo: d.tipo }, ip: req.ip ?? null });
      return { id: m.id, usuarioId: usuario.id, ...(existente ? {} : { senhaInicial }) };
    });
  }

  @Patch(':id')
  alterar(@Param('condominioId', Id) cid: string, @Param('id', Id) id: string, @Body() corpo: unknown, @UsuarioAtual() u: UsuarioAutenticado, @Req() req: Request) {
    const d = validar(alterarSchema, corpo);
    return this.cond.alterarCadastros(cid, u, async (tx, p, versaoNova) => {
      exigirGestao(p);
      const antes = await tx.morador.findFirst({ where: { id, condominioId: cid } });
      if (antes == null) throw new NotFoundException({ codigo: 'NAO_ENCONTRADO', mensagem: 'Morador não encontrado.' });
      const depois = await tx.morador.update({ where: { id }, data: { situacao: d.situacao } });
      if (antes.situacao !== depois.situacao) await versaoNova();
      await auditar(tx, { acao: 'MORADOR_ALTERADO', condominioId: cid, autorId: u.id, entidade: 'morador', entidadeId: id, antes: { situacao: antes.situacao }, depois: { situacao: depois.situacao }, ip: req.ip ?? null });
      return { id, situacao: depois.situacao };
    });
  }
}
