import {
  type DadosDeAcesso,
  type Evento,
  dadosDeAcessoSchema,
  dadosDeEstadoDoEquipamentoSchema,
  dadosDeEstadoDoPortaoSchema,
  dadosDeOperacaoManualSchema,
} from '@sg/protocolo';

import type { Tx } from '../../nucleo/banco/banco.service.js';
import type { Cifra } from '../../nucleo/seguranca/cifra.js';
import { notificar } from '../condominio/notificacoes.js';
import { hashDaPlaca } from '../condominio/placas.js';

const SENTIDO = { ENTRADA: 'entrou', SAIDA: 'saiu' } as const;

/** Motivos que indicam placa clonada: cor/tipo diferente do cadastro, ou a
 *  mesma placa em dois portões quase junto (um carro não está em dois lugares). */
const CLONE = ['COR_DIVERGENTE', 'CATEGORIA_DIVERGENTE', 'PLACA_EM_DOIS_PORTOES'];

/** Indícios que o reconhecimento levanta e que uma pessoa precisa olhar. */
const FRAUDE: Record<string, string> = {
  POSSIVEL_CARONA: 'Possível carona no portão',
  TENTATIVAS_REPETIDAS: 'Tentativas repetidas no portão',
  AMBIGUIDADE_ENTRE_QUADROS: 'Placa possivelmente adulterada',
};

/**
 * O evento bruto guarda tudo, MENOS a placa legível: ela vira índice cego.
 * A placa cifrada fica só no histórico de acessos.
 */
export function dadosSemPlaca(e: Evento, cifra: Cifra): Record<string, unknown> {
  const { placa, ...resto } = e.dados as { placa?: unknown };
  return typeof placa === 'string' ? { ...resto, placaHash: hashDaPlaca(cifra, placa) } : resto;
}

/**
 * Evento `acesso` vira linha no histórico (somente inserção) e, se for o
 * caso, avisos: ao morador que pediu ("avise quando o carro entrar") e à
 * gestão quando há indício de placa clonada.
 * Evento malformado não entra no histórico; continua no bruto, para análise.
 */
