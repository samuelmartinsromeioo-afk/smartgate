/**
 * Verificação ponta a ponta da Fase 4 (reconhecimento): da câmera à decisão.
 *
 * O caminho conferido aqui é o inteiro, com HTTP de verdade:
 *
 *   evento da câmera → receptor → montagem da passagem → segunda leitura
 *   → vigia de fraude → decisão → evento na fila → nuvem (histórico e avisos)
 *
 * Pré-requisito: API rodando. Uso: npx tsx --env-file=.env scripts/e2e/verifica-fase4.ts
 */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { RECONHECIMENTO_PADRAO } from '@sg/reconhecimento';

import { Agente } from '../../apps/local/src/agente.js';
import { lerChaves } from '../../apps/local/src/chaves.js';
import { inscrever } from '../../apps/local/src/inscrever.js';
import { MotorRemoto } from '../../apps/local/src/motor-remoto.js';
import { type Processada, Reconhecimento } from '../../apps/local/src/reconhecimento.js';
import { Receptor } from '../../apps/local/src/receptor.js';
import {
  API,
  ate,
  bancoLocalNovo,
  comoPlataforma,
  confere,
  emailDe,
  encerrar,
  entrar,
  entrarConfigurandoMfa,
  esperar,
  http,
  secao,
  superadminDeTeste,
  sufixo,
} from './comum.js';

const TOKEN_DAS_CAMERAS = `token-e2e-fase4-${sufixo}-com-mais-de-32-caracteres`;
const PORTAO_SOCIAL = null;

/**
 * Serviço de reconhecimento de mentira (a segunda leitura).
 *
 * Ele responde conforme o nome da imagem que a câmera mandou, para o teste
 * escolher o caso: `ok:ABC1D23` devolve essa placa; `nada` não acha placa;
 * `erro` devolve 500. Não é o motor real (Python + ONNX) — é o contrato dele.
 */
