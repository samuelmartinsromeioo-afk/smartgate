/**
 * Backup, restauração e o TESTE de restauração (§18).
 *
 * O §18 diz que "backup só conta depois de restaurado em teste", e é essa
 * frase que organiza este arquivo. Fazer o backup é a parte fácil; o que dá
 * confiança é o subcomando `verificar`, que faz um backup, restaura num banco
 * descartável e confere que o conteúdo chegou inteiro — incluindo decifrar uma
 * placa, porque um dump que restaura mas com a chave errada é um backup que
 * não serve para nada e parece bom.
 *
 * Decisões:
 *
 * - **Papel próprio para o backup** (`BACKUP_DATABASE_URL`). O usuário da
 *   aplicação NÃO consegue fazer backup, e isso não é defeito: as tabelas têm
 *   `FORCE ROW LEVEL SECURITY`, que vale inclusive para o dono, então o
 *   `pg_dump` dele falha ao copiar as linhas. Quem faz backup precisa de um
 *   papel com `BYPASSRLS` — e justamente por isso ele é separado, usado só pelo
 *   backup, nunca pela API. O SQL para criá-lo está em `docs/10`.
 * - **Cifrado com chave PRÓPRIA** (`BACKUP_CHAVE`), separada da `CHAVE_DE_CIFRA`
 *   dos campos. Quem obtiver o backup não ganha a chave dos campos, e quem
 *   obtiver a chave dos campos não lê o backup. O dump sai do pg_dump já com as
 *   placas cifradas; esta segunda camada é contra a cópia externa extraviada.
 * - **AES-256-GCM em fluxo**: o dump nunca precisa caber na memória, e o GCM
 *   autentica — um arquivo adulterado não decifra, em vez de restaurar lixo.
 * - **Restaurar NUNCA escreve no banco de produção por acidente**: o destino é
 *   obrigatório e, se for o mesmo da `DATABASE_URL`, exige `--forcar`.
 * - **Manifesto ao lado**: SHA-256 do dump em claro e do arquivo cifrado,
 *   tamanho, data e versão do Postgres. É com ele que a "verificação de
 *   integridade" do §18 deixa de ser uma promessa.
 *
 * Uso:
 *   node scripts/backup/backup.mjs fazer [--pasta backups]
 *   node scripts/backup/backup.mjs restaurar --arquivo <x.sgbak> --banco <nome> [--forcar]
 *   node scripts/backup/backup.mjs verificar [--pasta backups] [--manter]
 */
import { spawn } from 'node:child_process';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';

const PREFIXO = Buffer.from('SGBAK1\n');
const comando = process.argv[2];

function argumento(nome, padrao) {
  const i = process.argv.indexOf(`--${nome}`);
  return i >= 0 ? process.argv[i + 1] : padrao;
}
const tem = (nome) => process.argv.includes(`--${nome}`);

function exigir(valor, mensagem) {
  if (valor == null || valor === '') {
    console.error(mensagem);
    process.exit(1);
  }
  return valor;
}

/** Chave do backup: 32 bytes em base64. Falta dela é erro, não aviso. */
function chaveDoBackup() {
  const bruta = exigir(
    process.env.BACKUP_CHAVE,
    'Defina BACKUP_CHAVE (32 bytes em base64). Gere uma com:\n  node -e "console.log(require(\'node:crypto\').randomBytes(32).toString(\'base64\'))"',
  );
  const chave = Buffer.from(bruta, 'base64');
  if (chave.length !== 32) {
    console.error('BACKUP_CHAVE precisa ter exatamente 32 bytes em base64.');
    process.exit(1);
  }
  return chave;
}

/** Caminho do pg_dump e companhia. */
function ferramenta(nome) {
  const pasta = process.env.PG_BIN;
  return pasta != null && pasta !== '' ? join(pasta, nome) : nome;
}

function rodar(programa, args, opcoes = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(programa, args, { stdio: ['ignore', 'pipe', 'pipe'], ...opcoes });
    let saida = '';
    let erro = '';
    p.stdout?.on('data', (d) => (saida += d));
    p.stderr?.on('data', (d) => (erro += d));
    p.on('error', reject);
    p.on('exit', (codigo) =>
      codigo === 0 ? resolve(saida) : reject(new Error(`${programa} saiu com ${codigo}: ${erro.slice(0, 500)}`)),
    );
  });
}

