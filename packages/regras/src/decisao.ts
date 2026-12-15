/**
 * A decisão de acesso.
 *
 * Função pura: recebe tudo o que precisa e devolve o que fazer, com os
 * motivos. Não lê banco, não lê relógio, não fala com equipamento. Assim ela é
 * a mesma no servidor local e na nuvem, e cada caso da lista de testes do
 * projeto (§19 do prompt mestre) vira um teste de unidade.
 *
 * Regra de ouro: na dúvida, não abre sozinho; o caso vai para uma pessoa.
 *
 * Regra de privacidade: a MENSAGEM de um motivo nunca contém a placa. Ela é
 * gravada em texto claro no histórico e no evento bruto, enquanto a placa só
 * pode existir cifrada, num campo próprio (LGPD, docs/04). A placa da decisão
 * vai em `Decisao.placa`, que a nuvem cifra.
 *
 * Ações:
 *   ABRIR              tudo confere; o servidor pede a abertura à controladora
 *   CONSULTAR_PORTARIA há dúvida; o porteiro decide (e o motivo aparece para ele)
 *   NEGAR              não há autorização; a portaria vê o evento mesmo assim
 *   REGISTRAR          saída livre: o portão abre pelo laço, o software só anota
 */

import { normalizarPlaca } from './placa.js';

export type Acao = 'ABRIR' | 'CONSULTAR_PORTARIA' | 'NEGAR' | 'REGISTRAR';
export type TipoDeAcesso = 'MORADOR' | 'VISITANTE' | 'EMERGENCIA' | 'DESCONHECIDO';
export type Sentido = 'ENTRADA' | 'SAIDA';
export type Faixa = 'ALTA' | 'MEDIA' | 'BAIXA';
export type CategoriaDeVeiculo = 'CARRO' | 'MOTO' | 'UTILITARIO' | 'CAMINHAO' | 'ONIBUS';

export type CodigoDoMotivo =
  | 'PORTAO_INDISPONIVEL'
  | 'EMERGENCIA_CONFIRMADA'
  | 'VIATURA_SEM_EMERGENCIA'
  | 'SAIDA_LIVRE'
  | 'PLACA_ILEGIVEL'
  // Observações do reconhecimento (Fase 4): qualidade da captura, consenso
  // entre quadros e indícios de fraude. Chegam em `alertas`.
  | 'SEM_PLACA'
  | 'PLACA_PEQUENA'
  | 'IMAGEM_SEM_NITIDEZ'
  | 'PLACA_INCOMPLETA'
  | 'FORMATO_INVALIDO'
  | 'CONFIANCA_AUSENTE'
  | 'CARACTERE_DUVIDOSO'
  | 'QUADROS_DIVERGENTES'
  | 'AMBIGUIDADE_ENTRE_QUADROS'
  | 'POSSIVEL_CARONA'
  | 'PLACA_EM_DOIS_PORTOES'
  | 'TENTATIVAS_REPETIDAS'
  | 'VERIFICACAO_REFORCADA'
  | 'CONFIANCA_MEDIA'
  | 'CONFIANCA_BAIXA'
  | 'SEGUNDA_LEITURA_INDISPONIVEL'
  | 'LEITURAS_DIVERGENTES'
  | 'VEICULO_INATIVO'
  | 'VEICULO_BLOQUEADO'
  | 'UNIDADE_INATIVA'
  | 'SEM_MORADOR_ATIVO'
  | 'FORA_DO_HORARIO'
  | 'COR_DIVERGENTE'
  | 'CATEGORIA_DIVERGENTE'
  | 'ENTRADA_SEM_SAIDA'
  | 'VISITANTES_NAO_PERMITIDOS'
  | 'VISITANTE_VENCIDO'
  | 'VISITANTE_CANCELADO'
  | 'VISITANTE_AINDA_NAO_VALIDO'
  | 'SEM_VAGA_DE_VISITANTE'
  | 'PLACA_NAO_CADASTRADA'
  | 'CADASTROS_DESATUALIZADOS'
  // Contingência (Fase 5): ordem dada por pessoa direto no servidor local, e
  // relógio local que não dá para confiar.
  | 'BLOQUEIO_LOCAL'
  | 'LIBERACAO_LOCAL'
  | 'RELOGIO_SUSPEITO'
  | 'MORADOR_AUTORIZADO'
  | 'VISITANTE_AUTORIZADO';

