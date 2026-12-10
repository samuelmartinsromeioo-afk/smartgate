import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { type ParDeChaves, gerarParDeChaves } from '@sg/protocolo';

/**
 * A chave privada do servidor local fica num arquivo da própria máquina
 * (pasta dados-locais, fora do git), com permissão só para o dono. Ela nunca
 * é enviada: a nuvem conhece apenas a pública.
 */
export function pastaDeDados(): string {
  return resolve(process.env.SG_DADOS_LOCAIS ?? 'dados-locais');
}

const arquivo = () => join(pastaDeDados(), 'chave-do-servidor.json');

export function lerChaves(): ParDeChaves | null {
  if (!existsSync(arquivo())) return null;
  const c = JSON.parse(readFileSync(arquivo(), 'utf8')) as ParDeChaves;
  return { publica: c.publica, privada: c.privada };
}

export function criarChaves(): ParDeChaves {
  if (existsSync(arquivo())) throw new Error('Este servidor já tem chave. Para reinstalar, revogue-o na plataforma e apague a pasta dados-locais.');
  mkdirSync(pastaDeDados(), { recursive: true });
  const par = gerarParDeChaves();
  writeFileSync(arquivo(), JSON.stringify(par), { mode: 0o600 });
  try {
    chmodSync(arquivo(), 0o600);
  } catch {
    // Windows: permissão via ACL da pasta; documentado no guia de instalação.
  }
  return par;
}
