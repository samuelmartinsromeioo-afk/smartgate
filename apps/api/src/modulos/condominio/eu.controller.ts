import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';

import { BancoService } from '../../nucleo/banco/banco.service.js';
import { UsuarioAtual, type UsuarioAutenticado } from '../../nucleo/http/guardas.js';
import { validar } from '../../nucleo/http/validar.js';
import { PushService } from '../avisos/push.service.js';
import { AVISOS_OPCIONAIS } from './notificacoes.js';

const filtroSchema = z.object({ naoLidas: z.enum(['true', 'false']).optional() });

/** Avisos que a pessoa pode desligar (§17). O resto não se desliga. */
const preferenciasSchema = z.object(
  Object.fromEntries(AVISOS_OPCIONAIS.map((a) => [a, z.boolean()])) as Record<(typeof AVISOS_OPCIONAIS)[number], z.ZodBoolean>,
).partial();

const dispositivoSchema = z.object({
  plataforma: z.enum(['ANDROID', 'IOS', 'WEB']),
  /**
   * Identificador do aparelho no serviço de push. Em Web Push é a URL do
   * `endpoint` que o navegador devolveu; em FCM/APNs, o token do serviço. Só
   * vale lá dentro; não identifica a pessoa fora dele.
   */
  token: z.string().min(20).max(500),
  /**
   * Chaves do Web Push (RFC 8291), como vêm de `PushSubscription.toJSON()`.
   * Sem elas não dá para cifrar, e sem cifrar não se manda nada: a mensagem é
   * fim a fim entre a API e o aparelho.
   */
  p256dh: z.string().min(80).max(200).optional(),
  auth: z.string().min(16).max(40).optional(),
});

/**
 * O que é do próprio usuário, em todos os condomínios dele. A consulta é
 * sempre filtrada pelo id do usuário da sessão.
 */
@Controller('eu')
export class EuController {
  constructor(
    private readonly banco: BancoService,
    private readonly push: PushService,
  ) {}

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

  /** Quais avisos esta pessoa recebe. O que não aparece aqui é ligado. */
  @Get('preferencias')
  preferencias(@UsuarioAtual() u: UsuarioAutenticado) {
    return this.banco.comPlataforma('ler as próprias preferências de aviso', async (tx) => {
      const p = await tx.usuario.findUniqueOrThrow({ where: { id: u.id }, select: { preferenciasDeAviso: true } });
      const salvas = typeof p.preferenciasDeAviso === 'object' && p.preferenciasDeAviso !== null && !Array.isArray(p.preferenciasDeAviso)
        ? (p.preferenciasDeAviso as Record<string, unknown>)
        : {};
      // Ausente = ligado: ninguém deixa de ser avisado por não ter mexido aqui.
      return Object.fromEntries(AVISOS_OPCIONAIS.map((a) => [a, salvas[a] !== false]));
    });
  }

  @Put('preferencias')
  salvarPreferencias(@Body() corpo: unknown, @UsuarioAtual() u: UsuarioAutenticado) {
    const d = validar(preferenciasSchema, corpo);
    return this.banco.comPlataforma('salvar as próprias preferências de aviso', async (tx) => {
      const atual = await tx.usuario.findUniqueOrThrow({ where: { id: u.id }, select: { preferenciasDeAviso: true } });
      const base = typeof atual.preferenciasDeAviso === 'object' && atual.preferenciasDeAviso !== null && !Array.isArray(atual.preferenciasDeAviso)
        ? (atual.preferenciasDeAviso as Record<string, unknown>)
        : {};
      const depois = { ...base, ...d };
      await tx.usuario.update({ where: { id: u.id }, data: { preferenciasDeAviso: depois } });
      return Object.fromEntries(AVISOS_OPCIONAIS.map((a) => [a, depois[a] !== false]));
    });
  }

  /**
   * Chave pública do servidor para o navegador criar a inscrição de push.
   *
   * Pública mesmo: ela vai dentro de toda inscrição e não dá acesso a nada.
   * `null` quando o push não está configurado — o aplicativo então nem pede
   * permissão de notificação, em vez de pedir e não entregar nada.
   */
  @Get('push/chave')
  chaveDePush() {
    return { chave: this.push.chavePublica };
  }

  /** Registra o aparelho para aviso por push. */
  @Post('dispositivos')
  registrarDispositivo(@Body() corpo: unknown, @UsuarioAtual() u: UsuarioAutenticado) {
    const d = validar(dispositivoSchema, corpo);
    if (d.plataforma === 'WEB' && (d.p256dh == null || d.auth == null)) {
      throw new BadRequestException({
        codigo: 'INSCRICAO_INCOMPLETA',
        mensagem: 'Um aparelho WEB precisa das chaves p256dh e auth da inscrição.',
      });
    }
    return this.banco.comPlataforma('registrar o próprio aparelho', async (tx) => {
      // O mesmo aparelho pode trocar de dono (celular que mudou de pessoa), e
      // as chaves mudam quando o navegador renova a inscrição.
      const dados = {
        usuarioId: u.id,
        plataforma: d.plataforma,
        chaveP256dh: d.p256dh ?? null,
        chaveAuth: d.auth ?? null,
        falhas: 0,
        ultimoUsoEm: new Date(),
      };
      const r = await tx.dispositivo.upsert({
        where: { token: d.token },
        create: { ...dados, token: d.token },
        update: dados,
        select: { id: true, plataforma: true, criadoEm: true },
      });
      return r;
    });
  }

  @Delete('dispositivos')
  @HttpCode(204)
  async esquecerDispositivo(@Body() corpo: unknown, @UsuarioAtual() u: UsuarioAutenticado): Promise<void> {
    const d = validar(dispositivoSchema.pick({ token: true }), corpo);
    await this.banco.comPlataforma('esquecer o próprio aparelho', (tx) =>
      tx.dispositivo.deleteMany({ where: { token: d.token, usuarioId: u.id } }),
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