export interface Motivo {
  readonly codigo: CodigoDoMotivo;
  readonly mensagem: string;
}

export interface Decisao {
  readonly acao: Acao;
  readonly tipo: TipoDeAcesso;
  /** Placa canônica usada na decisão, quando a leitura foi válida. */
  readonly placa: string | null;
  readonly motivos: readonly Motivo[];
  /** Id do veículo ou da liberação de visitante que autorizou. */
  readonly autorizacaoId: string | null;
}

export interface Leitura {
  readonly placa: string;
  /** 0 a 1, como o motor informa. Não é probabilidade de o veículo ser legítimo. */
  readonly confianca: number;
}

export interface EntradaDaDecisao {
  readonly sentido: Sentido;
  /** Momento do evento (instante absoluto). */
  readonly agora: Date;
  /** Dia da semana (0 = domingo) e minutos desde 0h, no fuso do condomínio. */
  readonly horaLocal: { readonly diaDaSemana: number; readonly minutos: number };

  readonly portaoApto: boolean;

  /** Leitura da câmera (principal) e do servidor (segunda opinião). */
  readonly leituraDaCamera: Leitura | null;
  readonly leituraDoServidor: Leitura | null;
  /** Cor e categoria lidas; `corConfiavel` falso à noite com infravermelho. */
  readonly cor: string | null;
  readonly corConfiavel: boolean;
  readonly categoria: CategoriaDeVeiculo | null;

  /** A câmera identificou características de veículo de emergência. */
  readonly viaturaDetectada: boolean;
  /** Há "Chamei uma emergência" vigente neste condomínio. */
  readonly emergenciaAtiva: boolean;

  /** Os cadastros locais passaram da validade máxima sem sincronizar. */
  readonly cadastrosDesatualizados: boolean;

  /**
   * Observações do reconhecimento sobre ESTA passagem (qualidade da captura,
   * divergência entre quadros, carona, mesma placa em dois portões, tentativas
   * repetidas). Toda observação é dúvida: com qualquer uma delas o portão não
   * abre sozinho — o caso vai para a portaria com o motivo à vista.
   *
   * Exceção única: emergência confirmada por uma pessoa continua abrindo
   * (prioridade 1, segurança física); a observação fica registrada no evento.
   */
  readonly alertas?: readonly Motivo[];

  /** Veículo de morador com esta placa (já buscado pela placa canônica). */
  readonly veiculo: VeiculoCadastrado | null;
  /** Liberações de visitante com esta placa (vigentes ou não). */
  readonly liberacoes: readonly LiberacaoDeVisitante[];
  /** Último sentido registrado para esta placa, para detectar entrada repetida. */
  readonly ultimoSentido: Sentido | null;
  /** Visitantes dentro do condomínio agora (para conferir a vaga). */
  readonly visitantesDentro: number;

  /**
   * Ordem vigente dada por uma PESSOA direto no servidor local para esta placa
   * (Fase 5), normalmente com a internet fora. `BLOQUEAR` nega; `LIBERAR`
   * autoriza, porque quem deu a ordem é a própria portaria.
   *
   * Dois limites: nenhuma das duas vale para emergência confirmada nem para
   * saída (ninguém fica preso dentro do condomínio por uma ordem local), e
   * `LIBERAR` não passa por cima de bloqueio PERMANENTE do cadastro — esse é
   * decisão da gestão, registrada na nuvem, e o conflito vai para a portaria.
   */
  readonly ordemLocal?: OrdemLocalDaPlaca | null;

