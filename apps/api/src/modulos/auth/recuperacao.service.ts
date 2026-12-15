import { createHash, randomBytes } from 'node:crypto';

import { BadRequestException, Inject, Injectable, Logger } from '@nestjs/common';

import { auditar } from '../../nucleo/banco/auditoria.js';
import { BancoService } from '../../nucleo/banco/banco.service.js';
import { CONFIG, type Config } from '../../nucleo/config.js';
import { Cifra } from '../../nucleo/seguranca/cifra.js';
import { EmailService } from '../email/email.service.js';
import { checkPasswordPolicy, hashPassword, verifyPassword } from './password.js';
import { ehCodigoDeRecuperacao, hashDoCodigoDeRecuperacao } from './codigos-de-recuperacao.js';
import { totpSecretIsValid, verifyTotp } from './totp.js';

/**
 * Recuperação de conta (§14: "recuperação de conta segura").
 *
 * Quatro decisões que definem o desenho:
 *
 * 1. **A resposta é sempre a mesma.** Pedir recuperação para um endereço que
 *    não tem conta responde igual a pedir para um que tem. Caso contrário a
 *    rota viraria um verificador de e-mails: alguém descobriria quem mora no
 *    condomínio só perguntando.
 *
 * 2. **O token só existe no e-mail.** No banco fica o SHA-256 dele. Cópia do
 *    banco não redefine a senha de ninguém.
 *
 * 3. **Quem tem MFA continua precisando do segundo fator.** Sem isso, tomar a
 *    caixa de e-mail da síndica bastaria para entrar, e o MFA obrigatório do
 *    §14 seria enfeite. Código do autenticador ou código de recuperação.
 *
 * 4. **Redefinir derruba todas as sessões.** Se a senha foi trocada porque
 *    alguém entrou na conta, deixar a sessão desse alguém viva anula a troca.
 */

const MINUTOS_DE_VALIDADE = 30;
/** Quantos pedidos a mesma conta pode gerar por hora, para o e-mail não virar arma. */
const PEDIDOS_POR_HORA = 5;

const sha256 = (t: string) => createHash('sha256').update(t).digest('base64url');

export interface ResultadoDaRedefinicao {
  readonly ok: true;
}

@Injectable()
export class RecuperacaoService {
  private readonly log = new Logger('Recuperacao');
  private readonly cifra: Cifra;

  constructor(
    private readonly banco: BancoService,
    private readonly email: EmailService,
    @Inject(CONFIG) config: Config,
  ) {
    this.cifra = Cifra.daChave(config.CHAVE_DE_CIFRA);
  }

  /**
   * Começa a recuperação. NUNCA diz se a conta existe nem se o e-mail saiu:
   * quem chamou recebe sempre o mesmo 204.
   */
  async pedir(emailInformado: string, ip: string | null, enderecoDoPainel: string): Promise<void> {
    const endereco = emailInformado.trim().toLowerCase();
    const usuario = await this.banco.global.usuario.findUnique({
      where: { email: endereco },
      select: { id: true, nome: true, situacao: true, mfaAtivadoEm: true },
    });

    // Conta inexistente ou desativada: sai calado. O tempo de resposta não
    // denuncia a diferença porque o caro aqui é o e-mail, que é assíncrono.
    if (usuario == null || usuario.situacao !== 'ATIVO') {
      this.log.log('pedido de recuperação para endereço sem conta ativa (ignorado em silêncio)');
      return;
    }

    const recentes = await this.banco.global.pedidoDeRecuperacao.count({
      where: { usuarioId: usuario.id, criadoEm: { gte: new Date(Date.now() - 3_600_000) } },
    });
    if (recentes >= PEDIDOS_POR_HORA) {
      this.log.warn(`conta ${usuario.id} pediu recuperação ${recentes} vezes na última hora: pedido ignorado`);
      await this.banco.comPlataforma('auditar abuso de recuperação', (tx) =>
        auditar(tx, { acao: 'RECUPERACAO_ABUSO_DE_PEDIDOS', autorId: usuario.id, entidade: 'usuario', entidadeId: usuario.id, ip }),
      );
      return;
    }

    const token = randomBytes(32).toString('base64url');
    const expiraEm = new Date(Date.now() + MINUTOS_DE_VALIDADE * 60_000);

    await this.banco.comPlataforma('registrar pedido de recuperação', async (tx) => {
      // Um pedido por vez: o anterior deixa de valer assim que outro é feito,
      // para um e-mail antigo numa caixa esquecida não servir mais.
      await tx.pedidoDeRecuperacao.updateMany({
        where: { usuarioId: usuario.id, usadoEm: null },
        data: { usadoEm: new Date() },
      });
      await tx.pedidoDeRecuperacao.create({ data: { usuarioId: usuario.id, tokenHash: sha256(token), expiraEm, ip } });
      await auditar(tx, { acao: 'RECUPERACAO_PEDIDA', autorId: usuario.id, entidade: 'usuario', entidadeId: usuario.id, ip });
    });

    const link = `${enderecoDoPainel.replace(/\/$/, '')}/redefinir?token=${encodeURIComponent(token)}`;
    const precisaDeMfa = usuario.mfaAtivadoEm != null;
    await this.email.enviar({
      para: endereco,
      assunto: 'SmartGate — redefinir a sua senha',
      texto: [
        `Olá, ${usuario.nome}.`,
        '',
        'Alguém pediu para redefinir a senha desta conta do SmartGate.',
        'Se foi você, abra o endereço abaixo nos próximos 30 minutos:',
        '',
        link,
        '',
        precisaDeMfa
          ? 'Você também vai precisar do código do seu aplicativo autenticador, ou de um dos seus códigos de recuperação.'
          : 'O link só pode ser usado uma vez.',
        '',
        'Se não foi você, não precisa fazer nada: a sua senha continua a mesma.',
        'Mas, se isso se repetir, avise a administração do condomínio.',
        '',
        'Esta mensagem é automática; ninguém lê as respostas a ela.',
      ].join('\n'),
    });
  }

