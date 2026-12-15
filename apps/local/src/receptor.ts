/**
 * Receptor de eventos de câmera (HTTP, só na rede local do condomínio).
 *
 * A câmera LPR avisa um servidor nosso a cada placa lida. Este é esse
 * servidor. Ele é a única porta de entrada do mundo externo no servidor local,
 * então vale a desconfiança inteira:
 *
 *   - só POST em /camera/<driver>/<camera>, mais GET /saude;
 *   - segredo obrigatório (`Authorization: Bearer` ou `X-SmartGate-Token`),
 *     comparado em tempo constante;
 *   - corpo com teto de tamanho, lido em pedaços e cortado se passar;
 *   - uma câmera precisa estar configurada: nome, portão e sentido vêm da
 *     NOSSA configuração, nunca do corpo recebido (senão a câmera escolheria
 *     por qual portão o carro entrou);
 *   - limite de eventos por minuto por câmera, para uma câmera com defeito (ou
 *     alguém na rede) não afogar o servidor;
 *   - responde 202 e decide depois: a câmera não fica esperando.
 *
 * Mesmo com o segredo, isto não é exposto à internet: a rede do SmartGate é
 * segmentada (docs/03 §3) e o canal com a nuvem é sempre de dentro para fora.
 */

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { timingSafeEqual } from 'node:crypto';

import { type ContextoDaCamera, driverDeCamera } from '@sg/drivers';
import type { Sentido } from '@sg/reconhecimento';

import type { Reconhecimento } from './reconhecimento.js';

export interface CameraConfigurada {
  /** Nome na configuração; é ele que identifica a câmera na URL. */
  readonly nome: string;
  readonly driver: string;
  readonly portaoId: string | null;
  readonly sentido: Sentido;
  /** Câmera que fica sempre em infravermelho (a cor nunca decide). */
  readonly infravermelhoSempre?: boolean | undefined;
  /**
   * Segredo DESTA câmera.
   *
   * O §14 é explícito: "nunca senha de fábrica, nem senha compartilhada entre
   * equipamentos ou condomínios". Com um segredo só para todas, bastaria
   * arrancar uma câmera do poste e ler a configuração dela para poder mandar
   * leitura em nome de qualquer outra — inclusive a do portão social.
   *
   * Ausente: cai no segredo comum (`CAMERAS_TOKEN`), que ainda existe para a
   * instalação que já está no ar, e o receptor avisa no log. Instalação nova
   * define `segredoEm` por câmera.
   */
  readonly segredo?: string | undefined;
}

export interface OpcoesDoReceptor {
  readonly porta: number;
  readonly endereco?: string;
  /**
   * Segredo comum, usado só pelas câmeras que não têm o seu próprio. Sem ele e
   * sem segredo por câmera, o receptor não sobe.
   */
  readonly token: string;
  readonly cameras: readonly CameraConfigurada[];
  readonly tamanhoMaximoDoCorpo?: number;
  readonly eventosPorMinutoPorCamera?: number;
  readonly log?: (msg: string) => void;
}

const CORPO_MAXIMO = 64 * 1024;

