import { Body, ConflictException, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { Prisma, type Veiculo } from '@prisma/client';
import { CATEGORIAS, janelaDeHorarioSchema } from '@sg/protocolo';
import type { Request } from 'express';
import { z } from 'zod';

import { auditar } from '../../nucleo/banco/auditoria.js';
import type { Tx } from '../../nucleo/banco/banco.service.js';
import { UsuarioAtual, type UsuarioAutenticado } from '../../nucleo/http/guardas.js';
import { validar } from '../../nucleo/http/validar.js';
import type { Cifra } from '../../nucleo/seguranca/cifra.js';
import { CondominioService } from './condominio.service.js';
import { lerConfiguracao } from './configuracao.js';
import { exigirVagaNaUnidade } from './limite-de-veiculos.js';
import { notificar } from './notificacoes.js';
import { type Perfil, exigirGestao, exigirUnidade, unidadesVisiveis } from './perfil.js';
import { hashDaPlaca, prepararPlaca } from './placas.js';

const texto = (max: number) => z.string().trim().min(1).max(max);
const novoSchema = z.object({
  unidadeId: z.uuid(),
  placa: z.string().max(20),
  marca: texto(40).optional(),
  modelo: texto(60).optional(),
  cor: texto(30),
  categoria: z.enum(CATEGORIAS).default('CARRO'),
  /** Moradores da unidade autorizados; vazio = todos os ativos da unidade. */
  moradores: z.array(z.uuid()).max(20).optional(),
  observacoes: z.string().trim().max(500).optional(),
});
const alterarSchema = z.object({
  marca: texto(40).nullable().optional(),
  modelo: texto(60).nullable().optional(),
  cor: texto(30).optional(),
  categoria: z.enum(CATEGORIAS).optional(),
  horarios: z.array(janelaDeHorarioSchema).max(14).optional(),
  moradores: z.array(z.uuid()).min(1).max(20).optional(),
  observacoes: z.string().trim().max(500).nullable().optional(),
});
const bloquearSchema = z.object({
  /** Sem data = bloqueio permanente (até desbloquear). */
  ate: z.iso.datetime({ offset: true }).optional(),
  motivo: texto(300),
});
const transferirSchema = z.object({ unidadeId: z.uuid() });
const filtroSchema = z.object({
  unidadeId: z.uuid().optional(),
  situacao: z.enum(['PENDENTE', 'ATIVO', 'INATIVO', 'REMOVIDO']).optional(),
  placa: z.string().max(20).optional(),
});
const Id = new ParseUUIDPipe();

const naoEncontrado = () => new NotFoundException({ codigo: 'NAO_ENCONTRADO', mensagem: 'Veículo não encontrado.' });
const placaDuplicada = () => new ConflictException({ codigo: 'PLACA_JA_CADASTRADA', mensagem: 'Esta placa já está cadastrada (ativa ou aguardando aprovação) neste condomínio.' });

export function mostrarVeiculo(v: Veiculo & { moradores?: { moradorId: string }[] }, cifra: Cifra) {
  return {
    id: v.id,
    unidadeId: v.unidadeId,
    placa: cifra.decifrar(v.placaCifrada),
    marca: v.marca,
    modelo: v.modelo,
    cor: v.cor,
    categoria: v.categoria,
    situacao: v.situacao,
    bloqueado: v.bloqueioPermanente || (v.bloqueadoAte != null && v.bloqueadoAte > new Date()),
    bloqueadoAte: v.bloqueadoAte,
    bloqueioPermanente: v.bloqueioPermanente,
    motivoDoBloqueio: v.motivoDoBloqueio,
    horarios: v.horarios,
    observacoes: v.observacoes,
    aprovadoEm: v.aprovadoEm,
    /**
     * Quando o pedido foi feito. A gestão precisa disto para decidir sobre um
     * veículo PENDENTE — "pedido feito ontem" e "pedido feito há três semanas"
     * não são a mesma conversa. Faltava, e o aplicativo de celular quebrava ao
     * tentar mostrar a data de um campo que não vinha.
     */
    criadoEm: v.criadoEm,
    ...(v.moradores ? { moradores: v.moradores.map((m) => m.moradorId) } : {}),
  };
}

@Controller('condominios/:condominioId/veiculos')
export class VeiculosController {
  constructor(private readonly cond: CondominioService) {}

  @Get()
  listar(@Param('condominioId', Id) cid: string, @Query() q: unknown, @UsuarioAtual() u: UsuarioAutenticado) {
    const f = validar(filtroSchema, q);
    return this.cond.ler(cid, u, async (tx, p) => {
      const so = unidadesVisiveis(p);
      if (f.unidadeId) exigirUnidadeOuPortaria(p, f.unidadeId);
      const lista = await tx.veiculo.findMany({
        where: {
          condominioId: cid,
          ...(so ? { unidadeId: { in: [...so] } } : {}),
          ...(f.unidadeId ? { unidadeId: f.unidadeId } : {}),
          ...(f.situacao ? { situacao: f.situacao } : { situacao: { not: 'REMOVIDO' } }),
          ...(f.placa ? { placaHash: hashPlacaOuNada(this.cond.cifra, f.placa) } : {}),
        },
        include: { moradores: { select: { moradorId: true } } },
        orderBy: { criadoEm: 'asc' },
      });
      // `avisarMe`: o aplicativo precisa saber se ESTA pessoa pediu aviso
      // deste veículo, para mostrar a chave ligada ou desligada.
      const meus = await tx.avisoDeVeiculo.findMany({
        where: { usuarioId: u.id, veiculoId: { in: lista.map((x) => x.id) } },
        select: { veiculoId: true },
      });
      const pedidos = new Set(meus.map((x) => x.veiculoId));
      return lista.map((v) => ({ ...mostrarVeiculo(v, this.cond.cifra), avisarMe: pedidos.has(v.id) }));
    });
  }

  /**
   * Gestão cadastra já ATIVO. Morador cadastra para a própria unidade e o
   * veículo fica PENDENTE até a gestão aprovar (salvo se o condomínio
   * configurou aprovação automática). Nada é autorizado antes de ATIVO.
   */
  @Post()
  criar(@Param('condominioId', Id) cid: string, @Body() corpo: unknown, @UsuarioAtual() u: UsuarioAutenticado, @Req() req: Request) {
    const d = validar(novoSchema, corpo);
    const placa = prepararPlaca(this.cond.cifra, d.placa);
    return this.cond.alterarCadastros(cid, u, async (tx, p, versaoNova) => {
      exigirUnidade(p, d.unidadeId);
      const unidade = await tx.unidade.findFirst({ where: { id: d.unidadeId, condominioId: cid } });
      if (unidade == null) throw new NotFoundException({ codigo: 'NAO_ENCONTRADO', mensagem: 'Unidade não encontrada.' });
      if (await tx.veiculo.findFirst({ where: { condominioId: cid, placaHash: placa.hash, situacao: { in: ['ATIVO', 'PENDENTE'] } } })) throw placaDuplicada();

      const cfg = lerConfiguracao((await tx.condominio.findUniqueOrThrow({ where: { id: cid }, select: { configuracao: true } })).configuracao);
      // Trava a unidade e recusa se não couber: dois pedidos ao mesmo tempo não
      // passam do limite (ver limite-de-veiculos.ts).
      await exigirVagaNaUnidade(tx, cid, d.unidadeId, cfg);
      const ativo = p.gestao || cfg.aprovacaoDeVeiculo === 'AUTOMATICA';
      const moradores = await moradoresDaUnidade(tx, cid, d.unidadeId, d.moradores ?? (p.gestao ? null : await meusVinculos(tx, u.id, d.unidadeId)));

      let v: Veiculo;
      try {
        v = await tx.veiculo.create({
          data: {
            condominioId: cid,
            unidadeId: d.unidadeId,
            placaCifrada: placa.cifrada,
            placaHash: placa.hash,
            marca: d.marca ?? null,
            modelo: d.modelo ?? null,
            cor: d.cor,
            categoria: d.categoria,
            situacao: ativo ? 'ATIVO' : 'PENDENTE',
            observacoes: d.observacoes ?? null,
            solicitadoPor: u.id,
            ...(ativo ? { aprovadoPor: u.id, aprovadoEm: new Date() } : {}),
            moradores: { create: moradores.map((moradorId) => ({ moradorId, condominioId: cid })) },
          },
        });
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw placaDuplicada();
        throw e;
      }
      await versaoNova();
      await auditar(tx, {
        acao: ativo ? 'VEICULO_CADASTRADO' : 'VEICULO_SOLICITADO',
        condominioId: cid,
        autorId: u.id,
        entidade: 'veiculo',
        entidadeId: v.id,
        depois: { unidadeId: v.unidadeId, placaHash: v.placaHash, cor: v.cor, categoria: v.categoria, situacao: v.situacao },
        ip: req.ip ?? null,
      });
      if (!ativo) {
        await notificar(tx, {
          condominioId: cid,
          papeis: ['ADMIN_CONDOMINIO', 'SINDICO'],
          tipo: 'VEICULO_AGUARDANDO_APROVACAO',
          titulo: 'Veículo aguardando aprovação',
          corpo: `Unidade ${rotulo(unidade)}: ${placa.canonica} (${d.cor}).`,
          dados: { veiculoId: v.id },
        });
      }
      return mostrarVeiculo(v, this.cond.cifra);
    });
  }

  @Post(':id/aprovar')
  aprovar(@Param('condominioId', Id) cid: string, @Param('id', Id) id: string, @UsuarioAtual() u: UsuarioAutenticado, @Req() req: Request) {
    return this.mudar(cid, id, u, req, 'VEICULO_APROVADO', async (tx, v) => {
      if (v.situacao !== 'PENDENTE') throw new ConflictException({ codigo: 'NAO_PENDENTE', mensagem: 'Este veículo não está aguardando aprovação.' });
      const novo = await tx.veiculo.update({ where: { id }, data: { situacao: 'ATIVO', aprovadoPor: u.id, aprovadoEm: new Date() } });
      await this.avisarSolicitante(tx, novo, 'VEICULO_APROVADO', 'Veículo aprovado', 'já pode entrar pelo portão.');
      return novo;
    });
  }

  /** Bloqueio vale na hora: sobe a versão e os servidores locais recebem o pacote novo. */
  @Post(':id/bloquear')
  bloquear(@Param('condominioId', Id) cid: string, @Param('id', Id) id: string, @Body() corpo: unknown, @UsuarioAtual() u: UsuarioAutenticado, @Req() req: Request) {
    const d = validar(bloquearSchema, corpo);
    return this.mudar(cid, id, u, req, 'VEICULO_BLOQUEADO', async (tx) => {
      const ate = d.ate ? new Date(d.ate) : null;
      const novo = await tx.veiculo.update({
        where: { id },
        data: { bloqueadoAte: ate, bloqueioPermanente: ate == null, motivoDoBloqueio: d.motivo },
      });
      await this.avisarSolicitante(tx, novo, 'VEICULO_BLOQUEADO', 'Veículo bloqueado', `foi bloqueado: ${d.motivo}`);
      return novo;
    });
  }

  @Post(':id/desbloquear')
  desbloquear(@Param('condominioId', Id) cid: string, @Param('id', Id) id: string, @UsuarioAtual() u: UsuarioAutenticado, @Req() req: Request) {
    return this.mudar(cid, id, u, req, 'VEICULO_DESBLOQUEADO', (tx) =>
      tx.veiculo.update({ where: { id }, data: { bloqueadoAte: null, bloqueioPermanente: false, motivoDoBloqueio: null } }),
    );
  }

  @Post(':id/desativar')
  desativar(@Param('condominioId', Id) cid: string, @Param('id', Id) id: string, @UsuarioAtual() u: UsuarioAutenticado, @Req() req: Request) {
    return this.mudar(cid, id, u, req, 'VEICULO_DESATIVADO', (tx) => tx.veiculo.update({ where: { id }, data: { situacao: 'INATIVO' } }));
  }

  @Post(':id/reativar')
  reativar(@Param('condominioId', Id) cid: string, @Param('id', Id) id: string, @UsuarioAtual() u: UsuarioAutenticado, @Req() req: Request) {
    return this.mudar(cid, id, u, req, 'VEICULO_REATIVADO', async (tx, v) => {
      if (v.situacao !== 'INATIVO') throw new ConflictException({ codigo: 'NAO_INATIVO', mensagem: 'Só um veículo desativado pode ser reativado.' });
      // Reativar faz o carro voltar a ocupar vaga. Sem esta conferência, bastaria
      // desativar e reativar para passar do limite.
      const cfg = lerConfiguracao((await tx.condominio.findUniqueOrThrow({ where: { id: cid }, select: { configuracao: true } })).configuracao);
      await exigirVagaNaUnidade(tx, cid, v.unidadeId, cfg);
      try {
        return await tx.veiculo.update({ where: { id }, data: { situacao: 'ATIVO' } });
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw placaDuplicada();
        throw e;
      }
    });
  }

  /** Morador remove veículo da própria unidade; gestão, de qualquer uma. */
  @Post(':id/remover')
  remover(@Param('condominioId', Id) cid: string, @Param('id', Id) id: string, @UsuarioAtual() u: UsuarioAutenticado, @Req() req: Request) {
    return this.mudar(cid, id, u, req, 'VEICULO_REMOVIDO', (tx) => tx.veiculo.update({ where: { id }, data: { situacao: 'REMOVIDO' } }), 'UNIDADE');
  }

  @Post(':id/transferir')
  transferir(@Param('condominioId', Id) cid: string, @Param('id', Id) id: string, @Body() corpo: unknown, @UsuarioAtual() u: UsuarioAutenticado, @Req() req: Request) {
    const d = validar(transferirSchema, corpo);
    return this.mudar(cid, id, u, req, 'VEICULO_TRANSFERIDO', async (tx, v) => {
      const destino = await tx.unidade.findFirst({ where: { id: d.unidadeId, condominioId: cid } });
      if (destino == null) throw new NotFoundException({ codigo: 'NAO_ENCONTRADO', mensagem: 'Unidade de destino não encontrada.' });
      // O carro passa a contar para o DESTINO. A unidade de origem fica com uma
      // vaga livre, e isso não precisa de conferência nenhuma.
      if (destino.id !== v.unidadeId) {
        const cfg = lerConfiguracao((await tx.condominio.findUniqueOrThrow({ where: { id: cid }, select: { configuracao: true } })).configuracao);
        await exigirVagaNaUnidade(tx, cid, destino.id, cfg);
      }
      await tx.veiculoDoMorador.deleteMany({ where: { veiculoId: id } });
      await tx.avisoDeVeiculo.deleteMany({ where: { veiculoId: id } });
      const moradores = await moradoresDaUnidade(tx, cid, d.unidadeId, null);
      await tx.veiculoDoMorador.createMany({ data: moradores.map((moradorId) => ({ veiculoId: id, moradorId, condominioId: cid })) });
      return tx.veiculo.update({ where: { id }, data: { unidadeId: d.unidadeId } });
    });
  }

  @Patch(':id')
  alterar(@Param('condominioId', Id) cid: string, @Param('id', Id) id: string, @Body() corpo: unknown, @UsuarioAtual() u: UsuarioAutenticado, @Req() req: Request) {
    const d = validar(alterarSchema, corpo);
    return this.mudar(cid, id, u, req, 'VEICULO_ALTERADO', async (tx, v) => {
      if (d.moradores) {
        const ids = await moradoresDaUnidade(tx, cid, v.unidadeId, d.moradores);
        await tx.veiculoDoMorador.deleteMany({ where: { veiculoId: id } });
        await tx.veiculoDoMorador.createMany({ data: ids.map((moradorId) => ({ veiculoId: id, moradorId, condominioId: cid })) });
      }
      return tx.veiculo.update({
        where: { id },
        data: {
          ...(d.marca !== undefined ? { marca: d.marca } : {}),
          ...(d.modelo !== undefined ? { modelo: d.modelo } : {}),
          ...(d.cor !== undefined ? { cor: d.cor } : {}),
          ...(d.categoria !== undefined ? { categoria: d.categoria } : {}),
          ...(d.horarios !== undefined ? { horarios: d.horarios } : {}),
          ...(d.observacoes !== undefined ? { observacoes: d.observacoes } : {}),
        },
      });
    });
  }

  /** "Me avise quando este carro entrar ou sair." */
  @Post(':id/aviso')
  @HttpCode(204)
  async ligarAviso(@Param('condominioId', Id) cid: string, @Param('id', Id) id: string, @UsuarioAtual() u: UsuarioAutenticado): Promise<void> {
    await this.cond.ler(cid, u, async (tx, p) => {
      const v = await tx.veiculo.findFirst({ where: { id, condominioId: cid } });
      if (v == null) throw naoEncontrado();
      exigirUnidade(p, v.unidadeId);
      await tx.avisoDeVeiculo.upsert({ where: { veiculoId_usuarioId: { veiculoId: id, usuarioId: u.id } }, create: { veiculoId: id, usuarioId: u.id, condominioId: cid }, update: {} });
    });
  }

  @Delete(':id/aviso')
  @HttpCode(204)
  async desligarAviso(@Param('condominioId', Id) cid: string, @Param('id', Id) id: string, @UsuarioAtual() u: UsuarioAutenticado): Promise<void> {
    await this.cond.ler(cid, u, (tx) => tx.avisoDeVeiculo.deleteMany({ where: { veiculoId: id, usuarioId: u.id, condominioId: cid } }));
  }

  // --- internos --------------------------------------------------------------------

  /**
   * Toda mudança de veículo: só gestão (ou o morador da unidade, quando
   * `quem = 'UNIDADE'`), auditoria com antes e depois, versão nova.
   */
  private mudar(
    cid: string,
    id: string,
    u: UsuarioAutenticado,
    req: Request,
    acao: string,
    fn: (tx: Tx, v: Veiculo) => Promise<Veiculo>,
    quem: 'GESTAO' | 'UNIDADE' = 'GESTAO',
  ) {
    return this.cond.alterarCadastros(cid, u, async (tx, p, versaoNova) => {
      const v = await tx.veiculo.findFirst({ where: { id, condominioId: cid } });
      if (v == null || (v.situacao === 'REMOVIDO' && acao !== 'VEICULO_REMOVIDO')) throw naoEncontrado();
      if (quem === 'GESTAO') exigirGestao(p);
      else exigirUnidade(p, v.unidadeId);
      const novo = await fn(tx, v);
      await versaoNova();
      await auditar(tx, { acao, condominioId: cid, autorId: u.id, entidade: 'veiculo', entidadeId: id, antes: resumo(v), depois: resumo(novo), ip: req.ip ?? null });
      return mostrarVeiculo(novo, this.cond.cifra);
    });
  }

  private async avisarSolicitante(tx: Tx, v: Veiculo, tipo: string, titulo: string, fim: string): Promise<void> {
    const usuarios = [...new Set([v.solicitadoPor, ...(await tx.avisoDeVeiculo.findMany({ where: { veiculoId: v.id } })).map((a) => a.usuarioId)].filter((x): x is string => x != null))];
    await notificar(tx, { condominioId: v.condominioId, usuarios, tipo, titulo, corpo: `O veículo ${this.cond.cifra.decifrar(v.placaCifrada)} ${fim}`, dados: { veiculoId: v.id } });
  }
}

function resumo(v: Veiculo) {
  return {
    unidadeId: v.unidadeId,
    cor: v.cor,
    categoria: v.categoria,
    situacao: v.situacao,
    bloqueadoAte: v.bloqueadoAte?.toISOString() ?? null,
    bloqueioPermanente: v.bloqueioPermanente,
    horarios: v.horarios as Prisma.InputJsonValue,
  };
}

function rotulo(u: { bloco: string; numero: string }): string {
  return u.bloco ? `${u.bloco}-${u.numero}` : u.numero;
}

function exigirUnidadeOuPortaria(p: Perfil, unidadeId: string): void {
  if (!p.portaria) exigirUnidade(p, unidadeId);
}

function hashPlacaOuNada(cifra: Cifra, texto: string): string {
  try {
    return prepararPlaca(cifra, texto).hash;
  } catch {
    return hashDaPlaca(cifra, '-');
  }
}

async function meusVinculos(tx: Tx, usuarioId: string, unidadeId: string): Promise<string[]> {
  return (await tx.morador.findMany({ where: { usuarioId, unidadeId, situacao: 'ATIVO' }, select: { id: true } })).map((m) => m.id);
}

/** Confere que os moradores indicados são da unidade; `null` = todos os ativos dela. */
async function moradoresDaUnidade(tx: Tx, cid: string, unidadeId: string, pedidos: readonly string[] | null): Promise<string[]> {
  const daUnidade = await tx.morador.findMany({ where: { condominioId: cid, unidadeId, situacao: 'ATIVO' }, select: { id: true } });
  const ids = daUnidade.map((m) => m.id);
  if (pedidos == null) return ids;
  const fora = pedidos.filter((x) => !ids.includes(x));
  if (fora.length > 0) throw new ConflictException({ codigo: 'MORADOR_DE_OUTRA_UNIDADE', mensagem: 'Só moradores ativos da unidade do veículo podem ser vinculados a ele.' });
  return [...new Set(pedidos)];
}
