/**
 * Consenso entre os quadros de uma passagem.
 *
 * Uma passagem gera vários quadros. Juntá-los não é "melhorar" a leitura: é
 * contar quantas vezes a mesma placa apareceu e dizer honestamente quando os
 * quadros discordam.
 *
 * O que é permitido:
 *   - escolher a placa que apareceu em mais quadros (voto);
 *   - usar a conversão OFICIAL do formato antigo para o Mercosul (@sg/regras).
 *
 * O que é proibido:
 *   - trocar caractere parecido para fazer dois quadros "concordarem";
 *   - subir a confiança além do melhor quadro do vencedor.
 *
 * Quadros que discordam entre si NÃO viram abertura automática: a divergência
 * entra como observação, e a portaria decide. Duas leituras que diferem só por
 * caractere ambíguo são MAIS suspeitas, não menos: é o retrato de uma placa
 * adulterada ou encoberta.
 */

import type { AvaliacaoDoQuadro } from './qualidade.js';
import { type Observacao, obs } from './tipos.js';

export interface CandidatoDePlaca {
  readonly placa: string;
  readonly quadros: number;
  readonly melhorConfianca: number;
  readonly somaDasConfiancas: number;
}

export interface Consenso {
  /** Placa canônica vencedora; `null` se nenhum quadro foi legível. */
  readonly placa: string | null;
  /** Texto cru do melhor quadro do vencedor (para mostrar ao porteiro). */
  readonly texto: string | null;
  readonly confianca: number;
  readonly quadrosLegiveis: number;
  readonly candidatos: readonly CandidatoDePlaca[];
  readonly observacoes: readonly Observacao[];
}

/** Grupos de caracteres que o OCR troca entre si. Só para DETECTAR, nunca para corrigir. */
const AMBIGUOS: readonly string[] = ['O0DQ', 'I1JT', 'B8', 'S5', 'Z2', 'G6C', 'A4', 'UV', 'EF', '38', '69'];

/** As duas placas diferem apenas em caracteres que o OCR confunde? */
export function diferemSoPorAmbiguidade(a: string, b: string): boolean {
  if (a.length !== b.length || a === b) return false;
  let diferencas = 0;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i] as string;
    const y = b[i] as string;
    if (x === y) continue;
    diferencas += 1;
    if (!AMBIGUOS.some((g) => g.includes(x) && g.includes(y))) return false;
  }
  return diferencas > 0;
}

/** Quantas posições diferem entre duas leituras do mesmo tamanho. */
function posicoesDiferentes(a: string, b: string): number {
  if (a.length !== b.length) return Math.max(a.length, b.length);
  let n = 0;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) n += 1;
  return n;
}

/**
 * As duas leituras são do MESMO veículo lido duas vezes, ou de veículos
 * diferentes?
 *
 * Importa para agrupar quadros: dentro de uma passagem, "ABC1D23" e "ABC1D28"
 * são o mesmo carro que o OCR leu de dois jeitos (e isso fica registrado como
 * dúvida), enquanto "ABC1D23" e "XYZ9K88" são dois carros — o segundo abre uma
 * passagem nova, que é o sinal de carona.
 *
 * O corte é conservador: até dois caracteres de diferença conta como a mesma
 * placa lida duas vezes. Isso NUNCA concede acesso: a divergência derruba o
 * caso para a portaria.
 */
export function pareceMesmaLeitura(a: string, b: string): boolean {
  return a === b || diferemSoPorAmbiguidade(a, b) || posicoesDiferentes(a, b) <= 2;
}

/** Média dos dois melhores quadros do vencedor (um quadro só: a própria). */
function confiancaDoGrupo(confiancas: readonly number[]): number {
  const ordenadas = [...confiancas].sort((a, b) => b - a);
  const [primeira = 0, segunda] = ordenadas;
  return segunda == null ? primeira : (primeira + segunda) / 2;
}

export function consensoDeQuadros(avaliacoes: readonly AvaliacaoDoQuadro[]): Consenso {
  const legiveis = avaliacoes.filter((a) => a.legivel && a.placa != null);
  const observacoes: Observacao[] = [];

  if (legiveis.length === 0) {
    return { placa: null, texto: null, confianca: 0, quadrosLegiveis: 0, candidatos: [], observacoes };
  }

  const grupos = new Map<string, AvaliacaoDoQuadro[]>();
  for (const a of legiveis) {
    const chave = a.placa as string;
    const grupo = grupos.get(chave);
    if (grupo) grupo.push(a);
    else grupos.set(chave, [a]);
  }

  const candidatos: CandidatoDePlaca[] = [...grupos.entries()]
    .map(([placa, g]) => ({
      placa,
      quadros: g.length,
      melhorConfianca: Math.max(...g.map((a) => a.confianca)),
      somaDasConfiancas: g.reduce((s, a) => s + a.confianca, 0),
    }))
    // Mais quadros vence; empate: maior soma de confiança; empate: ordem alfabética
    // (determinístico, para o mesmo conjunto de quadros dar sempre o mesmo resultado).
    .sort((x, y) => y.quadros - x.quadros || y.somaDasConfiancas - x.somaDasConfiancas || x.placa.localeCompare(y.placa));

  const vencedor = candidatos[0] as CandidatoDePlaca;
  const grupo = grupos.get(vencedor.placa) as AvaliacaoDoQuadro[];
  const melhor = grupo.reduce((a, b) => (b.confianca > a.confianca ? b : a));
  const confianca = confiancaDoGrupo(grupo.map((a) => a.confianca));

  for (const outro of candidatos.slice(1)) {
    observacoes.push(
      diferemSoPorAmbiguidade(vencedor.placa, outro.placa)
        ? obs(
            'AMBIGUIDADE_ENTRE_QUADROS',
            'Dois quadros leram placas que diferem só em caractere que o OCR confunde: a placa pode estar adulterada ou encoberta.',
          )
        : obs(
            'QUADROS_DIVERGENTES',
            `Quadros da mesma passagem leram placas diferentes (${vencedor.quadros}x contra ${outro.quadros}x).`,
          ),
    );
  }

  // Observações de qualidade dos quadros do vencedor, uma vez cada.
  const vistas = new Set(observacoes.map((o) => o.codigo));
  for (const a of grupo) {
    for (const o of a.observacoes) {
      if (!vistas.has(o.codigo)) {
        vistas.add(o.codigo);
        observacoes.push(o);
      }
    }
  }

  return {
    placa: vencedor.placa,
    texto: melhor.texto,
    confianca,
    quadrosLegiveis: legiveis.length,
    candidatos,
    observacoes,
  };
}
