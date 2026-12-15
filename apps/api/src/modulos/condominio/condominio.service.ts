import { Inject, Injectable } from '@nestjs/common';

import { BancoService, type Tx } from '../../nucleo/banco/banco.service.js';
import { CONFIG, type Config } from '../../nucleo/config.js';
import type { UsuarioAutenticado } from '../../nucleo/http/guardas.js';
import { Cifra } from '../../nucleo/seguranca/cifra.js';
import { SyncHub } from '../sync/sync.hub.js';
import { VigilanciaService } from '../vigilancia/vigilancia.service.js';
import { type Perfil, SemAcessoAoCondominio, carregarPerfil } from './perfil.js';

/**
 * Porta de entrada de toda operação num condomínio:
 *  - abre a transação já no contexto do condomínio (RLS);
 *  - carrega o perfil do usuário ali;
 *  - em `alterarCadastros`, sobe a versão dos cadastros na MESMA transação e,
 *    depois de gravado, avisa os servidores locais conectados — o bloqueio de
 *    um veículo chega à portaria em segundos.
 */
@Injectable()
export class CondominioService {
  readonly cifra: Cifra;

  constructor(
    private readonly banco: BancoService,
    private readonly hub: SyncHub,
    private readonly vigilancia: VigilanciaService,
    @Inject(CONFIG) config: Config,
  ) {
    this.cifra = Cifra.daChave(config.CHAVE_DE_CIFRA);
  }

  /**
   * Tentativa de abrir condomínio alheio vira registro para a vigilância.
   *
   * Tem de ser FORA da transação do pedido: quando o 403 sobe, a transação é
   * desfeita, e um registro gravado lá dentro sumiria junto com ela.
   */
  private async aoNegar<T>(condominioId: string, u: UsuarioAutenticado, promessa: Promise<T>): Promise<T> {
    try {
      return await promessa;
    } catch (e: unknown) {
      if (e instanceof SemAcessoAoCondominio) await this.vigilancia.registrarTravessia(u.id, condominioId, null);
      throw e;
    }
  }

  ler<T>(condominioId: string, u: UsuarioAutenticado, fn: (tx: Tx, p: Perfil) => Promise<T>): Promise<T> {
    return this.aoNegar(
      condominioId,
      u,
      this.banco.comCondominio(condominioId, async (tx) => fn(tx, await carregarPerfil(tx, u, condominioId))),
    );
  }

  async alterarCadastros<T>(
    condominioId: string,
    u: UsuarioAutenticado,
    fn: (tx: Tx, p: Perfil, versaoNova: () => Promise<number>) => Promise<T>,
  ): Promise<T> {
    let mudou = false;
    const r = await this.aoNegar(condominioId, u, this.banco.comCondominio(condominioId, async (tx) => {
      const perfil = await carregarPerfil(tx, u, condominioId);
      let versao: number | null = null;
      const versaoNova = async () => {
        if (versao == null) {
          const c = await tx.condominio.update({
            where: { id: condominioId },
            data: { versaoDosCadastros: { increment: 1 } },
            select: { versaoDosCadastros: true },
          });
          versao = c.versaoDosCadastros;
          mudou = true;
        }
        return versao;
      };
      return fn(tx, perfil, versaoNova);
    }));
    if (mudou) this.hub.avisarMudanca(condominioId);
    return r;
  }
}
