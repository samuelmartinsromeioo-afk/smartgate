/**
 * Contingência: o que o condomínio pode fazer sem internet.
 *
 * O prompt mestre (§11) exige que síndico e porteiro possam bloquear ou
 * liberar um veículo DIRETO no servidor local enquanto a internet estiver
 * fora, e que o portão possa ser bloqueado para manutenção. Tudo o que é
 * decidido aqui:
 *
 *  - tem prazo (`validoAte`): permissão sem validade é permissão esquecida;
 *  - tem quem e por quê, sempre;
 *  - vira evento `operacao_manual` para a nuvem, e espera na fila se preciso;
 *  - fica no banco local, então sobrevive a falta de luz e a reinício.
 *
 * Privacidade: a placa vai no campo `placa` do evento, que a nuvem cifra. O
 * `motivo` é texto livre escrito por pessoa e vai em claro — por isso ele é
 * conferido aqui e recusado se parecer com uma placa.
 */

import type { ACOES_MANUAIS } from '@sg/protocolo';
import { normalizarPlaca, type OrdemLocalDaPlaca } from '@sg/regras';

import type { PrismaClient } from '../gerado/prisma/index.js';
import type { Agente } from './agente.js';
import { uuidv7 } from './uuidv7.js';

/** Prazo padrão e teto de uma ordem local. */
export const HORAS_PADRAO = 12;
export const HORAS_MAXIMAS = 72;

const PARECE_PLACA = /[A-Z]{3}[-\s]?(?:[0-9]{4}|[0-9][A-Z][0-9]{2})/i;

export type AcaoManual = (typeof ACOES_MANUAIS)[number];

export class ErroDeOperacao extends Error {}

/**
 * Motivo é escrito por pessoa e gravado em claro: não pode levar placa.
 * Exportado para ter teste próprio — é a trava de privacidade da Fase 5 no
 * único lugar do sistema onde entra texto digitado por gente.
 */
export function conferirMotivo(motivo: string): string {
  const texto = motivo.trim();
  if (texto.length < 3) throw new ErroDeOperacao('escreva o motivo (pelo menos 3 letras).');
  if (texto.length > 300) throw new ErroDeOperacao('motivo muito longo (máximo 300 caracteres).');
  if (PARECE_PLACA.test(texto)) {
    throw new ErroDeOperacao('o motivo não pode conter placa: ela é gravada em claro no histórico. Escreva só o porquê.');
  }
  return texto;
}

export function conferirPlaca(placa: string): string {
  const r = normalizarPlaca(placa);
  if (!r.valida) throw new ErroDeOperacao('placa fora do formato brasileiro.');
  return r.canonica;
}

export function conferirHoras(horas: number): number {
  if (!Number.isFinite(horas) || horas <= 0) throw new ErroDeOperacao('o prazo tem que ser maior que zero.');
  if (horas > HORAS_MAXIMAS) throw new ErroDeOperacao(`o prazo máximo de uma ordem local é ${HORAS_MAXIMAS} h.`);
  return horas;
}

/**
 * Só isto do agente é usado aqui: pôr evento na fila. Tipar o mínimo quebra a
 * dependência circular com o agente (que, por sua vez, consulta as ordens
 * locais para decidir) e deixa o teste rodar sem canal nenhum.
 */
export interface RegistradorDeOperacoes {
  registrarEvento(
    tipo: 'operacao_manual' | 'estado_do_equipamento',
    dados: Record<string, unknown>,
    ocorridoEm?: Date,
  ): Promise<string>;
}

