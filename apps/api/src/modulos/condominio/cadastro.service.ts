/**
 * Pedidos de cadastro: a pessoa pede para entrar, o síndico decide.
 *
 * O desenho que importa aqui é o do §1 do pedido: **não existe lista nem busca
 * pública de condomínios.** Quem quer entrar precisa ter recebido o código — do
 * mural, do grupo, do próprio síndico. Uma rota que listasse condomínios
 * entregaria quem são os clientes do produto, e a vigilância já trata
 * "enumeração de condomínio" como ataque (§14).
 *
 * Por isso trocar código por nome:
 *   - exige estar autenticado e com e-mail confirmado;
 *   - tem limite de tentativas;
 *   - responde o MESMO 404 para código inexistente, condomínio desativado e
 *     pedidos fechados. Distinguir esses casos seria um oráculo: daria para
 *     varrer o espaço de códigos e descobrir quais existem.
 */
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';

import { auditar } from '../../nucleo/banco/auditoria.js';
import { BancoService, type Tx } from '../../nucleo/banco/banco.service.js';
import type { UsuarioAutenticado } from '../../nucleo/http/guardas.js';
import { VigilanciaService } from '../vigilancia/vigilancia.service.js';
import { CondominioService } from './condominio.service.js';
import { notificar } from './notificacoes.js';
import { exigirGestao } from './perfil.js';

/**
 * O alfabeto do código do condomínio.
 *
 * Sem `0`, `O`, `1`, `I` e `L`: o código é ditado por telefone e copiado do
 * mural à mão, e confundir zero com ó é o erro mais comum de quem digita. São
 * 28 símbolos em 8 posições — espaço grande demais para varrer, ainda mais com
 * limite de tentativas por minuto.
 */
const ALFABETO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const TAMANHO_DO_CODIGO = 8;

export interface DadosDoPedido {
  readonly unidadeId: string;
  readonly tipo: 'TITULAR' | 'DEPENDENTE';
}

/** Gera no formato `ABCD-2345`: o hífen é só para ler, e é tirado na comparação. */
export function gerarCodigo(sortear: (n: number) => number = (n) => Math.floor(Math.random() * n)): string {
  let bruto = '';
  for (let i = 0; i < TAMANHO_DO_CODIGO; i += 1) bruto += ALFABETO[sortear(ALFABETO.length)];
  return `${bruto.slice(0, 4)}-${bruto.slice(4)}`;
}

