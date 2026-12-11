/**
 * O vocabulário da tela da portaria, separado do React de propósito: é a
 * parte que decide o que a pessoa lê, e ela tem teste.
 *
 * Duas exigências do prompt mestre moram aqui:
 *
 *  - **§12.3: alerta com texto E ícone, nunca só cor.** Cada motivo que a
 *    regra ou o portão produzem tem aqui um rótulo curto, um ícone e uma
 *    gravidade. Quem não distingue vermelho de verde — 8% dos homens — tem que
 *    entender a tela igual;
 *  - **§12.5: linguagem direta.** O código do motivo é nosso jargão
 *    (`SEGUNDA_LEITURA_INDISPONIVEL`); na tela aparece "o servidor não
 *    conseguiu conferir a placa".
 *
 * Um motivo sem rótulo aqui ainda aparece na tela, com o texto que veio do
 * servidor. É melhor mostrar o jargão do que esconder o alerta — e há um teste
 * que falha quando a regra ganha um motivo novo sem rótulo.
 */

export type Gravidade = 'GRAVE' | 'ATENCAO' | 'INFORMACAO';

export interface Rotulo {
  readonly texto: string;
  /** Desenhado como texto, para funcionar sem fonte de ícone nem imagem. */
  readonly icone: string;
  readonly gravidade: Gravidade;
}

