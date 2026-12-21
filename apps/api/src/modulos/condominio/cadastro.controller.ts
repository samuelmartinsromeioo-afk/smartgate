/**
 * Pedidos de cadastro: as rotas dos dois lados.
 *
 * As de quem pede ficam fora de `/condominios/:id` sempre que a pessoa ainda
 * não tem papel lá — porque as rotas daquele prefixo exigem papel no
 * condomínio, e é assim que tem de continuar.
 */
import { Body, Controller, Get, Header, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';

import { Limite, UsuarioAtual, type UsuarioAutenticado } from '../../nucleo/http/guardas.js';
import { validar } from '../../nucleo/http/validar.js';
import { qrSvg } from '../../nucleo/http/qr.js';
import { CadastroService } from './cadastro.service.js';

const porCodigoSchema = z.object({ codigo: z.string().trim().min(4).max(20) });
const pedirSchema = z.object({
  unidadeId: z.uuid(),
  tipo: z.enum(['TITULAR', 'DEPENDENTE']),
});
const aprovarSchema = z.object({
  /** O síndico pode corrigir o apartamento antes de aprovar. */
  unidadeId: z.uuid().optional(),
});
const recusarSchema = z.object({
  /**
   * O morador LÊ este texto no aplicativo. Mínimo de 3 letras para não virar
   * "x", máximo de 300 para caber na tela sem rolar.
   */
  motivo: z.string().trim().min(3).max(300),
});
const situacaoSchema = z.object({
  situacao: z.enum(['PENDENTE', 'APROVADO', 'RECUSADO', 'TODOS']).default('PENDENTE'),
});
const abrirSchema = z.object({ pedidosAbertos: z.boolean() });
const girarSchema = z.object({
  /**
   * Por quantos dias o link vale. `null` = sem prazo.
   *
   * Tem padrão de 30 dias, e não "sem prazo", de propósito: o caminho fácil tem
   * de ser o seguro. Quem quiser link eterno escolhe isso explicitamente.
   */
  diasDeValidade: z.number().int().min(1).max(365).nullable().default(30),
  /** Quantas pessoas podem entrar por ele. `null` = sem teto. */
  usos: z.number().int().min(1).max(500).nullable().default(null),
});

const Id = new ParseUUIDPipe();

/** Lado de quem pede: a pessoa ainda não tem papel em condomínio nenhum. */
@Controller()
export class CadastroController {
  constructor(private readonly cadastro: CadastroService) {}

  /**
   * Troca o código do condomínio pelo nome e pela lista de unidades.
   *
   * É POST, e não GET, de propósito: o código é um segredo de acesso, e em GET
   * ele iria na URL — ou seja, para o log do servidor, o histórico do navegador
   * e o cabeçalho `referer`.
   *
   * Exige estar autenticado: sem isso a rota seria um verificador público de
   * quais condomínios existem.
   */
  @Limite(10, 60_000)
  @Post('condominios/por-codigo')
  porCodigo(@Body() corpo: unknown, @UsuarioAtual() u: UsuarioAutenticado, @Req() req: Request) {
    const d = validar(porCodigoSchema, corpo);
    return this.cadastro.porCodigo(d.codigo, u.id, req.ip ?? null);
  }

  @Limite(10, 60_000)
  @Post('condominios/:condominioId/pedidos')
  pedir(
    @Param('condominioId', Id) cid: string,
    @Body() corpo: unknown,
    @UsuarioAtual() u: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    const d = validar(pedirSchema, corpo);
    return this.cadastro.pedir(cid, u.id, d, req.ip ?? null);
  }

  /** O que a própria pessoa vê enquanto espera, e o motivo se foi recusada. */
  @Get('eu/pedidos')
  meusPedidos(@UsuarioAtual() u: UsuarioAutenticado) {
    return this.cadastro.meusPedidos(u.id);
  }
}

/** Lado do síndico: tudo aqui exige papel de gestão naquele condomínio. */
@Controller('condominios/:condominioId')
export class PedidosDaGestaoController {
  constructor(private readonly cadastro: CadastroService) {}

  @Get('pedidos')
  listar(@Param('condominioId', Id) cid: string, @Query() q: unknown, @UsuarioAtual() u: UsuarioAutenticado) {
    const f = validar(situacaoSchema, q);
    return this.cadastro.listar(cid, u, f.situacao);
  }

  @Post('pedidos/:id/aprovar')
  aprovar(
    @Param('condominioId', Id) cid: string,
    @Param('id', Id) id: string,
    @Body() corpo: unknown,
    @UsuarioAtual() u: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    const d = validar(aprovarSchema, corpo ?? {});
    return this.cadastro.aprovar(cid, id, u, d.unidadeId ?? null, req.ip ?? null);
  }

  @Post('pedidos/:id/recusar')
  recusar(
    @Param('condominioId', Id) cid: string,
    @Param('id', Id) id: string,
    @Body() corpo: unknown,
    @UsuarioAtual() u: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    const d = validar(recusarSchema, corpo);
    return this.cadastro.recusar(cid, id, u, d.motivo, req.ip ?? null);
  }

  // --- o código do condomínio -------------------------------------------------

  @Get('codigo-de-entrada')
  verCodigo(@Param('condominioId', Id) cid: string, @UsuarioAtual() u: UsuarioAutenticado) {
    return this.cadastro.verCodigo(cid, u);
  }

  /** Gera um link novo. O anterior deixa de valer na hora. */
  @Post('codigo-de-entrada')
  girarCodigo(
    @Param('condominioId', Id) cid: string,
    @Body() corpo: unknown,
    @UsuarioAtual() u: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    const d = validar(girarSchema, corpo ?? {});
    return this.cadastro.girarCodigo(cid, u, req.ip ?? null, { diasDeValidade: d.diasDeValidade, usos: d.usos });
  }

  /**
   * O QR do convite, para imprimir e pôr no mural.
   *
   * Gerado aqui, e não por serviço de fora: o código é segredo de acesso e não
   * tem por que passar pela internet para virar desenho (ver `nucleo/http/qr.ts`).
   *
   * Exige gestão, como o resto deste controlador — quem pode ver o código pode
   * ver o QR, e mais ninguém.
   */
  @Get('codigo-de-entrada/qr.svg')
  @Header('content-type', 'image/svg+xml; charset=utf-8')
  @Header('cache-control', 'no-store')
  async qr(@Param('condominioId', Id) cid: string, @UsuarioAtual() u: UsuarioAutenticado): Promise<string> {
    const { link } = await this.cadastro.verCodigo(cid, u);
    if (link == null) {
      throw new NotFoundException({ codigo: 'SEM_CODIGO', mensagem: 'Este condomínio ainda não tem um convite.' });
    }
    // O QR leva o LINK inteiro, não só o código: quem aponta a câmera cai na
    // página do convite, em vez de ter de descobrir o que fazer com 8 letras.
    return qrSvg(link);
  }

  @Post('codigo-de-entrada/abertura')
  @HttpCode(200)
  abrirOuFechar(
    @Param('condominioId', Id) cid: string,
    @Body() corpo: unknown,
    @UsuarioAtual() u: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    const d = validar(abrirSchema, corpo);
    return this.cadastro.abrirOuFechar(cid, u, d.pedidosAbertos, req.ip ?? null);
  }
}
