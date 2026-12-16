/**
 * Criar conta por conta própria, e confirmar o endereço de e-mail.
 *
 * Isto é a porta da frente do sistema: é a única rota em que qualquer pessoa da
 * internet cria alguma coisa no banco. Por isso duas regras mandam aqui:
 *
 *   1. **A resposta é sempre igual.** Criar conta com endereço que já tem conta
 *      responde exatamente como criar com endereço novo — mesmo status, mesmo
 *      corpo, sem diferença de tempo perceptível. Responder diferente
 *      transformaria a rota num verificador de quem tem conta no SmartGate, que
 *      é o mesmo problema que o `/auth/recuperar` já resolve assim. Quem já tem
 *      conta recebe um e-mail dizendo para entrar com ela.
 *   2. **Conta criada aqui não é morador de nada.** Ela nasce sem papel nenhum.
 *      Virar morador exige pedido aprovado pelo síndico (ver
 *      `cadastro.service.ts`).
 */
import { createHash, randomInt } from 'node:crypto';

import { BadRequestException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';

import { auditar } from '../../nucleo/banco/auditoria.js';
import { BancoService } from '../../nucleo/banco/banco.service.js';
import { EmailService } from '../email/email.service.js';
import { checkPasswordPolicy, hashPassword } from './password.js';

/** Versão dos termos aceitos; sobe quando docs/22 mudar de conteúdo. */
export const VERSAO_DOS_TERMOS = '2026-12';

const MINUTOS_DO_CODIGO = 30;

const sha256 = (t: string) => createHash('sha256').update(t).digest('base64url');

/** Seis números, sorteados com gerador criptográfico — não com Math.random. */
function sortearCodigo(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

@Injectable()
export class ContaService {
  private readonly log = new Logger(ContaService.name);

  constructor(
    private readonly banco: BancoService,
    private readonly email: EmailService,
  ) {}

  /**
   * Cria a conta e manda o código por e-mail. **Nunca** conta se o endereço já
   * existia: quem chamou recebe sempre o mesmo 204.
   */
  async criar(dados: { nome: string; email: string; senha: string }, ip: string | null): Promise<void> {
    const endereco = dados.email.trim().toLowerCase();

    // A política de senha vale aqui também, e é conferida ANTES de olhar o
    // banco: senha fraca é erro de quem está pedindo, e dizer isso não revela
    // nada sobre quem tem conta.
    const politica = checkPasswordPolicy(dados.senha, { email: endereco, fullName: dados.nome });
    if (!politica.valid) {
      throw new BadRequestException({ codigo: 'SENHA_FRACA', mensagem: politica.problems.join(' ') });
    }

    const existente = await this.banco.global.usuario.findUnique({
      where: { email: endereco },
      select: { id: true, nome: true, situacao: true },
    });

    if (existente != null) {
      // Endereço já tem conta: nada é criado, e o AVISO VAI PARA O DONO DO
      // ENDEREÇO, não para quem pediu. Assim a pessoa certa fica sabendo que
      // alguém tentou, e quem tentou não descobre nada.
      this.log.log('criação de conta para endereço que já tem conta (nada criado)');
      if (existente.situacao === 'ATIVO') {
        await this.email.enviar({
          para: endereco,
          assunto: 'SmartGate — você já tem uma conta',
          texto: [
            `Olá, ${existente.nome}.`,
            '',
            'Alguém tentou criar uma conta no SmartGate com este endereço de e-mail,',
            'e você já tem uma.',
            '',
            'Se foi você: abra o aplicativo e entre com a sua senha. Se tiver esquecido,',
            'use "Esqueci minha senha".',
            '',
            'Se não foi você, pode ignorar esta mensagem: nada mudou na sua conta.',
          ].join('\n'),
        });
      }
      return;
    }

    const codigo = sortearCodigo();
    const agora = new Date();
    const usuario = await this.banco.comPlataforma('criar conta', async (tx) => {
      const u = await tx.usuario.create({
        data: {
          email: endereco,
          nome: dados.nome.trim(),
          senhaHash: await hashPassword(dados.senha),
          codigoDeEmailHash: sha256(codigo),
          codigoDeEmailExpiraEm: new Date(agora.getTime() + MINUTOS_DO_CODIGO * 60_000),
          termosAceitosEm: agora,
          termosAceitosVersao: VERSAO_DOS_TERMOS,
        },
        select: { id: true, nome: true },
      });
      await auditar(tx, {
        acao: 'CONTA_CRIADA_PELA_PESSOA',
        autorId: u.id,
        entidade: 'usuario',
        entidadeId: u.id,
        depois: { termosAceitosVersao: VERSAO_DOS_TERMOS },
        ip,
      });
      return u;
    });

    await this.email.enviar({
      para: endereco,
      assunto: `SmartGate — seu código é ${codigo}`,
      texto: [
        `Olá, ${usuario.nome}.`,
        '',
        'Para confirmar o seu e-mail no SmartGate, digite este código no aplicativo:',
        '',
        `    ${codigo}`,
        '',
        `O código vale por ${MINUTOS_DO_CODIGO} minutos.`,
        '',
        'Se não foi você que criou esta conta, pode ignorar esta mensagem.',
      ].join('\n'),
    });
  }

  /**
   * Confirma o endereço. Pede e-mail e código juntos: sem o e-mail, a rota
   * aceitaria um código de seis números de qualquer pessoa — um milhão de
   * tentativas contra a base inteira, em vez de contra uma conta.
   */
  async confirmarEmail(emailInformado: string, codigo: string): Promise<void> {
    const endereco = emailInformado.trim().toLowerCase();
    const u = await this.banco.global.usuario.findUnique({
      where: { email: endereco },
      select: { id: true, codigoDeEmailHash: true, codigoDeEmailExpiraEm: true, emailConfirmadoEm: true, situacao: true },
    });

    const recusar = () =>
      new UnauthorizedException({ codigo: 'CODIGO_INVALIDO', mensagem: 'Código errado ou vencido. Peça um novo código.' });

    if (u == null || u.situacao !== 'ATIVO') throw recusar();
    if (u.emailConfirmadoEm != null) return; // já confirmado: repetir não é erro
    if (u.codigoDeEmailHash == null || u.codigoDeEmailExpiraEm == null) throw recusar();
    if (u.codigoDeEmailExpiraEm < new Date()) throw recusar();
    if (u.codigoDeEmailHash !== sha256(codigo.trim())) throw recusar();

    await this.banco.comPlataforma('confirmar e-mail', async (tx) => {
      await tx.usuario.update({
        where: { id: u.id },
        // O código é apagado no mesmo movimento: ele serviu uma vez.
        data: { emailConfirmadoEm: new Date(), codigoDeEmailHash: null, codigoDeEmailExpiraEm: null },
      });
      await auditar(tx, { acao: 'EMAIL_CONFIRMADO', autorId: u.id, entidade: 'usuario', entidadeId: u.id });
    });
  }

  /** Reenvia o código, se a conta existir e ainda não estiver confirmada. Sempre 204. */
  async reenviarCodigo(emailInformado: string): Promise<void> {
    const endereco = emailInformado.trim().toLowerCase();
    const u = await this.banco.global.usuario.findUnique({
      where: { email: endereco },
      select: { id: true, nome: true, emailConfirmadoEm: true, situacao: true },
    });
    if (u == null || u.situacao !== 'ATIVO' || u.emailConfirmadoEm != null) {
      this.log.log('reenvio de código para endereço sem conta pendente (ignorado em silêncio)');
      return;
    }

    const codigo = sortearCodigo();
    await this.banco.global.usuario.update({
      where: { id: u.id },
      data: {
        codigoDeEmailHash: sha256(codigo),
        codigoDeEmailExpiraEm: new Date(Date.now() + MINUTOS_DO_CODIGO * 60_000),
      },
    });
    await this.email.enviar({
      para: endereco,
      assunto: `SmartGate — seu código é ${codigo}`,
      texto: [`Olá, ${u.nome}.`, '', 'O seu novo código é:', '', `    ${codigo}`, '', `Ele vale por ${MINUTOS_DO_CODIGO} minutos.`].join('\n'),
    });
  }
}