/** Motivos da decisão de acesso (@sg/regras) e do portão (@sg/portao). */
export const ROTULOS: Record<string, Rotulo> = {
  // --- leitura da placa ---
  PLACA_ILEGIVEL: { texto: 'A placa não foi lida', icone: '?', gravidade: 'ATENCAO' },
  SEM_PLACA: { texto: 'Nenhuma placa na imagem', icone: '?', gravidade: 'ATENCAO' },
  PLACA_PEQUENA: { texto: 'Placa pequena na imagem (carro longe ou câmera torta)', icone: '!', gravidade: 'INFORMACAO' },
  IMAGEM_SEM_NITIDEZ: { texto: 'Imagem sem nitidez', icone: '!', gravidade: 'INFORMACAO' },
  PLACA_INCOMPLETA: { texto: 'A placa foi lida incompleta', icone: '?', gravidade: 'ATENCAO' },
  FORMATO_INVALIDO: { texto: 'O que foi lido não tem formato de placa', icone: '?', gravidade: 'ATENCAO' },
  CONFIANCA_AUSENTE: { texto: 'A câmera não informou a confiança da leitura', icone: '!', gravidade: 'ATENCAO' },
  CARACTERE_DUVIDOSO: { texto: 'Um caractere da placa ficou duvidoso', icone: '?', gravidade: 'ATENCAO' },
  QUADROS_DIVERGENTES: { texto: 'As imagens do mesmo carro leram placas diferentes', icone: '!', gravidade: 'ATENCAO' },
  AMBIGUIDADE_ENTRE_QUADROS: { texto: 'Placa possivelmente adulterada', icone: '!!', gravidade: 'GRAVE' },
  CONFIANCA_MEDIA: { texto: 'Leitura com confiança média', icone: '!', gravidade: 'ATENCAO' },
  CONFIANCA_BAIXA: { texto: 'Leitura com confiança baixa', icone: '!', gravidade: 'ATENCAO' },
  SEGUNDA_LEITURA_INDISPONIVEL: { texto: 'O servidor não conseguiu conferir a placa', icone: '!', gravidade: 'ATENCAO' },
  LEITURAS_DIVERGENTES: { texto: 'A câmera e o servidor leram placas diferentes', icone: '!!', gravidade: 'GRAVE' },

  // --- fraude e indício ---
  POSSIVEL_CARONA: { texto: 'Possível carona: dois carros juntos no portão', icone: '!!', gravidade: 'GRAVE' },
  PLACA_EM_DOIS_PORTOES: { texto: 'A mesma placa apareceu em dois portões', icone: '!!', gravidade: 'GRAVE' },
  TENTATIVAS_REPETIDAS: { texto: 'Este carro já tentou entrar várias vezes', icone: '!!', gravidade: 'GRAVE' },
  VERIFICACAO_REFORCADA: { texto: 'Confira com atenção: houve caso suspeito há pouco', icone: '!', gravidade: 'ATENCAO' },
  COR_DIVERGENTE: { texto: 'A cor não é a do carro cadastrado', icone: '!!', gravidade: 'GRAVE' },
  CATEGORIA_DIVERGENTE: { texto: 'O tipo de veículo não é o do cadastro', icone: '!!', gravidade: 'GRAVE' },
  ENTRADA_SEM_SAIDA: { texto: 'Este carro entrou e não há saída registrada', icone: '!', gravidade: 'ATENCAO' },

  // --- cadastro ---
  VEICULO_INATIVO: { texto: 'Veículo não está ativo no cadastro', icone: 'X', gravidade: 'ATENCAO' },
  VEICULO_BLOQUEADO: { texto: 'Veículo bloqueado', icone: 'X', gravidade: 'GRAVE' },
  UNIDADE_INATIVA: { texto: 'A unidade não está ativa', icone: 'X', gravidade: 'ATENCAO' },
  SEM_MORADOR_ATIVO: { texto: 'Nenhum morador ativo ligado a este carro', icone: 'X', gravidade: 'ATENCAO' },
  FORA_DO_HORARIO: { texto: 'Fora do horário permitido para este carro', icone: 'X', gravidade: 'ATENCAO' },
  PLACA_NAO_CADASTRADA: { texto: 'Placa não cadastrada no condomínio', icone: 'X', gravidade: 'ATENCAO' },
  MORADOR_AUTORIZADO: { texto: 'Morador autorizado', icone: 'OK', gravidade: 'INFORMACAO' },
  VISITANTE_AUTORIZADO: { texto: 'Visitante liberado pelo morador', icone: 'OK', gravidade: 'INFORMACAO' },
  SAIDA_LIVRE: { texto: 'Saída registrada', icone: 'OK', gravidade: 'INFORMACAO' },

  // --- visitante ---
  VISITANTES_NAO_PERMITIDOS: { texto: 'O condomínio não está aceitando visitante de carro', icone: 'X', gravidade: 'ATENCAO' },
  VISITANTE_VENCIDO: { texto: 'A liberação deste visitante venceu', icone: 'X', gravidade: 'ATENCAO' },
  VISITANTE_CANCELADO: { texto: 'A liberação deste visitante foi cancelada', icone: 'X', gravidade: 'ATENCAO' },
  VISITANTE_AINDA_NAO_VALIDO: { texto: 'A liberação deste visitante ainda não começou', icone: '!', gravidade: 'ATENCAO' },
  SEM_VAGA_DE_VISITANTE: { texto: 'Não há vaga de visitante livre', icone: '!', gravidade: 'ATENCAO' },

  // --- emergência e portão ---
  EMERGENCIA_CONFIRMADA: { texto: 'Emergência acionada por morador ou síndico', icone: '+', gravidade: 'GRAVE' },
  VIATURA_SEM_EMERGENCIA: { texto: 'Veículo de emergência sem emergência acionada: confirme', icone: '+', gravidade: 'GRAVE' },
  PORTAO_INDISPONIVEL: { texto: 'O portão não está apto a receber comando', icone: '!!', gravidade: 'GRAVE' },

  // --- contingência (Fase 5) ---
  CADASTROS_DESATUALIZADOS: { texto: 'Cadastros sem sincronizar há muito tempo', icone: '!', gravidade: 'ATENCAO' },
  BLOQUEIO_LOCAL: { texto: 'Placa bloqueada aqui na portaria', icone: 'X', gravidade: 'ATENCAO' },
  LIBERACAO_LOCAL: { texto: 'Placa liberada aqui na portaria', icone: 'OK', gravidade: 'INFORMACAO' },
  RELOGIO_SUSPEITO: { texto: 'O relógio do servidor não está confiável', icone: '!!', gravidade: 'GRAVE' },
};

export function rotulo(codigo: string, mensagemDoServidor?: string): Rotulo {
  return ROTULOS[codigo] ?? { texto: mensagemDoServidor ?? codigo, icone: '!', gravidade: 'ATENCAO' };
}

/** A gravidade que manda num conjunto de motivos: a pior. */
export function piorGravidade(codigos: readonly string[]): Gravidade {
  let pior: Gravidade = 'INFORMACAO';
  for (const c of codigos) {
    const g = rotulo(c).gravidade;
    if (g === 'GRAVE') return 'GRAVE';
    if (g === 'ATENCAO') pior = 'ATENCAO';
  }
  return pior;
}

/** `ABC1D23` → `ABC 1D23`: a placa é lida em voz alta na portaria. */
export function placaLegivel(placa: string | null): string {
  if (placa == null || placa.length === 0) return 'sem placa';
  if (placa.length === 7) return `${placa.slice(0, 3)} ${placa.slice(3)}`;
  return placa;
}

