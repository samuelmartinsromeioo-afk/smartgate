import { createHash, randomBytes } from 'node:crypto';

import { Body, Controller, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';

import { auditar } from '../../nucleo/banco/auditoria.js';
import { BancoService, type Tx } from '../../nucleo/banco/banco.service.js';
import { PapeisDaPlataforma, UsuarioAtual, type UsuarioAutenticado } from '../../nucleo/http/guardas.js';
import { validar } from '../../nucleo/http/validar.js';
import { hashPassword } from '../auth/password.js';
import { RetencaoService } from '../condominio/retencao.service.js';
import { SyncHub } from '../sync/sync.hub.js';

const condominioSchema = z.object({
  nome: z.string().trim().min(2).max(120),
  cnpj: z.string().regex(/^\d{14}$/).optional(),
  fuso: z.string().max(60).default('America/Sao_Paulo'),
});
const servidorSchema = z.object({ nome: z.string().trim().min(2).max(80) });
const usuarioSchema = z.object({
  email: z.email().max(200),
  nome: z.string().trim().min(2).max(120),
  papel: z.enum(['ADMIN_CONDOMINIO', 'SINDICO', 'PORTEIRO', 'MORADOR']),
});

/** Validade do token de instalação de um servidor local. */
const HORAS_DO_TOKEN_DE_INSCRICAO = 24;

/**
 * Painel da plataforma: só SUPERADMIN. Toda ação fica na auditoria, na mesma
 * transação.
 */
@Controller('plataforma')
@PapeisDaPlataforma('SUPERADMIN')
export class PlataformaController {
  constructor(
    private readonly banco: BancoService,
    private readonly hub: SyncHub,
    private readonly retencao: RetencaoService,
  ) {}

  /** Roda a retenção agora (ela também roda sozinha a cada hora). */
  @Post('manutencao/retencao')
  @HttpCode(200)
  aplicarRetencao() {
    return this.retencao.executar();
  }

  @Post('condominios')
  criarCondominio(@Body() corpo: unknown, @UsuarioAtual() u: UsuarioAutenticado, @Req() req: Request) {
    const d = validar(condominioSchema, corpo);
    return this.banco.comPlataforma('criar condomínio', async (tx) => {
      const c = await tx.condominio.create({ data: { nome: d.nome, cnpj: d.cnpj ?? null, fuso: d.fuso } });
      await auditar(tx, { acao: 'CONDOMINIO_CRIADO', condominioId: c.id, autorId: u.id, entidade: 'condominio', entidadeId: c.id, depois: { nome: c.nome }, ip: req.ip ?? null });
      return c;
    });
  }

  @Get('condominios')
  listarCondominios() {
    return this.banco.comPlataforma('listar condomínios no painel da plataforma', (tx) =>
      tx.condominio.findMany({ orderBy: { criadoEm: 'desc' }, select: { id: true, nome: true, situacao: true, criadoEm: true } }),
    );
  }

  /**
   * Cria um usuário com papel no condomínio e devolve UMA vez a senha inicial.
   * (Convite por e-mail entra na Fase 3.)
   */
  @Post('condominios/:id/usuarios')
  async criarUsuario(@Param('id', ParseUUIDPipe) condominioId: string, @Body() corpo: unknown, @UsuarioAtual() u: UsuarioAutenticado, @Req() req: Request) {
    const d = validar(usuarioSchema, corpo);
    const senhaInicial = randomBytes(12).toString('base64url');
    const senhaHash = await hashPassword(senhaInicial);
    return this.banco.comPlataforma('criar usuário de condomínio', async (tx) => {
      await this.exigirCondominio(tx, condominioId);
      const email = d.email.toLowerCase();
      const usuario = await tx.usuario.upsert({ where: { email }, create: { email, nome: d.nome, senhaHash }, update: {} });
      await tx.papelDoUsuario.create({ data: { usuarioId: usuario.id, condominioId, papel: d.papel } });
      await auditar(tx, { acao: 'PAPEL_CONCEDIDO', condominioId, autorId: u.id, entidade: 'usuario', entidadeId: usuario.id, depois: { papel: d.papel }, ip: req.ip ?? null });
      const novo = usuario.senhaHash === senhaHash;
      return { usuarioId: usuario.id, papel: d.papel, ...(novo ? { senhaInicial } : {}) };
    });
  }

  /**
   * Cadastra um servidor local e gera o token de instalação (uso único, 24 h).
   * O token aparece só nesta resposta; no banco fica o hash.
   */
  @Post('condominios/:id/servidores-locais')
  criarServidorLocal(@Param('id', ParseUUIDPipe) condominioId: string, @Body() corpo: unknown, @UsuarioAtual() u: UsuarioAutenticado, @Req() req: Request) {
    const d = validar(servidorSchema, corpo);
    const token = randomBytes(32).toString('base64url');
    const expiraEm = new Date(Date.now() + HORAS_DO_TOKEN_DE_INSCRICAO * 3_600_000);
    return this.banco.comPlataforma('cadastrar servidor local', async (tx) => {
      await this.exigirCondominio(tx, condominioId);
      const s = await tx.servidorLocal.create({ data: { condominioId, nome: d.nome } });
      await tx.tokenDeInscricao.create({
        data: { condominioId, servidorLocalId: s.id, tokenHash: createHash('sha256').update(token).digest('base64url'), expiraEm, criadoPor: u.id },
      });
      await auditar(tx, { acao: 'SERVIDOR_LOCAL_CADASTRADO', condominioId, autorId: u.id, entidade: 'servidor_local', entidadeId: s.id, depois: { nome: d.nome }, ip: req.ip ?? null });
      return {
        servidorLocalId: s.id,
        token,
        expiraEm,
        comando: `npm run inscrever -w @sg/local -- --api <URL_DA_API> --token ${token}`,
      };
    });
  }

  @Get('condominios/:id/servidores-locais')
  listarServidores(@Param('id', ParseUUIDPipe) condominioId: string) {
    return this.banco.comPlataforma('listar servidores locais', (tx) =>
      tx.servidorLocal.findMany({
        where: { condominioId },
        select: { id: true, nome: true, inscritoEm: true, revogadoEm: true, ultimoContatoEm: true, versaoAplicada: true, versaoDoSoftware: true },
      }),
    ).then((lista) => lista.map((s) => ({ ...s, conectado: this.hub.conectado(s.id) })));
  }

  /** Revoga na hora: a conexão aberta cai e a chave deixa de valer. */
  @Post('servidores-locais/:id/revogar')
  @HttpCode(204)
  async revogarServidor(@Param('id', ParseUUIDPipe) id: string, @UsuarioAtual() u: UsuarioAutenticado, @Req() req: Request): Promise<void> {
    await this.banco.comPlataforma('revogar servidor local', async (tx) => {
      const s = await tx.servidorLocal.findUnique({ where: { id } });
      if (s == null) throw new NotFoundException({ codigo: 'NAO_ENCONTRADO', mensagem: 'Servidor local não encontrado.' });
      if (s.revogadoEm != null) return;
      await tx.servidorLocal.update({ where: { id }, data: { revogadoEm: new Date() } });
      await auditar(tx, { acao: 'SERVIDOR_LOCAL_REVOGADO', condominioId: s.condominioId, autorId: u.id, entidade: 'servidor_local', entidadeId: id, ip: req.ip ?? null });
    });
    this.hub.desconectar(id, 'revogado');
  }

  private async exigirCondominio(tx: Tx, id: string): Promise<void> {
    const c = await tx.condominio.findUnique({ where: { id }, select: { situacao: true } });
    if (c == null) throw new NotFoundException({ codigo: 'NAO_ENCONTRADO', mensagem: 'Condomínio não encontrado.' });
  }
}
