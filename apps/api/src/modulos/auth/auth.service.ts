import { createHash, randomBytes, randomUUID } from 'node:crypto';

import { ForbiddenException, Inject, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Papel } from '@prisma/client';

import { auditar } from '../../nucleo/banco/auditoria.js';
import { BancoService } from '../../nucleo/banco/banco.service.js';
import { CONFIG, type Config } from '../../nucleo/config.js';
import { Cifra } from '../../nucleo/seguranca/cifra.js';
import { ehCodigoDeRecuperacao, gerarCodigosDeRecuperacao, hashDoCodigoDeRecuperacao } from './codigos-de-recuperacao.js';
import { hashPassword, verifyPassword } from './password.js';
import { buildOtpAuthUrl, generateTotpSecret, totpSecretIsValid, verifyTotp } from './totp.js';

/** Papéis que NÃO podem entrar sem MFA (decisão aprovada na Fase 1). */
export const PAPEIS_COM_MFA_OBRIGATORIO: readonly Papel[] = ['SUPERADMIN', 'SUPORTE', 'ADMIN_CONDOMINIO', 'SINDICO'];

export const TENTATIVAS_ANTES_DO_BLOQUEIO = 5;
export const MINUTOS_DE_BLOQUEIO = 15;
const VALIDADE_DO_ACESSO = '15m';
const VALIDADE_DO_DESAFIO = '5m';
const DIAS_DA_SESSAO = 30;

export interface Tokens {
  readonly etapa: 'PRONTO';
  readonly acesso: string;
  readonly renovacao: string;
}
export type ResultadoDoLogin = Tokens | { readonly etapa: 'MFA' | 'CONFIGURAR_MFA'; readonly desafio: string };

interface Contexto {
  readonly ip: string | null;
  readonly agente: string | null;
}

const negado = () => new UnauthorizedException({ codigo: 'CREDENCIAIS_INVALIDAS', mensagem: 'E-mail ou senha incorretos.' });
const sha256 = (t: string) => createHash('sha256').update(t).digest('base64url');

@Injectable()
export class AuthService {
  private readonly cifra: Cifra;
  /** Hash de uma senha que ninguém tem: iguala o tempo de resposta de e-mail inexistente. */
  private hashFalso: Promise<string> | null = null;
  private readonly ambiente: Config['NODE_ENV'];
  /** E-mails dispensados do segundo fator (só fora de produção). Ver `MFA_DISPENSADO_PARA`. */
  private readonly dispensadosDeMfa: readonly string[];

  constructor(
    private readonly banco: BancoService,
    private readonly jwt: JwtService,
    @Inject(CONFIG) config: Config,
  ) {
    this.cifra = Cifra.daChave(config.CHAVE_DE_CIFRA);
    this.ambiente = config.NODE_ENV;
    this.dispensadosDeMfa = config.MFA_DISPENSADO_PARA;
    if (this.dispensadosDeMfa.length > 0) {
      new Logger(AuthService.name).warn(
        `MFA_DISPENSADO_PARA está preenchido: ${this.dispensadosDeMfa.join(', ')} entram SEM o segundo fator. ` +
          'Só vale fora de produção — a API se recusa a subir assim com NODE_ENV=production.',
      );
    }
  }

  async entrar(email: string, senha: string, ctx: Contexto): Promise<ResultadoDoLogin> {
    const usuario = await this.banco.global.usuario.findUnique({ where: { email: email.trim().toLowerCase() } });
    if (usuario == null) {
      this.hashFalso ??= hashPassword(randomBytes(16).toString('hex'));
      await verifyPassword(await this.hashFalso, senha);
      throw negado();
    }
    this.exigirDesbloqueado(usuario.bloqueadoAte);
    if (!(await verifyPassword(usuario.senhaHash, senha))) {
      await this.registrarFalha(usuario.id, ctx, 'LOGIN_SENHA_INCORRETA');
      throw negado();
    }
    if (usuario.situacao !== 'ATIVO') throw negado();

    // Conta dispensada do segundo fator (demonstração/desenvolvimento): entra
    // direto, com ou sem MFA configurado, e DEIXA RASTRO na auditoria. Em
    // produção a lista é sempre vazia — a configuração não deixa subir de outro
    // jeito —, mas a checagem do ambiente fica aqui também, de propósito.
    if (this.dispensaDeMfa(usuario.email)) {
      await this.zerarFalhas(usuario.id);
      await this.banco.comPlataforma('auditar entrada com segundo fator dispensado', (tx) =>
        auditar(tx, { acao: 'LOGIN_SEM_SEGUNDO_FATOR_DISPENSADO', autorId: usuario.id, ip: ctx.ip }),
      );
      return this.abrirSessao(usuario.id, ctx);
    }

    if (usuario.mfaAtivadoEm != null) return { etapa: 'MFA', desafio: await this.desafio(usuario.id, 'mfa') };
    if (await this.exigeMfa(usuario.id)) return { etapa: 'CONFIGURAR_MFA', desafio: await this.desafio(usuario.id, 'configurar-mfa') };

    await this.zerarFalhas(usuario.id);
    return this.abrirSessao(usuario.id, ctx);
  }

