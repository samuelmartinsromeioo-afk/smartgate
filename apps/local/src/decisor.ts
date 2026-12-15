import type { Cadastros, DadosDeAcesso } from '@sg/protocolo';
import {
  type CategoriaDeVeiculo,
  type Decisao,
  type Leitura,
  type Motivo,
  type OrdemLocalDaPlaca,
  type Sentido,
  decidirAcesso,
  horaLocal,
  normalizarPlaca,
} from '@sg/regras';

/** O que chega da câmera (ou do simulador) numa passagem. */
export interface LeituraDoPortao {
  readonly portaoId: string | null;
  readonly sentido: Sentido;
  readonly camera: Leitura | null;
  /** Segunda opinião (reconhecimento no servidor). */
  readonly servidor: Leitura | null;
  readonly cor: string | null;
  readonly corConfiavel: boolean;
  readonly categoria: CategoriaDeVeiculo | null;
  readonly viaturaDetectada: boolean;
  readonly portaoApto: boolean;
  /**
   * Observações do reconhecimento sobre esta passagem (Fase 4): qualidade da
   * captura, divergência entre quadros, carona, dois portões, insistência.
   * Qualquer uma delas é dúvida e leva o caso à portaria.
   */
  readonly alertas?: readonly Motivo[];
  /** De onde saiu a leitura, para medir a instalação. Não decide nada. */
  readonly nomeDaCamera?: string;
  /** Estado do portão agora, para o histórico (§12.2). Não decide nada. */
  readonly estadoDoPortao?: string | null;
  readonly quadros?: number;
  readonly quadrosLegiveis?: number;
}

export interface EstadoLocal {
  readonly ultimoSentidoDaPlaca: Sentido | null;
  readonly visitantesDentro: number;
  /** Último contato confirmado com a nuvem (null = nunca). */
  readonly ultimaSincronizacaoEm: Date | null;
  /**
   * Ordem dada por pessoa no próprio servidor local para esta placa (Fase 5):
   * bloqueio ou liberação feitos na portaria, com a internet fora.
   */
  readonly ordemLocal?: OrdemLocalDaPlaca | null;
  /** O relógio da máquina ainda merece confiança para conferir prazo? */
  readonly relogioConfiavel?: boolean;
}

export interface ResultadoDoDecisor {
  readonly decisao: Decisao;
  readonly dados: DadosDeAcesso;
}

/**
 * Monta a entrada da regra a partir do pacote aplicado e decide.
 *
 * Sem pacote nenhum (servidor recém-instalado), nada é autorizado: tudo vai
 * para a portaria ou é negado — a regra trata "sem cadastro" como desconhecido.
 */