  /**
   * O relógio do servidor local merece confiança? Quando ele andou para trás
   * (bateria, NTP errado, alguém mexendo), a validade de um visitante não quer
   * dizer nada, e o caso vai para a portaria. Morador não depende de relógio.
   */
  readonly relogioConfiavel?: boolean;

  readonly configuracao: ConfiguracaoDaDecisao;
}

export interface OrdemLocalDaPlaca {
  readonly acao: 'BLOQUEAR' | 'LIBERAR';
  /** Quem mandou (identificação interna, nunca nome, nunca placa). */
  readonly quem: string;
}

export interface VeiculoCadastrado {
  readonly id: string;
  readonly situacao: 'ATIVO' | 'INATIVO' | 'PENDENTE' | 'REMOVIDO';
  readonly bloqueadoAte: Date | null;
  readonly bloqueioPermanente: boolean;
  readonly cor: string | null;
  readonly categoria: CategoriaDeVeiculo | null;
  readonly unidadeAtiva: boolean;
  readonly moradoresAtivos: number;
  /** Vazio: qualquer horário. */
  readonly horarios: readonly JanelaDeHorario[];
}

export interface JanelaDeHorario {
  /** 0 = domingo. */
  readonly dias: readonly number[];
  /** Minutos desde 0h. Se `fim < inicio`, atravessa a meia-noite. */
  readonly inicio: number;
  readonly fim: number;
}

export interface LiberacaoDeVisitante {
  readonly id: string;
  readonly de: Date;
  readonly ate: Date;
  readonly canceladaEm: Date | null;
  readonly unidadeAtiva: boolean;
  readonly cor: string | null;
  readonly categoria: CategoriaDeVeiculo | null;
}

export interface ConfiguracaoDaDecisao {
  readonly limites: { readonly alta: number; readonly media: number };
  /** Exigir que a câmera e o servidor concordem para abrir sozinho. */
  readonly exigirDuasLeituras: boolean;
  /** A saída abre pelo laço; o software só registra. */
  readonly saidaLivre: boolean;
  readonly visitantesPermitidos: boolean;
  readonly vagasDeVisitante: number;
  /** Horários em que visitante pode ENTRAR. Vazio: qualquer horário (§12.2). */
  readonly horariosDeVisitante: readonly JanelaDeHorario[];
}

export function faixaDeConfianca(confianca: number, limites: ConfiguracaoDaDecisao['limites']): Faixa {
  if (confianca >= limites.alta) return 'ALTA';
  if (confianca >= limites.media) return 'MEDIA';
  return 'BAIXA';
}

/** Compara cores sem diferenciar maiúsculas e espaços. */
function corDiferente(lida: string | null, cadastrada: string | null): boolean {
  if (lida == null || cadastrada == null) return false;
  return lida.trim().toLowerCase() !== cadastrada.trim().toLowerCase();
}

function dentroDaJanela(j: JanelaDeHorario, dia: number, minutos: number): boolean {
  if (j.inicio <= j.fim) return j.dias.includes(dia) && minutos >= j.inicio && minutos < j.fim;
  // Atravessa a meia-noite: parte de hoje (inicio→24h) ou de ontem (0h→fim).
  const ontem = (dia + 6) % 7;
  return (j.dias.includes(dia) && minutos >= j.inicio) || (j.dias.includes(ontem) && minutos < j.fim);
}

const m = (codigo: CodigoDoMotivo, mensagem: string): Motivo => ({ codigo, mensagem });

function decisao(acao: Acao, tipo: TipoDeAcesso, placa: string | null, motivos: Motivo[], autorizacaoId: string | null = null): Decisao {
  return { acao, tipo, placa, motivos, autorizacaoId };
}

/**
 * Confere cor e categoria contra o cadastro. Cor só conta quando é confiável
 * (de dia); à noite com infravermelho ela é registrada, mas não decide.
 */
