/**
 * A tela da portaria, servida pelo próprio servidor do condomínio.
 *
 * Decisão de arquitetura: a portaria NÃO fala com a nuvem. Ela fala com esta
 * porta HTTP, na rede local, pelo motivo mais simples do mundo — §12.3 do
 * prompt mestre exige que ela funcione sem internet, e o portão fica aqui. O
 * mesmo servidor entrega os arquivos da tela, então não há nada mais para
 * instalar no computador da portaria além de um navegador.
 *
 * Cuidados que uma porta aberta na rede local exige, e que estão todos aqui:
 *
 *  - sessão em cookie `HttpOnly`, para o token não ficar ao alcance de script
 *    na página nem aparecer em URL (e para o SSE funcionar, que não manda
 *    cabeçalho);
 *  - `SameSite=Strict` mais um cabeçalho próprio obrigatório em tudo que muda
 *    algo: um site qualquer aberto no mesmo navegador não consegue mandar
 *    cabeçalho próprio sem o nosso CORS, que não existe;
 *  - teto de corpo, teto de tentativas de entrada por IP e bloqueio por
 *    pessoa (em `SessoesDaPortaria`);
 *  - nenhuma rota de leitura devolve mais do que a tela precisa.
 *
 * Em produção isto deveria estar em HTTPS mesmo na rede local (o prompt §14
 * pede). Está em `docs/09` como item de implantação: exige certificado no
 * servidor do condomínio, que é decisão de instalação, não de código.
 */

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { createReadStream, existsSync, statSync } from 'node:fs';

import type { Cadastros } from '@sg/protocolo';

import type { Agente } from './agente.js';
import type { Contingencia } from './contingencia.js';
import { ErroDeOperacao, conferirMotivo } from './contingencia.js';
import { PORTAO_UNICO, type Portoes } from './portao.js';
import type { CasoDaPortaria, FilaDaPortaria } from './portaria-fila.js';
import type { PessoaDaPortaria, SessoesDaPortaria } from './portaria-sessoes.js';

const COOKIE = 'sg_portaria';
const CORPO_MAXIMO = 8 * 1024;
/** Cabeçalho obrigatório em tudo que muda algo (anti-CSRF). */
const CABECALHO_PROPRIO = 'x-smartgate-portaria';

const TIPOS: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

export interface OpcoesDaPortaria {
  readonly porta: number;
  readonly endereco?: string;
  readonly sessoes: SessoesDaPortaria;
  readonly fila: FilaDaPortaria;
  readonly portoes: Portoes | null;
  readonly contingencia: Contingencia;
  readonly agente: Pick<Agente, 'registrarEvento' | 'versaoAtual' | 'conectado'>;
  /** Cadastros do pacote vigente, para a lista de visitantes esperados. */
  readonly cadastros: () => Cadastros | null;
  readonly ultimaSincronizacao: () => Promise<Date | null>;
  /** Pasta com os arquivos da tela (o `dist` do app web). */
  readonly site?: string | null;
  readonly entradasPorMinutoPorIp?: number;
  readonly log?: (msg: string) => void;
}

type Corpo = Record<string, unknown>;

export class Portaria {
  private readonly servidor: Server;
  private readonly ouvintes = new Set<ServerResponse>();
  private readonly tentativas = new Map<string, { janela: number; contagem: number }>();
  private pulso: NodeJS.Timeout | null = null;
  private readonly log: (msg: string) => void;

  constructor(private readonly o: OpcoesDaPortaria) {
    this.log = o.log ?? ((m) => console.log(`[portaria] ${m}`));
    this.servidor = createServer((req, res) => void this.atender(req, res));
  }