export function decidirComPacote(
  pacote: { readonly versao: number; readonly cadastros: Cadastros } | null,
  leitura: LeituraDoPortao,
  estado: EstadoLocal,
  agora: Date,
): ResultadoDoDecisor {
  const cad = pacote?.cadastros ?? null;
  const lida = leitura.camera ? normalizarPlaca(leitura.camera.placa) : null;
  const placa = lida?.valida ? lida.canonica : null;

  // Veículo ativo vence um cadastro antigo da mesma placa (INATIVO, por exemplo).
  const candidatos = placa && cad ? cad.veiculos.filter((v) => v.placa === placa) : [];
  const veiculo = candidatos.find((v) => v.situacao === 'ATIVO') ?? candidatos[0] ?? null;
  const liberacoes = placa && cad ? cad.liberacoesDeVisitante.filter((l) => l.placa === placa) : [];

  const cfg = cad?.configuracao;
  const dias = cfg?.diasMaximosSemSincronizar ?? 7;
  const desatualizado =
    estado.ultimaSincronizacaoEm == null || agora.getTime() - estado.ultimaSincronizacaoEm.getTime() > dias * 86_400_000;

  const decisao = decidirAcesso({
    sentido: leitura.sentido,
    agora,
    horaLocal: horaLocal(agora, cad?.condominio.fuso ?? 'America/Sao_Paulo'),
    portaoApto: leitura.portaoApto,
    leituraDaCamera: leitura.camera,
    leituraDoServidor: leitura.servidor,
    ...(leitura.alertas ? { alertas: leitura.alertas } : {}),
    cor: leitura.cor,
    corConfiavel: leitura.corConfiavel,
    categoria: leitura.categoria,
    viaturaDetectada: leitura.viaturaDetectada,
    emergenciaAtiva: (cad?.emergencias ?? []).some((e) => new Date(e.de) <= agora && agora < new Date(e.ate)),
    cadastrosDesatualizados: desatualizado,
    veiculo: veiculo && {
      id: veiculo.id,
      situacao: veiculo.situacao,
      bloqueadoAte: veiculo.bloqueadoAte ? new Date(veiculo.bloqueadoAte) : null,
      bloqueioPermanente: veiculo.bloqueioPermanente,
      cor: veiculo.cor,
      categoria: veiculo.categoria,
      unidadeAtiva: veiculo.unidadeAtiva,
      moradoresAtivos: veiculo.moradoresAtivos,
      horarios: veiculo.horarios,
    },
    liberacoes: liberacoes.map((l) => ({
      id: l.id,
      de: new Date(l.de),
      ate: new Date(l.ate),
      canceladaEm: l.canceladaEm ? new Date(l.canceladaEm) : null,
      unidadeAtiva: l.unidadeAtiva,
      cor: l.cor,
      categoria: l.categoria,
    })),
    ...(estado.ordemLocal != null ? { ordemLocal: estado.ordemLocal } : {}),
    ...(estado.relogioConfiavel != null ? { relogioConfiavel: estado.relogioConfiavel } : {}),
    ultimoSentido: estado.ultimoSentidoDaPlaca,
    visitantesDentro: estado.visitantesDentro,
    configuracao: {
      limites: cfg?.limitesDeConfianca ?? { alta: 0.9, media: 0.7 },
      exigirDuasLeituras: cfg?.exigirDuasLeituras ?? true,
      saidaLivre: cfg?.saidaLivre ?? true,
      visitantesPermitidos: cfg?.visitantesPermitidos ?? false,
      vagasDeVisitante: cfg?.vagasDeVisitante ?? 0,
      // Sem pacote ainda: vazio, ou seja, sem restrição de horário. Fechar por
      // omissão trancaria visitante por falta de informação, e não por decisão
      // do condomínio.
      horariosDeVisitante: cfg?.horariosDeVisitante ?? [],
    },
  });

  // Saída livre: a regra só registra; aqui o evento ganha a identificação
  // (morador ou visitante), para o histórico e para o aviso de saída.
  let tipo = decisao.tipo;
  let autorizacaoId = decisao.autorizacaoId;
  if (decisao.acao === 'REGISTRAR') {
    const lib = liberacoes.find((l) => l.canceladaEm == null);
    if (veiculo) [tipo, autorizacaoId] = ['MORADOR', veiculo.id];
    else if (lib) [tipo, autorizacaoId] = ['VISITANTE', lib.id];
  }

  const unidadeId =
    tipo === 'MORADOR'
      ? (veiculo?.unidadeId ?? null)
      : tipo === 'VISITANTE'
        ? (liberacoes.find((l) => l.id === autorizacaoId)?.unidadeId ?? liberacoes[0]?.unidadeId ?? null)
        : null;

  return {
    decisao,
    dados: {
      portaoId: leitura.portaoId,
      sentido: leitura.sentido,
      placa: decisao.placa ?? placa,
      confianca: leitura.camera?.confianca ?? null,
      cor: leitura.cor,
      categoria: leitura.categoria,
      tipo,
      acao: decisao.acao,
      motivos: decisao.motivos.map((m) => ({ codigo: m.codigo, mensagem: m.mensagem })),
      unidadeId,
      autorizacaoId,
      versaoDoPacote: pacote?.versao ?? 0,
      camera: leitura.nomeDaCamera ?? null,
      quadros: leitura.quadros ?? null,
      quadrosLegiveis: leitura.quadrosLegiveis ?? null,
      confiancaDoServidor: leitura.servidor?.confianca ?? null,
      estadoDoPortao: leitura.estadoDoPortao ?? null,
    },
  };
}
