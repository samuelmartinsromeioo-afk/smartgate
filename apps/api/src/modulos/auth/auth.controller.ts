import { Body, Controller, Get, HttpCode, Post, Req, Res, UnauthorizedException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';

import { Limite, Publico, UsuarioAtual, type UsuarioAutenticado } from '../../nucleo/http/guardas.js';
import { validar } from '../../nucleo/http/validar.js';
import { AuthService } from './auth.service.js';
import { ContaService, VERSAO_DOS_TERMOS } from './conta.service.js';
import { RecuperacaoService } from './recuperacao.service.js';

const entrarSchema = z.object({ email: z.email().max(200), senha: z.string().min(1).max(1024) });
const desafioSchema = z.object({ desafio: z.string().min(10).max(2000) });
const codigoSchema = desafioSchema.extend({ codigo: z.string().min(6).max(20) });
// A renovação pode vir no corpo (CLI, teste) ou no cookie (navegador).
const renovarSchema = z.object({ renovacao: z.string().min(20).max(200).optional() });
const recuperarSchema = z.object({ email: z.email().max(200) });
const redefinirSchema = z.object({
  token: z.string().min(20).max(200),
  senha: z.string().min(1).max(1024),
  /** Só para quem tem MFA: código do autenticador ou de recuperação. */
  codigo: z.string().min(6).max(20).optional(),
});
const trocarSenhaSchema = z.object({ senhaAtual: z.string().min(1).max(1024), senhaNova: z.string().min(1).max(1024) });
const criarContaSchema = z.object({
  nome: z.string().trim().min(3).max(120),
  email: z.email().max(200),
  senha: z.string().min(1).max(1024),
  /**
   * O aceite dos termos é OBRIGATÓRIO e literal: `true`. Não há caixa
   * pré-marcada e não há "aceite implícito ao continuar" — o que a pessoa
   * aceitou e quando fica registrado na conta dela (docs/22).
   */
  aceitouOsTermos: z.literal(true),
});
const confirmarEmailSchema = z.object({ email: z.email().max(200), codigo: z.string().trim().length(6) });

/**
 * Endereço do painel, para montar o link do e-mail de recuperação.
 *
 * Vem do ambiente e nunca do cabeçalho `Host` do pedido: confiar no Host
 * deixaria qualquer um mandar um e-mail de recuperação de verdade, com token
 * de verdade, apontando para o site dele.
 */
const enderecoDoPainel = () => process.env.ENDERECO_DO_PAINEL ?? 'http://localhost:4000';

/**
 * Cookie da renovação, para o painel no navegador.
 *
 * Por que cookie e não `localStorage`: um token de 30 dias em
 * `localStorage` é legível por qualquer script que entre na página, e o
 * painel administra o acesso às casas das pessoas. `HttpOnly` tira o token
 * do alcance de script; `SameSite=Strict` impede que outro site o use num POST;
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
    // Strict, não lax: a única rota que aceita este cookie é POST /auth/renovar,
    // e ela é sempre chamada pela própria tela, por fetch de mesma origem. Com
    // lax, um site de terceiro ainda conseguiria fazer o navegador girar a
    // sessão de quem estivesse logado; com strict, nem isso.
    sameSite: 'strict',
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
  constructor(
    private readonly auth: AuthService,
    private readonly recuperacao: RecuperacaoService,
    private readonly conta: ContaService,
  ) {}

  /**
   * Cria conta. **Sempre 204**, com ou sem conta no endereço — ver
   * `ContaService.criar`. A conta nasce sem papel nenhum: virar morador exige
   * pedido aprovado pelo síndico.
   */
  @Publico()
  @Limite(5, 60_000)
  @Post('criar-conta')
  @HttpCode(204)
  async criarConta(@Body() corpo: unknown, @Req() req: Request): Promise<void> {
    const d = validar(criarContaSchema, corpo);
    await this.conta.criar({ nome: d.nome, email: d.email, senha: d.senha }, req.ip ?? null);
  }

  @Publico()
  @Limite(10, 60_000)
  @Post('confirmar-email')
  @HttpCode(204)
  async confirmarEmail(@Body() corpo: unknown): Promise<void> {
    const d = validar(confirmarEmailSchema, corpo);
    await this.conta.confirmarEmail(d.email, d.codigo);
  }

  /** Reenvia o código. Sempre 204, pelo mesmo motivo de `criar-conta`. */
  @Publico()
  @Limite(3, 60_000)
  @Post('reenviar-codigo')
  @HttpCode(204)
  async reenviarCodigo(@Body() corpo: unknown): Promise<void> {
    const d = validar(recuperarSchema, corpo);
    await this.conta.reenviarCodigo(d.email);
  }

  /** Qual versão dos termos o aplicativo deve mostrar. */
  @Publico()
  @Get('termos')
  termos() {
    return { versao: VERSAO_DOS_TERMOS };
  }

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

  /**
   * Começa a recuperação de senha. Responde 204 SEMPRE — inclusive para
   * endereço sem conta —, senão a rota viraria um verificador de quem mora no
   * condomínio.
   */
  @Publico()
  @Limite(5, 60_000)
  @Post('recuperar')
  @HttpCode(204)
  async recuperar(@Body() corpo: unknown, @Req() req: Request): Promise<void> {
    const d = validar(recuperarSchema, corpo);
    await this.recuperacao.pedir(d.email, req.ip ?? null, enderecoDoPainel());
  }

  /**
   * Conclui a recuperação com o token do e-mail. Quem tem MFA precisa também
   * do código do autenticador: tomar a caixa de e-mail não pode valer por
   * segundo fator.
   */
  @Publico()
  @Limite(10, 60_000)
  @Post('redefinir')
  @HttpCode(200)
  async redefinir(@Body() corpo: unknown, @Req() req: Request) {
    const d = validar(redefinirSchema, corpo);
    return this.recuperacao.redefinir(d.token, d.senha, d.codigo, req.ip ?? null);
  }

  /** Troca de senha por quem já está logado; exige a senha atual. */
  @Limite(10, 60_000)
  @Post('senha')
  @HttpCode(200)
  async trocarSenha(@Body() corpo: unknown, @UsuarioAtual() u: UsuarioAutenticado, @Req() req: Request) {
    const d = validar(trocarSenhaSchema, corpo);
    return this.recuperacao.trocar(u.id, d.senhaAtual, d.senhaNova, u.sessaoId, req.ip ?? null);
  }

  @Get('eu')
  eu(@UsuarioAtual() u: UsuarioAutenticado) {
    return this.auth.eu(u.id);
  }
}
