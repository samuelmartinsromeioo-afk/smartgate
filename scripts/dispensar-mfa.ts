/**
 * Põe um e-mail em `MFA_DISPENSADO_PARA` no `.env`, para a conta entrar sem
 * código de aplicativo autenticador.
 *
 * Usado por `scripts/demo/criar-sindico.ts` e `scripts/criar-superadmin.ts`.
 * A trava de verdade não está aqui: está em `apps/api/src/nucleo/config.ts`, que
 * recusa a partida da API em produção com a lista preenchida.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const CHAVE = 'MFA_DISPENSADO_PARA=';

export type Resultado = 'criada' | 'acrescentado' | 'já estava';

/** Acrescenta o e-mail sem mexer em mais nada do arquivo. */
export function dispensarNoEnv(caminho: string, email: string): Resultado {
  const texto = readFileSync(caminho, 'utf8');
  const linhas = texto.split(/\r?\n/);
  const i = linhas.findIndex((l) => l.startsWith(CHAVE));

  if (i < 0) {
    const fim = texto.endsWith('\n') ? '' : '\n';
    writeFileSync(
      caminho,
      `${texto}${fim}\n# --- Demonstração: contas que entram sem o segundo fator ---\n` +
        '# Vazio em produção, senão a API não sobe.\n' +
        `${CHAVE}${email}\n`,
      'utf8',
    );
    return 'criada';
  }

  const atuais = linhas[i]!
    .slice(CHAVE.length)
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e !== '');
  if (atuais.includes(email)) return 'já estava';
  linhas[i] = `${CHAVE}${[...atuais, email].join(',')}`;
  writeFileSync(caminho, linhas.join('\n'), 'utf8');
  return 'acrescentado';
}

/**
 * Dispensar o segundo fator em produção não é escolha de quem roda o script.
 * A API também recusa, mas errar aqui é mais barato do que errar lá.
 */
export function recusarEmProducao(): void {
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'NODE_ENV=production: não dá para dispensar o segundo fator. Em produção a API nem sobe com ' +
        'MFA_DISPENSADO_PARA preenchido. Crie a conta sem --sem-codigo e configure um autenticador na primeira entrada.',
    );
  }
}
