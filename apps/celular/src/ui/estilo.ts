/**
 * As medidas do aplicativo, num lugar só.
 *
 * Quem usa é, em geral, pessoa mais velha e com pouca prática de celular. Então
 * os mínimos daqui NÃO são sugestão: texto a partir de 18, botão com 56 de
 * altura, contraste alto. Mudar um número aqui muda o app inteiro — e é para
 * ser assim, para ninguém "só nesta tela" fazer uma letra de 14.
 */
export const CORES = {
  fundo: '#f4f6f9',
  cartao: '#ffffff',
  texto: '#14181f',
  textoFraco: '#4c5564',
  borda: '#ccd3dd',
  principal: '#10243e',
  principalTexto: '#ffffff',
  confirmar: '#12603a',
  perigo: '#8f1d1d',
  atencao: '#8a5a00',
  atencaoFundo: '#fff4df',
} as const;

export const TEXTO = {
  /** O menor tamanho que este app usa. Nada abaixo disto. */
  minimo: 18,
  corpo: 19,
  destaque: 22,
  titulo: 26,
  numeroGrande: 44,
} as const;

export const ALTURA_DO_BOTAO = 56;
export const ESPACO = 16;