  /** Segundo passo: código do aplicativo autenticador ou código de recuperação. */
  async confirmarMfa(desafio: string, codigo: string, ctx: Contexto): Promise<Tokens> {
    const usuarioId = await this.lerDesafio(desafio, 'mfa');
    const u = await this.banco.global.usuario.findUniqueOrThrow({ where: { id: usuarioId } });
    this.exigirDesbloqueado(u.bloqueadoAte);
    if (u.situacao !== 'ATIVO' || u.mfaSegredo == null) throw negado();

    if (ehCodigoDeRecuperacao(codigo)) {
      const hash = hashDoCodigoDeRecuperacao(this.cifra, codigo);
      if (!u.codigosDeRecuperacao.includes(hash)) return this.falhaDeMfa(u.id, ctx);
      // Condicional: dois usos simultâneos do mesmo código não passam ambos.
      const r = await this.banco.global.usuario.updateMany({
        where: { id: u.id, codigosDeRecuperacao: { has: hash } },
        data: { codigosDeRecuperacao: u.codigosDeRecuperacao.filter((c) => c !== hash) },
      });
      if (r.count !== 1) return this.falhaDeMfa(u.id, ctx);
      await this.banco.comPlataforma('auditar uso de código de recuperação', (tx) =>
        auditar(tx, { acao: 'MFA_CODIGO_DE_RECUPERACAO_USADO', autorId: u.id, ip: ctx.ip }),
      );
    } else {
      const segredo = this.cifra.decifrar(u.mfaSegredo);
      const v = verifyTotp(segredo, codigo, { lastUsedCounter: u.mfaUltimoContador });
      if (!v.valid || v.counter == null) return this.falhaDeMfa(u.id, ctx);
      const r = await this.banco.global.usuario.updateMany({
        where: { id: u.id, OR: [{ mfaUltimoContador: null }, { mfaUltimoContador: { lt: v.counter } }] },
        data: { mfaUltimoContador: v.counter },
      });
      if (r.count !== 1) return this.falhaDeMfa(u.id, ctx);
    }
    await this.zerarFalhas(u.id);
    return this.abrirSessao(u.id, ctx);
  }

  /** Gera um segredo novo (pendente até ser confirmado com um código). */
  async iniciarConfiguracaoDeMfa(desafio: string): Promise<{ segredo: string; url: string }> {
    const usuarioId = await this.lerDesafio(desafio, 'configurar-mfa');
    const segredo = generateTotpSecret();
    const u = await this.banco.global.usuario.update({
      where: { id: usuarioId },
      data: { mfaSegredoPendente: this.cifra.cifrar(segredo) },
      select: { email: true },
    });
    return { segredo, url: buildOtpAuthUrl({ secretBase32: segredo, accountName: u.email, issuer: 'SmartGate' }) };
  }

