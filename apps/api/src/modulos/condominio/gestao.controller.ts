import { Body, ConflictException, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';

import { auditar } from '../../nucleo/banco/auditoria.js';
import { UsuarioAtual, type UsuarioAutenticado } from '../../nucleo/http/guardas.js';
import { validar } from '../../nucleo/http/validar.js';
import { CondominioService } from './condominio.service.js';
import { lerConfiguracao } from './configuracao.js';
import { lerLimite } from './limite-de-veiculos.js';
import { exigirGestao, exigirGestaoOuPortaria, unidadesVisiveis } from './perfil.js';

const unidadeSchema = z.object({
  bloco: z.string().trim().max(30).default(''),
  numero: z.string().trim().min(1).max(30),
  observacoes: z.string().trim().max(500).optional(),
});
const alterarUnidadeSchema = z.object({
  situacao: z.enum(['ATIVA', 'INATIVA']).optional(),
  observacoes: z.string().trim().max(500).nullable().optional(),
});

/*
 * A exceção de limite de carros de uma unidade (`limiteDeVeiculos`) saiu daqui
 * junto com a configuração, em 21/12/2026, e pelo mesmo motivo: dar cinco vagas
 * ao apartamento de um amigo é exatamente o excesso de poder que a mudança
 * fecha. Agora é `PATCH /plataforma/condominios/:id/unidades/:unidadeId`.
 */
const Id = new ParseUUIDPipe();

/**
 * Unidades, portões (só leitura), configuração e painel inicial.
 *
 * Portão NÃO se cria aqui. Cada portão é uma instalação física — câmera,
 * controladora, fiação — e entra no contrato; quem cadastra é a plataforma,
 * em `POST /plataforma/condominios/:id/portoes`. Um portão criado pelo síndico
 * apareceria no painel sem nada instalado no local.
 */
@Controller('condominios/:condominioId')
export class GestaoController {
  constructor(private readonly cond: CondominioService) {}

  @Get('painel')
  painel(@Param('condominioId', Id) cid: string, @UsuarioAtual() u: UsuarioAutenticado) {
    return this.cond.ler(cid, u, async (tx, p) => {
      exigirGestaoOuPortaria(p);
      const agora = new Date();
      const inicioDoDia = new Date(agora.getTime() - 24 * 3_600_000);
      const [moradores, veiculosAtivos, pendentes, visitantesAgora, acessos, servidores, emergencias] = await Promise.all([
        tx.morador.count({ where: { condominioId: cid, situacao: 'ATIVO' } }),
        tx.veiculo.count({ where: { condominioId: cid, situacao: 'ATIVO' } }),
        tx.veiculo.count({ where: { condominioId: cid, situacao: 'PENDENTE' } }),
        tx.liberacaoDeVisitante.count({ where: { condominioId: cid, canceladaEm: null, de: { lte: agora }, ate: { gt: agora } } }),
        tx.eventoDeAcesso.groupBy({ by: ['sentido', 'acao'], where: { condominioId: cid, ocorridoEm: { gte: inicioDoDia } }, _count: true }),
        tx.servidorLocal.findMany({ where: { condominioId: cid, revogadoEm: null }, select: { id: true, nome: true, ultimoContatoEm: true, versaoAplicada: true } }),
        tx.emergencia.count({ where: { condominioId: cid, encerradaEm: null, ate: { gt: agora } } }),
      ]);
      const c = await tx.condominio.findUniqueOrThrow({ where: { id: cid }, select: { versaoDosCadastros: true } });
      const soma = (f: (x: (typeof acessos)[number]) => boolean) => acessos.filter(f).reduce((n, x) => n + x._count, 0);
      return {
        moradoresAtivos: moradores,
        veiculosAtivos,
        veiculosAguardandoAprovacao: pendentes,
        visitantesLiberadosAgora: visitantesAgora,
        ultimas24h: {
          entradas: soma((x) => x.sentido === 'ENTRADA' && x.acao === 'ABRIR'),
          saidas: soma((x) => x.sentido === 'SAIDA'),
          negados: soma((x) => x.acao === 'NEGAR'),
          paraAPortaria: soma((x) => x.acao === 'CONSULTAR_PORTARIA'),
        },
        emergenciasAtivas: emergencias,
        sincronizacao: {
          versaoDosCadastros: c.versaoDosCadastros,
          servidores: servidores.map((s) => ({ ...s, atualizado: s.versaoAplicada >= c.versaoDosCadastros })),
        },
      };
    });
  }

  /**
   * O que ESTA pessoa pode fazer neste condomínio, com números prontos.
   *
   * Existe para o aplicativo não oferecer botão que vai dar erro: ele lê daqui
   * e mostra "Você pode cadastrar até 1 carro. Já tem 1." em vez de deixar a
   * pessoa preencher a placa inteira para receber uma recusa no fim.
   *
   * Isto é CONVENIÊNCIA DE TELA, não autorização: quem recusa continua sendo a
   * rota de cadastrar, com a trava por unidade. Uma tela que mente não deixa
   * ninguém passar do limite.
   */
  @Get('posso')
  posso(@Param('condominioId', Id) cid: string, @UsuarioAtual() u: UsuarioAutenticado) {
    return this.cond.ler(cid, u, async (tx, p) => {
      const cfg = lerConfiguracao(
        (await tx.condominio.findUniqueOrThrow({ where: { id: cid }, select: { configuracao: true } })).configuracao,
      );
      // Gestão enxerga todas as unidades; morador, só as suas.
      const minhas = p.gestao ? [] : [...p.unidades];
      const porUnidade = await Promise.all(
        minhas.map(async (unidadeId) => ({ unidadeId, ...(await lerLimite(tx, cid, unidadeId, cfg)) })),
      );
      return {
        gestao: p.gestao,
        portaria: p.portaria,
        visitantesPermitidos: cfg.visitantesPermitidos,
        prazoMaximoDeVisitanteDias: cfg.prazoMaximoDeVisitanteDias,
        visitantesSimultaneosPorUnidade: cfg.visitantesSimultaneosPorUnidade,
        aprovacaoDeVeiculo: cfg.aprovacaoDeVeiculo,
        veiculosPorUnidade: cfg.veiculosPorUnidade,
        // As duas abaixo entraram em 21/12/2026, quando a tela de configuração
        // saiu do síndico: sem elas, ele não tinha como saber nem consultando.
        // São as duas regras que produzem "liberei o visitante e mesmo assim
        // ele não entrou" — vaga ocupada manda para a portaria, fora do horário
        // o portão nega. `aprovacaoDeMorador` NÃO entra aqui: essa regra já é
        // dita junto do próprio link do convite (`entradaAutomatica`), que é
        // onde ela é usada.
        vagasDeVisitante: cfg.vagasDeVisitante,
        horariosDeVisitante: cfg.horariosDeVisitante,
        unidades: porUnidade,
      };
    });
  }

  // --- unidades -----------------------------------------------------------------

  @Get('unidades')
  unidades(@Param('condominioId', Id) cid: string, @UsuarioAtual() u: UsuarioAutenticado) {
    return this.cond.ler(cid, u, (tx, p) => {
      const so = unidadesVisiveis(p);
      return tx.unidade.findMany({
        where: { condominioId: cid, ...(so ? { id: { in: [...so] } } : {}) },
        orderBy: [{ bloco: 'asc' }, { numero: 'asc' }],
        // `limiteDeVeiculos` é só leitura aqui: quem muda a exceção é a
        // plataforma (saiu daqui em 21/12/2026). O síndico vê para poder
        // responder ao morador que reclama que não consegue cadastrar o carro.
        select: { id: true, bloco: true, numero: true, situacao: true, observacoes: p.gestao, limiteDeVeiculos: p.gestao },
      });
    });
  }

  @Post('unidades')
  criarUnidade(@Param('condominioId', Id) cid: string, @Body() corpo: unknown, @UsuarioAtual() u: UsuarioAutenticado, @Req() req: Request) {
    const d = validar(unidadeSchema, corpo);
    return this.cond.alterarCadastros(cid, u, async (tx, p) => {
      exigirGestao(p);
      const existe = await tx.unidade.findUnique({ where: { condominioId_bloco_numero: { condominioId: cid, bloco: d.bloco, numero: d.numero } } });
      if (existe) throw new ConflictException({ codigo: 'UNIDADE_JA_EXISTE', mensagem: 'Já existe uma unidade com este bloco e número.' });
      const un = await tx.unidade.create({ data: { condominioId: cid, bloco: d.bloco, numero: d.numero, observacoes: d.observacoes ?? null } });
      await auditar(tx, { acao: 'UNIDADE_CRIADA', condominioId: cid, autorId: u.id, entidade: 'unidade', entidadeId: un.id, depois: { bloco: un.bloco, numero: un.numero }, ip: req.ip ?? null });
      return un;
    });
  }

  @Patch('unidades/:id')
  alterarUnidade(@Param('condominioId', Id) cid: string, @Param('id', Id) id: string, @Body() corpo: unknown, @UsuarioAtual() u: UsuarioAutenticado, @Req() req: Request) {
    const d = validar(alterarUnidadeSchema, corpo);
    return this.cond.alterarCadastros(cid, u, async (tx, p, versaoNova) => {
      exigirGestao(p);
      const antes = await tx.unidade.findFirst({ where: { id, condominioId: cid } });
      if (antes == null) throw new NotFoundException({ codigo: 'NAO_ENCONTRADO', mensagem: 'Unidade não encontrada.' });
      const depois = await tx.unidade.update({
        where: { id },
        data: {
          ...(d.situacao ? { situacao: d.situacao } : {}),
          ...(d.observacoes !== undefined ? { observacoes: d.observacoes } : {}),
        },
      });
      if (d.situacao && d.situacao !== antes.situacao) await versaoNova();
      await auditar(tx, {
        acao: 'UNIDADE_ALTERADA',
        condominioId: cid,
        autorId: u.id,
        entidade: 'unidade',
        entidadeId: id,
        antes: { situacao: antes.situacao, limiteDeVeiculos: antes.limiteDeVeiculos },
        depois: { situacao: depois.situacao, limiteDeVeiculos: depois.limiteDeVeiculos },
        ip: req.ip ?? null,
      });
      return depois;
    });
  }

  // --- portões --------------------------------------------------------------------

  /** Só leitura: quem cadastra portão é a plataforma (ver o comentário da classe). */
  @Get('portoes')
  portoes(@Param('condominioId', Id) cid: string, @UsuarioAtual() u: UsuarioAutenticado) {
    return this.cond.ler(cid, u, (tx, p) => {
      exigirGestaoOuPortaria(p);
      return tx.portao.findMany({ where: { condominioId: cid }, orderBy: { criadoEm: 'asc' } });
    });
  }

  // --- equipamentos ---------------------------------------------------------------

  /**
   * Estado de cada equipamento, como o servidor local relatou (§12.2: "estado
   * dos equipamentos, alertas e sincronização" no painel inicial).
   *
   * Não há tabela de estado: o estado é o ÚLTIMO evento de cada peça, e os
   * eventos já estão guardados. Guardar um estado paralelo criaria duas
   * verdades, e a que estivesse errada seria a que o painel mostra.
   */
  @Get('equipamentos')
  equipamentos(@Param('condominioId', Id) cid: string, @UsuarioAtual() u: UsuarioAutenticado) {
    return this.cond.ler(cid, u, async (tx, p) => {
      exigirGestaoOuPortaria(p);
      const [eventos, portoes, servidores] = await Promise.all([
        tx.eventoRecebido.findMany({
          where: { condominioId: cid, tipo: { in: ['estado_do_equipamento', 'estado_do_portao'] } },
          orderBy: { ocorridoEm: 'desc' },
          take: 500,
        }),
        tx.portao.findMany({ where: { condominioId: cid }, orderBy: { criadoEm: 'asc' } }),
        tx.servidorLocal.findMany({
          where: { condominioId: cid, revogadoEm: null },
          select: { id: true, nome: true, ultimoContatoEm: true, versaoAplicada: true, versaoDoSoftware: true, inventario: true, inventarioEm: true },
        }),
      ]);

      // Um evento por peça: o mais recente ganha (a lista já vem em ordem).
      const equipamentos = new Map<string, Record<string, unknown>>();
      const estadoDosPortoes = new Map<string, Record<string, unknown>>();
      for (const e of eventos) {
        const d = e.dados as Record<string, unknown>;
        if (e.tipo === 'estado_do_equipamento') {
          const chave = `${String(d.equipamento)}:${String(d.nome)}`;
          if (!equipamentos.has(chave)) {
            equipamentos.set(chave, { equipamento: d.equipamento, nome: d.nome, situacao: d.situacao, mensagem: d.mensagem, em: e.ocorridoEm });
          }
          continue;
        }
        const chave = String(d.portaoId ?? 'unico');
        if (!estadoDosPortoes.has(chave)) {
          estadoDosPortoes.set(chave, { estado: d.estado, codigo: d.codigo, mensagem: d.mensagem, gravidade: d.gravidade, em: e.ocorridoEm });
        }
      }

      return {
        portoes: portoes.map((g) => ({
          id: g.id,
          nome: g.nome,
          sentido: g.sentido,
          ativo: g.ativo,
          abrePeloLaco: g.abrePeloLaco,
          ultimo: estadoDosPortoes.get(g.id) ?? estadoDosPortoes.get('unico') ?? null,
        })),
        equipamentos: [...equipamentos.values()],
        servidores,
      };
    });
  }

  // --- configuração -------------------------------------------------------------------

  @Get('configuracao')
  configuracao(@Param('condominioId', Id) cid: string, @UsuarioAtual() u: UsuarioAutenticado) {
    return this.cond.ler(cid, u, async (tx) => {
      const c = await tx.condominio.findUniqueOrThrow({ where: { id: cid }, select: { configuracao: true } });
      return lerConfiguracao(c.configuracao);
    });
  }

  /** Altera só os campos enviados; o resultado inteiro precisa ser válido. */
  /*
   * A configuração é SÓ LEITURA para a gestão do condomínio.
   *
   * Quem altera é a plataforma (`PUT /plataforma/condominios/:id/configuracao`),
   * por pedido formal do condomínio. Decisão do produto de 21/12/2026, e o
   * motivo não é burocracia: a configuração decide **com que confiança o portão
   * abre sozinho**, se visitante entra, se carro de morador precisa de
   * aprovação e se morador entra sem passar por ninguém.
   *
   * Nas mãos do síndico, isso é poder de abrir o portão para quem ele quiser
   * sem deixar de parecer regra do condomínio. Um síndico que baixe o limite de
   * confiança para 0,5 faz o portão abrir para placa parecida — e o registro
   * dirá "configuração alterada pelo síndico", que é exatamente o que ninguém
   * consegue contestar numa assembleia.
   *
   * Então a mudança passa pela plataforma, que registra quem pediu. O síndico
   * continua VENDO tudo: ele precisa saber as regras para operar, e para poder
   * pedir a mudança com clareza.
   */
}