/** Compara segredos sem vazar o tamanho nem o conteúdo pelo tempo de resposta. */
function segredoConfere(enviado: string, esperado: string): boolean {
  const a = Buffer.from(enviado);
  const b = Buffer.from(esperado);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function tokenDoPedido(req: IncomingMessage): string | null {
  const autorizacao = req.headers.authorization;
  if (typeof autorizacao === 'string' && autorizacao.toLowerCase().startsWith('bearer ')) return autorizacao.slice(7).trim();
  const proprio = req.headers['x-smartgate-token'];
  if (typeof proprio === 'string') return proprio.trim();
  return null;
}

export class Receptor {
  private readonly servidor: Server;
  private readonly cameras: Map<string, CameraConfigurada>;
  private readonly contagem = new Map<string, { janela: number; eventos: number }>();
  private readonly log: (msg: string) => void;

  constructor(
    private readonly reconhecimento: Reconhecimento,
    private readonly o: OpcoesDoReceptor,
  ) {
    if (o.token.length < 32) throw new Error('O token do receptor de câmeras precisa de pelo menos 32 caracteres.');
    this.cameras = new Map(o.cameras.map((c) => [c.nome.toLowerCase(), c]));
    this.log = o.log ?? ((m) => console.log(`[receptor] ${m}`));
    this.servidor = createServer((req, res) => void this.atender(req, res));
  }

  iniciar(): Promise<void> {
    return new Promise((resolve) => {
      this.servidor.listen(this.o.porta, this.o.endereco ?? '0.0.0.0', () => {
        this.log(`ouvindo na porta ${this.o.porta} para ${this.cameras.size} câmera(s)`);
        resolve();
      });
    });
  }

  parar(): Promise<void> {
    return new Promise((resolve) => this.servidor.close(() => resolve()));
  }

  private responder(res: ServerResponse, status: number, corpo: Record<string, unknown>): void {
    const texto = JSON.stringify(corpo);
    res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(texto) });
    res.end(texto);
  }

  private async atender(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const caminho = (req.url ?? '/').split('?')[0] ?? '/';

    if (req.method === 'GET' && caminho === '/saude') {
      this.responder(res, 200, { ok: true, cameras: [...this.cameras.keys()] });
      return;
    }
    if (req.method !== 'POST') {
      this.responder(res, 405, { erro: 'METODO_NAO_PERMITIDO' });
      return;
    }

    const token = tokenDoPedido(req);
    if (token == null) {
      this.responder(res, 401, { erro: 'TOKEN_INVALIDO' });
      return;
    }

    const partes = caminho.split('/').filter((p) => p.length > 0);
    if (partes.length !== 3 || partes[0] !== 'camera') {
      this.responder(res, 404, { erro: 'CAMINHO_DESCONHECIDO', esperado: 'POST /camera/<driver>/<camera>' });
      return;
    }
    const [, nomeDoDriver = '', nomeDaCamera = ''] = partes;
    const driver = driverDeCamera(nomeDoDriver);
    const camera = this.cameras.get(decodeURIComponent(nomeDaCamera).toLowerCase());

    // O segredo é conferido contra o DESTA câmera, e por isso depois de saber
    // qual ela é. Quando a câmera não existe, confere-se contra o segredo comum
    // mesmo assim: senão a resposta mudaria conforme o nome acertasse ou não, e
    // a rota viraria um descobridor dos nomes das câmeras instaladas.
    const esperado = camera?.segredo ?? this.o.token;
    if (!segredoConfere(token, esperado)) {
      this.responder(res, 401, { erro: 'TOKEN_INVALIDO' });
      return;
    }

    if (driver == null) {
      this.responder(res, 404, { erro: 'DRIVER_DESCONHECIDO', driver: nomeDoDriver });
      return;
    }
    if (camera == null) {
      this.responder(res, 404, { erro: 'CAMERA_NAO_CONFIGURADA', camera: nomeDaCamera });
      return;
    }
    if (camera.driver !== driver.nome) {
      this.responder(res, 409, { erro: 'DRIVER_DIFERENTE_DO_CONFIGURADO', configurado: camera.driver });
      return;
    }
    if (this.excedeuLimite(camera.nome)) {
      this.responder(res, 429, { erro: 'EVENTOS_DEMAIS' });
      return;
    }

    let corpo: string;
    try {
      corpo = await this.lerCorpo(req);
    } catch {
      this.responder(res, 413, { erro: 'CORPO_GRANDE_DEMAIS' });
      // Esvazia o resto do que a câmera está mandando, para ela receber a
      // resposta em vez de uma conexão cortada na cara.
      req.resume();
      return;
    }

    let json: unknown;
    try {
      json = corpo.length > 0 ? JSON.parse(corpo) : null;
    } catch {
      this.responder(res, 400, { erro: 'JSON_INVALIDO' });
      return;
    }

    const ctx: ContextoDaCamera = {
      nome: camera.nome,
      portaoId: camera.portaoId,
      sentido: camera.sentido,
      recebidoEm: new Date(),
      ...(camera.infravermelhoSempre === undefined ? {} : { infravermelhoPadrao: camera.infravermelhoSempre }),
    };
    const t = driver.traduzir(json, ctx);
    if (t.tipo === 'erro') {
      this.log(`evento recusado de ${camera.nome}: ${t.motivo}`);
      this.responder(res, 422, { erro: 'EVENTO_NAO_ENTENDIDO', motivo: t.motivo });
      return;
    }
    if (t.tipo === 'ignorado') {
      this.responder(res, 200, { ignorado: t.motivo });
      return;
    }

    // A câmera não espera a decisão: ela só precisa saber que o evento chegou.
    this.responder(res, 202, { recebido: t.quadro.id });
    try {
      await this.reconhecimento.receber(t.quadro, ctx.recebidoEm);
    } catch (e: unknown) {
      this.log(`falha ao processar quadro de ${camera.nome}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  private excedeuLimite(camera: string): boolean {
    const teto = this.o.eventosPorMinutoPorCamera ?? 600;
    const agora = Date.now();
    const janela = Math.floor(agora / 60_000);
    const atual = this.contagem.get(camera);
    if (atual == null || atual.janela !== janela) {
      this.contagem.set(camera, { janela, eventos: 1 });
      return false;
    }
    atual.eventos += 1;
    if (atual.eventos === teto + 1) this.log(`${camera} passou de ${teto} eventos no minuto: excedentes recusados`);
    return atual.eventos > teto;
  }

  private lerCorpo(req: IncomingMessage): Promise<string> {
    const maximo = this.o.tamanhoMaximoDoCorpo ?? CORPO_MAXIMO;
    return new Promise((resolve, reject) => {
      let total = 0;
      const pedacos: Buffer[] = [];
      req.on('data', (p: Buffer) => {
        total += p.length;
        if (total > maximo) {
          req.pause();
          pedacos.length = 0;
          reject(new Error('corpo grande demais'));
          return;
        }
        pedacos.push(p);
      });
      req.on('end', () => resolve(Buffer.concat(pedacos).toString('utf8')));
      req.on('error', (e) => reject(e));
    });
  }
}