  async ativarMfa(desafio: string, codigo: string, ctx: Contexto): Promise<Tokens & { codigosDeRecuperacao: string[] }> {
    const usuarioId = await this.lerDesafio(desafio, 'configurar-mfa');
    const u = await this.banco.global.usuario.findUniqueOrThrow({ where: { id: usuarioId } });
    this.exigirDesbloqueado(u.bloqueadoAte);
    if (u.mfaAtivadoEm != null || u.mfaSegredoPendente == null) throw negado();
    const segredo = this.cifra.decifrar(u.mfaSegredoPendente);
    if (!totpSecretIsValid(segredo)) throw negado();
    const v = verifyTotp(segredo, codigo);
    if (!v.valid || v.counter == null) return this.falhaDeMfa(u.id, ctx);

    const codigos = gerarCodigosDeRecuperacao();
    await this.banco.global.usuario.update({
      where: { id: u.id },
      data: {
        mfaSegredo: u.mfaSegredoPendente,
        mfaSegredoPendente: null,
        mfaAtivadoEm: new Date(),
        mfaUltimoContador: v.counter,
        codigosDeRecuperacao: codigos.map((c) => hashDoCodigoDeRecuperacao(this.cifra, c)),
        falhasDeLogin: 0,
      },
    });
    await this.banco.comPlataforma('auditar ativação de MFA', (tx) => auditar(tx, { acao: 'MFA_ATIVADO', autorId: u.id, ip: ctx.ip }));
    return { ...(await this.abrirSessao(u.id, ctx)), codigosDeRecuperacao: codigos };
  }

  /**
   * Troca o token de renovação por um novo. Se um token JÁ TROCADO aparecer de
   * novo, alguém o copiou: a família inteira de sessões é revogada.
   */
  async renovar(renovacao: string, ctx: Contexto): Promise<Tokens> {
    const sessao = await this.banco.global.sessao.findUnique({ where: { tokenHash: sha256(renovacao) } });
    if (sessao == null) throw new UnauthorizedException({ codigo: 'SESSAO_ENCERRADA', mensagem: 'Faça login de novo.' });

    if (sessao.substituidaEm != null) {
      await this.banco.global.sessao.updateMany({
        where: { familia: sessao.familia, revogadaEm: null },
        data: { revogadaEm: new Date(), motivoRevogacao: 'REUSO_DE_TOKEN' },
      });
      await this.banco.comPlataforma('auditar reuso de token', (tx) =>
        auditar(tx, { acao: 'SESSAO_REUSO_DE_TOKEN', autorId: sessao.usuarioId, entidade: 'sessao', entidadeId: sessao.familia, ip: ctx.ip }),
      );
      throw new UnauthorizedException({ codigo: 'SESSAO_ENCERRADA', mensagem: 'Por segurança, faça login de novo.' });
    }
    if (sessao.revogadaEm != null || sessao.expiraEm <= new Date()) {
      throw new UnauthorizedException({ codigo: 'SESSAO_ENCERRADA', mensagem: 'Faça login de novo.' });
    }
    const usuario = await this.banco.global.usuario.findUnique({ where: { id: sessao.usuarioId }, select: { situacao: true } });
    if (usuario?.situacao !== 'ATIVO') throw new UnauthorizedException({ codigo: 'SESSAO_ENCERRADA', mensagem: 'Faça login de novo.' });

    // Condicional: duas renovações simultâneas com o mesmo token — só uma vence.
    const r = await this.banco.global.sessao.updateMany({
      where: { id: sessao.id, substituidaEm: null, revogadaEm: null },
      data: { substituidaEm: new Date(), revogadaEm: new Date(), motivoRevogacao: 'RENOVADA' },
    });
    if (r.count !== 1) throw new UnauthorizedException({ codigo: 'SESSAO_ENCERRADA', mensagem: 'Faça login de novo.' });
    return this.abrirSessao(sessao.usuarioId, ctx, sessao.familia);
  }

  async sair(sessaoId: string): Promise<void> {
    await this.banco.global.sessao.updateMany({
      where: { id: sessaoId, revogadaEm: null },
      data: { revogadaEm: new Date(), motivoRevogacao: 'SAIU' },
    });
  }

  async eu(usuarioId: string) {
    const u = await this.banco.global.usuario.findUniqueOrThrow({
      where: { id: usuarioId },
      select: { id: true, email: true, nome: true, mfaAtivadoEm: true },
    });
    const papeis = await this.banco.comPlataforma('listar papéis do próprio usuário', (tx) =>
      tx.papelDoUsuario.findMany({ where: { usuarioId }, select: { papel: true, condominioId: true } }),
    );
    return { ...u, mfaAtivo: u.mfaAtivadoEm != null, papeis };
  }

