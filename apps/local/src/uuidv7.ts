import { randomBytes } from 'node:crypto';

/**
 * UUIDv7 (RFC 9562): começa pelo instante em milissegundos, então os ids
 * saem em ordem de criação — bom para índice e para a ordem do outbox — e o
 * resto é aleatório, então dois servidores nunca geram o mesmo id.
 */
export function uuidv7(agora: number = Date.now()): string {
  const b = randomBytes(16);
  b.writeUIntBE(agora, 0, 6);
  b[6] = ((b[6] as number) & 0x0f) | 0x70; // versão 7
  b[8] = ((b[8] as number) & 0x3f) | 0x80; // variante RFC
  const h = b.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
