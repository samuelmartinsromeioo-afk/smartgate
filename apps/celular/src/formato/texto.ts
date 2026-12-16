/**
 * Texto para gente, não para programa.
 *
 * Quem mais usa este app é síndico, muitas vezes pessoa mais velha e com pouca
 * prática de celular. Então aqui não existe "PENDENTE", "ENTRADA" nem
 * "2026-12-16T14:30:00Z": existe "Carros esperando sua aprovação",
 * "entrou" e "hoje às 14:30".
 *
 * Tudo que o aplicativo mostra passa por este arquivo, e é por isso que ele tem
 * teste: errar aqui é mostrar código de computador para quem só quer saber se o
 * carro do filho pode entrar.
 */

const DOIS = (n: number) => String(n).padStart(2, '0');

/** Meia-noite do dia da data, no fuso do aparelho. */
function dia(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/**
 * "hoje às 14:30", "ontem às 9:10", "sexta-feira às 8:05" ou "14/03 às 8:05".
 *
 * Nunca devolve data em formato técnico. `agora` é parâmetro para o teste poder
 * fixar o relógio — sem isso o teste de "ontem" falha conforme a hora em que roda.
 *
 * ACEITA `null` e `undefined` de propósito, e isto não é frescura defensiva: a
 * API nem sempre manda o campo de data que a tela espera (a lista de veículos,
 * por exemplo, não traz a data do pedido em versões anteriores). Antes, um campo
 * ausente virava `undefined.getTime()` e DERRUBAVA A TELA INTEIRA — erro de
 * renderização, tela branca, nada do que fazer. Uma data que falta é uma linha
 * sem data; nunca uma tela que não abre.
 */
export function quando(data: Date | string | null | undefined, agora: Date = new Date()): string {
  if (data == null) return 'data não informada';
  const d = typeof data === 'string' ? new Date(data) : data;
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return 'data desconhecida';

  const hora = `${d.getHours()}:${DOIS(d.getMinutes())}`;
  const diferenca = Math.round((dia(agora) - dia(d)) / 86_400_000);

  if (diferenca === 0) return `hoje às ${hora}`;
  if (diferenca === 1) return `ontem às ${hora}`;
  if (diferenca === -1) return `amanhã às ${hora}`;
  // Dentro da semana o dia da semana ajuda mais que o número.
  if (diferenca > 1 && diferenca < 7) {
    const nomes = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
    return `${nomes[d.getDay()]} às ${hora}`;
  }
  return `${DOIS(d.getDate())}/${DOIS(d.getMonth() + 1)} às ${hora}`;
}

/** "até hoje às 18:00" — para liberação de visitante. */
export function ate(data: Date | string | null | undefined, agora: Date = new Date()): string {
  if (data == null) return 'sem prazo informado';
  return `até ${quando(data, agora)}`;
}

/**
 * "ABC1D23" vira "ABC-1D23": a placa fica legível para ler em voz alta.
 * Placa que não tem o formato esperado é devolvida como veio — inventar
 * separador no lugar errado atrapalha mais que ajudar.
 */
export function placa(texto: string | null | undefined): string {
  if (texto == null || texto.trim() === '') return 'sem placa';
  const limpa = texto.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (/^[A-Z]{3}[0-9]{4}$/.test(limpa) || /^[A-Z]{3}[0-9][A-Z][0-9]{2}$/.test(limpa)) {
    return `${limpa.slice(0, 3)}-${limpa.slice(3)}`;
  }
  return texto;
}

/** "Bloco C, apartamento 101" ou "Casa 14". */
export function unidade(u: { bloco?: string | null; numero: string } | null | undefined): string {
  if (u == null) return 'unidade não informada';
  const n = u.numero.trim();
  return u.bloco != null && u.bloco.trim() !== '' ? `Bloco ${u.bloco.trim()}, apartamento ${n}` : `Casa ${n}`;
}

/** "1 carro esperando sua aprovação" / "3 carros esperando sua aprovação". */
export function carrosEsperando(n: number): string {
  if (n === 0) return 'Nenhum carro esperando';
  return n === 1 ? '1 carro esperando sua aprovação' : `${n} carros esperando sua aprovação`;
}

/** O que aconteceu no portão, em palavra de gente. */
export function oQueAconteceu(acao: string, sentido: string): string {
  if (acao === 'NEGAR') return sentido === 'SAIDA' ? 'saída negada' : 'entrada negada';
  if (acao === 'CONSULTAR_PORTARIA') return 'foi para a portaria decidir';
  return sentido === 'SAIDA' ? 'saiu' : 'entrou';
}

/** Tipo de emergência como a pessoa fala. */
export function tipoDeEmergencia(tipo: string): string {
  const nomes: Record<string, string> = {
    SAUDE: 'Ambulância / problema de saúde',
    INCENDIO: 'Incêndio',
    POLICIA: 'Polícia',
    GERAL: 'Outra emergência',
  };
  return nomes[tipo] ?? 'Emergência';
}
