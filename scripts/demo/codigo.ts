/** Código TOTP atual da síndica de demonstração (ver scripts/demo/popular.ts). */
import { base32Encode, totpCode } from '../../apps/api/src/modulos/auth/totp.js';

const segredo = base32Encode(Buffer.from('smartgate-demonstracao-2026'));
const resta = 30 - (Math.floor(Date.now() / 1000) % 30);
console.log(`${totpCode(segredo)}  (vale por mais ${resta}s)`);
