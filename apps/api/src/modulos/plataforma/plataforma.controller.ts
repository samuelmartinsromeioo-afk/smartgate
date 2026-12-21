import { createHash, randomBytes } from 'node:crypto';

import { Body, ConflictException, Controller, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';

import { auditar } from '../../nucleo/banco/auditoria.js';
import { BancoService, type Tx } from '../../nucleo/banco/banco.service.js';
import { PapeisDaPlataforma, UsuarioAtual, type UsuarioAutenticado } from '../../nucleo/http/guardas.js';
import { validar } from '../../nucleo/http/validar.js';
import { hashPassword } from '../auth/password.js';
import { PushService } from '../avisos/push.service.js';
import { VigilanciaService } from '../vigilancia/vigilancia.service.js';
import { AvisosService } from '../condominio/avisos.service.js';
import { RetencaoService } from '../condominio/retencao.service.js';
import { SyncHub } from '../sync/sync.hub.js';
import { configuracaoDoCondominioSchema, lerConfiguracao } from '../condominio/configuracao.js';
import { notificar } from '../condominio/notificacoes.js';

const condominioSchema = z.object({
  nome: z.string().trim().min(2).max(120),
  cnpj: z.string().regex(/^\d{14}$/).optional(),
  fuso: z.string().max(60).default('America/Sao_Paulo'),
});
const servidorSchema = z.object({ nome: z.string().trim().min(2).max(80) });
const portaoSchema = z.object({
  nome: z.string().trim().min(2).max(60),
  sentido: z.enum(['ENTRADA', 'SAIDA']),
  /**
   * A central abre sozinha pelo laço (saída livre). Nestes portões o software
   * NÃO comanda: ele só registra a passagem (Fase 5).
   */
  abrePeloLaco: z.boolean().default(false),
});
const configuracaoSchema = z.object({
  /** O que muda, parcial: só os campos informados. */
  configuracao: configuracaoDoCondominioSchema.partial(),
  /**
   * Quem pediu a mudança, e com que referência.
   *
   * **Obrigatório.** A configuração decide quando o portão abre, e mudança sem
   * origem rastreável é o buraco que tirar o poder do síndico tentou fechar: se
   * a plataforma pudesse alterar sem dizer a mando de quem, o poder só teria
   * mudado de mãos.
   *
   * Vai inteiro para a auditoria, e é o que se mostra numa assembleia.
   */
  pedidoPor: z.string().trim().min(5).max(300),
});
const limiteDaUnidadeSchema = z.object({
  /** `null` volta a seguir o limite do condomínio. */
  limiteDeVeiculos: z.number().int().min(1).max(20).nullable(),
  pedidoPor: z.string().trim().min(5).max(300),
});
const alterarPortaoSchema = z.object({
  nome: z.string().trim().min(2).max(60).optional(),
  /**
   * Desligar o portão, em vez de apagar.
   *
   * Apagar é impossível por desenho: o histórico de passagens aponta para o
   * portão, e um portão apagado deixaria passagem órfã. Desligado, ele some das
   * telas de operação e para de receber comando — que é o que "removi o portão"
   * quer dizer na prática.
   */
  ativo: z.boolean().optional(),
});
const situacaoSchema = z.object({
  /** SUSPENSO para de sincronizar; o portão do condomínio NÃO para. */
  situacao: z.enum(['ATIVO', 'SUSPENSO', 'DESATIVADO']),
  motivo: z.string().trim().min(3).max(300),
});
const paginaSchema = z.object({ limite: z.coerce.number().int().min(1).max(500).default(100) });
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
    private readonly avisos: AvisosService,
    private readonly push: PushService,
    private readonly vigilancia: VigilanciaService,
  ) {}

  /**
   * Visão geral de todos os condomínios (§12.1: "estado em tempo real de
   * todos os condomínios"). Uma linha por condomínio, para o superadmin ver
   * de relance se está tudo de pé.
   */
  @Get('visao-geral')
  async visaoGeral() {
    return this.banco.comPlataforma('visão geral da plataforma', async (tx) => {
      const condominios = await tx.condominio.findMany({
        orderBy: { nome: 'asc' },
        select: {
          id: true,
          nome: true,
          situacao: true,
          versaoDosCadastros: true,
          servidoresLocais: {
            where: { revogadoEm: null },
            select: { id: true, nome: true, ultimoContatoEm: true, versaoAplicada: true, versaoDoSoftware: true, inventario: true, inventarioEm: true },
          },
        },
      });
      const agora = Date.now();
      return condominios.map((c) => {
        const servidores = c.servidoresLocais.map((s) => {
          const minutos = s.ultimoContatoEm == null ? null : Math.round((agora - s.ultimoContatoEm.getTime()) / 60_000);
          return {
            ...s,
            minutosSemContato: minutos,
            // Dois minutos é folga para a reconexão com espera crescente.
            online: minutos != null && minutos <= 2,
            atualizado: s.versaoAplicada >= c.versaoDosCadastros,
          };
        });
        return {
          id: c.id,
          nome: c.nome,
          situacao: c.situacao,
          versaoDosCadastros: c.versaoDosCadastros,
          servidores,
          // O que o superadmin precisa ver de relance.
          saudavel: servidores.length > 0 && servidores.every((s) => s.online && s.atualizado) && c.situacao === 'ATIVO',
          semServidor: servidores.length === 0,
        };
      });
    });
  }

  /**
   * Suspende ou reativa um condomínio (§12.1).
   *
   * Decisão deliberada: SUSPENSO para a SINCRONIZAÇÃO, e não o portão. Um
   * condomínio inadimplente não pode ficar com os moradores presos na rua —
   * o servidor local continua decidindo com o último pacote, que vai
   * envelhecendo. É o mesmo caminho de uma internet caída, que o sistema já
   * trata.
   */
  @Patch('condominios/:id')
  alterarCondominio(@Param('id', ParseUUIDPipe) id: string, @Body() corpo: unknown, @UsuarioAtual() u: UsuarioAutenticado, @Req() req: Request) {
    const d = validar(situacaoSchema, corpo);
    return this.banco.comPlataforma('alterar situação de condomínio', async (tx) => {
      const antes = await tx.condominio.findUnique({ where: { id }, select: { situacao: true, nome: true } });
      if (antes == null) throw new NotFoundException({ codigo: 'CONDOMINIO_NAO_ENCONTRADO', mensagem: 'Condomínio não encontrado.' });
      const depois = await tx.condominio.update({ where: { id }, data: { situacao: d.situacao } });
      await auditar(tx, {
        acao: 'CONDOMINIO_SITUACAO_ALTERADA',
        condominioId: id,
        autorId: u.id,
        entidade: 'condominio',
        entidadeId: id,
        antes: { situacao: antes.situacao },
        depois: { situacao: d.situacao, motivo: d.motivo },
        ip: req.ip ?? null,
      });
      // Suspenso não recebe mais pacote; a conexão aberta cai agora.
      if (d.situacao !== 'ATIVO') this.hub.derrubarDoCondominio(id);
      return { id: depois.id, nome: depois.nome, situacao: depois.situacao };
    });
  }

  /** Auditoria da plataforma inteira (§12.1), incluindo acesso de suporte. */
  @Get('auditoria')
  auditoria(@Query() q: unknown) {
    const f = validar(paginaSchema, q);
    return this.banco.comPlataforma('auditoria da plataforma', (tx) =>
      tx.registroDeAuditoria.findMany({ orderBy: { criadoEm: 'desc' }, take: f.limite }),
    );
  }

  /** Roda a retenção agora (ela também roda sozinha a cada hora). */
  @Post('manutencao/retencao')
  @HttpCode(200)
  aplicarRetencao() {
    return this.retencao.executar();
  }

  /** Roda a varredura de avisos por tempo agora (ela roda a cada 10 min). */
  @Post('manutencao/avisos')
  @HttpCode(200)
  async rodarAvisos() {
    return { enviados: await this.avisos.executar() };
  }

  /**
   * Empurra agora os avisos que ainda não saíram por push (o envio roda
   * sozinho a cada 10 s). Serve para destravar uma fila depois de o serviço de
   * push voltar, e é por onde o teste ponta a ponta confere a entrega.
   */
  @Post('manutencao/push')
  @HttpCode(200)
  async rodarPush() {
    return { ligado: this.push.ligado, ...(await this.push.empurrarPendentes()) };
  }

  /**
   * Roda a varredura de segurança agora (ela roda sozinha a cada 5 min) e
   * devolve os alertas que saíram.
   */
  @Post('manutencao/vigilancia')
  @HttpCode(200)
  async rodarVigilancia() {
    return { alertas: await this.vigilancia.varrer() };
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

  /**
   * Portões do condomínio. Ler não fere a regra de que a plataforma não lê o
   * cadastro do condomínio: portão é inventário da instalação (nome, sentido,
   * se abre pelo laço) — sem morador, placa ou passagem.
   */
  @Get('condominios/:id/portoes')
  listarPortoes(@Param('id', ParseUUIDPipe) condominioId: string) {
    return this.banco.comPlataforma('listar portões de um condomínio', async (tx) => {
      await this.exigirCondominio(tx, condominioId);
      return tx.portao.findMany({
        where: { condominioId },
        orderBy: { criadoEm: 'asc' },
        select: { id: true, nome: true, sentido: true, ativo: true, abrePeloLaco: true, criadoEm: true },
      });
    });
  }

  /**
   * Cadastra um portão. É da plataforma, e não da gestão do condomínio, porque
   * cada portão é uma instalação física (câmera, controladora, fiação) que
   * entra no contrato: o síndico criar um terceiro portão num contrato de dois
   * deixaria no painel um portão sem nada instalado no local.
   *
   * Como portão faz parte do pacote que vai para o servidor local, a versão
   * dos cadastros sobe na mesma transação, e o servidor conectado é avisado
   * depois de gravado.
   */
  @Post('condominios/:id/portoes')
  async criarPortao(@Param('id', ParseUUIDPipe) condominioId: string, @Body() corpo: unknown, @UsuarioAtual() u: UsuarioAutenticado, @Req() req: Request) {
    const d = validar(portaoSchema, corpo);
    const g = await this.banco.comPlataforma('cadastrar portão', async (tx) => {
      await this.exigirCondominio(tx, condominioId);
      // Portão não se apaga (o histórico aponta para ele): um clique duplo
      // deixaria dois "Portão social" para sempre. Mesmo nome é recusado.
      const doCondominio = await tx.portao.findMany({ where: { condominioId }, select: { nome: true } });
      if (doCondominio.some((x) => x.nome.toLocaleLowerCase('pt-BR') === d.nome.toLocaleLowerCase('pt-BR'))) {
        throw new ConflictException({ codigo: 'PORTAO_JA_EXISTE', mensagem: 'Já existe um portão com este nome neste condomínio.' });
      }
      const criado = await tx.portao.create({ data: { condominioId, nome: d.nome, sentido: d.sentido, abrePeloLaco: d.abrePeloLaco } });
      await tx.condominio.update({ where: { id: condominioId }, data: { versaoDosCadastros: { increment: 1 } } });
      await auditar(tx, { acao: 'PORTAO_CRIADO', condominioId, autorId: u.id, entidade: 'portao', entidadeId: criado.id, depois: d, ip: req.ip ?? null });
      return criado;
    });
    this.hub.avisarMudanca(condominioId);
    return g;
  }

  /** A configuração como está, para a plataforma conferir antes de mudar. */
  @Get('condominios/:id/configuracao')
  lerConfiguracaoDoCondominio(@Param('id', ParseUUIDPipe) condominioId: string) {
    return this.banco.comPlataforma('ler a configuração de um condomínio', async (tx) => {
      const c = await tx.condominio.findUnique({ where: { id: condominioId }, select: { configuracao: true, nome: true } });
      if (c == null) throw new NotFoundException({ codigo: 'NAO_ENCONTRADO', mensagem: 'Condomínio não encontrado.' });
      return { nome: c.nome, configuracao: lerConfiguracao(c.configuracao) };
    });
  }

  /**
   * Altera a configuração de um condomínio.
   *
   * Isto saiu das mãos do síndico em 21/12/2026. A configuração decide com que
   * confiança o portão abre sozinho, se visitante entra, se carro de morador
   * precisa de aprovação e se morador entra sem passar por ninguém — poder
   * demais para quem é eleito pelo próprio condomínio e responde a ele.
   *
   * `pedidoPor` é obrigatório: sem a origem do pedido, o poder apenas teria
   * mudado de mãos. A auditoria guarda o antes, o depois e quem pediu.
   */
  @Put('condominios/:id/configuracao')
  async alterarConfiguracaoDoCondominio(
    @Param('id', ParseUUIDPipe) condominioId: string,
    @Body() corpo: unknown,
    @UsuarioAtual() u: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    const d = validar(configuracaoSchema, corpo);
    const depois = await this.banco.comPlataforma('alterar a configuração de um condomínio', async (tx) => {
      const c = await tx.condominio.findUnique({ where: { id: condominioId }, select: { configuracao: true } });
      if (c == null) throw new NotFoundException({ codigo: 'NAO_ENCONTRADO', mensagem: 'Condomínio não encontrado.' });

      const antes = lerConfiguracao(c.configuracao);
      const nova = validar(configuracaoDoCondominioSchema, { ...antes, ...d.configuracao });
      await tx.condominio.update({
        where: { id: condominioId },
        // Configuração vai no pacote do servidor local: a versão sobe junto,
        // senão a regra nova fica só na nuvem e o portão segue com a antiga.
        data: { configuracao: nova, versaoDosCadastros: { increment: 1 } },
      });
      await auditar(tx, {
        acao: 'CONFIGURACAO_ALTERADA_PELA_PLATAFORMA',
        condominioId,
        autorId: u.id,
        entidade: 'condominio',
        entidadeId: condominioId,
        antes,
        depois: { ...nova, pedidoPor: d.pedidoPor },
        ip: req.ip ?? null,
      });
      return nova;
    });

    // A gestão é avisada do que mudou nas regras do prédio dela. Mudança
    // silenciosa na regra do portão é como o síndico descobre tarde demais.
    await this.banco.comCondominio(condominioId, (tx) =>
      notificar(tx, {
        condominioId,
        papeis: ['SINDICO', 'ADMIN_CONDOMINIO'],
        tipo: 'CONFIGURACAO_ALTERADA',
        prioridade: 'ALTA',
        titulo: 'As regras do condomínio foram alteradas',
        corpo: `A administração do sistema alterou a configuração a pedido de: ${d.pedidoPor}. Confira em Configuração.`,
        dados: { pedidoPor: d.pedidoPor },
      }),
    );

    this.hub.avisarMudanca(condominioId);
    return depois;
  }

  /**
   * A exceção de limite de carros de uma unidade.
   *
   * Mesmo motivo da configuração: dar vagas a mais a um apartamento é decisão
   * que muda a regra, e regra não se muda de dentro. `null` volta a seguir o
   * limite do condomínio.
   */
  @Patch('condominios/:id/unidades/:unidadeId')
  async alterarUnidadeDaPlataforma(
    @Param('id', ParseUUIDPipe) condominioId: string,
    @Param('unidadeId', ParseUUIDPipe) unidadeId: string,
    @Body() corpo: unknown,
    @UsuarioAtual() u: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    const d = validar(limiteDaUnidadeSchema, corpo);
    const unidade = await this.banco.comPlataforma('alterar o limite de carros de uma unidade', async (tx) => {
      const antes = await tx.unidade.findFirst({
        where: { id: unidadeId, condominioId },
        select: { id: true, bloco: true, numero: true, limiteDeVeiculos: true },
      });
      if (antes == null) throw new NotFoundException({ codigo: 'NAO_ENCONTRADO', mensagem: 'Unidade não encontrada.' });

      const depois = await tx.unidade.update({
        where: { id: unidadeId },
        data: { limiteDeVeiculos: d.limiteDeVeiculos },
        select: { id: true, bloco: true, numero: true, limiteDeVeiculos: true },
      });
      await tx.condominio.update({ where: { id: condominioId }, data: { versaoDosCadastros: { increment: 1 } } });
      await auditar(tx, {
        acao: 'LIMITE_DA_UNIDADE_ALTERADO',
        condominioId,
        autorId: u.id,
        entidade: 'unidade',
        entidadeId: unidadeId,
        antes: { limiteDeVeiculos: antes.limiteDeVeiculos },
        depois: { limiteDeVeiculos: depois.limiteDeVeiculos, pedidoPor: d.pedidoPor },
        ip: req.ip ?? null,
      });
      return depois;
    });
    this.hub.avisarMudanca(condominioId);
    return unidade;
  }

  /**
   * Renomeia um portão ou o liga/desliga.
   *
   * Faltava, e a falta aparecia na implantação: nome digitado errado ficava no
   * painel para sempre, e portão de serviço desativado não tinha como sair da
   * tela. Desligar **não apaga** — ver o comentário do schema.
   *
   * Como portão vai no pacote que o servidor local aplica, a versão dos
   * cadastros sobe e a guarita é avisada.
   */
  @Patch('condominios/:id/portoes/:portaoId')
  async alterarPortao(
    @Param('id', ParseUUIDPipe) condominioId: string,
    @Param('portaoId', ParseUUIDPipe) portaoId: string,
    @Body() corpo: unknown,
    @UsuarioAtual() u: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    const d = validar(alterarPortaoSchema, corpo);
    const g = await this.banco.comPlataforma('alterar portão', async (tx) => {
      const antes = await tx.portao.findFirst({ where: { id: portaoId, condominioId }, select: { id: true, nome: true, ativo: true } });
      if (antes == null) throw new NotFoundException({ codigo: 'NAO_ENCONTRADO', mensagem: 'Portão não encontrado.' });

      const nomeNovo = d.nome;
      if (nomeNovo != null && nomeNovo.toLocaleLowerCase('pt-BR') !== antes.nome.toLocaleLowerCase('pt-BR')) {
        const irmaos = await tx.portao.findMany({ where: { condominioId, id: { not: portaoId } }, select: { nome: true } });
        if (irmaos.some((x) => x.nome.toLocaleLowerCase('pt-BR') === nomeNovo.toLocaleLowerCase('pt-BR'))) {
          throw new ConflictException({ codigo: 'PORTAO_JA_EXISTE', mensagem: 'Já existe um portão com este nome neste condomínio.' });
        }
      }

      const depois = await tx.portao.update({
        where: { id: portaoId },
        data: { ...(d.nome != null ? { nome: d.nome } : {}), ...(d.ativo != null ? { ativo: d.ativo } : {}) },
      });
      await tx.condominio.update({ where: { id: condominioId }, data: { versaoDosCadastros: { increment: 1 } } });
      await auditar(tx, {
        acao: 'PORTAO_ALTERADO',
        condominioId,
        autorId: u.id,
        entidade: 'portao',
        entidadeId: portaoId,
        antes: { nome: antes.nome, ativo: antes.ativo },
        depois: { nome: depois.nome, ativo: depois.ativo },
        ip: req.ip ?? null,
      });
      return depois;
    });
    this.hub.avisarMudanca(condominioId);
    return g;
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