export async function projetarAcessos(tx: Tx, condominioId: string, servidorLocalId: string, eventos: readonly Evento[], cifra: Cifra): Promise<void> {
  const acessos: { e: Evento; d: DadosDeAcesso }[] = [];
  for (const e of eventos) {
    if (e.tipo !== 'acesso') continue;
    const r = dadosDeAcessoSchema.safeParse(e.dados);
    if (r.success) acessos.push({ e, d: r.data });
  }
  if (acessos.length === 0) return;

  // Só os que ainda não estavam: reenvio não gera aviso duplicado.
  const ja = new Set((await tx.eventoDeAcesso.findMany({ where: { id: { in: acessos.map((a) => a.e.id) } }, select: { id: true } })).map((x) => x.id));
  const novos = acessos.filter((a) => !ja.has(a.e.id));
  if (novos.length === 0) return;

  await tx.eventoDeAcesso.createMany({
    data: novos.map(({ e, d }) => ({
      id: e.id,
      condominioId,
      servidorLocalId,
      portaoId: d.portaoId,
      sentido: d.sentido,
      ocorridoEm: new Date(e.ocorridoEm),
      placaCifrada: d.placa ? cifra.cifrar(d.placa) : null,
      placaHash: d.placa ? hashDaPlaca(cifra, d.placa) : null,
      confianca: d.confianca,
      corLida: d.cor,
      categoriaLida: d.categoria,
      tipo: d.tipo,
      acao: d.acao,
      motivos: d.motivos,
      unidadeId: d.unidadeId,
      autorizacaoId: d.autorizacaoId,
      versaoDoPacote: d.versaoDoPacote,
      camera: d.camera ?? null,
      estadoDoPortao: d.estadoDoPortao ?? null,
    })),
    skipDuplicates: true,
  });

  for (const { e, d } of novos) {
    const quando = new Date(e.ocorridoEm).toISOString();
    const passou = d.acao === 'ABRIR' || d.acao === 'REGISTRAR';
    if (passou && d.tipo === 'MORADOR' && d.autorizacaoId) {
      const avisos = await tx.avisoDeVeiculo.findMany({ where: { veiculoId: d.autorizacaoId }, select: { usuarioId: true } });
      await notificar(tx, {
        condominioId,
        usuarios: avisos.map((a) => a.usuarioId),
        tipo: 'VEICULO_PASSOU',
        titulo: `Veículo ${d.placa ?? ''} ${SENTIDO[d.sentido]}`,
        corpo: `O veículo ${d.placa ?? ''} ${SENTIDO[d.sentido]} às ${quando}.`,
        dados: { eventoId: e.id, veiculoId: d.autorizacaoId },
      });
    }
    if (passou && d.tipo === 'VISITANTE' && d.autorizacaoId) {
      const l = await tx.liberacaoDeVisitante.findUnique({ where: { id: d.autorizacaoId }, select: { criadoPor: true, avisarMorador: true } });
      if (l?.avisarMorador) {
        await notificar(tx, {
          condominioId,
          usuarios: [l.criadoPor],
          tipo: 'VISITANTE_PASSOU',
          titulo: `Seu visitante ${SENTIDO[d.sentido]}`,
          corpo: `O visitante de placa ${d.placa ?? ''} ${SENTIDO[d.sentido]} às ${quando}.`,
          dados: { eventoId: e.id, liberacaoId: d.autorizacaoId },
        });
      }
    }
    if (d.motivos.some((m) => CLONE.includes(m.codigo))) {
      await notificar(tx, {
        condominioId,
        papeis: ['SINDICO', 'ADMIN_CONDOMINIO', 'PORTEIRO'],
        prioridade: 'ALTA',
        tipo: 'POSSIVEL_CLONE',
        titulo: 'Possível placa clonada',
        corpo: `A placa ${d.placa ?? ''} foi lida num veículo diferente do cadastrado (${d.motivos.map((m) => m.mensagem).join(' ')})`,
        dados: { eventoId: e.id },
      });
    }
    // Fase 4: o que o reconhecimento viu comparando uma passagem com as
    // outras. Não barra ninguém sozinho; serve para alguém olhar.
    const suspeita = d.motivos.find((m) => FRAUDE[m.codigo] != null);
    if (suspeita != null) {
      await notificar(tx, {
        condominioId,
        papeis: ['SINDICO', 'ADMIN_CONDOMINIO', 'PORTEIRO'],
        prioridade: 'ALTA',
        tipo: 'SUSPEITA_NO_PORTAO',
        titulo: FRAUDE[suspeita.codigo] as string,
        corpo: `${suspeita.mensagem} (placa ${d.placa ?? 'não lida'}, ${SENTIDO[d.sentido]} às ${quando})`,
        dados: { eventoId: e.id, codigo: suspeita.codigo },
      });
    }
  }
}

/** Ocorrências de portão que uma pessoa precisa ver, com título em português. */
const PORTAO: Record<string, string> = {
  PORTAO_TRAVADO: 'Portão travado',
  ABERTURA_NAO_CONFIRMADA: 'O portão não confirmou a abertura',
  PORTAO_ABERTO_DEMAIS: 'Portão aberto há tempo demais',
  PULSO_FALHOU: 'A controladora do portão não aceitou o comando',
  PULSOS_DEMAIS: 'Comandos demais no portão',
  CENTRAL_EM_FALHA: 'A central do portão está em falha',
  BORDA_ACIONADA: 'Borda de segurança do portão acionada',
  EMERGENCIA_ACIONADA: 'Dispositivo de emergência do portão acionado',
  OPERACAO_MANUAL: 'Portão sendo operado manualmente',
  PORTAO_BLOQUEADO: 'Portão bloqueado',
  MUDOU_DE_ESTADO: 'Portão em estado que exige atenção',
};