  iniciar(): Promise<void> {
    return new Promise((pronto) => {
      this.servidor.listen(this.o.porta, this.o.endereco ?? '0.0.0.0', () => {
        this.log(`tela da portaria em http://<ip-do-servidor>:${this.o.porta}`);
        if (this.o.site == null) {
          this.log('sem pasta do site: só a API da portaria está no ar');
        } else {
          // Caminho errado aqui já custou uma depuração: a tela respondia 404
          // e nada dizia o porquê. Na portaria de um condomínio isso é pior
          // ainda — ninguém vai ler o código para descobrir. Então o caminho
          // é conferido na partida e o erro aponta a pasta que foi procurada.
          const raiz = resolve(this.o.site);
          if (!existsSync(join(raiz, 'index.html'))) {
            this.log(`ATENÇÃO: não achei index.html em ${raiz} — a tela vai responder 404.`);
            this.log('SITE_DA_PORTARIA é relativo à pasta de onde o servidor foi iniciado; use caminho absoluto.');
          }
        }
        pronto();
      });
      // Mantém o SSE vivo através de proxy e de rede ruim.
      this.pulso = setInterval(() => this.avisar('pulso', { em: new Date().toISOString() }), 20_000);
    });
  }

  async parar(): Promise<void> {
    if (this.pulso) clearInterval(this.pulso);
    for (const r of this.ouvintes) r.end();
    this.ouvintes.clear();
    await new Promise<void>((r) => this.servidor.close(() => r()));
  }

  get porta(): number {
    const e = this.servidor.address();
    return e != null && typeof e === 'object' ? e.port : this.o.porta;
  }

  /** Empurra um aviso para todas as telas abertas. */
  avisar(tipo: string, dados: Corpo = {}): void {
    if (this.ouvintes.size === 0) return;
    const texto = `event: ${tipo}\ndata: ${JSON.stringify(dados)}\n\n`;
    for (const r of this.ouvintes) {
      if (!r.writableEnded) r.write(texto);
    }
  }

  // --- utilidades HTTP -------------------------------------------------------

