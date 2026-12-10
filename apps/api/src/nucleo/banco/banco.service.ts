import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';

/** Cliente de transação: o que as funções de comCondominio/comPlataforma recebem. */
export type Tx = Prisma.TransactionClient;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Único ponto de acesso ao banco.
 *
 * Dados de condomínio só se leem dentro de `comCondominio(id, fn)`: a
 * transação recebe `sg.condominio = id`, e o PostgreSQL (RLS com FORCE) esconde
 * tudo que for de outro condomínio. `comPlataforma(motivo, fn)` abre a visão
 * global, para o painel da plataforma e para tarefas internas; o motivo é
 * obrigatório para que todo uso fique explícito no código.
 *
 * `global` dá acesso às tabelas SEM condomínio (usuários, sessões). Nelas o
 * RLS não se aplica; tabelas com condomínio continuam invisíveis por ele.
 */
@Injectable()
export class BancoService implements OnModuleInit, OnModuleDestroy {
  readonly global = new PrismaClient();

  async onModuleInit(): Promise<void> {
    await this.global.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.global.$disconnect();
  }

  comCondominio<T>(condominioId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
    if (!UUID.test(condominioId)) throw new Error('Id de condomínio inválido para o contexto do banco.');
    return this.global.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('sg.escopo', 'condominio', true), set_config('sg.condominio', ${condominioId}, true)`;
      return fn(tx);
    });
  }

  comPlataforma<T>(motivo: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
    if (motivo.trim().length < 3) throw new Error('Informe o motivo do acesso de plataforma.');
    return this.global.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('sg.escopo', 'plataforma', true), set_config('sg.condominio', '', true)`;
      return fn(tx);
    });
  }
}
