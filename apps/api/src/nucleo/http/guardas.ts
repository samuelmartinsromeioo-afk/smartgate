import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Papel } from '@prisma/client';
import type { Request } from 'express';

import { BancoService } from '../banco/banco.service.js';

export interface UsuarioAutenticado {
  readonly id: string;
  readonly sessaoId: string;
  readonly papeis: readonly { readonly papel: Papel; readonly condominioId: string | null }[];
}

type RequisicaoComUsuario = Request & { usuario?: UsuarioAutenticado };

const PUBLICO = 'sg:publico';
const PAPEIS = 'sg:papeis';
const LIMITE = 'sg:limite';

/** Rota sem login. */
export const Publico = () => SetMetadata(PUBLICO, true);
/** Exige um destes papéis da PLATAFORMA (condominioId nulo). */
export const PapeisDaPlataforma = (...p: Papel[]) => SetMetadata(PAPEIS, p);
/** Limite de requisições por IP nesta rota. */
export const Limite = (maximo: number, janelaMs: number) => SetMetadata(LIMITE, { maximo, janelaMs });

export const UsuarioAtual = createParamDecorator((_: unknown, ctx: ExecutionContext): UsuarioAutenticado => {
  const u = ctx.switchToHttp().getRequest<RequisicaoComUsuario>().usuario;
  if (u == null) throw new UnauthorizedException();
  return u;
});

/**
 * Limite simples em memória (uma instância de API no piloto). Com mais de uma
 * instância, trocar por um contador compartilhado.
 */
@Injectable()
export class LimiteGuard implements CanActivate {
  private readonly contagens = new Map<string, { inicio: number; n: number }>();

  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const limite = this.reflector.getAllAndOverride<{ maximo: number; janelaMs: number } | undefined>(LIMITE, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (limite == null) return true;
    const req = ctx.switchToHttp().getRequest<Request>();
    const chave = `${ctx.getClass().name}.${ctx.getHandler().name}:${req.ip ?? '?'}`;
    const agora = Date.now();
    const atual = this.contagens.get(chave);
    if (atual == null || agora - atual.inicio >= limite.janelaMs) {
      this.contagens.set(chave, { inicio: agora, n: 1 });
      if (this.contagens.size > 50_000) this.limpar(agora);
      return true;
    }
    atual.n += 1;
    if (atual.n > limite.maximo) {
      throw new HttpException({ codigo: 'MUITAS_TENTATIVAS', mensagem: 'Muitas tentativas. Aguarde um pouco.' }, HttpStatus.TOO_MANY_REQUESTS);
    }
    return true;
  }

  private limpar(agora: number): void {
    for (const [k, v] of this.contagens) if (agora - v.inicio > 3_600_000) this.contagens.delete(k);
  }
}

/**
 * Exige token de acesso válido E sessão viva no banco: sair, trocar a senha ou
 * revogar a sessão vale na hora, sem esperar o token expirar.
 */
@Injectable()
export class AutenticacaoGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly banco: BancoService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(PUBLICO, [ctx.getHandler(), ctx.getClass()])) return true;
    const req = ctx.switchToHttp().getRequest<RequisicaoComUsuario>();
    const [tipo, token] = (req.headers.authorization ?? '').split(' ');
    if (tipo !== 'Bearer' || !token) throw new UnauthorizedException({ codigo: 'SEM_LOGIN', mensagem: 'Faça login.' });

    let carga: { sub?: unknown; sid?: unknown; typ?: unknown };
    try {
      carga = await this.jwt.verifyAsync(token, { algorithms: ['HS256'] });
    } catch {
      throw new UnauthorizedException({ codigo: 'TOKEN_INVALIDO', mensagem: 'Sessão expirada. Faça login de novo.' });
    }
    if (carga.typ !== 'acesso' || typeof carga.sub !== 'string' || typeof carga.sid !== 'string') {
      throw new UnauthorizedException({ codigo: 'TOKEN_INVALIDO', mensagem: 'Sessão inválida.' });
    }

    const sessao = await this.banco.global.sessao.findUnique({
      where: { id: carga.sid },
      select: { usuarioId: true, revogadaEm: true, expiraEm: true, usuario: { select: { situacao: true } } },
    });
    if (
      sessao == null ||
      sessao.usuarioId !== carga.sub ||
      sessao.revogadaEm != null ||
      sessao.expiraEm <= new Date() ||
      sessao.usuario.situacao !== 'ATIVO'
    ) {
      throw new UnauthorizedException({ codigo: 'SESSAO_ENCERRADA', mensagem: 'Sessão encerrada. Faça login de novo.' });
    }

    const papeis = await this.banco.comPlataforma('carregar papéis do usuário autenticado', (tx) =>
      tx.papelDoUsuario.findMany({ where: { usuarioId: carga.sub as string }, select: { papel: true, condominioId: true } }),
    );
    req.usuario = { id: carga.sub, sessaoId: carga.sid, papeis };

    const exigidos = this.reflector.getAllAndOverride<Papel[] | undefined>(PAPEIS, [ctx.getHandler(), ctx.getClass()]);
    if (exigidos != null && !papeis.some((p) => p.condominioId == null && exigidos.includes(p.papel))) {
      throw new ForbiddenException({ codigo: 'SEM_PERMISSAO', mensagem: 'Você não tem permissão para isso.' });
    }
    return true;
  }
}

/** O usuário tem algum destes papéis NESTE condomínio? (Papéis da plataforma não contam.) */
export function temPapelNoCondominio(u: UsuarioAutenticado, condominioId: string, papeis: readonly Papel[]): boolean {
  return u.papeis.some((p) => p.condominioId === condominioId && papeis.includes(p.papel));
}