/** Quebra a URL do Postgres no que as ferramentas de linha de comando querem. */
function partesDaUrl(url) {
  const u = new URL(url);
  return {
    host: u.hostname,
    porta: u.port === '' ? '5432' : u.port,
    usuario: decodeURIComponent(u.username),
    senha: decodeURIComponent(u.password),
    banco: u.pathname.replace(/^\//, '').split('?')[0],
  };
}

function ambienteComSenha(partes) {
  return { ...process.env, PGPASSWORD: partes.senha };
}

// -----------------------------------------------------------------------------
// fazer
// -----------------------------------------------------------------------------

/**
 * Um backup por banco: o da nuvem e o do servidor local são independentes, e
 * restaurar um não deve exigir o outro.
 */
async function fazer() {
  const chave = chaveDoBackup();
  const pasta = argumento('pasta', 'backups');
  mkdirSync(pasta, { recursive: true });
  const marca = new Date().toISOString().replace(/[:.]/g, '-');

  // O papel do backup atravessa o RLS; o da aplicação, não (e não deve).
  const bancos = [
    { nome: 'nuvem', url: process.env.BACKUP_DATABASE_URL ?? process.env.DATABASE_URL },
    { nome: 'local', url: process.env.BACKUP_LOCAL_DATABASE_URL ?? process.env.LOCAL_DATABASE_URL },
  ].filter((b) => b.url != null && b.url !== '');
  if (bancos.length === 0) exigir(null, 'Nem DATABASE_URL nem LOCAL_DATABASE_URL estão definidas.');

  const feitos = [];
  for (const banco of bancos) {
    const partes = partesDaUrl(banco.url);
    const bruto = join(tmpdir(), `sg-${banco.nome}-${marca}.dump`);
    const destino = join(pasta, `${marca}-${banco.nome}.sgbak`);

    // Formato custom (-Fc): pg_restore consegue restaurar seletivamente e o
    // arquivo já vem comprimido.
    try {
      await rodar(
        ferramenta('pg_dump'),
        ['-h', partes.host, '-p', partes.porta, '-U', partes.usuario, '-d', partes.banco, '-Fc', '--no-owner', '--no-privileges', '-f', bruto],
        { env: ambienteComSenha(partes) },
      );
    } catch (e) {
      rmSync(bruto, { force: true });
      if (/row.level security|segurança no nível de linha/i.test(String(e))) {
        console.error('');
        console.error(`O papel "${partes.usuario}" não consegue copiar as linhas: as tabelas têm FORCE ROW LEVEL SECURITY,`);
        console.error('que vale até para o dono. Isso é o isolamento entre condomínios funcionando — não mexa nele.');
        console.error('Crie um papel SÓ para o backup, com BYPASSRLS, e aponte BACKUP_DATABASE_URL para ele:');
        console.error('');
        console.error("  CREATE ROLE sg_backup WITH LOGIN PASSWORD 'troque-esta-senha' BYPASSRLS;");
        console.error(`  GRANT CONNECT ON DATABASE ${partes.banco} TO sg_backup;`);
        console.error('  GRANT USAGE ON SCHEMA public TO sg_backup;');
        console.error('  GRANT SELECT ON ALL TABLES IN SCHEMA public TO sg_backup;');
        console.error('  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO sg_backup;');
        console.error('');
        console.error(`  BACKUP_DATABASE_URL=postgresql://sg_backup:SENHA@${partes.host}:${partes.porta}/${partes.banco}`);
        console.error('');
        process.exit(1);
      }
      throw e;
    }

    const hashEmClaro = createHash('sha256');
    for await (const pedaco of createReadStream(bruto)) hashEmClaro.update(pedaco);
    const emClaro = hashEmClaro.digest('hex');
    const tamanhoEmClaro = statSync(bruto).size;

    // Cifra em fluxo: o dump não precisa caber na memória.
    const iv = randomBytes(12);
    const cifrador = createCipheriv('aes-256-gcm', chave, iv);
    const saida = createWriteStream(destino);
    saida.write(PREFIXO);
    saida.write(iv);
    await pipeline(createReadStream(bruto), cifrador, saida, { end: false });
    // A etiqueta do GCM só existe depois do final() e vai no fim do arquivo.
    await new Promise((pronto) => saida.end(cifrador.getAuthTag(), pronto));
    rmSync(bruto, { force: true });

    const hashCifrado = createHash('sha256');
    for await (const pedaco of createReadStream(destino)) hashCifrado.update(pedaco);

    const manifesto = {
      versao: 1,
      banco: banco.nome,
      origem: partes.banco,
      em: new Date().toISOString(),
      postgres: (await rodar(ferramenta('pg_dump'), ['--version'])).trim(),
      tamanhoEmClaro,
      tamanhoCifrado: statSync(destino).size,
      sha256EmClaro: emClaro,
      sha256Cifrado: hashCifrado.digest('hex'),
      cifra: 'aes-256-gcm',
    };
    writeFileSync(`${destino}.json`, `${JSON.stringify(manifesto, null, 2)}\n`);
    feitos.push({ destino, manifesto });
    console.log(`${banco.nome}: ${destino} (${(manifesto.tamanhoCifrado / 1048576).toFixed(1)} MiB)`);
  }

  console.log('');
  console.log('Backup feito. Ele só CONTA depois de restaurado em teste (§18):');
  console.log('  node scripts/backup/backup.mjs verificar');
  console.log('Leve uma cópia para fora desta máquina: um backup ao lado do banco não é backup.');
  return feitos;
}

// -----------------------------------------------------------------------------
// restaurar
// -----------------------------------------------------------------------------

/** Decifra para um arquivo temporário e devolve o caminho. */
async function decifrarPara(arquivo, chave) {
  const bruto = readFileSync(arquivo);
  if (!bruto.subarray(0, PREFIXO.length).equals(PREFIXO)) {
    throw new Error('este arquivo não é um backup do SmartGate (prefixo diferente)');
  }
  const iv = bruto.subarray(PREFIXO.length, PREFIXO.length + 12);
  const etiqueta = bruto.subarray(bruto.length - 16);
  const conteudo = bruto.subarray(PREFIXO.length + 12, bruto.length - 16);

  const decifrador = createDecipheriv('aes-256-gcm', chave, iv);
  decifrador.setAuthTag(etiqueta);
  let dump;
  try {
    dump = Buffer.concat([decifrador.update(conteudo), decifrador.final()]);
  } catch {
    // GCM: ou a chave está errada, ou o arquivo foi adulterado. Nos dois casos
    // restaurar seria pior do que falhar.
    throw new Error('não foi possível decifrar: chave errada ou arquivo adulterado');
  }
  const caminho = join(tmpdir(), `sg-restaurar-${Date.now()}.dump`);
  writeFileSync(caminho, dump);
  return caminho;
}

async function restaurar() {
  const chave = chaveDoBackup();
  const arquivo = exigir(argumento('arquivo'), 'Informe --arquivo <backup.sgbak>.');
  const bancoDestino = exigir(argumento('banco'), 'Informe --banco <nome do banco de destino>.');
  const url = exigir(process.env.DATABASE_URL, 'DATABASE_URL não está definida (é de onde vêm host, usuário e senha).');
  const partes = partesDaUrl(url);

  if (bancoDestino === partes.banco && !tem('forcar')) {
    console.error(`Recusando: "${bancoDestino}" é o banco da DATABASE_URL. Restaure num banco novo, ou passe --forcar se é mesmo isso que você quer.`);
    process.exit(1);
  }

  // Confere o manifesto antes de tocar no banco.
  const manifesto = existsSync(`${arquivo}.json`) ? JSON.parse(readFileSync(`${arquivo}.json`, 'utf8')) : null;
  if (manifesto != null) {
    const hash = createHash('sha256');
    for await (const pedaco of createReadStream(arquivo)) hash.update(pedaco);
    const atual = hash.digest('hex');
    if (atual !== manifesto.sha256Cifrado) {
      console.error('O arquivo não bate com o manifesto: ele foi alterado ou corrompido. Restauração cancelada.');
      process.exit(1);
    }
    console.log('Integridade conferida pelo manifesto.');
  } else {
    console.log('Sem manifesto ao lado do arquivo: a integridade será conferida só pelo GCM.');
  }

  const dump = await decifrarPara(arquivo, chave);
  if (manifesto != null) {
    const hash = createHash('sha256').update(readFileSync(dump)).digest('hex');
    if (hash !== manifesto.sha256EmClaro) {
      rmSync(dump, { force: true });
      console.error('O dump decifrado não bate com o manifesto. Restauração cancelada.');
      process.exit(1);
    }
  }

  try {
    const env = ambienteComSenha(partes);
    const base = ['-h', partes.host, '-p', partes.porta, '-U', partes.usuario];
    await rodar(ferramenta('createdb'), [...base, bancoDestino], { env }).catch((e) => {
      if (!/already exists|já existe/i.test(String(e))) throw e;
      console.log(`O banco "${bancoDestino}" já existe; restaurando por cima do que estiver lá.`);
    });
    await rodar(ferramenta('pg_restore'), [...base, '-d', bancoDestino, '--no-owner', '--no-privileges', dump], { env });
    console.log(`Restaurado em "${bancoDestino}".`);
  } finally {
    rmSync(dump, { force: true });
  }
  return bancoDestino;
}

// -----------------------------------------------------------------------------
// verificar — o teste de restauração do §18
// -----------------------------------------------------------------------------

async function consultar(partes, banco, sql) {
  const saida = await rodar(
    ferramenta('psql'),
    ['-h', partes.host, '-p', partes.porta, '-U', partes.usuario, '-d', banco, '-At', '-F', '|', '-c', sql],
    { env: ambienteComSenha(partes) },
  );
  return saida.trim().split('\n').filter((l) => l.length > 0);
}

/**
 * Faz um backup, restaura num banco descartável e confere que o conteúdo
 * chegou — é isto que transforma "temos backup" em "temos backup".
 */
async function verificar() {
  const chave = chaveDoBackup();
  // Contar linhas na ORIGEM também precisa atravessar o RLS, pelo mesmo motivo
  // do pg_dump: senão a comparação sairia "0 = 0" e passaria sem provar nada.
  const url = exigir(
    process.env.BACKUP_DATABASE_URL ?? process.env.DATABASE_URL,
    'DATABASE_URL não está definida.',
  );
  const partes = partesDaUrl(url);
  const pasta = argumento('pasta', 'backups');

  console.log('1. Fazendo o backup…');
  const feitos = await fazer();
  const daNuvem = feitos.find((f) => f.manifesto.banco === 'nuvem');
  if (daNuvem == null) throw new Error('não saiu backup do banco da nuvem');

  const bancoDeTeste = `sg_restauracao_${Date.now()}`;
  const base = ['-h', partes.host, '-p', partes.porta, '-U', partes.usuario];
  const env = ambienteComSenha(partes);

  const problemas = [];
  const ok = (nome) => console.log(`   ✓ ${nome}`);
  const falhou = (nome, detalhe) => {
    problemas.push(nome);
    console.log(`   ✗ ${nome}${detalhe != null ? ` — ${detalhe}` : ''}`);
  };

  console.log(`\n2. Restaurando em "${bancoDeTeste}" (banco descartável)…`);
  const dump = await decifrarPara(daNuvem.destino, chave);
  try {
    await rodar(ferramenta('createdb'), [...base, bancoDeTeste], { env });
    await rodar(ferramenta('pg_restore'), [...base, '-d', bancoDeTeste, '--no-owner', '--no-privileges', dump], { env });
    ok('o dump restaurou sem erro');

    console.log('\n3. Conferindo o conteúdo restaurado…');

    // As tabelas que importam existem?
    const TABELAS = ['users', 'condominiums', 'units', 'residents', 'vehicles', 'access_events', 'audit_logs', 'visitor_authorizations'];
    const presentes = await consultar(partes, bancoDeTeste, `SELECT table_name FROM information_schema.tables WHERE table_schema='public'`);
    const faltando = TABELAS.filter((t) => !presentes.includes(t));
    if (faltando.length === 0) ok(`as ${TABELAS.length} tabelas principais estão lá`);
    else falhou('faltam tabelas no banco restaurado', faltando.join(', '));

    // As contagens batem com as da origem?
    for (const tabela of TABELAS) {
      const [origem] = await consultar(partes, partes.banco, `SELECT COUNT(*) FROM ${tabela}`);
      const [copia] = await consultar(partes, bancoDeTeste, `SELECT COUNT(*) FROM ${tabela}`);
      if (origem === copia) ok(`${tabela}: ${copia} linha(s), igual à origem`);
      else falhou(`${tabela} veio com contagem diferente`, `origem ${origem}, cópia ${copia}`);
    }

    // O RLS veio junto? Um backup que restaura sem as políticas devolve um
    // banco em que todo condomínio enxerga todo mundo.
    const comRls = await consultar(
      partes,
      bancoDeTeste,
      `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relrowsecurity`,
    );
    if (comRls.length > 0) ok(`o RLS veio junto em ${comRls.length} tabela(s)`);
    else falhou('nenhuma tabela restaurada tem RLS ligado', 'o isolamento entre condomínios não sobreviveu ao backup');

    const politicas = await consultar(partes, bancoDeTeste, `SELECT policyname FROM pg_policies WHERE schemaname='public'`);
    if (politicas.length > 0) ok(`${politicas.length} política(s) de RLS restauradas`);
    else falhou('as políticas de RLS não vieram no backup');

    // E a placa ainda decifra com a CHAVE_DE_CIFRA? Um dump que restaura mas
    // cujas placas ninguém consegue ler é um backup inútil com cara de bom.
    const [exemplo] = await consultar(partes, bancoDeTeste, `SELECT placa_cifrada FROM vehicles LIMIT 1`);
    if (exemplo == null) {
      console.log('   · não há veículo para conferir a cifra (banco vazio)');
    } else if (process.env.CHAVE_DE_CIFRA == null) {
      console.log('   · CHAVE_DE_CIFRA não está no ambiente: não dá para conferir se a placa decifra');
    } else {
      try {
        const [, iv, etiqueta, conteudo] = exemplo.split(':');
        const d = createDecipheriv('aes-256-gcm', Buffer.from(process.env.CHAVE_DE_CIFRA, 'base64'), Buffer.from(iv, 'base64url'));
        d.setAuthTag(Buffer.from(etiqueta, 'base64url'));
        const placa = Buffer.concat([d.update(Buffer.from(conteudo, 'base64url')), d.final()]).toString('utf8');
        if (/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(placa)) ok('uma placa do banco restaurado decifra com a chave de cifra');
        else falhou('a placa decifrou mas não parece uma placa', placa.slice(0, 4));
      } catch (e) {
        falhou('a placa do banco restaurado NÃO decifra', String(e).slice(0, 120));
      }
    }
  } finally {
    rmSync(dump, { force: true });
    if (!tem('manter')) {
      await rodar(ferramenta('dropdb'), [...base, '--force', bancoDeTeste], { env }).catch((e) =>
        console.log(`(não consegui apagar o banco de teste "${bancoDeTeste}": ${String(e).slice(0, 120)})`),
      );
    } else {
      console.log(`\nO banco de teste "${bancoDeTeste}" ficou de pé (--manter).`);
    }
  }

  console.log('');
  if (problemas.length === 0) {
    console.log(`RESTAURAÇÃO VERIFICADA. O backup em ${pasta} conta como backup (§18).`);
    return true;
  }
  console.log(`RESTAURAÇÃO COM ${problemas.length} PROBLEMA(S). Até resolver, trate este backup como inexistente.`);
  process.exitCode = 1;
  return false;
}

// -----------------------------------------------------------------------------

const comandos = { fazer, restaurar, verificar };
const escolhido = comandos[comando];
if (escolhido == null) {
  console.error('Use: fazer | restaurar | verificar');
  console.error('  node scripts/backup/backup.mjs fazer [--pasta backups]');
  console.error('  node scripts/backup/backup.mjs restaurar --arquivo <x.sgbak> --banco <nome> [--forcar]');
  console.error('  node scripts/backup/backup.mjs verificar [--pasta backups] [--manter]');
  process.exit(1);
}
escolhido().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