export class Contingencia {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly agente: RegistradorDeOperacoes,
    private readonly log: (msg: string) => void = (m) => console.log(`[contingência] ${m}`),
  ) {}

  /** A ordem vigente para esta placa, se houver. É o que a decisão consulta. */
  async ordemVigente(placa: string | null, agora = new Date()): Promise<OrdemLocalDaPlaca | null> {
    if (placa == null) return null;
    const o = await this.prisma.ordemLocal.findFirst({
      where: { placa, revogadoEm: null, validoAte: { gt: agora } },
      // Mais recente vence: o porteiro pode corrigir a si mesmo.
      orderBy: { criadoEm: 'desc' },
      select: { acao: true, quem: true },
    });
    if (o == null) return null;
    return { acao: o.acao === 'BLOQUEAR' ? 'BLOQUEAR' : 'LIBERAR', quem: o.quem };
  }

  /** Bloqueia ou libera uma placa no servidor local, com prazo. */
  async ordenar(
    acao: 'BLOQUEAR' | 'LIBERAR',
    entrada: { placa: string; quem: string; motivo: string; horas?: number },
    agora = new Date(),
  ): Promise<{ placa: string; validoAte: Date; eventoId: string }> {
    const placa = conferirPlaca(entrada.placa);
    const motivo = conferirMotivo(entrada.motivo);
    const horas = conferirHoras(entrada.horas ?? HORAS_PADRAO);
    const quem = entrada.quem.trim().slice(0, 80);
    if (quem.length === 0) throw new ErroDeOperacao('informe quem está mandando.');
    const validoAte = new Date(agora.getTime() + horas * 3_600_000);

    await this.prisma.ordemLocal.create({ data: { id: uuidv7(agora.getTime()), placa, acao, motivo, quem, validoAte } });
    const eventoId = await this.agente.registrarEvento(
      'operacao_manual',
      {
        acao: acao === 'BLOQUEAR' ? 'BLOQUEAR_PLACA' : 'LIBERAR_PLACA',
        quem,
        motivo,
        placa,
        validoAte: validoAte.toISOString(),
        atendido: true,
      },
      agora,
    );
    this.log(`${acao === 'BLOQUEAR' ? 'bloqueio' : 'liberação'} local até ${validoAte.toISOString()} por ${quem}`);
    return { placa, validoAte, eventoId };
  }

  /** Cancela as ordens vigentes de uma placa. */
  async revogar(entrada: { placa: string; quem: string; motivo: string }, agora = new Date()): Promise<number> {
    const placa = conferirPlaca(entrada.placa);
    const motivo = conferirMotivo(entrada.motivo);
    const quem = entrada.quem.trim().slice(0, 80);
    const r = await this.prisma.ordemLocal.updateMany({
      where: { placa, revogadoEm: null, validoAte: { gt: agora } },
      data: { revogadoEm: agora },
    });
    if (r.count > 0) {
      await this.agente.registrarEvento('operacao_manual', { acao: 'LIBERAR_PLACA', quem, motivo, placa, atendido: true }, agora);
    }
    return r.count;
  }

  /** Ordens vigentes agora, para a portaria conferir. */
  async vigentes(agora = new Date()) {
    return this.prisma.ordemLocal.findMany({
      where: { revogadoEm: null, validoAte: { gt: agora } },
      orderBy: { criadoEm: 'desc' },
      take: 200,
    });
  }

  // --- bloqueio de portão -----------------------------------------------------

  /** Bloqueios de portão guardados; o runtime do portão lê isto ao subir. */
  async bloqueiosDePortao(): Promise<ReadonlyMap<string, { motivo: string; quem: string }>> {
    const linhas = await this.prisma.bloqueioDePortao.findMany();
    return new Map(linhas.map((b) => [b.portaoId, { motivo: b.motivo, quem: b.quem }]));
  }

  async bloquearPortao(portaoId: string, quem: string, motivo: string, agora = new Date()): Promise<void> {
    const texto = conferirMotivo(motivo);
    await this.prisma.bloqueioDePortao.upsert({
      where: { portaoId },
      create: { portaoId, motivo: texto, quem },
      update: { motivo: texto, quem, criadoEm: agora },
    });
    await this.agente.registrarEvento(
      'operacao_manual',
      { acao: 'BLOQUEAR_PORTAO', portaoId: portaoId === 'unico' ? null : portaoId, quem, motivo: texto, atendido: true },
      agora,
    );
  }

  async liberarPortao(portaoId: string, quem: string, motivo: string, agora = new Date()): Promise<void> {
    const texto = conferirMotivo(motivo);
    await this.prisma.bloqueioDePortao.deleteMany({ where: { portaoId } });
    await this.agente.registrarEvento(
      'operacao_manual',
      { acao: 'LIBERAR_PORTAO', portaoId: portaoId === 'unico' ? null : portaoId, quem, motivo: texto, atendido: true },
      agora,
    );
  }

  /**
   * Abertura feita à mão no portão (chave, botoeira, destravamento), registrada
   * depois por quem fez. O sistema não abriu nada: ele está anotando.
   */
  async registrarAberturaManual(
    entrada: { portaoId: string | null; quem: string; motivo: string },
    agora = new Date(),
  ): Promise<string> {
    const motivo = conferirMotivo(entrada.motivo);
    const quem = entrada.quem.trim().slice(0, 80);
    if (quem.length === 0) throw new ErroDeOperacao('informe quem abriu.');
    return this.agente.registrarEvento(
      'operacao_manual',
      { acao: 'ABRIR_PORTAO', portaoId: entrada.portaoId, quem, motivo, atendido: true },
      agora,
    );
  }
}