export const TIPOS: Record<string, string> = {
  MORADOR: 'Morador',
  VISITANTE: 'Visitante',
  EMERGENCIA: 'Emergência',
  DESCONHECIDO: 'Não identificado',
};

export const SENTIDOS: Record<string, string> = { ENTRADA: 'entrando', SAIDA: 'saindo' };

/** Estado do portão em português, com o que ele significa para a pessoa. */
export const ESTADOS_DO_PORTAO: Record<string, { readonly texto: string; readonly gravidade: Gravidade }> = {
  FECHADO: { texto: 'Fechado', gravidade: 'INFORMACAO' },
  ABERTO: { texto: 'Aberto', gravidade: 'ATENCAO' },
  ABRINDO: { texto: 'Abrindo', gravidade: 'INFORMACAO' },
  FECHANDO: { texto: 'Fechando', gravidade: 'INFORMACAO' },
  VEICULO_DETECTADO: { texto: 'Carro no portão', gravidade: 'INFORMACAO' },
  PLACA_EM_PROCESSAMENTO: { texto: 'Lendo a placa', gravidade: 'INFORMACAO' },
  AGUARDANDO_AUTORIZACAO: { texto: 'Conferindo', gravidade: 'INFORMACAO' },
  AGUARDANDO_PORTARIA: { texto: 'Esperando você', gravidade: 'ATENCAO' },
  AUTORIZADO: { texto: 'Autorizado', gravidade: 'INFORMACAO' },
  COMANDO_ENVIADO: { texto: 'Comando enviado', gravidade: 'INFORMACAO' },
  BLOQUEADO: { texto: 'Bloqueado', gravidade: 'GRAVE' },
  FALHA: { texto: 'Em falha', gravidade: 'GRAVE' },
  MANUAL: { texto: 'Aberto à mão', gravidade: 'ATENCAO' },
  EMERGENCIA: { texto: 'Emergência', gravidade: 'GRAVE' },
  DESCONHECIDO: { texto: 'Sem sensor: posição desconhecida', gravidade: 'ATENCAO' },
};

export function estadoDoPortao(estado: string): { texto: string; gravidade: Gravidade } {
  return ESTADOS_DO_PORTAO[estado] ?? { texto: estado, gravidade: 'ATENCAO' };
}

/**
 * Quanto falta, em palavras. Na portaria ninguém lê "00:01:37": lê "falta
 * 1 min". E "venceu" é diferente de "0 s".
 */
export function faltam(ate: string, agora = Date.now()): string {
  const ms = new Date(ate).getTime() - agora;
  if (Number.isNaN(ms)) return '';
  if (ms <= 0) return 'venceu';
  const s = Math.round(ms / 1000);
  if (s < 60) return `falta ${s} s`;
  const min = Math.round(s / 60);
  if (min < 60) return `falta${min === 1 ? '' : 'm'} ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `falta${h === 1 ? '' : 'm'} ${h} h`;
  const d = Math.round(h / 24);
  return `falta${d === 1 ? '' : 'm'} ${d} dia${d === 1 ? '' : 's'}`;
}

/** Hora do dia, como a portaria escreve. */
export function hora(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

export function dataEHora(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

/** Resumo do estado da nuvem para a faixa do alto da tela. */
export function resumoDaNuvem(n: { conectado: boolean; ultimaSincronizacao: string | null }, agora = Date.now()): Rotulo {
  if (n.conectado) return { texto: 'Conectado à internet', icone: 'OK', gravidade: 'INFORMACAO' };
  if (n.ultimaSincronizacao == null) {
    return { texto: 'Sem internet e sem cadastros: chame o suporte', icone: '!!', gravidade: 'GRAVE' };
  }
  const horas = (agora - new Date(n.ultimaSincronizacao).getTime()) / 3_600_000;
  // Até um dia fora é normal numa queda de internet; muito mais que isso
  // significa que os cadastros estão velhos e o visitante novo não entra.
  if (horas < 24) {
    return { texto: 'Sem internet. O portão continua funcionando', icone: '!', gravidade: 'ATENCAO' };
  }
  const dias = Math.floor(horas / 24);
  return {
    texto: `Sem internet há ${dias} dia${dias === 1 ? '' : 's'}: visitante novo não entra sem você`,
    icone: '!!',
    gravidade: 'GRAVE',
  };
}
