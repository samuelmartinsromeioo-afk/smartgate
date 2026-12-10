/**
 * Cor e categoria: traduz o que cada fabricante escreve para o nosso
 * vocabulário, e diz quando a cor PODE ser usada para decidir.
 *
 * Regra do prompt (§8): à noite, com infravermelho, a câmera não vê cor. A cor
 * é registrada, mas não aprova nem bloqueia nada. Quem decide são os outros
 * fatores; se não bastarem, o caso vai para a portaria.
 */

import type { CategoriaDeVeiculo, ConfiguracaoDoReconhecimento, QuadroDeCaptura } from './tipos.js';

/** As nove cores que usamos (as mesmas do mercado, docs/01 §4). */
export const CORES = ['PRETO', 'BRANCO', 'PRATA', 'CINZA', 'AZUL', 'VERMELHO', 'VERDE', 'MARROM', 'AMARELO'] as const;
export type Cor = (typeof CORES)[number];

const SINONIMOS_DE_COR: Record<string, Cor> = {
  preto: 'PRETO', preta: 'PRETO', black: 'PRETO',
  branco: 'BRANCO', branca: 'BRANCO', white: 'BRANCO',
  prata: 'PRATA', prateado: 'PRATA', silver: 'PRATA',
  cinza: 'CINZA', chumbo: 'CINZA', grafite: 'CINZA', gray: 'CINZA', grey: 'CINZA',
  azul: 'AZUL', blue: 'AZUL',
  vermelho: 'VERMELHO', vermelha: 'VERMELHO', red: 'VERMELHO', vinho: 'VERMELHO',
  verde: 'VERDE', green: 'VERDE',
  marrom: 'MARROM', bege: 'MARROM', brown: 'MARROM', beige: 'MARROM', dourado: 'MARROM', gold: 'MARROM',
  amarelo: 'AMARELO', amarela: 'AMARELO', yellow: 'AMARELO', laranja: 'AMARELO', orange: 'AMARELO',
};

const SINONIMOS_DE_CATEGORIA: Record<string, CategoriaDeVeiculo> = {
  carro: 'CARRO', automovel: 'CARRO', sedan: 'CARRO', hatch: 'CARRO', car: 'CARRO', suv: 'CARRO', van: 'CARRO',
  moto: 'MOTO', motocicleta: 'MOTO', motorcycle: 'MOTO', motorbike: 'MOTO', scooter: 'MOTO',
  utilitario: 'UTILITARIO', caminhonete: 'UTILITARIO', pickup: 'UTILITARIO', 'pick-up': 'UTILITARIO', furgao: 'UTILITARIO',
  caminhao: 'CAMINHAO', truck: 'CAMINHAO', lorry: 'CAMINHAO',
  onibus: 'ONIBUS', bus: 'ONIBUS', microonibus: 'ONIBUS',
};

/** Tira acento, espaço de sobra e caixa: "Prata Metálico" → "prata metalico". */
function chave(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/** `null` quando não dá para dizer: o desconhecido não vira palpite. */
export function normalizarCor(bruta: string | null): Cor | null {
  if (bruta == null) return null;
  const k = chave(bruta);
  if (k.length === 0) return null;
  const direto = SINONIMOS_DE_COR[k];
  if (direto != null) return direto;
  // "prata metalico", "azul escuro": vale a primeira palavra conhecida.
  for (const palavra of k.split(' ')) {
    const achou = SINONIMOS_DE_COR[palavra];
    if (achou != null) return achou;
  }
  return null;
}

export function normalizarCategoria(bruta: string | null): CategoriaDeVeiculo | null {
  if (bruta == null) return null;
  const k = chave(bruta);
  if (k.length === 0) return null;
  const direto = SINONIMOS_DE_CATEGORIA[k];
  if (direto != null) return direto;
  for (const palavra of k.split(' ')) {
    const achou = SINONIMOS_DE_CATEGORIA[palavra];
    if (achou != null) return achou;
  }
  return null;
}

/**
 * A cor deste quadro pode decidir? Não, se o infravermelho está ligado ou se a
 * cena está escura. Sem informação de luz, vale o infravermelho.
 */
export function corEhConfiavel(q: QuadroDeCaptura, cfg: ConfiguracaoDoReconhecimento): boolean {
  if (q.infravermelho) return false;
  const luz = q.metricas.luminancia;
  if (luz != null && luz < cfg.luminanciaMinimaParaCor) return false;
  return true;
}