/** Tira hífen, espaço e caixa: quem digita "abcd 2345" quis dizer "ABCD-2345". */
export function normalizarCodigo(texto: string): string {
  return texto.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

@Injectable()
export class CadastroService {
  constructor(
    private readonly banco: BancoService,
    private readonly cond: CondominioService,
    private readonly vigilancia: VigilanciaService,
  ) {}

  // --- lado de quem pede ------------------------------------------------------

  /**
   * Troca o código pelo nome do condomínio e pela lista de unidades, para a
   * pessoa confirmar que é o prédio dela e escolher o apartamento.
   *
   * Devolve só nome e unidades. Nada de endereço, CNPJ, quantidade de moradores
   * ou qualquer coisa que sirva para mapear o condomínio de fora.
   */
  async porCodigo(codigo: string, usuarioId: string, ip: string | null) {
    const limpo = normalizarCodigo(codigo);
    const naoEncontrado = () =>
      new NotFoundException({
        codigo: 'CONDOMINIO_NAO_ENCONTRADO',
        mensagem: 'Código não encontrado. Confira com o síndico se está certo e se ainda vale.',
      });

    if (limpo.length !== TAMANHO_DO_CODIGO) throw naoEncontrado();

    // `comPlataforma`, e não `cond.ler`: quem está pedindo AINDA NÃO TEM PAPEL
    // neste condomínio, então carregar o perfil dele levantaria 403 — que é
    // exatamente o comportamento certo para todas as outras rotas, e errado só
    // para esta. A consulta abaixo lê nome e unidades, nada mais.
    const achado = await this.banco.comPlataforma('procurar condomínio pelo código', (tx) =>
      tx.condominio.findFirst({
        where: { codigoDeEntrada: limpo },
        select: { id: true, nome: true, situacao: true, pedidosAbertos: true },
      }),
    );

    if (achado == null || achado.situacao !== 'ATIVO' || !achado.pedidosAbertos) {
      // MESMA resposta nos três casos, de propósito: ver o comentário do topo.
      await this.vigilancia.registrarCodigoErrado(usuarioId, ip);
      throw naoEncontrado();
    }

    const unidades = await this.banco.comCondominio(achado.id, (tx) =>
      tx.unidade.findMany({
        where: { condominioId: achado.id, situacao: 'ATIVA' },
        orderBy: [{ bloco: 'asc' }, { numero: 'asc' }],
        select: { id: true, bloco: true, numero: true },
      }),
    );

    return { condominioId: achado.id, nome: achado.nome, unidades };
  }

  /** Cria o pedido. Um pendente por pessoa em cada condomínio (índice no banco). */
  async pedir(condominioId: string, usuarioId: string, d: DadosDoPedido, ip: string | null) {
    const quem = await this.banco.global.usuario.findUniqueOrThrow({
      where: { id: usuarioId },
      select: { emailConfirmadoEm: true, situacao: true },
    });
    if (quem.situacao !== 'ATIVO' || quem.emailConfirmadoEm == null) {
      throw new ForbiddenException({
        codigo: 'EMAIL_NAO_CONFIRMADO',
        mensagem: 'Confirme o seu e-mail antes de pedir para entrar no condomínio.',
      });
    }

    // Idem: sem papel ainda, então é `comCondominio` direto.
    return this.banco.comCondominio(condominioId, async (tx) => {
      const cond = await tx.condominio.findUnique({
        where: { id: condominioId },
        select: { situacao: true, pedidosAbertos: true },
      });
      if (cond == null || cond.situacao !== 'ATIVO' || !cond.pedidosAbertos) {
        throw new NotFoundException({ codigo: 'CONDOMINIO_NAO_ENCONTRADO', mensagem: 'Este condomínio não está aceitando pedidos.' });
      }

      const unidade = await tx.unidade.findFirst({
        where: { id: d.unidadeId, condominioId, situacao: 'ATIVA' },
        select: { id: true, bloco: true, numero: true },
      });
      if (unidade == null) {
        throw new BadRequestException({ codigo: 'UNIDADE_INVALIDA', mensagem: 'Escolha um apartamento da lista.' });
      }

      // Já é morador daqui: pedir de novo não faz sentido e confundiria o síndico.
      const jaMora = await tx.morador.findFirst({
        where: { usuarioId, condominioId, situacao: 'ATIVO' },
        select: { id: true },
      });
      if (jaMora != null) {
        throw new ConflictException({ codigo: 'JA_E_MORADOR', mensagem: 'Você já é morador deste condomínio.' });
      }

      const pendente = await tx.pedidoDeCadastro.findFirst({
        where: { usuarioId, condominioId, situacao: 'PENDENTE' },
        select: { id: true, criadoEm: true },
      });
      if (pendente != null) {
        throw new ConflictException({
          codigo: 'PEDIDO_JA_EXISTE',
          mensagem: 'Você já tem um pedido esperando a resposta do síndico deste condomínio.',
        });
      }

      const pedido = await tx.pedidoDeCadastro.create({
        data: { condominioId, usuarioId, unidadeId: unidade.id, tipo: d.tipo, ip },
        select: { id: true, criadoEm: true, situacao: true },
      });

      await auditar(tx, {
        acao: 'PEDIDO_DE_CADASTRO_CRIADO',
        condominioId,
        autorId: usuarioId,
        entidade: 'pedido_de_cadastro',
        entidadeId: pedido.id,
        depois: { unidadeId: unidade.id, tipo: d.tipo },
        ip,
      });

      await notificar(tx, {
        condominioId,
        papeis: ['SINDICO', 'ADMIN_CONDOMINIO'],
        tipo: 'PEDIDO_DE_CADASTRO',
        titulo: 'Novo pedido de cadastro',
        corpo: `Alguém pediu para entrar na unidade ${rotulo(unidade)}. Abra "Moradores" para aprovar ou recusar.`,
        dados: { pedidoId: pedido.id },
      });

      return pedido;
    });
  }

  /** O que a própria pessoa vê: o estado dos pedidos dela. */
  async meusPedidos(usuarioId: string) {
    const pedidos = await this.banco.comPlataforma('listar os próprios pedidos', (tx) =>
      tx.pedidoDeCadastro.findMany({
        where: { usuarioId },
        orderBy: { criadoEm: 'desc' },
        take: 20,
        select: {
          id: true,
          situacao: true,
          motivo: true,
          criadoEm: true,
          decididoEm: true,
          tipo: true,
          condominio: { select: { id: true, nome: true } },
          unidade: { select: { bloco: true, numero: true } },
        },
      }),
    );
    return pedidos;
  }

  // --- lado do síndico --------------------------------------------------------

  async listar(condominioId: string, usuario: UsuarioAutenticado, situacao: 'PENDENTE' | 'APROVADO' | 'RECUSADO' | 'TODOS') {
    return this.cond.ler(condominioId, usuario, async (tx, perfil) => {
      exigirGestao(perfil);
      const pedidos = await tx.pedidoDeCadastro.findMany({
        where: { condominioId, ...(situacao === 'TODOS' ? {} : { situacao }) },
        orderBy: { criadoEm: 'asc' },
        take: 300,
        select: {
          id: true,
          situacao: true,
          tipo: true,
          motivo: true,
          criadoEm: true,
          decididoEm: true,
          unidadeId: true,
          unidade: { select: { id: true, bloco: true, numero: true } },
          usuario: { select: { id: true, nome: true, email: true } },
        },
      });
      return pedidos;
    });
  }

  /**
   * Aprova: cria o morador na unidade e dá o papel MORADOR **na mesma
   * transação** do pedido. Se qualquer passo falhar, nada acontece — não existe
   * estado intermediário em que a pessoa tem papel mas não é moradora, ou o
   * contrário.
   *
   * `unidadeId` permite ao síndico corrigir o apartamento antes de aprovar, que
   * é o caso comum: a pessoa erra o bloco.
   */
  async aprovar(
    condominioId: string,
    pedidoId: string,
    quem: UsuarioAutenticado,
    unidadeCorrigida: string | null,
    ip: string | null,
  ) {
    // `alterarCadastros`: morador novo entra no pacote que vai para o servidor
    // local, então a versão sobe e a guarita recebe. Sem isso o morador existiria
    // na nuvem e não no portão.
    return this.cond.alterarCadastros(condominioId, quem, async (tx, perfil, versaoNova) => {
      exigirGestao(perfil);

      const pedido = await tx.pedidoDeCadastro.findFirst({
        where: { id: pedidoId, condominioId },
        select: { id: true, usuarioId: true, unidadeId: true, tipo: true, situacao: true },
      });
      if (pedido == null) throw new NotFoundException({ codigo: 'NAO_ENCONTRADO', mensagem: 'Pedido não encontrado.' });
      if (pedido.situacao !== 'PENDENTE') {
        throw new ConflictException({ codigo: 'JA_DECIDIDO', mensagem: 'Este pedido já foi decidido.' });
      }

      const unidadeId = unidadeCorrigida ?? pedido.unidadeId;
      const unidade = await tx.unidade.findFirst({
        where: { id: unidadeId, condominioId, situacao: 'ATIVA' },
        select: { id: true, bloco: true, numero: true },
      });
      if (unidade == null) {
        throw new BadRequestException({ codigo: 'UNIDADE_INVALIDA', mensagem: 'Escolha um apartamento ativo.' });
      }

      const morador = await tx.morador.upsert({
        where: { usuarioId_unidadeId: { usuarioId: pedido.usuarioId, unidadeId } },
        create: { condominioId, usuarioId: pedido.usuarioId, unidadeId, tipo: pedido.tipo, situacao: 'ATIVO' },
        update: { situacao: 'ATIVO', tipo: pedido.tipo },
        select: { id: true },
      });

      // `createMany` com skipDuplicates: a pessoa pode já ter o papel por outra
      // unidade do mesmo condomínio, e repetir não é erro.
      await tx.papelDoUsuario.createMany({
        data: [{ usuarioId: pedido.usuarioId, condominioId, papel: 'MORADOR' }],
        skipDuplicates: true,
      });

      await tx.pedidoDeCadastro.update({
        where: { id: pedidoId },
        data: { situacao: 'APROVADO', decididoPor: quem.id, decididoEm: new Date(), unidadeAprovadaId: unidadeId },
      });

      await auditar(tx, {
        acao: 'PEDIDO_DE_CADASTRO_APROVADO',
        condominioId,
        autorId: quem.id,
        entidade: 'pedido_de_cadastro',
        entidadeId: pedidoId,
        antes: { unidadeId: pedido.unidadeId },
        depois: { unidadeId, moradorId: morador.id, tipo: pedido.tipo },
        ip,
      });

      await versaoNova();

      await notificar(tx, {
        condominioId,
        usuarios: [pedido.usuarioId],
        tipo: 'PEDIDO_DE_CADASTRO_APROVADO',
        titulo: 'Seu cadastro foi aprovado',
        corpo: `Você já faz parte da unidade ${rotulo(unidade)}. Agora pode cadastrar os seus carros no aplicativo.`,
        dados: { pedidoId },
      });

      return { id: pedidoId, situacao: 'APROVADO' as const, moradorId: morador.id, unidadeId };
    });
  }

  /** Recusa, com um motivo curto que o morador LÊ no aplicativo. */
  async recusar(condominioId: string, pedidoId: string, quem: UsuarioAutenticado, motivo: string, ip: string | null) {
    return this.cond.ler(condominioId, quem, async (tx, perfil) => {
      exigirGestao(perfil);

      const pedido = await tx.pedidoDeCadastro.findFirst({
        where: { id: pedidoId, condominioId },
        select: { id: true, usuarioId: true, situacao: true },
      });
      if (pedido == null) throw new NotFoundException({ codigo: 'NAO_ENCONTRADO', mensagem: 'Pedido não encontrado.' });
      if (pedido.situacao !== 'PENDENTE') {
        throw new ConflictException({ codigo: 'JA_DECIDIDO', mensagem: 'Este pedido já foi decidido.' });
      }

      await tx.pedidoDeCadastro.update({
        where: { id: pedidoId },
        data: { situacao: 'RECUSADO', motivo: motivo.trim(), decididoPor: quem.id, decididoEm: new Date() },
      });

      await auditar(tx, {
        acao: 'PEDIDO_DE_CADASTRO_RECUSADO',
        condominioId,
        autorId: quem.id,
        entidade: 'pedido_de_cadastro',
        entidadeId: pedidoId,
        depois: { motivo: motivo.trim() },
        ip,
      });

      await notificar(tx, {
        condominioId,
        usuarios: [pedido.usuarioId],
        tipo: 'PEDIDO_DE_CADASTRO_RECUSADO',
        titulo: 'Seu pedido de cadastro não foi aceito',
        corpo: motivo.trim(),
        dados: { pedidoId },
      });

      return { id: pedidoId, situacao: 'RECUSADO' as const };
    });
  }

  // --- o código do condomínio -------------------------------------------------

  async verCodigo(condominioId: string, quem: UsuarioAutenticado) {
    return this.cond.ler(condominioId, quem, async (tx, perfil) => {
      exigirGestao(perfil);
      const c = await tx.condominio.findUniqueOrThrow({
        where: { id: condominioId },
        select: { codigoDeEntrada: true, codigoGeradoEm: true, pedidosAbertos: true },
      });
      return {
        codigo: formatar(c.codigoDeEntrada),
        geradoEm: c.codigoGeradoEm,
        pedidosAbertos: c.pedidosAbertos,
        pendentes: await tx.pedidoDeCadastro.count({ where: { condominioId, situacao: 'PENDENTE' } }),
      };
    });
  }

  /** Gera um código novo. O anterior **deixa de valer na hora**. */
  async girarCodigo(condominioId: string, quem: UsuarioAutenticado, ip: string | null) {
    return this.cond.ler(condominioId, quem, async (tx, perfil) => {
      exigirGestao(perfil);
      const antes = await tx.condominio.findUniqueOrThrow({
        where: { id: condominioId },
        select: { codigoDeEntrada: true },
      });

      // O código é único no banco inteiro; colisão é improvável mas possível, e
      // tentar de novo é mais barato que explicar um erro de unicidade.
      let codigo = '';
      for (let tentativa = 0; tentativa < 8; tentativa += 1) {
        const candidato = normalizarCodigo(gerarCodigo());
        const jaExiste = await tx.condominio.findFirst({ where: { codigoDeEntrada: candidato }, select: { id: true } });
        if (jaExiste == null) {
          codigo = candidato;
          break;
        }
      }
      if (codigo === '') {
        throw new ConflictException({ codigo: 'CODIGO_NAO_GERADO', mensagem: 'Não foi possível gerar um código agora. Tente de novo.' });
      }

      await tx.condominio.update({
        where: { id: condominioId },
        data: { codigoDeEntrada: codigo, codigoGeradoEm: new Date() },
      });
      await auditar(tx, {
        acao: 'CODIGO_DE_ENTRADA_GERADO',
        condominioId,
        autorId: quem.id,
        entidade: 'condominio',
        entidadeId: condominioId,
        // O código ANTIGO não vai para a auditoria: ele é um segredo de acesso,
        // e a auditoria é lida por mais gente do que quem pode usá-lo.
        depois: { tinhaCodigoAntes: antes.codigoDeEntrada != null },
        ip,
      });
      return { codigo: formatar(codigo) };
    });
  }

  /** Liga e desliga os pedidos sem trocar o código. */
  async abrirOuFechar(condominioId: string, quem: UsuarioAutenticado, abertos: boolean, ip: string | null) {
    return this.cond.ler(condominioId, quem, async (tx, perfil) => {
      exigirGestao(perfil);
      await tx.condominio.update({ where: { id: condominioId }, data: { pedidosAbertos: abertos } });
      await auditar(tx, {
        acao: abertos ? 'PEDIDOS_DE_CADASTRO_ABERTOS' : 'PEDIDOS_DE_CADASTRO_FECHADOS',
        condominioId,
        autorId: quem.id,
        entidade: 'condominio',
        entidadeId: condominioId,
        ip,
      });
      return { pedidosAbertos: abertos };
    });
  }
}

function rotulo(u: { bloco: string; numero: string }): string {
  return u.bloco !== '' ? `${u.bloco}-${u.numero}` : u.numero;
}

/** Volta o hífen para a pessoa ler: `ABCD2345` vira `ABCD-2345`. */
function formatar(codigo: string | null): string | null {
  if (codigo == null) return null;
  return `${codigo.slice(0, 4)}-${codigo.slice(4)}`;
}

export type { Tx };
