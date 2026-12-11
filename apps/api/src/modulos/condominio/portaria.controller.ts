/**
 * Acesso à TELA DA PORTARIA (Fase 6).
 *
 * A tela da portaria roda no servidor local, na rede do condomínio, e tem que
 * funcionar com a internet fora (§12.3 do prompt mestre). Para isso, quem pode
 * entrar nela viaja no pacote assinado, com um hash de senha.
 *
 * A senha é SEPARADA da senha da conta, e isso é decisão de segurança:
 *
 *  - o computador da portaria é a máquina mais exposta do condomínio, e o
 *    servidor local guarda o pacote em disco;
 *  - se o hash que vaza de lá fosse o da conta, a credencial serviria também
 *    para a nuvem, onde se mexe em cadastro de morador e de veículo;
 *  - com senha própria, o pior caso fica limitado à portaria, e dá para
 *    revogar sem tocar na conta da pessoa.
 *
 * Só a gestão define e revoga essas senhas, e cada mudança é auditada e sobe a
 * versão dos cadastros — o servidor local recebe a troca no pacote seguinte.
 */

import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, ParseUUIDPipe, Put, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';

import { auditar } from '../../nucleo/banco/auditoria.js';
import { UsuarioAtual, type UsuarioAutenticado } from '../../nucleo/http/guardas.js';
import { validar } from '../../nucleo/http/validar.js';
import { checkPasswordPolicy, hashPassword } from '../auth/password.js';
import { CondominioService } from './condominio.service.js';
import { exigirGestao } from './perfil.js';
import { senhaDaPortariaGerada } from './senha-da-portaria.js';

const senhaSchema = z.object({
  /** Ausente = o sistema gera uma, legível e forte, e mostra uma vez. */
  senha: z.string().min(1).max(200).optional(),
});
const Id = new ParseUUIDPipe();

/** Papéis que podem usar a tela da portaria. */
const PAPEIS_DA_PORTARIA = ['PORTEIRO', 'SINDICO', 'ADMIN_CONDOMINIO'] as const;

@Controller('condominios/:condominioId/portaria')
export class PortariaController {
  constructor(private readonly cond: CondominioService) {}

  /** Quem pode entrar na tela da portaria, e quem ainda não tem senha. */
  @Get('usuarios')
  listar(@Param('condominioId', Id) cid: string, @UsuarioAtual() u: UsuarioAutenticado) {
    return this.cond.ler(cid, u, async (tx, p) => {
      exigirGestao(p);
      const [papeis, senhas] = await Promise.all([
        tx.papelDoUsuario.findMany({
          where: { condominioId: cid, papel: { in: [...PAPEIS_DA_PORTARIA] }, usuario: { situacao: 'ATIVO' } },
          include: { usuario: { select: { id: true, nome: true, email: true } } },
        }),
        tx.senhaDaPortaria.findMany({ where: { condominioId: cid }, select: { usuarioId: true, atualizadoEm: true } }),
      ]);
      const quando = new Map(senhas.map((x) => [x.usuarioId, x.atualizadoEm]));
      // Uma pessoa pode ser síndico E porteiro: aqui ela aparece uma vez.
      const porUsuario = new Map<string, { id: string; nome: string; email: string; papeis: string[]; senhaDefinidaEm: Date | null }>();
      for (const papel of papeis) {
        const atual = porUsuario.get(papel.usuarioId);
        if (atual != null) {
          atual.papeis.push(papel.papel);
          continue;
        }
        porUsuario.set(papel.usuarioId, {
          id: papel.usuario.id,
          nome: papel.usuario.nome,
          email: papel.usuario.email,
          papeis: [papel.papel],
          senhaDefinidaEm: quando.get(papel.usuarioId) ?? null,
        });
      }
      return [...porUsuario.values()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    });
  }

  /**
   * Define (ou troca) a senha da portaria de uma pessoa. Sem `senha` no corpo,
   * o sistema gera uma legível e a devolve UMA vez — depois dela, só o hash.
   */
  @Put('usuarios/:usuarioId/senha')
  definirSenha(
    @Param('condominioId', Id) cid: string,
    @Param('usuarioId', Id) usuarioId: string,
    @Body() corpo: unknown,
    @UsuarioAtual() u: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    const d = validar(senhaSchema, corpo);
    return this.cond.alterarCadastros(cid, u, async (tx, p, versaoNova) => {
      exigirGestao(p);
      const papel = await tx.papelDoUsuario.findFirst({
        where: { usuarioId, condominioId: cid, papel: { in: [...PAPEIS_DA_PORTARIA] } },
        include: { usuario: { select: { nome: true, email: true, situacao: true } } },
      });
      if (papel == null) {
        throw new NotFoundException({
          codigo: 'SEM_PAPEL_DE_PORTARIA',
          mensagem: 'Esta pessoa não é porteiro, síndico nem administrador deste condomínio.',
        });
      }
      if (papel.usuario.situacao !== 'ATIVO') {
        throw new BadRequestException({ codigo: 'USUARIO_INATIVO', mensagem: 'Esta pessoa não está ativa.' });
      }

      // Senha gerada é mostrada uma vez; escolhida passa pela mesma política
      // da senha de conta (mínimo 10, nada óbvio, nada sequencial).
      const gerada = d.senha == null;
      const senha = d.senha ?? senhaDaPortariaGerada();
      if (!gerada) {
        const politica = checkPasswordPolicy(senha, { email: papel.usuario.email, fullName: papel.usuario.nome });
        if (!politica.valid) {
          throw new BadRequestException({ codigo: 'SENHA_FRACA', mensagem: politica.problems.join(' ') });
        }
      }
      const senhaHash = await hashPassword(senha);
      await tx.senhaDaPortaria.upsert({
        where: { usuarioId_condominioId: { usuarioId, condominioId: cid } },
        create: { usuarioId, condominioId: cid, senhaHash, definidaPor: u.id },
        update: { senhaHash, definidaPor: u.id },
      });
      await versaoNova();
      await auditar(tx, {
        acao: 'SENHA_DA_PORTARIA_DEFINIDA',
        condominioId: cid,
        autorId: u.id,
        entidade: 'usuario',
        entidadeId: usuarioId,
        // Nunca a senha, nem o hash: só o fato.
        depois: { gerada },
        ip: req.ip ?? null,
      });
      return { usuarioId, nome: papel.usuario.nome, ...(gerada ? { senha } : {}) };
    });
  }

  /** Revoga o acesso à portaria sem mexer na conta da pessoa. */
  @Delete('usuarios/:usuarioId/senha')
  revogarSenha(
    @Param('condominioId', Id) cid: string,
    @Param('usuarioId', Id) usuarioId: string,
    @UsuarioAtual() u: UsuarioAutenticado,
    @Req() req: Request,
  ) {
    return this.cond.alterarCadastros(cid, u, async (tx, p, versaoNova) => {
      exigirGestao(p);
      const r = await tx.senhaDaPortaria.deleteMany({ where: { usuarioId, condominioId: cid } });
      if (r.count === 0) throw new NotFoundException({ codigo: 'SEM_SENHA', mensagem: 'Esta pessoa não tinha senha de portaria.' });
      await versaoNova();
      await auditar(tx, {
        acao: 'SENHA_DA_PORTARIA_REVOGADA',
        condominioId: cid,
        autorId: u.id,
        entidade: 'usuario',
        entidadeId: usuarioId,
        ip: req.ip ?? null,
      });
      return { revogada: true };
    });
  }
}