  /**
   * Conclui a recuperação. Exige o token do e-mail, a senha nova dentro da
   * política e — para quem tem MFA — o segundo fator.
   */
  async redefinir(token: string, senhaNova: string, codigo: string | undefined, ip: string | null): Promise<ResultadoDaRedefinicao> {
    const pedido = await this.banco.global.pedidoDeRecuperacao.findUnique({
      where: { tokenHash: sha256(token) },
      select: {
        id: true,
        usadoEm: true,
        expiraEm: true,
        usuario: {
          select: { id: true, email: true, nome: true, situacao: true, mfaSegredo: true, mfaAtivadoEm: true, mfaUltimoContador: true, codigosDeRecuperacao: true },
        },
      },
    });

    const invalido = () =>
      new BadRequestException({ codigo: 'LINK_INVALIDO', mensagem: 'Este link não vale mais. Peça a redefinição de novo.' });

    if (pedido == null || pedido.usadoEm != null || pedido.expiraEm <= new Date()) throw invalido();
    const u = pedido.usuario;
    if (u.situacao !== 'ATIVO') throw invalido();

    // O segundo fator é conferido ANTES da política de senha, de propósito:
    // quem tem só o link do e-mail não deve nem chegar a descobrir qual senha
    // o sistema aceitaria. Errou o código, a resposta acaba aí.
    let contadorUsado: number | null = null;
    let codigoDeRecuperacaoUsado: string | null = null;
    if (u.mfaAtivadoEm != null) {
      if (codigo == null || codigo.trim().length === 0) {
        throw new BadRequestException({
          codigo: 'MFA_OBRIGATORIO',
          mensagem: 'Esta conta usa verificação em duas etapas. Informe o código do aplicativo autenticador.',
        });
      }
      const recusado = () => new BadRequestException({ codigo: 'CODIGO_INVALIDO', mensagem: 'Código incorreto.' });
      if (ehCodigoDeRecuperacao(codigo)) {
        const hash = hashDoCodigoDeRecuperacao(this.cifra, codigo);
        if (!u.codigosDeRecuperacao.includes(hash)) throw recusado();
        codigoDeRecuperacaoUsado = hash;
      } else {
        const segredo = u.mfaSegredo == null ? null : this.cifra.decifrar(u.mfaSegredo);
        if (!totpSecretIsValid(segredo)) throw recusado();
        const v = verifyTotp(segredo, codigo, { lastUsedCounter: u.mfaUltimoContador });
        if (!v.valid || v.counter == null) throw recusado();
        contadorUsado = v.counter;
      }
    }

    const politica = checkPasswordPolicy(senhaNova, { email: u.email, fullName: u.nome });
    if (!politica.valid) {
      throw new BadRequestException({ codigo: 'SENHA_FRACA', mensagem: politica.problems.join(' ') });
    }

    const senhaHash = await hashPassword(senhaNova);

    await this.banco.comPlataforma('redefinir senha pela recuperação', async (tx) => {
      // Condicional: dois usos simultâneos do mesmo link não passam ambos.
      const consumido = await tx.pedidoDeRecuperacao.updateMany({
        where: { id: pedido.id, usadoEm: null },
        data: { usadoEm: new Date() },
      });
      if (consumido.count !== 1) throw invalido();

      await tx.usuario.update({
        where: { id: u.id },
        data: {
          senhaHash,
          falhasDeLogin: 0,
          bloqueadoAte: null,
          ...(contadorUsado != null ? { mfaUltimoContador: contadorUsado } : {}),
          ...(codigoDeRecuperacaoUsado != null
            ? { codigosDeRecuperacao: u.codigosDeRecuperacao.filter((c) => c !== codigoDeRecuperacaoUsado) }
            : {}),
        },
      });

      // Todas as sessões caem: se a senha foi trocada porque alguém entrou na
      // conta, deixar a sessão dele viva anularia a troca.
      await tx.sessao.updateMany({
        where: { usuarioId: u.id, revogadaEm: null },
        data: { revogadaEm: new Date(), motivoRevogacao: 'SENHA_REDEFINIDA' },
      });

      await auditar(tx, { acao: 'SENHA_REDEFINIDA', autorId: u.id, entidade: 'usuario', entidadeId: u.id, ip });
    });

    // Aviso de que a senha mudou: se não foi a pessoa, é assim que ela
    // descobre. Falha de envio não desfaz a troca.
    await this.email.enviar({
      para: u.email,
      assunto: 'SmartGate — a sua senha foi alterada',
      texto: [
        `Olá, ${u.nome}.`,
        '',
        'A senha da sua conta do SmartGate acabou de ser alterada, e todas as',
        'sessões abertas foram encerradas.',
        '',
        'Se foi você, não precisa fazer nada.',
        'Se NÃO foi você, fale com a administração do condomínio agora: alguém',
        'com acesso ao seu e-mail pode ter entrado na sua conta.',
      ].join('\n'),
    });

    return { ok: true };
  }

