// Roda cada verificação ponta a ponta contra uma API recém-iniciada: os
// limites de tentativas (em memória) não vazam de uma suíte para outra.
// Uso: npm run e2e  (precisa de npm run build antes e da porta 4000 livre)
import { spawn } from 'node:child_process';

const SUITES = ['scripts/e2e/verifica-fase2.ts', 'scripts/e2e/verifica-fase3.ts', 'scripts/e2e/verifica-fase4.ts', 'scripts/e2e/verifica-fase5.ts', 'scripts/e2e/verifica-fase6.ts', 'scripts/e2e/verifica-fase7.ts', 'scripts/e2e/verifica-autocadastro.ts'];
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

async function apiNoAr() {
  for (let i = 0; i < 60; i += 1) {
    try {
      if ((await fetch('http://localhost:4000/saude')).ok) return true;
    } catch {
      // ainda subindo
    }
    await esperar(500);
  }
  return false;
}

function rodar(comando, args) {
  return new Promise((resolve) => {
    const p = spawn(comando, args, { stdio: 'inherit', shell: process.platform === 'win32' });
    p.on('exit', (codigo) => resolve(codigo ?? 1));
  });
}

let falhou = false;
for (const suite of SUITES) {
  try {
    await fetch('http://localhost:4000/saude');
    console.error('Já há algo na porta 4000. Pare a API antes de rodar o e2e.');
    process.exit(1);
  } catch {
    // porta livre
  }
  const api = spawn(process.execPath, ['--env-file-if-exists=.env', 'apps/api/dist/main.js'], { stdio: ['ignore', 'ignore', 'inherit'] });
  if (!(await apiNoAr())) {
    console.error('A API não subiu.');
    api.kill();
    process.exit(1);
  }
  console.log(`\n=== ${suite} ===`);
  const codigo = await rodar('npx', ['tsx', '--env-file-if-exists=.env', suite]);
  if (codigo !== 0) falhou = true;
  api.kill();
  await new Promise((r) => api.once('exit', r));
}
process.exit(falhou ? 1 : 0);
