import { Controller, ForbiddenException, Get, Param, ParseUUIDPipe, Req } from '@nestjs/common';
import type { Papel } from '@prisma/client';
import type { Request } from 'express';

import { BancoService } from '../../nucleo/banco/banco.service.js';
import { UsuarioAtual, type UsuarioAutenticado, temPapelNoCondominio } from '../../nucleo/http/guardas.js';
import { VigilanciaService } from '../vigilancia/vigilancia.service.js';

const GESTAO: readonly Papel[] = ['ADMIN_CONDOMINIO', 'SINDICO'];

/**
 * Rotas de UM condomínio. Duas travas independentes:
 *  1. o usuário precisa ter papel naquele condomínio (403 se não tiver);
 *  2. a leitura roda em comCondominio(id): mesmo que a trava 1 falhasse, o
 *     banco não devolveria linha de outro condomínio.
 */
@Controller('condominios/:condominioId')
export class CondominioController {
  constructor(
    private readonly banco: BancoService,
    private readonly vigilancia: VigilanciaService,
  ) {}

  @Get('eventos')
  eventos(@Param('condominioId', ParseUUIDPipe) condominioId: string, @UsuarioAtual() u: UsuarioAutenticado, @Req() req: Request) {
    this.exigir(u, condominioId, req);
    return this.banco.comCondominio(condominioId, (tx) =>
      tx.eventoRecebido.findMany({ where: { condominioId }, orderBy: { ocorridoEm: 'desc' }, take: 100 }),
    );
  }

  @Get('servidores-locais')
  servidores(@Param('condominioId', ParseUUIDPipe) condominioId: string, @UsuarioAtual() u: UsuarioAutenticado, @Req() req: Request) {
    this.exigir(u, condominioId, req);
    return this.banco.comCondominio(condominioId, (tx) =>
      tx.servidorLocal.findMany({ where: { condominioId }, select: { id: true, nome: true, ultimoContatoEm: true, versaoAplicada: true, revogadoEm: true } }),
    );
  }

  private exigir(u: UsuarioAutenticado, condominioId: string, req: Request): void {
    if (!temPapelNoCondominio(u, condominioId, GESTAO)) {
      // Fora do await de propósito: a resposta 403 não espera o registro, e
      // uma falha ao registrar não pode mudar a resposta.
      void this.vigilancia.registrarTravessia(u.id, condominioId, req.ip ?? null);
      throw new ForbiddenException({ codigo: 'SEM_PERMISSAO', mensagem: 'Você não tem acesso a este condomínio.' });
    }
  }
}
