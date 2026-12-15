/**
 * Instalação do servidor local, do zero (§23, item 13).
 *
 * Quem roda isto é um técnico na guarita do condomínio, provavelmente de pé,
 * com a internet do lugar. Então o programa segue três regras:
 *
 *  1. **Confere tudo antes de mexer em qualquer coisa.** Node, Postgres, disco,
 *     portas livres. Falhar na metade de uma instalação é pior do que não
 *     começar: deixa a máquina num estado que ninguém sabe descrever.
 *  2. **Diz o que vai fazer e por quê, em português.** Cada passo imprime o que
 *     está fazendo. Quando falha, a mensagem diz o que fazer a seguir, não só o
 *     que deu errado.
 *  3. **É repetível.** Rodar de novo numa instalação pela metade continua de
 *     onde parou, em vez de quebrar. Nada aqui apaga dado.
 *
 * Uso:
 *   node scripts/instalar-servidor-local.mjs conferir
 *   node scripts/instalar-servidor-local.mjs instalar \
 *     --banco "postgresql://sg_local:SENHA@localhost:5432/smartgate_local" \
 *     --api https://api.exemplo \
 *     --token <token de instalação, gerado no painel da plataforma>
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { appendFileSync, existsSync, mkdirSync, readFileSync, statfsSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { platform } from 'node:os';
import { join, resolve } from 'node:path';

const comando = process.argv[2];
const arg = (nome, padrao) => {
  const i = process.argv.indexOf(`--${nome}`);
  return i >= 0 ? process.argv[i + 1] : padrao;
};

const RAIZ = resolve(arg('raiz', process.cwd()));
const PASTA_DE_DADOS = join(RAIZ, 'apps', 'local', 'dados-locais');
const ENV = join(RAIZ, '.env');

let problemas = 0;
const ok = (t) => console.log(`  [ok]    ${t}`);
const aviso = (t) => console.log(`  [aviso] ${t}`);
const erro = (t, comoResolver) => {
  problemas += 1;
  console.log(`  [FALHA] ${t}`);
  if (comoResolver) for (const l of comoResolver.split('\n')) console.log(`          ${l}`);
};

function rodar(programa, args, opcoes = {}) {
  return execFileSync(programa, args, { encoding: 'utf8', cwd: RAIZ, stdio: ['ignore', 'pipe', 'pipe'], ...opcoes });
}

function portaLivre(porta) {
  return new Promise((resolve_) => {
    const s = createServer();
    s.once('error', () => resolve_(false));
    s.once('listening', () => s.close(() => resolve_(true)));
    s.listen(porta, '0.0.0.0');
  });
}

function ferramenta(nome) {
  const pasta = process.env.PG_BIN;
  return pasta != null && pasta !== '' ? join(pasta, nome) : nome;
}

// -----------------------------------------------------------------------------
// conferir
// -----------------------------------------------------------------------------

async function conferir({ silencioso = false } = {}) {
  if (!silencioso) {
    console.log('SmartGate — conferência do servidor local');
    console.log(`Pasta do projeto: ${RAIZ}`);
    console.log('');
    console.log('Programas');
  }

  const [maior] = process.versions.node.split('.').map(Number);
  if (maior >= 22) ok(`Node ${process.versions.node}`);
  else erro(`Node ${process.versions.node} é antigo demais`, 'Instale o Node 22 ou mais novo: https://nodejs.org');

  try {
    const v = rodar(ferramenta('psql'), ['--version']).trim();
    ok(v);
  } catch {
    erro(
      'psql não encontrado',
      'Instale o cliente do PostgreSQL, ou aponte PG_BIN para a pasta bin dele.\nEx.: PG_BIN="C:/Program Files/PostgreSQL/17/bin"',
    );
  }

  if (!silencioso) {
    console.log('');
    console.log('Máquina');
  }
  try {
    mkdirSync(PASTA_DE_DADOS, { recursive: true });
    const fs = statfsSync(PASTA_DE_DADOS);
    const livreGb = (Number(fs.bavail) * Number(fs.bsize)) / 1024 ** 3;
    if (livreGb >= 20) ok(`disco: ${livreGb.toFixed(1)} GB livres`);
    else if (livreGb >= 5) aviso(`disco: só ${livreGb.toFixed(1)} GB livres — a fila de eventos cabe, mas sem folga`);
    else erro(`disco: ${livreGb.toFixed(1)} GB livres`, 'Libere espaço antes de instalar. Sem disco, o servidor não grava as passagens.');
  } catch (e) {
    erro(`não consegui medir o disco de ${PASTA_DE_DADOS}`, String(e).slice(0, 160));
  }

  if (!silencioso) {
    console.log('');
    console.log('Portas');
  }
  for (const [porta, para] of [
    [Number(process.env.PORTA_DAS_CAMERAS ?? 8080), 'receptor das câmeras'],
    [Number(process.env.PORTA_DA_PORTARIA ?? 8081), 'tela da portaria'],
  ]) {
    if (await portaLivre(porta)) ok(`${porta} livre (${para})`);
    else erro(`${porta} ocupada (${para})`, `Pare o programa que está usando a porta ${porta}, ou mude a variável de ambiente.`);
  }

  const banco = arg('banco', process.env.LOCAL_DATABASE_URL);
  if (!silencioso) {
    console.log('');
    console.log('Banco do servidor local');
  }
  if (banco == null) {
    erro('não sei o endereço do banco', 'Passe --banco "postgresql://usuario:senha@localhost:5432/smartgate_local"');
  } else {
    try {
      const r = rodar(ferramenta('psql'), [banco, '-At', '-c', 'select current_user, version()'], {
        env: { ...process.env, PGCONNECT_TIMEOUT: '10' },
      });
      const [usuario] = r.trim().split('|');
      ok(`conectou como "${usuario}"`);
      const super_ = rodar(ferramenta('psql'), [banco, '-At', '-c', 'select rolsuper from pg_roles where rolname = current_user']).trim();
      if (super_ === 't') {
        // No banco LOCAL não há RLS, então superusuário aqui não quebra o
        // isolamento — mas é privilégio a mais numa máquina exposta.
        aviso('este usuário é superusuário do Postgres; prefira um usuário comum nesta máquina');
      } else {
        ok('usuário sem superusuário, como deve ser');
      }
    } catch (e) {
      erro('não consegui conectar no banco', `${String(e).slice(0, 200)}\nConfira endereço, usuário, senha e se o Postgres está no ar.`);
    }
  }

  if (!silencioso) {
    console.log('');
    console.log('Arquivos');
  }
  if (existsSync(ENV)) ok('.env existe');
  else aviso('.env ainda não existe — "instalar" cria um');
  if (existsSync(join(PASTA_DE_DADOS, 'chave-do-servidor.json'))) ok('chave do servidor já existe (já foi inscrito antes)');
  else aviso('sem chave do servidor — "instalar" inscreve este servidor na nuvem');

  if (!silencioso) {
    console.log('');
    if (problemas === 0) {
      console.log('Tudo pronto para instalar:');
      console.log('  node scripts/instalar-servidor-local.mjs instalar --banco <...> --api <...> --token <...>');
    } else {
      console.log(`${problemas} problema(s) acima. Resolva antes de instalar.`);
      process.exitCode = 1;
    }
  }
  return problemas === 0;
}

// -----------------------------------------------------------------------------
// instalar
// -----------------------------------------------------------------------------

function escreverEnvSeFaltar(chaves) {
  const atual = existsSync(ENV) ? readFileSync(ENV, 'utf8') : '';
  const novas = Object.entries(chaves).filter(([k]) => !new RegExp(`^${k}=`, 'm').test(atual));
  if (novas.length === 0) return [];
  appendFileSync(ENV, `${atual.endsWith('\n') || atual === '' ? '' : '\n'}${novas.map(([k, v]) => `${k}=${v}`).join('\n')}\n`, {
    mode: 0o600,
  });
  return novas.map(([k]) => k);
}

async function instalar() {
  const banco = arg('banco', process.env.LOCAL_DATABASE_URL);
  const api = arg('api');
  const token = arg('token');

  console.log('SmartGate — instalação do servidor local');
  console.log('');
  console.log('1. Conferindo o que precisa estar pronto…');
  const limpo = await conferir({ silencioso: true });
  if (!limpo) {
    console.log('');
    console.log('A conferência encontrou problemas. Rode "conferir" para ver a lista e resolva antes.');
    process.exit(1);
  }
  if (api == null || token == null) {
    console.log('');
    console.log('Faltam --api e --token. O token de instalação é gerado no painel da plataforma,');
    console.log('em Condomínio → Servidores locais → Cadastrar. Ele vale 24 h e serve uma vez só.');
    process.exit(1);
  }

  console.log('');
  console.log('2. Pasta de dados e segredos…');
  mkdirSync(PASTA_DE_DADOS, { recursive: true });
  ok(PASTA_DE_DADOS);
  const criadas = escreverEnvSeFaltar({
    LOCAL_DATABASE_URL: banco,
    // Segredo comum das câmeras. O §14 pede um por equipamento; este fica como
    // rede de segurança para a câmera que ainda não tem o seu.
    CAMERAS_TOKEN: randomBytes(32).toString('base64url'),
    PORTA_DAS_CAMERAS: '8080',
    PORTA_DA_PORTARIA: '8081',
    SITE_DA_PORTARIA: join(RAIZ, 'apps', 'portaria', 'dist').replace(/\\/g, '/'),
  });
  if (criadas.length > 0) ok(`.env: ${criadas.join(', ')}`);
  else ok('.env já tinha tudo');

  console.log('');
  console.log('3. Estrutura do banco…');
  const r = spawnSync('npx', ['prisma', 'migrate', 'deploy', '--schema', 'apps/local/prisma/schema.prisma'], {
    cwd: RAIZ,
    env: { ...process.env, LOCAL_DATABASE_URL: banco },
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
  if (r.status !== 0) {
    erro('as migrações não rodaram', (r.stderr ?? '').slice(0, 400));
    process.exit(1);
  }
  ok('migrações aplicadas');

  console.log('');
  console.log('4. Compilando…');
  const b = spawnSync('npm', ['run', 'build'], { cwd: RAIZ, encoding: 'utf8', shell: process.platform === 'win32' });
  if (b.status !== 0) {
    erro('a compilação falhou', (b.stderr ?? '').slice(0, 400));
    process.exit(1);
  }
  ok('compilado');

  console.log('');
  console.log('5. Inscrevendo este servidor na nuvem…');
  if (existsSync(join(PASTA_DE_DADOS, 'chave-do-servidor.json'))) {
    aviso('já existe chave neste servidor; pulando a inscrição');
  } else {
    const i = spawnSync(
      process.execPath,
      ['--env-file-if-exists=../../.env', 'dist/main.js', 'inscrever', '--api', api, '--token', token],
      { cwd: join(RAIZ, 'apps', 'local'), encoding: 'utf8' },
    );
    if (i.status !== 0) {
      erro('a inscrição falhou', `${(i.stdout ?? '') + (i.stderr ?? '')}`.slice(0, 400));
      console.log('');
      console.log('Causas comuns: token já usado (ele serve uma vez), token vencido (24 h),');
      console.log('ou a máquina não alcança a API. Gere outro token no painel e tente de novo.');
      process.exit(1);
    }
    ok((i.stdout ?? '').trim().split('\n').pop() ?? 'inscrito');
  }

  console.log('');
  console.log('6. Modelos de fiação (edite com o que a vistoria encontrou)…');
  for (const [nome, conteudo] of [
    [
      'cameras.json',
      [
        {
          nome: 'cam-entrada',
          driver: 'generico',
          portaoId: null,
          sentido: 'ENTRADA',
          segredoEm: 'CAM_ENTRADA_SEGREDO',
        },
      ],
    ],
    [
      'portoes.json',
      [
        {
          nome: 'portao-entrada',
          portaoId: null,
          driver: 'rele-http',
          endereco: 'http://192.168.1.60',
          saida: 1,
          segredoEm: 'PORTAO_ENTRADA_SEGREDO',
        },
      ],
    ],
  ]) {
    const caminho = join(PASTA_DE_DADOS, nome);
    if (existsSync(caminho)) {
      aviso(`${nome} já existe; não foi tocado`);
    } else {
      writeFileSync(caminho, `${JSON.stringify(conteudo, null, 2)}\n`);
      ok(`${nome} criado como modelo`);
    }
  }

  const segredos = escreverEnvSeFaltar({
    CAM_ENTRADA_SEGREDO: randomBytes(32).toString('base64url'),
    PORTAO_ENTRADA_SEGREDO: randomBytes(24).toString('base64url'),
  });
  if (segredos.length > 0) ok(`segredos por equipamento gerados: ${segredos.join(', ')}`);

  console.log('');
  console.log('--- instalado ---------------------------------------------------');
  console.log('');
  console.log('Falta a parte que só quem está no local sabe:');
  console.log('');
  console.log(`  1. Edite ${join(PASTA_DE_DADOS, 'cameras.json')}`);
  console.log('     (nome, driver e o portaoId que aparece no painel do condomínio)');
  console.log(`  2. Edite ${join(PASTA_DE_DADOS, 'portoes.json')}`);
  console.log('     (endereço da controladora e qual saída de relé comanda o portão)');
  console.log('  3. Configure cada câmera para enviar ao receptor:');
  console.log(`     POST http://<ip-desta-maquina>:${process.env.PORTA_DAS_CAMERAS ?? 8080}/camera/<driver>/<nome>`);
  console.log('     com o cabeçalho  authorization: Bearer <o segredo daquela câmera>');
  console.log('');
  console.log('Depois, confira e suba:');
  console.log('');
  console.log('  node apps/local/dist/main.js diagnostico');
  console.log('  npm run agente -w @sg/local');
  console.log('');
  console.log('Para subir sozinho quando a máquina ligar, veja docs/13-instalacao-servidor-local.md');
  console.log('(serviço do Windows ou unidade systemd, com os arquivos prontos).');
}

// -----------------------------------------------------------------------------

if (comando === 'conferir') {
  void conferir();
} else if (comando === 'instalar') {
  instalar().catch((e) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
} else {
  console.error('Use: conferir | instalar');
  console.error('  node scripts/instalar-servidor-local.mjs conferir --banco "postgresql://..."');
  console.error('  node scripts/instalar-servidor-local.mjs instalar --banco "postgresql://..." --api <url> --token <token>');
  console.error(`  (esta máquina é ${platform()}; use PG_BIN se o psql não estiver no PATH)`);
  process.exit(1);
}
