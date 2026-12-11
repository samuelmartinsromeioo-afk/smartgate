import { Body, Controller, Get, HttpCode, Post, Req, Res, UnauthorizedException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';

import { Limite, Publico, UsuarioAtual, type UsuarioAutenticado } from '../../nucleo/http/guardas.js';
import { validar } from '../../nucleo/http/validar.js';
import { AuthService } from './auth.service.js';

const entrarSchema = z.object({ email: z.email().max(200), senha: z.string().min(1).max(1024) });
const desafioSchema = z.object({ desafio: z.string().min(10).max(2000) });
const codigoSchema = desafioSchema.extend({ codigo: z.string().min(6).max(20) });
// A renovação pode vir no corpo (CLI, teste) ou no cookie (navegador).
const renovarSchema = z.object({ renovacao: z.string().min(20).max(200).optional() });

/**
 * Cookie da renovação, para o painel no navegador.
 *
 * Por que cookie e não `localStorage`: um token de 30 dias em
 * `localStorage` é legível por qualquer script que entre na página, e o
 * painel administra o acesso às casas das pessoas. `HttpOnly` tira o token
 * do alcance de script; `SameSite=Lax` impede que outro site o use num POST;
 * e o caminho restrito faz o cookie nem ser enviado no resto da API — ele só
 * existe para renovar.
 *
 * O token de ACESSO continua só na memória do navegador, com 15 minutos de
 * validade. O corpo da resposta continua trazendo os dois, porque o CLI e os
 * testes ponta a ponta usam assim; o painel ignora o da renovação.
 */
const COOKIE_DA_RENOVACAO = 'sg_renovacao';
const DIAS_DO_COOKIE = 30;

function guardarRenovacao(res: Response, renovacao: string): void {
  res.cookie(COOKIE_DA_RENOVACAO, renovacao, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/auth',
    maxAge: DIAS_DO_COOKIE * 24 * 3_600_000,
  });
}

/** Resultado com `etapa: PRONTO` carrega os tokens. */
function guardarSePronto(res: Response, r: { etapa: string; renovacao?: string }): typeof r {
  if (r.etapa === 'PRONTO' && typeof r.renovacao === 'string') guardarRenovacao(res, r.renovacao);
  return r;
}

const contexto = (req: Request) => ({ ip: req.ip ?? null, agente: req.headers['user-agent'] ?? null });

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Publico()
  // Por IP. Cada conta, além disso, bloqueia após 5 erros (AuthService).
  @Limite(20, 60_000)
  @Post('entrar')
  @HttpCode(200)
  async entrar(@Body() corpo: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const d = validar(entrarSchema, corpo);
    return guardarSePronto(res, await this.auth.entrar(d.email, d.senha, contexto(req)));
  }

  @Publico()
  @Limite(10, 60_000)
  @Post('mfa')
  @HttpCode(200)
  async mfa(@Body() corpo: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const d = validar(codigoSchema, corpo);
    return guardarSePronto(res, await this.auth.confirmarMfa(d.desafio, d.codigo, contexto(req)));
  }

  @Publico()
  @Limite(10, 60_000)
  @Post('mfa/configurar')
  @HttpCode(200)
  configurarMfa(@Body() corpo: unknown) {
    return this.auth.iniciarConfiguracaoDeMfa(validar(desafioSchema, corpo).desafio);
  }

  @Publico()
  @Limite(10, 60_000)
  @Post('mfa/ativar')
  @HttpCode(200)
  async ativarMfa(@Body() corpo: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const d = validar(codigoSchema, corpo);
    return guardarSePronto(res, await this.auth.ativarMfa(d.desafio, d.codigo, contexto(req)));
  }

  @Publico()
  @Limite(30, 60_000)
  @Post('renovar')
  @HttpCode(200)
  async renovar(@Body() corpo: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const doCorpo = validar(renovarSchema, corpo).renovacao;
    const doCookie = (req.headers.cookie ?? '')
      .split(';')
      .map((p) => p.trim().split('='))
      .find(([nome]) => nome === COOKIE_DA_RENOVACAO)?.[1];
    const renovacao = doCorpo ?? (doCookie != null ? decodeURIComponent(doCookie) : undefined);
    if (renovacao == null) {
      throw new UnauthorizedException({ codigo: 'SEM_RENOVACAO', mensagem: 'Entre de novo.' });
    }
    // A renovação gira a cada uso (o serviço detecta reuso de token roubado),
    // então o cookie precisa ser trocado junto.
    return guardarSePronto(res, await this.auth.renovar(renovacao, contexto(req)));
  }

  @Post('sair')
  @HttpCode(204)
  async sair(@UsuarioAtual() u: UsuarioAutenticado, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.sair(u.sessaoId);
    res.clearCookie(COOKIE_DA_RENOVACAO, { path: '/auth' });
  }

  @Get('eu')
  eu(@UsuarioAtual() u: UsuarioAutenticado) {
    return this.auth.eu(u.id);
  }
}
