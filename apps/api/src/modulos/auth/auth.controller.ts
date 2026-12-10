import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';

import { Limite, Publico, UsuarioAtual, type UsuarioAutenticado } from '../../nucleo/http/guardas.js';
import { validar } from '../../nucleo/http/validar.js';
import { AuthService } from './auth.service.js';

const entrarSchema = z.object({ email: z.email().max(200), senha: z.string().min(1).max(1024) });
const desafioSchema = z.object({ desafio: z.string().min(10).max(2000) });
const codigoSchema = desafioSchema.extend({ codigo: z.string().min(6).max(20) });
const renovarSchema = z.object({ renovacao: z.string().min(20).max(200) });

const contexto = (req: Request) => ({ ip: req.ip ?? null, agente: req.headers['user-agent'] ?? null });

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Publico()
  // Por IP. Cada conta, além disso, bloqueia após 5 erros (AuthService).
  @Limite(20, 60_000)
  @Post('entrar')
  @HttpCode(200)
  entrar(@Body() corpo: unknown, @Req() req: Request) {
    const d = validar(entrarSchema, corpo);
    return this.auth.entrar(d.email, d.senha, contexto(req));
  }

  @Publico()
  @Limite(10, 60_000)
  @Post('mfa')
  @HttpCode(200)
  mfa(@Body() corpo: unknown, @Req() req: Request) {
    const d = validar(codigoSchema, corpo);
    return this.auth.confirmarMfa(d.desafio, d.codigo, contexto(req));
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
  ativarMfa(@Body() corpo: unknown, @Req() req: Request) {
    const d = validar(codigoSchema, corpo);
    return this.auth.ativarMfa(d.desafio, d.codigo, contexto(req));
  }

  @Publico()
  @Limite(30, 60_000)
  @Post('renovar')
  @HttpCode(200)
  renovar(@Body() corpo: unknown, @Req() req: Request) {
    return this.auth.renovar(validar(renovarSchema, corpo).renovacao, contexto(req));
  }

  @Post('sair')
  @HttpCode(204)
  async sair(@UsuarioAtual() u: UsuarioAutenticado): Promise<void> {
    await this.auth.sair(u.sessaoId);
  }

  @Get('eu')
  eu(@UsuarioAtual() u: UsuarioAutenticado) {
    return this.auth.eu(u.id);
  }
}