/**
 * Registro da partida do servidor (§11: "reinício controlado, recuperação
 * automática dos serviços, verificação de integridade do banco, alerta").
 *
 * Confere o banco, conta o que ficou na fila e avisa a nuvem que subiu. NÃO
 * reenvia comando de portão nenhum: um pulso depois de reiniciar abriria o
 * portão sem ninguém lá.
 */
export interface InventarioDoServidor {
  readonly cameras: readonly { nome: string; driver: string; sentido: 'ENTRADA' | 'SAIDA'; portaoId: string | null }[];
  readonly controladoras: readonly { nome: string; driver: string; verificado: boolean; portaoId: string | null; ativo: boolean }[];
  readonly segundaLeitura: boolean;
}

export async function registrarPartida(
  prisma: PrismaClient,
  agente: Pick<Agente, 'registrarEvento' | 'versaoAtual'>,
  versao: string,
  log: (msg: string) => void = (m) => console.log(`[partida] ${m}`),
  inventario?: InventarioDoServidor,
): Promise<{ pendentes: number; pacote: number }> {
  const [pendentes, pacote, identidade] = await Promise.all([
    prisma.outbox.count(),
    agente.versaoAtual(),
    prisma.identidade.findUniqueOrThrow({ where: { id: 1 } }),
  ]);
  const fora =
    identidade.ultimaSincronizacaoEm == null
      ? 'nunca sincronizou'
      : `último contato com a nuvem há ${Math.round((Date.now() - identidade.ultimaSincronizacaoEm.getTime()) / 60_000)} min`;
  log(`servidor subiu: pacote ${pacote}, ${pendentes} evento(s) na fila, ${fora}`);
  await agente.registrarEvento('estado_do_equipamento', {
    equipamento: 'SERVIDOR',
    nome: 'servidor-local',
    situacao: 'NORMAL',
    mensagem: `Servidor local subiu na versão ${versao} com ${pendentes} evento(s) ainda na fila e pacote ${pacote}.`,
  });

  // Inventário: §12.1 pede ver câmeras, controladoras e portões por
  // condomínio, com as versões. Só este servidor sabe o que está ligado nele.
  if (inventario != null) {
    await agente.registrarEvento('diagnostico', {
      problema: 'INVENTARIO',
      versaoDoSoftware: versao,
      cameras: inventario.cameras,
      controladoras: inventario.controladoras,
      segundaLeitura: inventario.segundaLeitura,
    });
  }
  return { pendentes, pacote };
}
