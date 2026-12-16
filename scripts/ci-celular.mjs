/**
 * Roda as verificações do aplicativo de celular, de dentro do `npm run ci`.
 *
 * `apps/celular` fica FORA dos workspaces (ver o package.json da raiz): o Expo
 * SDK 58 fixa React 19.3.0 e TypeScript 6, enquanto o monorepo usa 19.3.1 e
 * TypeScript 5.9. Hasteados juntos, um dos dois quebra.
 *
 * Mesmo assim os testes dele rodam no `ci` da raiz, de propósito: teste que
 * depende de alguém lembrar de rodar um segundo comando é teste que apodrece.
 * Se as dependências do app não estiverem instaladas, este script instala —
 * não pula calado, que seria a mesma coisa que não ter teste.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const app = join(raiz, 'apps', 'celular');

/**
 * O npm é chamado pelo PRÓPRIO Node, e não como `npm.cmd`.
 *
 * Desde a correção da CVE-2024-27980, o Node se recusa a executar arquivo .cmd
 * sem shell (EINVAL no Windows), e usar shell só para contornar isso abriria a
 * linha de comando para interpretação. `npm_execpath` é definido pelo npm quando
 * ele chama um script, e aponta para o npm-cli.js — então rodamos JavaScript com
 * JavaScript, sem shell nenhum.
 */
const npmCli = process.env.npm_execpath;
if (npmCli == null || npmCli === '') {
  console.error('Rode pelo npm: `npm run ci:celular` (preciso do npm_execpath).');
  process.exit(1);
}

const rodar = (argumentos) => execFileSync(process.execPath, [npmCli, ...argumentos], { cwd: app, stdio: 'inherit' });

if (!existsSync(join(app, 'node_modules'))) {
  console.log('[celular] dependências ausentes; instalando (demora na primeira vez)…');
  // `npm ci` respeita o package-lock.json próprio do app, que é o que mantém a
  // versão do Expo igual à que o Expo Go das lojas abre.
  rodar(['ci']);
}

rodar(['run', 'ci']);
