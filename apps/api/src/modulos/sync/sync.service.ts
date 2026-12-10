import { createHash } from 'node:crypto';

import { BadRequestException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import {
  type Cadastros,
  type ConteudoDoDesafio,
  type ConteudoDoPacote,
  type Evento,
  type RespostaDeInscricao,
  VALIDADE_DO_DESAFIO_MS,
  assinar,
  chavePublicaValida,
  configuracaoLocalSchema,
  verificar,
} from '@sg/protocolo';

import { auditar } from '../../nucleo/banco/auditoria.js';
import { BancoService } from '../../nucleo/banco/banco.service.js';
import { CONFIG, type Config } from '../../nucleo/config.js';

/** Padrões aprovados na Fase 1 (cache de 7 dias, emergência de 20 min...). */
const CONFIGURACAO_PADRAO = {
  diasMaximosSemSincronizar: 7,
  visitantesPermitidos: true,
  vagasDeVisitante: 2,
  minutosDoModoEmergencia: 20,
  limitesDeConfianca: { alta: 0.9, media: 0.7 },
};

export interface ServidorAutenticado {
  readonly id: string;
  readonly condominioId: string;
}

const recusado = () => new UnauthorizedException({ codigo: 'INSCRICAO_RECUSADA', mensagem: 'Token de instalação inválido, vencido ou já usado.' });

@Injectable()
export class SyncService {
  constructor(
    private readonly banco: BancoService,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  /**
   * Primeira conexão de um servidor local: troca o token de uso único pela
   * chave pública do servidor. Depois disso, só a chave vale.
   */
  async inscrever(token: string, chavePublica: string, ip: string | null): Promise<RespostaDeInscricao> {
    if (!chavePublicaValida(chavePublica)) throw new BadRequestException({ codigo: 'CHAVE_INVALIDA', mensagem: 'Chave pública inválida.' });
    const tokenHash = createHash('sha256').update(token).digest('base64url');
    return this.banco.comPlataforma('inscrição de servidor local (condomínio ainda desconhecido)', async (tx) => {
      const insc = await tx.tokenDeInscricao.findUnique({ where: { tokenHash }, include: { servidorLocal: true } });
      if (insc == null || insc.usadoEm != null || insc.expiraEm <= new Date()) throw recusado();
      if (insc.servidorLocal.revogadoEm != null || insc.servidorLocal.chavePublica != null) throw recusado();
      // Condicional: dois pedidos simultâneos com o mesmo token — só um passa.
      const r = await tx.tokenDeInscricao.updateMany({ where: { id: insc.id, usadoEm: null }, data: { usadoEm: new Date() } });
      if (r.count !== 1) throw recusado();
      await tx.servidorLocal.update({ where: { id: insc.servidorLocalId }, data: { chavePublica, inscritoEm: new Date() } });
      await auditar(tx, { acao: 'SERVIDOR_LOCAL_INSCRITO', condominioId: insc.condominioId, entidade: 'servidor_local', entidadeId: insc.servidorLocalId, ip });
      return { servidorLocalId: insc.servidorLocalId, condominioId: insc.condominioId, chavePublicaDaNuvem: this.config.NUVEM_CHAVE_PUBLICA };
    });
  }

  /** Confere a resposta ao desafio. `null` = recusar a conexão. */
  async autenticar(nonceEnviado: string, r: ConteudoDoDesafio & { assinatura: string }): Promise<ServidorAutenticado | null> {
    if (r.nonce !== nonceEnviado) return null;
    const em = Date.parse(r.em);
    if (!Number.isFinite(em) || Math.abs(Date.now() - em) > VALIDADE_DO_DESAFIO_MS) return null;
    const s = await this.banco.comPlataforma('autenticar servidor local', (tx) =>
      tx.servidorLocal.findUnique({ where: { id: r.servidorLocalId }, select: { id: true, condominioId: true, chavePublica: true, revogadoEm: true } }),
    );
    if (s == null || s.chavePublica == null || s.revogadoEm != null) return null;
    const conteudo: ConteudoDoDesafio = { servidorLocalId: r.servidorLocalId, nonce: r.nonce, em: r.em };
    if (!verificar(s.chavePublica, 'sg/desafio/v1', conteudo, r.assinatura)) return null;
    return { id: s.id, condominioId: s.condominioId };
  }

  async registrarContato(s: ServidorAutenticado, versaoDoSoftware: string | null): Promise<void> {
    await this.banco.comCondominio(s.condominioId, (tx) =>
      tx.servidorLocal.update({
        where: { id: s.id },
        data: { ultimoContatoEm: new Date(), ...(versaoDoSoftware != null ? { versaoDoSoftware } : {}) },
      }),
    );
  }

  /** Pacote assinado com os cadastros atuais, ou `null` se o servidor já tem esta versão. */
  async pacoteSeNecessario(s: ServidorAutenticado, versaoQueOServidorTem: number): Promise<(ConteudoDoPacote & { assinatura: string }) | null> {
    const c = await this.banco.comCondominio(s.condominioId, (tx) => tx.condominio.findUniqueOrThrow({ where: { id: s.condominioId } }));
    if (c.versaoDosCadastros <= versaoQueOServidorTem) return null;
    // Configuração salva inválida não vai para o portão: usa os padrões aprovados.
    const salva = configuracaoLocalSchema.safeParse({ ...CONFIGURACAO_PADRAO, ...(c.configuracao as object) });
    const cadastros: Cadastros = {
      condominio: { id: c.id, nome: c.nome, fuso: c.fuso },
      configuracao: salva.success ? salva.data : CONFIGURACAO_PADRAO,
      veiculos: [],
      liberacoesDeVisitante: [],
    };
    const conteudo: ConteudoDoPacote = {
      servidorLocalId: s.id,
      condominioId: s.condominioId,
      versao: c.versaoDosCadastros,
      geradoEm: new Date().toISOString(),
      cadastros,
    };
    return { ...conteudo, assinatura: assinar(this.config.NUVEM_CHAVE_PRIVADA, 'sg/pacote/v1', conteudo) };
  }

  async confirmarPacote(s: ServidorAutenticado, versao: number): Promise<void> {
    await this.banco.comCondominio(s.condominioId, (tx) =>
      tx.servidorLocal.updateMany({ where: { id: s.id, versaoAplicada: { lt: versao } }, data: { versaoAplicada: versao } }),
    );
  }

  /**
   * Grava o lote. Reenvio do mesmo id não duplica (ON CONFLICT DO NOTHING).
   * Devolve os ids que agora estão gravados, para o servidor local apagar do outbox.
   */
  async gravarEventos(s: ServidorAutenticado, eventos: readonly Evento[]): Promise<string[]> {
    await this.banco.comCondominio(s.condominioId, (tx) =>
      tx.eventoRecebido.createMany({
        data: eventos.map((e) => ({
          id: e.id,
          condominioId: s.condominioId,
          servidorLocalId: s.id,
          tipo: e.tipo,
          ocorridoEm: new Date(e.ocorridoEm),
          dados: e.dados as object,
        })),
        skipDuplicates: true,
      }),
    );
    return eventos.map((e) => e.id);
  }
}
