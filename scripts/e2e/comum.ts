/**
 * Utilidades dos testes ponta a ponta. Só rodam contra a API local.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PrismaClient } from '@prisma/client';

import { hashPassword } from '../../apps/api/src/modulos/auth/password.js';
import { totpCode } from '../../apps/api/src/modulos/auth/totp.js';
import { PrismaClient as PrismaLocal } from '../../apps/local/gerado/prisma/index.js';

export const API = process.env.E2E_API ?? 'http://localhost:4000';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(API)) throw new Error('Este teste só roda contra a API local.');

let ok = 0;
export const falhas: string[] = [];
export function confere(nome: string, condicao: boolean, detalhe?: unknown): void {
  if (condicao) {
    ok += 1;
    console.log(`  ✓ ${nome}`);
  } else {
    falhas.push(nome);
    console.log(`  ✗ ${nome}${detalhe !== undefined ? ` — ${JSON.stringify(detalhe).slice(0, 400)}` : ''}`);
  }
}
export const secao = (t: string) => console.log(`\n${t}`);
export const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function ate(condicao: () => Promise<boolean>, ms = 15_000): Promise<boolean> {
  const fim = Date.now() + ms;
  while (Date.now() < fim) {
    if (await condicao()) return true;
    await esperar(150);
  }
  return false;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Corpo = any;
export interface Resposta {
  status: number;
  corpo: Corpo;
  texto: string;
}
export async function http(metodo: string, caminho: string, corpo?: unknown, token?: string): Promise<Resposta> {
  const r = await fetch(`${API}${caminho}`, {
    method: metodo,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(corpo !== undefined ? { body: JSON.stringify(corpo) } : {}),
  });
  const texto = await r.text();
  let json: Corpo = {};
  try {
    json = texto ? JSON.parse(texto) : {};
  } catch {
    json = {};
  }
  return { status: r.status, corpo: json, texto };
}

export const nuvem = new PrismaClient();
export function comoPlataforma<T>(fn: (tx: Parameters<Parameters<PrismaClient['$transaction']>[0]>[0]) => Promise<T>): Promise<T> {
  return nuvem.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('sg.escopo', 'plataforma', true)`;
    return fn(tx);
  });
}

export const sufixo = Date.now().toString(36);
export const emailDe = (quem: string) => `e2e-${quem}-${sufixo}@smartgate.test`;

/** SUPERADMIN de teste, criado direto no banco; devolve o token após configurar o MFA. */
export async function superadminDeTeste(): Promise<string> {
  const senha = `Super-${sufixo}-forte-e2e`;
  await comoPlataforma(async (tx) => {
    const u = await tx.usuario.create({ data: { email: emailDe('super'), nome: 'E2E Super', senhaHash: await hashPassword(senha) } });
    await tx.papelDoUsuario.create({ data: { usuarioId: u.id, papel: 'SUPERADMIN' } });
  });
  return (await entrarConfigurandoMfa(emailDe('super'), senha)).acesso;
}

export async function entrarConfigurandoMfa(email: string, senha: string) {
  const login = await http('POST', '/auth/entrar', { email, senha });
  const desafio = login.corpo.desafio as string;
  const c = await http('POST', '/auth/mfa/configurar', { desafio });
  const segredo = c.corpo.segredo as string;
  const ativar = await http('POST', '/auth/mfa/ativar', { desafio, codigo: totpCode(segredo) });
  return { login, ativar, segredo, acesso: ativar.corpo.acesso as string };
}

export async function entrar(email: string, senha: string): Promise<string> {
  const r = await http('POST', '/auth/entrar', { email, senha });
  if (r.corpo.etapa !== 'PRONTO') throw new Error(`login de ${email} não ficou pronto: ${r.texto}`);
  return r.corpo.acesso as string;
}

/** Banco local num esquema novo e vazio (nada é apagado) e pasta de chaves temporária. */
export function bancoLocalNovo(): PrismaLocal {
  const url = `${process.env.LOCAL_DATABASE_URL!.split('?')[0]}?schema=e2e_${sufixo}`;
  execFileSync('npx', ['prisma', 'migrate', 'deploy', '--schema', 'apps/local/prisma/schema.prisma'], {
    env: { ...process.env, LOCAL_DATABASE_URL: url },
    stdio: 'ignore',
    shell: true,
  });
  process.env.SG_DADOS_LOCAIS = mkdtempSync(join(tmpdir(), 'sg-e2e-'));
  return new PrismaLocal({ datasources: { db: { url } } });
}

export async function encerrar(): Promise<never> {
  await nuvem.$disconnect();
  console.log(`\n${ok} verificações ok, ${falhas.length} falha(s).`);
  process.exit(falhas.length > 0 ? 1 : 0);
}
