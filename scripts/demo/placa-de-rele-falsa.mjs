/**
 * Placa de relé de mentira, falando o contrato `rele-http` (ver
 * packages/drivers/src/controladora/rele-http.ts).
 *
 * Serve para a tela da portaria ter um portão de verdade enquanto a bancada
 * física não existe: o pulso abre, o portão leva alguns segundos para abrir,
 * fica aberto e fecha sozinho. Os sensores (laço, fotocélula) respondem como
 * no equipamento real.
 *
 * NÃO É TESTE e não roda na CI — é só para olhar as telas.
 *
 *   node scripts/demo/placa-de-rele-falsa.mjs [porta]
 */
import { createServer } from 'node:http';

const PORTA = Number(process.argv[2] ?? 9100);
const SEGUNDOS_PARA_ABRIR = 6;
const SEGUNDOS_ABERTO = 10;

/** FECHADO -> ABRINDO -> ABERTO -> FECHANDO -> FECHADO */
let posicao = 'FECHADO';
let laco = false;
let fotocelula = 'LIVRE';
let falha = false;
let emergencia = false;
let manual = false;
let relogio = null;

function mover(de, para, segundos) {
  posicao = de;
  clearTimeout(relogio);
  relogio = setTimeout(() => {
    posicao = para;
    if (para === 'ABERTO') {
      relogio = setTimeout(() => mover('INTERMEDIARIO', 'FECHADO', SEGUNDOS_PARA_ABRIR), SEGUNDOS_ABERTO * 1000);
    }
  }, segundos * 1000);
}

function pulsar() {
  if (posicao === 'FECHADO' || posicao === 'INTERMEDIARIO') {
    console.log('[placa] pulso: abrindo');
    mover('INTERMEDIARIO', 'ABERTO', SEGUNDOS_PARA_ABRIR);
  } else if (posicao === 'ABERTO') {
    console.log('[placa] pulso: fechando');
    mover('INTERMEDIARIO', 'FECHADO', SEGUNDOS_PARA_ABRIR);
  }
}

const servidor = createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORTA}`);
  const responder = (codigo, corpo) => {
    res.writeHead(codigo, { 'content-type': 'application/json' });
    res.end(JSON.stringify(corpo));
  };

  if (req.method === 'POST' && url.pathname === '/pulso') {
    let corpo = '';
    req.on('data', (p) => (corpo += p));
    req.on('end', () => {
      pulsar();
      responder(200, { ok: true });
    });
    return;
  }

  if (req.method === 'GET' && url.pathname === '/entradas') {
    responder(200, { posicao, laco, fotocelula, borda: false, falha, emergencia, manual });
    return;
  }

  // Atalhos para mexer nos sensores à mão enquanto se olha a tela:
  //   curl "http://127.0.0.1:9100/bancada?laco=1"
  //   curl "http://127.0.0.1:9100/bancada?fotocelula=INTERROMPIDA"
  //   curl "http://127.0.0.1:9100/bancada?falha=1"  &  ?emergencia=1  &  ?manual=1
  if (url.pathname === '/bancada') {
    const p = url.searchParams;
    if (p.has('laco')) laco = p.get('laco') === '1';
    if (p.has('fotocelula')) fotocelula = p.get('fotocelula') === 'INTERROMPIDA' ? 'INTERROMPIDA' : 'LIVRE';
    if (p.has('falha')) falha = p.get('falha') === '1';
    if (p.has('emergencia')) emergencia = p.get('emergencia') === '1';
    if (p.has('manual')) manual = p.get('manual') === '1';
    console.log(`[placa] sensores: laço=${laco} fotocélula=${fotocelula} falha=${falha} emergência=${emergencia} manual=${manual}`);
    responder(200, { posicao, laco, fotocelula, falha, emergencia, manual });
    return;
  }

  responder(404, { erro: 'caminho desconhecido' });
});

servidor.listen(PORTA, '127.0.0.1', () => {
  console.log(`[placa] placa de relé falsa em http://127.0.0.1:${PORTA} (abre em ${SEGUNDOS_PARA_ABRIR}s, fica ${SEGUNDOS_ABERTO}s aberta)`);
});