  private responder(res: ServerResponse, status: number, corpo: Corpo, cabecalhos: Record<string, string> = {}): void {
    const texto = JSON.stringify(corpo);
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'content-length': Buffer.byteLength(texto),
      'cache-control': 'no-store',
      ...cabecalhos,
    });
    res.end(texto);
  }

  private async lerCorpo(req: IncomingMessage, res: ServerResponse): Promise<Corpo | null> {
    const tamanho = Number(req.headers['content-length'] ?? '0');
    if (tamanho > CORPO_MAXIMO) {
      req.pause();
      this.responder(res, 413, { erro: 'corpo grande demais' });
      req.resume();
      return null;
    }
    const pedacos: Buffer[] = [];
    let total = 0;
    for await (const p of req) {
      const b = p as Buffer;
      total += b.length;
      if (total > CORPO_MAXIMO) {
        req.pause();
        this.responder(res, 413, { erro: 'corpo grande demais' });
        req.resume();
        return null;
      }
      pedacos.push(b);
    }
    if (total === 0) return {};
    try {
      const lido: unknown = JSON.parse(Buffer.concat(pedacos).toString('utf8'));
      if (typeof lido !== 'object' || lido === null || Array.isArray(lido)) throw new Error('não é objeto');
      return lido as Corpo;
    } catch {
      this.responder(res, 400, { erro: 'corpo não é um JSON de objeto' });
      return null;
    }
  }

  private token(req: IncomingMessage): string | null {
    const cru = req.headers.cookie;
    if (typeof cru !== 'string') return null;
    for (const parte of cru.split(';')) {
      const [nome, ...resto] = parte.trim().split('=');
      if (nome === COOKIE) return resto.join('=');
    }
    return null;
  }

  private texto(corpo: Corpo, campo: string): string {
    const v = corpo[campo];
    return typeof v === 'string' ? v : '';
  }

  // --- roteamento ------------------------------------------------------------

  private async atender(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      const url = new URL(req.url ?? '/', 'http://portaria.local');
      const caminho = url.pathname;
      const metodo = req.method ?? 'GET';

      if (metodo === 'GET' && caminho === '/saude') {
        this.responder(res, 200, { ok: true, pessoas: this.o.sessoes.quantidade, sessoes: this.o.sessoes.sessoesAbertas });
        return;
      }

      if (caminho.startsWith('/portaria/')) {
        await this.api(req, res, metodo, caminho);
        return;
      }

      if (metodo === 'GET' || metodo === 'HEAD') {
        this.servirSite(res, caminho);
        return;
      }
      this.responder(res, 404, { erro: 'caminho desconhecido' });
    } catch (e: unknown) {
      this.log(`falha ao atender: ${String(e)}`);
      if (!res.headersSent) this.responder(res, 500, { erro: 'falha interna' });
    }
  }

  private async api(req: IncomingMessage, res: ServerResponse, metodo: string, caminho: string): Promise<void> {
    // Entrada e lista de pessoas são as duas únicas rotas sem sessão.
    if (metodo === 'GET' && caminho === '/portaria/pessoas') {
      this.responder(res, 200, { pessoas: this.o.sessoes.pessoas() });
      return;
    }

    if (metodo === 'POST' && caminho === '/portaria/entrar') {
      if (!this.conferirCabecalho(req, res)) return;
      if (!this.podeTentar(req, res)) return;
      const corpo = await this.lerCorpo(req, res);
      if (corpo == null) return;
      const r = await this.o.sessoes.entrar(this.texto(corpo, 'usuarioId'), this.texto(corpo, 'senha'));
      if (!r.ok) {
        this.log(`entrada recusada (${r.codigo})`);
        this.responder(res, 401, { erro: r.mensagem, codigo: r.codigo });
        return;
      }
      this.log(`${r.pessoa.nome} entrou na portaria`);
      this.responder(
        res,
        200,
        { pessoa: r.pessoa, expiraEm: r.expiraEm.toISOString() },
        { 'set-cookie': `${COOKIE}=${r.token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200` },
      );
      return;
    }

    const pessoa = this.o.sessoes.pessoaDaSessao(this.token(req));
    if (pessoa == null) {
      this.responder(res, 401, { erro: 'entre na portaria para continuar', codigo: 'SEM_SESSAO' });
      return;
    }

    if (metodo === 'POST' && caminho === '/portaria/sair') {
      if (!this.conferirCabecalho(req, res)) return;
      this.o.sessoes.sair(this.token(req));
      this.responder(res, 200, { ok: true }, { 'set-cookie': `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0` });
      return;
    }

    if (metodo === 'GET' && caminho === '/portaria/estado') {
      this.responder(res, 200, await this.estado(pessoa));
      return;
    }

    if (metodo === 'GET' && caminho === '/portaria/visitantes') {
      this.responder(res, 200, { visitantes: this.visitantesEsperados() });
      return;
    }

    if (metodo === 'GET' && caminho === '/portaria/eventos') {
      this.assinar(req, res);
      return;
    }

    if (metodo !== 'POST') {
      this.responder(res, 404, { erro: 'caminho desconhecido' });
      return;
    }
    if (!this.conferirCabecalho(req, res)) return;
    const corpo = await this.lerCorpo(req, res);
    if (corpo == null) return;

    try {
      const caso = /^\/portaria\/casos\/([^/]+)\/(confirmar|negar)$/.exec(caminho);
      if (caso?.[1] != null && caso[2] != null) {
        await this.resolverCaso(res, pessoa, caso[1], caso[2] === 'confirmar', corpo);
        return;
      }
      const portao = /^\/portaria\/portoes\/([^/]+)\/(abrir|bloquear|liberar|limpar-falha)$/.exec(caminho);
      if (portao?.[1] != null && portao[2] != null) {
        await this.operarPortao(res, pessoa, decodeURIComponent(portao[1]), portao[2], corpo);
        return;
      }
      const placa = /^\/portaria\/placas\/(bloquear|liberar)$/.exec(caminho);
      if (placa?.[1] != null) {
        await this.ordenarPlaca(res, pessoa, placa[1] === 'bloquear' ? 'BLOQUEAR' : 'LIBERAR', corpo);
        return;
      }
      this.responder(res, 404, { erro: 'caminho desconhecido' });
    } catch (e: unknown) {
      if (e instanceof ErroDeOperacao) {
        this.responder(res, 400, { erro: e.message });
        return;
      }
      throw e;
    }
  }

  /**
   * Cabeçalho próprio obrigatório em tudo que muda algo. É o anti-CSRF: um
   * site aberto no mesmo navegador não consegue mandar cabeçalho próprio para
   * cá sem CORS, e este servidor nunca responde CORS.
   */
  private conferirCabecalho(req: IncomingMessage, res: ServerResponse): boolean {
    if (req.headers[CABECALHO_PROPRIO] != null) return true;
    this.responder(res, 403, { erro: 'pedido sem o cabeçalho da portaria', codigo: 'SEM_CABECALHO' });
    return false;
  }

  private podeTentar(req: IncomingMessage, res: ServerResponse): boolean {
    const ip = req.socket.remoteAddress ?? 'desconhecido';
    const agora = Date.now();
    const janela = Math.floor(agora / 60_000);
    const atual = this.tentativas.get(ip);
    const contagem = atual?.janela === janela ? atual.contagem + 1 : 1;
    this.tentativas.set(ip, { janela, contagem });
    if (contagem > (this.o.entradasPorMinutoPorIp ?? 10)) {
      this.responder(res, 429, { erro: 'muitas tentativas; espere um minuto' });
      return false;
    }
    return true;
  }

  // --- o que a tela mostra ---------------------------------------------------

  private async estado(pessoa: PessoaDaPortaria): Promise<Corpo> {
    const cadastros = this.o.cadastros();
    const [versao, sincronizacao] = await Promise.all([this.o.agente.versaoAtual(), this.o.ultimaSincronizacao()]);
    // A tela usa `nome` para mostrar e `chave` para comandar.
    const portoes = this.o.portoes?.estados() ?? [];
    return {
      pessoa,
      condominio: cadastros?.condominio.nome ?? null,
      nuvem: { conectado: this.o.agente.conectado, versaoDoPacote: versao, ultimaSincronizacao: sincronizacao?.toISOString() ?? null },
      portoes,
      fila: this.o.fila.abertos().map((c) => paraTela(c)),
      resolvidos: this.o.fila.ultimosResolvidos(10).map((r) => ({
        id: r.caso.id,
        em: r.em.toISOString(),
        placa: r.caso.placa,
        desfecho: r.desfecho,
        quem: r.quem,
      })),
    };
  }

  /** Liberações de visitante vigentes hoje, como a portaria precisa ver. */
  private visitantesEsperados(): Corpo[] {
    const cadastros = this.o.cadastros();
    if (cadastros == null) return [];
    const agora = Date.now();
    const fimDoDia = agora + 24 * 3_600_000;
    return cadastros.liberacoesDeVisitante
      .filter((l) => l.canceladaEm == null && new Date(l.ate).getTime() > agora && new Date(l.de).getTime() < fimDoDia)
      .sort((a, b) => new Date(a.de).getTime() - new Date(b.de).getTime())
      .map((l) => ({
        id: l.id,
        placa: l.placa,
        cor: l.cor,
        categoria: l.categoria,
        de: l.de,
        ate: l.ate,
        unidadeId: l.unidadeId,
        valeAgora: new Date(l.de).getTime() <= agora,
      }));
  }

  private assinar(req: IncomingMessage, res: ServerResponse): void {
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    res.write(`event: pronto\ndata: {}\n\n`);
    this.ouvintes.add(res);
    const sair = () => {
      this.ouvintes.delete(res);
    };
    req.on('close', sair);
    req.on('error', sair);
  }

  // --- ações -----------------------------------------------------------------

  /**
   * O porteiro resolve um caso. Confirmar manda abrir — e o portão ainda pode
   * recusar (fotocélula interrompida, por exemplo). A resposta diz isso em
   * português: a tela não pode mostrar "aberto" quando o portão não abriu.
   */
  private async resolverCaso(res: ServerResponse, pessoa: PessoaDaPortaria, id: string, confirmar: boolean, corpo: Corpo): Promise<void> {
    const caso = this.o.fila.caso(id);
    if (caso == null) {
      this.responder(res, 404, { erro: 'este caso já saiu da fila (resolvido, vencido ou substituído)' });
      return;
    }
    // Negar exige motivo; confirmar não, porque o motivo já está no caso.
    const motivo = this.texto(corpo, 'motivo').trim();
    if (!confirmar && motivo.length < 3) {
      this.responder(res, 400, { erro: 'escreva por que está negando' });
      return;
    }
    if (motivo.length > 0) conferirMotivo(motivo);

    const resolvido = this.o.fila.resolver(id, confirmar ? 'CONFIRMADO' : 'NEGADO', pessoa.id, motivo || null);
    if (resolvido == null) {
      this.responder(res, 409, { erro: 'outra pessoa resolveu este caso agora' });
      return;
    }

    let abriu: Corpo | null = null;
    if (confirmar && this.o.portoes != null) {
      const v = await this.o.portoes.abrir(caso.portaoId, 'PORTARIA', { quem: pessoa.id, motivo: motivo || 'confirmado na portaria' });
      abriu = v.aceito ? { ok: true } : { ok: false, codigo: v.codigo, mensagem: v.mensagem };
    }

    await this.o.agente.registrarEvento('operacao_manual', {
      acao: confirmar ? 'CONFIRMAR_ACESSO' : 'NEGAR_ACESSO',
      portaoId: caso.portaoId,
      quem: pessoa.id,
      motivo: motivo || 'confirmado na portaria',
      ...(caso.placa != null ? { placa: caso.placa } : {}),
      atendido: abriu == null ? confirmar : abriu.ok === true,
      acessoId: caso.id,
    });
    this.log(`${pessoa.nome} ${confirmar ? 'confirmou' : 'negou'} um caso`);
    this.avisar('fila', { motivo: 'RESOLVIDO' });
    this.responder(res, 200, { ok: true, portao: abriu });
  }

  private async operarPortao(res: ServerResponse, pessoa: PessoaDaPortaria, chave: string, acao: string, corpo: Corpo): Promise<void> {
    if (this.o.portoes == null) {
      this.responder(res, 409, { erro: 'este servidor não comanda portão nenhum' });
      return;
    }
    const motivo = conferirMotivo(this.texto(corpo, 'motivo'));
    const portaoId = chave === PORTAO_UNICO ? null : chave;
    // Bloquear portão e limpar falha são manutenção: só gestão.
    const gestao = pessoa.papel === 'SINDICO' || pessoa.papel === 'ADMIN_CONDOMINIO';
    if (acao !== 'abrir' && !gestao) {
      this.responder(res, 403, { erro: 'só o síndico ou a administração bloqueiam, liberam ou encerram falha de portão' });
      return;
    }

    if (acao === 'abrir') {
      const v = await this.o.portoes.abrir(portaoId, 'PORTARIA', { quem: pessoa.id, motivo });
      await this.o.agente.registrarEvento('operacao_manual', {
        acao: 'ABRIR_PORTAO',
        portaoId,
        quem: pessoa.id,
        motivo,
        atendido: v.aceito,
      });
      this.log(`${pessoa.nome} abriu o portão: ${motivo}`);
      this.responder(res, v.aceito ? 200 : 409, v.aceito ? { ok: true } : { ok: false, codigo: v.codigo, erro: v.mensagem });
      return;
    }
    if (acao === 'bloquear') {
      await this.o.contingencia.bloquearPortao(chave, pessoa.id, motivo);
      await this.o.portoes.bloquear(portaoId, pessoa.id, motivo);
      this.responder(res, 200, { ok: true });
      return;
    }
    if (acao === 'liberar') {
      await this.o.contingencia.liberarPortao(chave, pessoa.id, motivo);
      await this.o.portoes.liberar(portaoId, pessoa.id);
      this.responder(res, 200, { ok: true });
      return;
    }
    await this.o.portoes.limparFalha(portaoId, pessoa.id, motivo);
    await this.o.agente.registrarEvento('operacao_manual', { acao: 'LIMPAR_FALHA', portaoId, quem: pessoa.id, motivo, atendido: true });
    this.responder(res, 200, { ok: true });
  }

  private async ordenarPlaca(res: ServerResponse, pessoa: PessoaDaPortaria, acao: 'BLOQUEAR' | 'LIBERAR', corpo: Corpo): Promise<void> {
    const horas = typeof corpo.horas === 'number' ? corpo.horas : undefined;
    const r = await this.o.contingencia.ordenar(acao, {
      placa: this.texto(corpo, 'placa'),
      quem: pessoa.id,
      motivo: this.texto(corpo, 'motivo'),
      ...(horas != null ? { horas } : {}),
    });
    this.log(`${pessoa.nome} ${acao === 'BLOQUEAR' ? 'bloqueou' : 'liberou'} uma placa até ${r.validoAte.toISOString()}`);
    this.responder(res, 200, { ok: true, placa: r.placa, validoAte: r.validoAte.toISOString() });
  }

  // --- arquivos da tela ------------------------------------------------------

  /** Serve o `dist` do app web. Caminho que sai da pasta é recusado. */
  private servirSite(res: ServerResponse, caminho: string): void {
    const base = this.o.site;
    if (base == null) {
      this.responder(res, 404, { erro: 'a tela da portaria não está instalada neste servidor' });
      return;
    }
    const raiz = resolve(base);
    const pedido = normalize(decodeURIComponent(caminho)).replace(/^([/\\])+/, '');
    let alvo = join(raiz, pedido);
    if (!alvo.startsWith(raiz + sep) && alvo !== raiz) {
      this.responder(res, 403, { erro: 'caminho fora da pasta do site' });
      return;
    }
    // Rota do app (sem extensão) cai no index.html: a navegação é no cliente.
    if (!existsSync(alvo) || statSync(alvo).isDirectory()) alvo = join(raiz, 'index.html');
    if (!existsSync(alvo)) {
      this.responder(res, 404, { erro: 'arquivo não encontrado' });
      return;
    }
    const tipo = TIPOS[extname(alvo).toLowerCase()] ?? 'application/octet-stream';
    const ehIndex = alvo.endsWith('index.html');
    res.writeHead(200, {
      'content-type': tipo,
      // O index muda a cada versão; o resto vem com hash no nome.
      'cache-control': ehIndex ? 'no-store' : 'public, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
    });
    createReadStream(alvo).pipe(res);
  }
}

/** O caso como a tela precisa dele: sem nada que ela não mostre. */
function paraTela(c: CasoDaPortaria): Corpo {
  return {
    id: c.id,
    em: c.em.toISOString(),
    vencEm: c.vencEm.toISOString(),
    camera: c.camera,
    portaoId: c.portaoId,
    sentido: c.sentido,
    placa: c.placa,
    tipo: c.tipo,
    motivos: c.motivos,
    codigos: c.codigos,
    confianca: c.confianca,
    quadros: c.quadros,
    quadrosLegiveis: c.quadrosLegiveis,
    cor: c.cor,
    corConfiavel: c.corConfiavel,
    categoria: c.categoria,
    imagem: c.imagem,
  };
}
