/**
 * Dia da semana e minutos desde 0h no fuso do condomínio.
 *
 * O servidor do condomínio pode estar com o relógio do sistema em UTC; as
 * janelas de horário ("seg a sex, 8h às 18h") são sempre no horário local
 * do condomínio. Usa a base de fusos do próprio Node (Intl).
 */
const DIAS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function horaLocal(instante: Date, fuso: string): { diaDaSemana: number; minutos: number } {
  const partes = new Intl.DateTimeFormat('en-US', {
    timeZone: fuso,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instante);
  const valor = (t: string) => partes.find((p) => p.type === t)?.value ?? '';
  const dia = DIAS[valor('weekday')];
  if (dia === undefined) throw new Error(`Fuso inválido: ${fuso}`);
  return { diaDaSemana: dia, minutos: Number(valor('hour')) * 60 + Number(valor('minute')) };
}
