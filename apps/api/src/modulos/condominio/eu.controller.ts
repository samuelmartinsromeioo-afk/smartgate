import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';

import { BancoService } from '../../nucleo/banco/banco.service.js';
import { UsuarioAtual, type UsuarioAutenticado } from '../../nucleo/http/guardas.js';
import { validar } from '../../nucleo/http/validar.js';

const filtroSchema = z.object({ naoLidas: z.enum(['true', 'false']).optional() });

/**
 * O que é do próprio usuário, em todos os condomínios dele. A consulta é
 * sempre filtrada pelo id do usuário da sessão.
 */
@Controller('eu')
export class EuController {
  constructor(private readonly banco: BancoService) {}

  @Get('condominios')
  condominios(@UsuarioAtual() u: UsuarioAutenticado) {
    return this.banco.comPlataforma('listar os condomínios do próprio usuário', async (tx) => {
      const papeis = await tx.papelDoUsuario.findMany({
        where: { usuarioId: u.id, condominioId: { not: null } },
        select: { papel: true, condominio: { select: { id: true, nome: true } } },
      });
      const moradias = await tx.morador.findMany({
        where: { usuarioId: u.id, situacao: 'ATIVO' },
        select: { id: true, tipo: true, condominioId: true, unidade: { select: { id: true, bloco: true, numero: true, situacao: true } } },
      });
      const porCondominio = new Map<string, { id: string; nome: string; papeis: string[]; unidades: unknown[] }>();
      for (const p of papeis) {
        if (!p.condominio) continue;
        const c = porCondominio.get(p.condominio.id) ?? { ...p.condominio, papeis: [], unidades: [] };
        c.papeis.push(p.papel);
        porCondominio.set(c.id, c);
      }
      for (const m of moradias) porCondominio.get(m.condominioId)?.unidades.push({ moradorId: m.id, tipo: m.tipo, ...m.unidade });
      return [...porCondominio.values()];
    });
  }

  @Get('notificacoes')
  notificacoes(@Query() q: unknown, @UsuarioAtual() u: UsuarioAutenticado) {
    const f = validar(filtroSchema, q);
    return this.banco.comPlataforma('ler as próprias notificações', (tx) =>
      tx.notificacao.findMany({
        where: { usuarioId: u.id, ...(f.naoLidas === 'true' ? { lidaEm: null } : {}) },
        orderBy: [{ prioridade: 'asc' }, { criadaEm: 'desc' }],
        take: 100,
      }),
    );
  }

  @Post('notificacoes/:id/lida')
  @HttpCode(204)
  async marcarLida(@Param('id', ParseUUIDPipe) id: string, @UsuarioAtual() u: UsuarioAutenticado): Promise<void> {
    await this.banco.comPlataforma('marcar a própria notificação como lida', (tx) =>
      tx.notificacao.updateMany({ where: { id, usuarioId: u.id, lidaEm: null }, data: { lidaEm: new Date() } }),
    );
  }
}