function indiciosDeClone(e: EntradaDaDecisao, cor: string | null, categoria: CategoriaDeVeiculo | null): Motivo[] {
  const motivos: Motivo[] = [];
  if (e.corConfiavel && corDiferente(e.cor, cor)) {
    motivos.push(m('COR_DIVERGENTE', `Cor lida (${e.cor}) diferente da cadastrada (${cor}): possível placa clonada.`));
  }
  if (e.categoria != null && categoria != null && e.categoria !== categoria) {
    motivos.push(m('CATEGORIA_DIVERGENTE', `Tipo de veículo lido (${e.categoria}) diferente do cadastrado (${categoria}): possível placa clonada.`));
  }
  return motivos;
}

export function decidirAcesso(e: EntradaDaDecisao): Decisao {
  // 1. Emergência vem antes de tudo — mas só com emergência CONFIRMADA por
  //    uma pessoa. Viatura sozinha não abre (pode ser falsa).
  if (e.viaturaDetectada && e.sentido === 'ENTRADA') {
    if (e.emergenciaAtiva) {
      if (!e.portaoApto) {
        return decisao('CONSULTAR_PORTARIA', 'EMERGENCIA', null, [
          m('PORTAO_INDISPONIVEL', 'Emergência confirmada, mas o portão não está apto: abrir manualmente.'),
        ]);
      }
      return decisao('ABRIR', 'EMERGENCIA', null, [
        m('EMERGENCIA_CONFIRMADA', 'Emergência acionada por morador ou síndico.'),
        ...(e.alertas ?? []),
      ]);
    }
    return decisao('CONSULTAR_PORTARIA', 'EMERGENCIA', null, [
      m('VIATURA_SEM_EMERGENCIA', 'Veículo de emergência no portão sem emergência acionada: confirme antes de abrir.'),
    ]);
  }

  // 2. Saída livre: o portão abre pelo laço, sem depender do software.
  if (e.sentido === 'SAIDA' && e.configuracao.saidaLivre) {
    const lida = e.leituraDaCamera ? normalizarPlaca(e.leituraDaCamera.placa) : null;
    return decisao('REGISTRAR', 'DESCONHECIDO', lida?.valida ? lida.canonica : null, [
      m('SAIDA_LIVRE', 'Saída registrada.'),
      ...(e.alertas ?? []),
    ]);
  }

  // 3. Portão precisa estar apto a receber comando.
  if (!e.portaoApto) {
    return decisao('NEGAR', 'DESCONHECIDO', null, [m('PORTAO_INDISPONIVEL', 'O portão não está apto a receber comando (falha, bloqueio ou manutenção).')]);
  }

  // 4. Leitura da placa.
  const camera = e.leituraDaCamera ? normalizarPlaca(e.leituraDaCamera.placa) : null;
  if (e.leituraDaCamera == null || camera == null || !camera.valida) {
    return decisao('CONSULTAR_PORTARIA', 'DESCONHECIDO', null, [
      m('PLACA_ILEGIVEL', 'Placa não lida ou fora do formato brasileiro.'),
      ...(e.alertas ?? []),
    ]);
  }
  const placa = camera.canonica;

  // 4.1. Ordem dada por pessoa no servidor local vale mais que o cadastro
  //      vindo da nuvem — é a portaria decidindo no portão, com a internet
  //      fora. Entra aqui: depois de ter placa, antes de qualquer cadastro.
  if (e.ordemLocal?.acao === 'BLOQUEAR') {
    return decisao('NEGAR', 'DESCONHECIDO', placa, [
      m('BLOQUEIO_LOCAL', 'Esta placa está bloqueada por ordem dada na portaria.'),
      ...(e.alertas ?? []),
    ]);
  }
  if (e.ordemLocal?.acao === 'LIBERAR') {
    const bloqueioDaGestao = e.veiculo?.bloqueioPermanente === true;
    if (bloqueioDaGestao) {
      return decisao('CONSULTAR_PORTARIA', 'MORADOR', placa, [
        m('LIBERACAO_LOCAL', 'Liberação dada na portaria para esta placa.'),
        m('VEICULO_BLOQUEADO', 'O cadastro tem bloqueio permanente, que a liberação da portaria não desfaz: confira antes de abrir.'),
        ...(e.alertas ?? []),
      ], e.veiculo?.id ?? null);
    }
    const duvidasDaLiberacao = [...(e.alertas ?? [])];
    const tipo = e.veiculo != null ? 'MORADOR' : e.liberacoes.length > 0 ? 'VISITANTE' : 'DESCONHECIDO';
    const autorizacao = e.veiculo?.id ?? e.liberacoes[0]?.id ?? null;
    const liberada = m('LIBERACAO_LOCAL', 'Liberação dada na portaria para esta placa.');
    if (duvidasDaLiberacao.length > 0) {
      return decisao('CONSULTAR_PORTARIA', tipo, placa, [liberada, ...duvidasDaLiberacao], autorizacao);
    }
    return decisao('ABRIR', tipo, placa, [liberada], autorizacao);
  }

  const duvidas: Motivo[] = [...(e.alertas ?? [])];
  let confianca = e.leituraDaCamera.confianca;

  if (e.leituraDoServidor != null) {
    const servidor = normalizarPlaca(e.leituraDoServidor.placa);
    if (!servidor.valida || servidor.canonica !== placa) {
      duvidas.push(m('LEITURAS_DIVERGENTES', 'A câmera e o serviço de reconhecimento leram placas diferentes.'));
    }
    confianca = Math.min(confianca, e.leituraDoServidor.confianca);
  } else if (e.configuracao.exigirDuasLeituras) {
    duvidas.push(m('SEGUNDA_LEITURA_INDISPONIVEL', 'A segunda leitura (servidor) não está disponível.'));
  }

  const faixa = faixaDeConfianca(confianca, e.configuracao.limites);
  if (faixa === 'BAIXA') duvidas.push(m('CONFIANCA_BAIXA', 'Leitura com confiança baixa.'));
  if (faixa === 'MEDIA') duvidas.push(m('CONFIANCA_MEDIA', 'Leitura com confiança intermediária.'));

  // 5. Morador.
  const v = e.veiculo;
  if (v != null) {
    const negativas: Motivo[] = [];
    if (v.situacao !== 'ATIVO') negativas.push(m('VEICULO_INATIVO', 'Veículo não está ativo no cadastro.'));
    if (v.bloqueioPermanente || (v.bloqueadoAte != null && v.bloqueadoAte > e.agora)) {
      negativas.push(m('VEICULO_BLOQUEADO', 'Veículo bloqueado.'));
    }
    if (!v.unidadeAtiva) negativas.push(m('UNIDADE_INATIVA', 'A unidade do veículo não está ativa.'));
    if (v.moradoresAtivos < 1) negativas.push(m('SEM_MORADOR_ATIVO', 'Nenhum morador ativo vinculado ao veículo.'));
    if (v.horarios.length > 0 && !v.horarios.some((j) => dentroDaJanela(j, e.horaLocal.diaDaSemana, e.horaLocal.minutos))) {
      negativas.push(m('FORA_DO_HORARIO', 'Fora do horário permitido para este veículo.'));
    }
    // Negado: as observações do reconhecimento entram no evento, para a análise depois.
    if (negativas.length > 0) return decisao('NEGAR', 'MORADOR', placa, [...negativas, ...(e.alertas ?? [])], v.id);

    duvidas.push(...indiciosDeClone(e, v.cor, v.categoria));
    if (e.sentido === 'ENTRADA' && e.ultimoSentido === 'ENTRADA') {
      duvidas.push(m('ENTRADA_SEM_SAIDA', 'Esta placa já entrou e não há saída registrada.'));
    }
    // Cadastros vencidos (sem sincronizar além do prazo) NÃO barram morador:
    // política aprovada — prender o morador do lado de fora é o risco maior.
    if (duvidas.length > 0) return decisao('CONSULTAR_PORTARIA', 'MORADOR', placa, duvidas, v.id);
    return decisao('ABRIR', 'MORADOR', placa, [m('MORADOR_AUTORIZADO', 'Veículo de morador autorizado.')], v.id);
  }

  // 6. Visitante.
  if (e.liberacoes.length > 0) {
    if (!e.configuracao.visitantesPermitidos) {
      return decisao('NEGAR', 'VISITANTE', placa, [m('VISITANTES_NAO_PERMITIDOS', 'O condomínio não está aceitando visitantes de carro.')]);
    }
    const vigente = e.liberacoes.find(
      (l) => l.canceladaEm == null && l.de <= e.agora && e.agora < l.ate && l.unidadeAtiva,
    );
    if (vigente == null) {
      const motivos: Motivo[] = [];
      if (e.liberacoes.some((l) => l.canceladaEm != null)) motivos.push(m('VISITANTE_CANCELADO', 'A liberação deste visitante foi cancelada.'));
      if (e.liberacoes.some((l) => l.canceladaEm == null && e.agora >= l.ate)) motivos.push(m('VISITANTE_VENCIDO', 'A liberação deste visitante venceu.'));
      if (e.liberacoes.some((l) => l.canceladaEm == null && e.agora < l.de)) motivos.push(m('VISITANTE_AINDA_NAO_VALIDO', 'A liberação deste visitante ainda não começou.'));
      if (e.liberacoes.some((l) => !l.unidadeAtiva)) motivos.push(m('UNIDADE_INATIVA', 'A unidade que liberou o visitante não está ativa.'));
      return decisao('NEGAR', 'VISITANTE', placa, [...motivos, ...(e.alertas ?? [])]);
    }
    if (e.cadastrosDesatualizados) {
      duvidas.push(m('CADASTROS_DESATUALIZADOS', 'Cadastros sem sincronizar além do prazo: visitante passa pela portaria.'));
    }
    if (e.relogioConfiavel === false) {
      duvidas.push(m('RELOGIO_SUSPEITO', 'O relógio do servidor local não está confiável: a validade do visitante não pode ser conferida.'));
    }
    if (e.sentido === 'ENTRADA' && e.visitantesDentro >= e.configuracao.vagasDeVisitante) {
      duvidas.push(m('SEM_VAGA_DE_VISITANTE', 'Todas as vagas de visitante estão ocupadas.'));
    }
    // Horário permitido para visitante (§12.2). Só na ENTRADA: visitante que
    // já está dentro sai a qualquer hora, senão o portão prenderia gente lá
    // dentro quando a janela fechasse. E é NEGAR, não dúvida — o condomínio
    // que configurou isso decidiu que, fora da janela, não entra; mandar para
    // a portaria devolveria a decisão a quem ela foi tirada de propósito.
    const horarios: readonly JanelaDeHorario[] = e.configuracao.horariosDeVisitante;
    if (
      e.sentido === 'ENTRADA' &&
      horarios.length > 0 &&
      !horarios.some((j) => dentroDaJanela(j, e.horaLocal.diaDaSemana, e.horaLocal.minutos))
    ) {
      return decisao(
        'NEGAR',
        'VISITANTE',
        placa,
        [m('FORA_DO_HORARIO', 'Fora do horário em que o condomínio aceita visitante.'), ...(e.alertas ?? [])],
        vigente.id,
      );
    }
    duvidas.push(...indiciosDeClone(e, vigente.cor, vigente.categoria));
    if (duvidas.length > 0) return decisao('CONSULTAR_PORTARIA', 'VISITANTE', placa, duvidas, vigente.id);
    return decisao('ABRIR', 'VISITANTE', placa, [m('VISITANTE_AUTORIZADO', 'Visitante dentro do prazo liberado pelo morador.')], vigente.id);
  }

  // 7. Ninguém com esta placa.
  return decisao('NEGAR', 'DESCONHECIDO', placa, [m('PLACA_NAO_CADASTRADA', 'Placa não cadastrada neste condomínio.'), ...duvidas]);
}