async function servicoDeMentira(): Promise<{ url: string; parar: () => Promise<void>; pedidos: number }> {
  const estado = { pedidos: 0 };
  const servidor = createServer((req, res) => {
    let corpo = '';
    req.on('data', (p: Buffer) => (corpo += p.toString()));
    req.on('end', () => {
      estado.pedidos += 1;
      const { imagem } = JSON.parse(corpo || '{}') as { imagem?: string };
      const responder = (status: number, o: unknown) => {
        const texto = JSON.stringify(o);
        res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(texto) });
        res.end(texto);
      };
      if (imagem?.startsWith('erro')) return responder(500, { erro: 'motor fora' });
      if (imagem?.startsWith('nada')) return responder(200, { placa: null, confianca: 0, motor: 'mentira' });
      const placa = imagem?.startsWith('ok:') ? imagem.slice(3) : null;
      return responder(200, { placa, confianca: 0.93, motor: 'mentira' });
    });
  });
  await new Promise<void>((r) => servidor.listen(0, '127.0.0.1', () => r()));
  const porta = (servidor.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${porta}`,
    parar: () => new Promise<void>((r) => servidor.close(() => r())),
    get pedidos() {
      return estado.pedidos;
    },
  };
}

interface Quadro {
  id: string;
  placa?: string | null;
  confianca?: number | null;
  cor?: string;
  categoria?: string;
  nitidez?: number;
  luminancia?: number;
  infravermelho?: boolean;
  larguraDaPlacaPx?: number;
  viatura?: boolean;
  imagem?: string;
}

async function main(): Promise<void> {
  const superToken = await superadminDeTeste();

  // --- condomínio, unidade, morador e veículo --------------------------------------
  secao('Montagem do condomínio');
  const c = await http('POST', '/plataforma/condominios', { nome: `E2E Fase 4 ${sufixo}` }, superToken);
  const C = c.corpo.id as string;
  const base = `/condominios/${C}`;
  const uAdmin = await http('POST', `/plataforma/condominios/${C}/usuarios`, { email: emailDe('f4-admin'), nome: 'Admin', papel: 'ADMIN_CONDOMINIO' }, superToken);
  const admin = (await entrarConfigurandoMfa(emailDe('f4-admin'), uAdmin.corpo.senhaInicial)).acesso;
  const unidade = await http('POST', `${base}/unidades`, { bloco: 'A', numero: '101' }, admin);
  const A101 = unidade.corpo.id as string;
  const morador = await http('POST', `${base}/moradores`, { unidadeId: A101, nome: 'Morador', email: emailDe('f4-morador'), tipo: 'TITULAR' }, admin);
  const m1 = await entrar(emailDe('f4-morador'), morador.corpo.senhaInicial);
  const veiculo = await http('POST', `${base}/veiculos`, { unidadeId: A101, placa: 'ABC1D23', cor: 'prata', categoria: 'CARRO' }, admin);
  confere('veículo do morador cadastrado e ativo', veiculo.corpo.situacao === 'ATIVO', veiculo.corpo);

  // Limites do reconhecimento vêm da nuvem: aqui encurtamos o silêncio para o
  // teste não esperar 1,5 s por passagem.
  const limites = { ...RECONHECIMENTO_PADRAO, silencioDaPassagemMs: 300, caronaMs: 4_000, leituraRepetidaMs: 5_000 };
  // Quem altera configuração é a plataforma, a pedido formal (21/12/2026).
  const configurar = (configuracao: Record<string, unknown>) =>
    http('PUT', `/plataforma/condominios/${C}/configuracao`, { configuracao, pedidoPor: 'e2e: pedido de teste' }, superToken);
  const cfg = await configurar({ reconhecimento: limites });
  confere('a plataforma ajusta os limites do reconhecimento', cfg.status === 200 && cfg.corpo.reconhecimento.silencioDaPassagemMs === 300, cfg.corpo);
  const ruim = await configurar({ reconhecimento: { ...limites, silencioDaPassagemMs: 1 } });
  confere('limite fora da faixa é recusado (não chega ao portão)', ruim.status === 400);

  // --- servidor local, reconhecimento e receptor -----------------------------------
  secao('Servidor do condomínio com câmeras');
  const s = await http('POST', `/plataforma/condominios/${C}/servidores-locais`, { nome: 'Portaria' }, superToken);
  const local = bancoLocalNovo();
  await inscrever(local, API, s.corpo.token);
  const identidade = await local.identidade.findUniqueOrThrow({ where: { id: 1 } });
  const agente = new Agente(local, identidade, lerChaves()!.privada, { intervaloDoOutboxMs: 200, log: () => undefined });
  agente.iniciar();
  const versaoNaNuvem = async () => (await comoPlataforma((tx) => tx.condominio.findUniqueOrThrow({ where: { id: C } }))).versaoDosCadastros;
  const sincronizado = () => ate(async () => (await agente.versaoAtual()) === (await versaoNaNuvem()), 10_000);
  confere('servidor recebe o pacote com os limites do reconhecimento', await sincronizado());
  const pacote = await local.pacoteAplicado.findFirst({ orderBy: { versao: 'desc' } });
  confere(
    'os limites do reconhecimento viajam no pacote',
    (pacote?.cadastros as { configuracao: { reconhecimento: { silencioDaPassagemMs: number } } }).configuracao.reconhecimento.silencioDaPassagemMs === 300,
  );

  const motor = await servicoDeMentira();
  // As decisões são coletadas pelo ouvinte do reconhecimento: a fila de
  // eventos esvazia sozinha para a nuvem, então não dá para lê-las de lá.
  const decididas: Processada[] = [];
  const reconhecimento = new Reconhecimento(agente, new MotorRemoto({ url: motor.url, prazoMs: 2_000, log: () => undefined }), limites, {
    intervaloDoTiqueMs: 50,
    log: () => undefined,
    aoDecidir: (p) => decididas.push(p),
  });
  reconhecimento.iniciar();
  const receptor = new Receptor(reconhecimento, {
    porta: 0,
    endereco: '127.0.0.1',
    token: TOKEN_DAS_CAMERAS,
    cameras: [
      { nome: 'cam-entrada', driver: 'generico', portaoId: PORTAO_SOCIAL, sentido: 'ENTRADA' },
      { nome: 'cam-servico', driver: 'generico', portaoId: PORTAO_SOCIAL, sentido: 'ENTRADA' },
      { nome: 'cam-saida-g', driver: 'generico', portaoId: PORTAO_SOCIAL, sentido: 'SAIDA' },
      { nome: 'cam-saida', driver: 'hikvision', portaoId: PORTAO_SOCIAL, sentido: 'SAIDA', infravermelhoSempre: true },
    ],
    log: () => undefined,
  });
  await receptor.iniciar();
  const porta = ((receptor as unknown as { servidor: { address(): AddressInfo } }).servidor.address()).port;
  const urlDaCamera = `http://127.0.0.1:${porta}`;

  const postar = (caminho: string, corpo: unknown, token: string | null = TOKEN_DAS_CAMERAS) =>
    fetch(`${urlDaCamera}${caminho}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo),
    });

  /** Manda os quadros de uma passagem e devolve a decisão que saiu dela. */
  async function passar(camera: string, quadros: readonly Quadro[]) {
    const antes = decididas.length;
    for (const q of quadros) {
      const r = await postar(`/camera/generico/${camera}`, q);
      if (r.status !== 202) return { status: r.status, acesso: null };
      await esperar(40);
    }
    await ate(async () => decididas.length > antes, 5_000);
    return { status: 202, acesso: decididas[decididas.length - 1] ?? null };
  }
  const codigos = (a: Processada | null) => a?.codigos ?? [];

  /** Registra a saída do veículo: sem isso, a próxima entrada acusa "entrou e não saiu". */
  const sair = (placa: string, id: string) => passar('cam-saida-g', [{ id, placa, confianca: 0.95, imagem: `ok:${placa}` }]);

  secao('Câmera → decisão');
  const q = (id: string, o: Partial<Quadro> = {}): Quadro => ({ id, placa: 'ABC1D23', confianca: 0.95, cor: 'prata', categoria: 'carro', imagem: 'ok:ABC1D23', ...o });
  let r = await passar('cam-entrada', [q('e1'), q('e2'), q('e3')]);
  confere('morador em três quadros: UMA decisão, e o portão abre', r.acesso?.acao === 'ABRIR', r.acesso);
  confere('a decisão sai com a placa do consenso', r.acesso?.placa === 'ABC1D23');
  confere(
    'o evento registra a câmera e quantos quadros houve',
    r.acesso?.passagem.camera === 'cam-entrada' && r.acesso?.passagem.quadros === 3,
    { camera: r.acesso?.passagem.camera, quadros: r.acesso?.passagem.quadros },
  );
  confere('a segunda leitura foi consultada', motor.pedidos > 0);

  secao('Segurança do receptor');
  confere('sem o segredo, a câmera não entra', (await postar('/camera/generico/cam-entrada', q('x1'), null)).status === 401);
  confere('câmera não configurada é recusada', (await postar('/camera/generico/cam-fantasma', q('x2'))).status === 404);
  confere('corpo fora do contrato é recusado', (await postar('/camera/generico/cam-entrada', { placa: 'ABC1D23' })).status === 422);
  confere('câmera configurada com outro driver é recusada', (await postar('/camera/hikvision/cam-entrada', { ANPR: { licensePlate: 'ABC1D23' } })).status === 409);

  secao('Qualidade da captura');
  await esperar(limites.leituraRepetidaMs);
  r = await passar('cam-entrada', [q('p1', { placa: 'ABC1D2', imagem: 'nada' }), q('p2', { placa: null, confianca: null, imagem: 'nada' })]);
  confere('placa encoberta: vai para a portaria, nunca é adivinhada', r.acesso?.acao === 'CONSULTAR_PORTARIA' && r.acesso?.placa === null, r.acesso);
  confere('o porteiro vê por que a placa não foi lida', codigos(r.acesso).includes('PLACA_INCOMPLETA'), codigos(r.acesso));

  r = await passar('cam-entrada', [q('a1'), q('a2', { placa: 'ABC1D28' }), q('a3')]);
  confere('leituras que diferem só por caractere ambíguo: portaria', r.acesso?.acao === 'CONSULTAR_PORTARIA', r.acesso);
  confere('a ambiguidade aparece no motivo', codigos(r.acesso).includes('AMBIGUIDADE_ENTRE_QUADROS'), codigos(r.acesso));

  secao('Noite com infravermelho');
  const saiu = await sair('ABC1D23', 'sai-1');
  confere('saída livre registrada (o carro está fora para o próximo caso)', saiu.acesso?.acao === 'REGISTRAR', saiu.acesso?.acao);
  await esperar(limites.leituraRepetidaMs);
  r = await passar('cam-entrada', [
    q('n1', { cor: 'cinza', infravermelho: true, luminancia: 0.05 }),
    q('n2', { cor: 'cinza', infravermelho: true, luminancia: 0.05 }),
  ]);
  confere('cor lida diferente sob infravermelho NÃO vira possível clone', !codigos(r.acesso).includes('COR_DIVERGENTE'), codigos(r.acesso));
  confere('e o morador continua entrando', r.acesso?.acao === 'ABRIR', r.acesso);

  secao('Fraude');
  const carona = await passar('cam-entrada', [{ id: 'c1', placa: 'ZZZ9Z99', confianca: 0.95, imagem: 'ok:ZZZ9Z99' }]);
  confere('segundo veículo colado no primeiro: alerta de carona', codigos(carona.acesso).includes('POSSIVEL_CARONA'), codigos(carona.acesso));
  confere('placa desconhecida continua negada', carona.acesso?.acao === 'NEGAR');

  await sair('ABC1D23', 'sai-2');
  await esperar(limites.leituraRepetidaMs);
  await passar('cam-entrada', [q('d1')]);
  const dois = await passar('cam-servico', [q('d2')]);
  confere('a mesma placa em dois portões: não abre sozinho', dois.acesso?.acao === 'CONSULTAR_PORTARIA', dois.acesso);
  confere('e o motivo é a presença nos dois portões', codigos(dois.acesso).includes('PLACA_EM_DOIS_PORTOES'), codigos(dois.acesso));

  secao('Segunda leitura');
  await esperar(limites.leituraRepetidaMs);
  r = await passar('cam-entrada', [q('s1', { imagem: 'ok:XYZ9K88' }), q('s2', { imagem: 'ok:XYZ9K88' })]);
  confere('câmera e servidor lendo placas diferentes: portaria', codigos(r.acesso).includes('LEITURAS_DIVERGENTES'), codigos(r.acesso));
  await esperar(limites.leituraRepetidaMs);
  r = await passar('cam-entrada', [q('f1', { imagem: 'erro' }), q('f2', { imagem: 'erro' })]);
  confere('serviço de reconhecimento fora: a falta da segunda leitura é dúvida', codigos(r.acesso).includes('SEGUNDA_LEITURA_INDISPONIVEL'), codigos(r.acesso));
  confere('e o caso vai para a portaria em vez de abrir', r.acesso?.acao === 'CONSULTAR_PORTARIA');

  secao('Leitura repetida e evento duplicado');
  await esperar(limites.leituraRepetidaMs);
  const antesDeRepetir = decididas.length;
  await postar('/camera/generico/cam-entrada', q('r1'));
  await esperar(600);
  // O mesmo evento outra vez (câmera reenviando) e a mesma placa outra vez
  // (carro parado na frente da câmera, portão abrindo).
  await postar('/camera/generico/cam-entrada', q('r1'));
  await postar('/camera/generico/cam-entrada', q('r2'));
  await esperar(600);
  confere('carro parado na frente da câmera gera UMA decisão', decididas.length - antesDeRepetir === 1, {
    antes: antesDeRepetir,
    depois: decididas.length,
  });
  const codigosDeDescarte = (
    await comoPlataforma((tx) => tx.eventoRecebido.findMany({ where: { condominioId: C, tipo: 'reconhecimento' } }))
  ).map((d) => (d.dados as { codigo: string }).codigo);
  confere('evento repetido da câmera fica registrado como descarte', codigosDeDescarte.includes('EVENTO_DUPLICADO'), codigosDeDescarte);
  confere('leitura repetida do mesmo veículo também', codigosDeDescarte.includes('LEITURA_REPETIDA'), codigosDeDescarte);

  secao('Câmera Hikvision na saída');
  const hik = await fetch(`${urlDaCamera}/camera/hikvision/cam-saida`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN_DAS_CAMERAS}` },
    body: JSON.stringify({ eventType: 'ANPR', ANPR: { licensePlate: 'ABC1D23', confidenceLevel: 94, vehicleType: 'car', picName: `hik-${sufixo}.jpg` } }),
  });
  confere('evento ANPR aceito', hik.status === 202);
  await ate(async () => decididas.some((d) => d.passagem.camera === 'cam-saida'), 5_000);
  const saida = decididas.find((d) => d.passagem.camera === 'cam-saida');
  confere('saída registrada pela câmera da saída (driver Hikvision)', saida?.passagem.sentido === 'SAIDA' && saida.acao === 'REGISTRAR', {
    sentido: saida?.passagem.sentido,
    acao: saida?.acao,
  });
  confere('a cor não entra na decisão nessa câmera (infravermelho sempre)', saida?.passagem.corConfiavel === false);

  // --- nuvem ----------------------------------------------------------------------
  secao('O que chega à nuvem');
  confere('a fila esvazia (eventos confirmados)', await ate(async () => (await local.outbox.count()) === 0, 20_000));
  const historico = await http('GET', `${base}/acessos?limite=500`, undefined, admin);
  const itens = historico.corpo as { placa: string | null; acao: string; motivos: { codigo: string }[]; corLida: string | null }[];
  confere('o histórico recebeu as passagens', itens.length >= 8, itens.length);
  confere('a placa aparece legível para a gestão', itens.some((i) => i.placa === 'ABC1D23'));
  confere('os motivos do reconhecimento vão para o histórico', itens.some((i) => i.motivos.some((m) => m.codigo === 'POSSIVEL_CARONA')));

  const brutos = await comoPlataforma((tx) => tx.eventoRecebido.findMany({ where: { condominioId: C } }));
  confere('a nuvem recebeu os eventos de reconhecimento (descartes)', brutos.some((b) => b.tipo === 'reconhecimento'), brutos.map((b) => b.tipo));
  confere('nenhum evento bruto guarda placa legível (LGPD)', !JSON.stringify(brutos).includes('ABC1D23'));

  const avisos = await http('GET', '/eu/notificacoes', undefined, admin);
  const tipos = (avisos.corpo as { tipo: string; prioridade: string }[]).map((n) => n.tipo);
  confere('a gestão é avisada do indício no portão', tipos.includes('SUSPEITA_NO_PORTAO') || tipos.includes('POSSIVEL_CLONE'), tipos);

  secao('Encerramento ordenado');
  await postar('/camera/generico/cam-entrada', q('z1', { placa: 'DEF2G34', imagem: 'ok:DEF2G34' }));
  await esperar(100);
  await receptor.parar();
  await reconhecimento.parar();
  confere(
    'desligar fecha a passagem aberta: nenhum veículo fica sem registro',
    decididas[decididas.length - 1]?.placa === 'DEF2G34',
    decididas[decididas.length - 1]?.placa,
  );

  agente.parar();
  await motor.parar();
  await local.$disconnect();
  void m1;
}

main()
  .catch((e: unknown) => {
    console.error(e);
    process.exit(1);
  })
  .finally(encerrar);