const EQUIPAMENTO: Record<string, string> = {
  CONTROLADORA: 'controladora do portão',
  CAMERA: 'câmera',
  MOTOR_DE_LEITURA: 'serviço de reconhecimento',
  SERVIDOR: 'servidor local',
};

/** Operações manuais que a gestão precisa saber na hora. */
const MANUAL_URGENTE = ['ABRIR_PORTAO', 'BLOQUEAR_PORTAO', 'LIBERAR_PLACA'];

const MANUAL: Record<string, string> = {
  ABRIR_PORTAO: 'Portão aberto manualmente',
  BLOQUEAR_PORTAO: 'Portão bloqueado na portaria',
  LIBERAR_PORTAO: 'Portão liberado na portaria',
  LIMPAR_FALHA: 'Falha do portão encerrada por pessoa',
  BLOQUEAR_PLACA: 'Placa bloqueada na portaria',
  LIBERAR_PLACA: 'Placa liberada na portaria',
};

/**
 * Eventos de equipamento e de operação manual (Fase 5) viram AVISO para quem
 * cuida do condomínio. Eles já estão inteiros no evento bruto; aqui só se
 * decide o que tira alguém do sono.
 *
 * Receba só os eventos NOVOS: reenvio não pode gerar aviso repetido.
 */
export async function projetarEquipamentos(tx: Tx, condominioId: string, eventos: readonly Evento[], cifra: Cifra): Promise<void> {
  const gestao = ['SINDICO', 'ADMIN_CONDOMINIO', 'PORTEIRO'] as const;
  for (const e of eventos) {
    const quando = new Date(e.ocorridoEm).toISOString();

    if (e.tipo === 'estado_do_portao') {
      const r = dadosDeEstadoDoPortaoSchema.safeParse(e.dados);
      if (!r.success || r.data.gravidade !== 'ALERTA') continue;
      await notificar(tx, {
        condominioId,
        papeis: gestao,
        prioridade: 'ALTA',
        tipo: 'PORTAO',
        titulo: PORTAO[r.data.codigo] ?? 'Ocorrência no portão',
        corpo: `${r.data.mensagem} (estado ${r.data.estado}, às ${quando})`,
        dados: { eventoId: e.id, portaoId: r.data.portaoId, codigo: r.data.codigo, estado: r.data.estado },
      });
      continue;
    }

    if (e.tipo === 'estado_do_equipamento') {
      const r = dadosDeEstadoDoEquipamentoSchema.safeParse(e.dados);
      if (!r.success || r.data.situacao === 'NORMAL') continue;
      await notificar(tx, {
        condominioId,
        papeis: gestao,
        prioridade: 'ALTA',
        tipo: 'EQUIPAMENTO',
        titulo: `Problema na ${EQUIPAMENTO[r.data.equipamento] ?? 'instalação'}`,
        corpo: `${r.data.nome}: ${r.data.mensagem} (às ${quando})`,
        dados: { eventoId: e.id, equipamento: r.data.equipamento, nome: r.data.nome, situacao: r.data.situacao },
      });
      continue;
    }

    if (e.tipo === 'operacao_manual') {
      const r = dadosDeOperacaoManualSchema.safeParse(e.dados);
      if (!r.success) continue;
      // A placa chega cifrável no campo próprio; no aviso ela aparece para
      // quem tem acesso à gestão, como no histórico.
      const placa = r.data.placa;
      await notificar(tx, {
        condominioId,
        papeis: gestao,
        prioridade: MANUAL_URGENTE.includes(r.data.acao) ? 'ALTA' : 'NORMAL',
        tipo: 'OPERACAO_MANUAL',
        titulo: MANUAL[r.data.acao] ?? 'Operação manual no portão',
        corpo: `${r.data.quem}: ${r.data.motivo}${placa != null ? ` (placa ${placa})` : ''} — às ${quando}`,
        dados: {
          eventoId: e.id,
          acao: r.data.acao,
          portaoId: r.data.portaoId ?? null,
          quem: r.data.quem,
          ...(placa != null ? { placaHash: hashDaPlaca(cifra, placa) } : {}),
        },
      });
    }
  }
}