  /**
   * Troca de senha por quem já está logado. Exige a senha atual: um token de
   * acesso roubado não deve bastar para tomar a conta de vez.
   */
  async trocar(usuarioId: string, senhaAtual: string, senhaNova: string, sessaoId: string, ip: string | null): Promise<ResultadoDaRedefinicao> {
    const u = await this.banco.global.usuario.findUniqueOrThrow({
      where: { id: usuarioId },
      select: { id: true, email: true, nome: true, senhaHash: true },
    });
    if (!(await verifyPassword(u.senhaHash, senhaAtual))) {
      throw new BadRequestException({ codigo: 'SENHA_ATUAL_INCORRETA', mensagem: 'A senha atual está incorreta.' });
    }
    const politica = checkPasswordPolicy(senhaNova, { email: u.email, fullName: u.nome });
    if (!politica.valid) throw new BadRequestException({ codigo: 'SENHA_FRACA', mensagem: politica.problems.join(' ') });
    if (await verifyPassword(u.senhaHash, senhaNova)) {
      throw new BadRequestException({ codigo: 'SENHA_REPETIDA', mensagem: 'A senha nova precisa ser diferente da atual.' });
    }

    const senhaHash = await hashPassword(senhaNova);
    await this.banco.comPlataforma('trocar a própria senha', async (tx) => {
      await tx.usuario.update({ where: { id: u.id }, data: { senhaHash } });
      // As OUTRAS sessões caem; a de agora continua, senão a pessoa seria
      // deslogada no meio da própria troca de senha.
      await tx.sessao.updateMany({
        where: { usuarioId: u.id, revogadaEm: null, id: { not: sessaoId } },
        data: { revogadaEm: new Date(), motivoRevogacao: 'SENHA_TROCADA' },
      });
      await auditar(tx, { acao: 'SENHA_TROCADA', autorId: u.id, entidade: 'usuario', entidadeId: u.id, ip });
    });

    await this.email.enviar({
      para: u.email,
      assunto: 'SmartGate — a sua senha foi alterada',
      texto: [
        `Olá, ${u.nome}.`,
        '',
        'A senha da sua conta do SmartGate foi alterada por você, dentro do',
        'sistema. As outras sessões abertas foram encerradas.',
        '',
        'Se NÃO foi você, fale com a administração do condomínio agora.',
      ].join('\n'),
    });

    return { ok: true };
  }
}
