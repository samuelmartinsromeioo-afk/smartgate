/**
 * Qualidade da captura: este quadro serve para ler a placa?
 *
 * Duas ideias que não se confundem:
 *
 *   LEGÍVEL    a placa saiu do quadro em formato brasileiro válido. Quadro
 *              ilegível não é jogado fora: ele ainda prova que um veículo
 *              esteve no portão, e a passagem vai para a portaria.
 *   CONFIANÇA  o quanto a leitura vale. Nunca é inventada: sem número da
 *              câmera, a confiança é ZERO (faixa baixa), nunca um palpite.
 *
 * Nada aqui corrige caractere parecido (O/0, I/1, B/8): isso é o que faria a
 * placa do vizinho abrir o portão. Ver `normalizarPlaca` em @sg/regras.
 *
 * As mensagens não repetem o texto lido: elas vão em texto claro para o
 * histórico, e placa (inteira ou pedaço dela) só pode andar cifrada.
 */

import { limparPlaca, normalizarPlaca } from '@sg/regras';

import {
  type CaractereLido,
  type ConfiguracaoDoReconhecimento,
  type Observacao,
  type QuadroDeCaptura,
  obs,
} from './tipos.js';

export interface AvaliacaoDoQuadro {
  readonly quadro: QuadroDeCaptura;
  /** A placa foi lida em formato brasileiro válido. */
  readonly legivel: boolean;
  /** Placa canônica (Mercosul) quando legível. */
  readonly placa: string | null;
  /** Texto como a câmera leu, já sem espaço nem hífen. */
  readonly texto: string | null;
  /** 0 a 1. A placa vale o seu pior caractere; sem número informado, vale 0. */
  readonly confianca: number;
  readonly observacoes: readonly Observacao[];
}

/** O pior caractere da leitura (ou `null` se a câmera não informa por caractere). */
function piorCaractere(caracteres: readonly CaractereLido[] | null): CaractereLido | null {
  if (caracteres == null || caracteres.length === 0) return null;
  return caracteres.reduce((pior, c) => (c.confianca < pior.confianca ? c : pior));
}

export function avaliarQuadro(q: QuadroDeCaptura, cfg: ConfiguracaoDoReconhecimento): AvaliacaoDoQuadro {
  const observacoes: Observacao[] = [];
  const texto = q.placaBruta == null ? null : limparPlaca(q.placaBruta);

  // 1. Métricas da imagem valem para qualquer quadro, com ou sem placa.
  const largura = q.metricas.larguraDaPlacaPx;
  if (largura != null && largura < cfg.larguraMinimaDaPlacaPx) {
    observacoes.push(
      obs('PLACA_PEQUENA', `Placa com ${largura} px de largura na imagem (mínimo ${cfg.larguraMinimaDaPlacaPx} px): leitura não confiável.`),
    );
  }
  const nitidez = q.metricas.nitidez;
  if (nitidez != null && nitidez < cfg.nitidezMinima) {
    observacoes.push(obs('IMAGEM_SEM_NITIDEZ', `Imagem sem nitidez (${nitidez.toFixed(2)}): placa suja, chuva, reflexo ou movimento.`));
  }

  // 2. Texto da placa.
  if (texto == null || texto.length === 0) {
    observacoes.push(obs('SEM_PLACA', 'Veículo no portão sem placa legível na imagem.'));
    return { quadro: q, legivel: false, placa: null, texto, confianca: 0, observacoes };
  }
  const n = normalizarPlaca(texto);
  if (!n.valida) {
    // Faltando caractere, a suspeita é placa encoberta — e não um erro do OCR.
    observacoes.push(
      n.motivo === 'TAMANHO'
        ? obs('PLACA_INCOMPLETA', `Placa lida com ${texto.length} caracteres em vez de 7: pode estar encoberta, cortada ou suja.`)
        : obs('FORMATO_INVALIDO', 'Leitura fora do formato brasileiro (antigo ou Mercosul): nenhum caractere é trocado para encaixar.'),
    );
    return { quadro: q, legivel: false, placa: null, texto, confianca: 0, observacoes };
  }

  // 3. Confiança: só existe se a câmera informar.
  let confianca: number;
  if (q.confianca == null) {
    observacoes.push(obs('CONFIANCA_AUSENTE', 'A câmera não informou a confiança da leitura: tratada como baixa.'));
    confianca = 0;
  } else {
    confianca = Math.min(Math.max(q.confianca, 0), 1);
  }

  const pior = piorCaractere(q.caracteres);
  if (pior != null) {
    // A placa vale o seu pior caractere: um dígito duvidoso muda a placa inteira.
    confianca = Math.min(confianca, Math.max(pior.confianca, 0));
    if (pior.confianca < cfg.confiancaMinimaDoCaractere) {
      observacoes.push(
        obs('CARACTERE_DUVIDOSO', `Um caractere da placa saiu com confiança ${pior.confianca.toFixed(2)}: a leitura vale o pior caractere dela.`),
      );
    }
  }

  return { quadro: q, legivel: true, placa: n.canonica, texto, confianca, observacoes };
}