  // --- internos ---------------------------------------------------------------

  /** Nunca verdadeiro em produção, por mais que o ambiente diga o contrário. */
  private dispensaDeMfa(email: string): boolean {
    if (this.ambiente === 'production') return false;
    return this.dispensadosDeMfa.includes(email.trim().toLowerCase());
  }

  private async exigeMfa(usuarioId: string): Promise<boolean> {
    const n = await this.banco.comPlataforma('verificar exigência de MFA', (tx) =>
      tx.papelDoUsuario.count({ where: { usuarioId, papel: { in: [...PAPEIS_COM_MFA_OBRIGATORIO] } } }),
    );
    return n > 0;
  }

  private exigirDesbloqueado(bloqueadoAte: Date | null): void {
    if (bloqueadoAte != null && bloqueadoAte > new Date()) {
      throw new ForbiddenException({
        codigo: 'CONTA_BLOQUEADA_TEMPORARIAMENTE',
        mensagem: `Muitas tentativas erradas. Tente de novo em até ${MINUTOS_DE_BLOQUEIO} minutos.`,
      });
    }
  }

  private async registrarFalha(usuarioId: string, ctx: Contexto, acao: string): Promise<void> {
    const u = await this.banco.global.usuario.update({
      where: { id: usuarioId },
      data: { falhasDeLogin: { increment: 1 } },
      select: { falhasDeLogin: true },
    });
    const bloquear = u.falhasDeLogin >= TENTATIVAS_ANTES_DO_BLOQUEIO;
    if (bloquear) {
      await this.banco.global.usuario.update({
        where: { id: usuarioId },
        data: { falhasDeLogin: 0, bloqueadoAte: new Date(Date.now() + MINUTOS_DE_BLOQUEIO * 60_000) },
      });
    }
    await this.banco.comPlataforma('auditar falha de login', (tx) =>
      auditar(tx, { acao: bloquear ? 'LOGIN_BLOQUEADO' : acao, autorId: usuarioId, ip: ctx.ip }),
    );
  }

  private async falhaDeMfa(usuarioId: string, ctx: Contexto): Promise<never> {
    await this.registrarFalha(usuarioId, ctx, 'LOGIN_MFA_INCORRETO');
    throw new UnauthorizedException({ codigo: 'CODIGO_INVALIDO', mensagem: 'Código incorreto.' });
  }

  private async zerarFalhas(usuarioId: string): Promise<void> {
    await this.banco.global.usuario.update({ where: { id: usuarioId }, data: { falhasDeLogin: 0, bloqueadoAte: null } });
  }

  private desafio(usuarioId: string, typ: 'mfa' | 'configurar-mfa'): Promise<string> {
    return this.jwt.signAsync({ sub: usuarioId, typ }, { expiresIn: VALIDADE_DO_DESAFIO });
  }

  private async lerDesafio(desafio: string, typ: 'mfa' | 'configurar-mfa'): Promise<string> {
    try {
      const c = await this.jwt.verifyAsync<{ sub?: unknown; typ?: unknown }>(desafio, { algorithms: ['HS256'] });
      if (c.typ === typ && typeof c.sub === 'string') return c.sub;
    } catch {
      // cai no erro abaixo
    }
    throw new UnauthorizedException({ codigo: 'DESAFIO_INVALIDO', mensagem: 'O tempo para confirmar acabou. Entre de novo.' });
  }

  private async abrirSessao(usuarioId: string, ctx: Contexto, familia: string = randomUUID()): Promise<Tokens> {
    const renovacao = randomBytes(32).toString('base64url');
    const sessao = await this.banco.global.sessao.create({
      data: {
        usuarioId,
        familia,
        tokenHash: sha256(renovacao),
        expiraEm: new Date(Date.now() + DIAS_DA_SESSAO * 86_400_000),
        ip: ctx.ip,
        agente: ctx.agente?.slice(0, 300) ?? null,
      },
    });
    const acesso = await this.jwt.signAsync({ sub: usuarioId, sid: sessao.id, typ: 'acesso' }, { expiresIn: VALIDADE_DO_ACESSO });
    return { etapa: 'PRONTO', acesso, renovacao };
  }
}
