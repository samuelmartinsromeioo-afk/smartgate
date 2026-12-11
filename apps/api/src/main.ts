import 'reflect-metadata';

import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';

import { criarAppModule } from './app.module.js';
import { lerConfig } from './nucleo/config.js';
import { SyncGateway } from './modulos/sync/sync.gateway.js';

async function iniciar(): Promise<void> {
  const config = lerConfig();
  const app = await NestFactory.create<NestExpressApplication>(criarAppModule(config), { bodyParser: false });
  app.set('trust proxy', config.TRUST_PROXY);
  app.disable('x-powered-by');
  app.use(helmet());
  app.useBodyParser('json', { limit: '100kb' });
  servirPainel(app);
  servirApp(app);
  app.enableShutdownHooks();
  app.get(SyncGateway).anexar(app.getHttpServer());
  await app.listen(config.PORTA);
  new Logger('SmartGate').log(`API na porta ${config.PORTA}`);
}

/**
 * Serve os painéis (superadmin e condomínio) da MESMA origem da API.
 *
 * Por que da mesma origem, e não de um CDN: assim não existe CORS para
 * configurar errado, e o cookie da renovação (HttpOnly) simplesmente
 * funciona. O custo é que o painel sobe junto com a API — aceitável, porque
 * ele é um punhado de arquivos estáticos.
 *
 * Os caminhos da API vêm antes; o resto cai no index.html, porque a
 * navegação do painel é no cliente.
 */
function servirPainel(app: NestExpressApplication): void {
  const pasta = process.env.SITE_DO_PAINEL;
  if (pasta == null || pasta.length === 0) return;
  const raiz = resolve(pasta);
  const indice = join(raiz, 'index.html');
  const log = new Logger('SmartGate');
  if (!existsSync(indice)) {
    log.warn(`SITE_DO_PAINEL aponta para ${raiz}, mas não há index.html lá`);
    return;
  }
  // Os arquivos com hash no nome podem ficar em cache para sempre; o
  // index.html, nunca — ele é quem aponta para a versão nova.
  app.useStaticAssets(raiz, {
    index: false,
    redirect: false,
    setHeaders: (res, caminho) => {
      res.setHeader(
        'cache-control',
        caminho.endsWith('index.html') ? 'no-store' : 'public, max-age=31536000, immutable',
      );
    },
  });
  // O app do morador tem a sua própria rota; ele não cai no index do painel.
  const daApi = ['/auth', '/condominios', '/plataforma', '/eu', '/sync', '/saude', '/app'];
  app.use((req: { method: string; path: string }, res: { sendFile(c: string): void }, proximo: () => void) => {
    if (req.method !== 'GET' || daApi.some((p) => req.path === p || req.path.startsWith(`${p}/`))) return proximo();
    return res.sendFile(indice);
  });
  log.log(`painel servido de ${raiz}`);
}

/**
 * Serve o aplicativo do morador em `/app`, da mesma origem — mesmo motivo do
 * painel: nada de CORS, e o cookie da renovação funciona sem ajuste.
 */
function servirApp(app: NestExpressApplication): void {
  const pasta = process.env.SITE_DO_APP;
  if (pasta == null || pasta.length === 0) return;
  const raiz = resolve(pasta);
  const indice = join(raiz, 'index.html');
  const log = new Logger('SmartGate');
  if (!existsSync(indice)) {
    log.warn(`SITE_DO_APP aponta para ${raiz}, mas não há index.html lá`);
    return;
  }
  app.useStaticAssets(raiz, {
    prefix: '/app',
    index: false,
    redirect: false,
    setHeaders: (res, caminho) => {
      res.setHeader(
        'cache-control',
        caminho.endsWith('index.html') ? 'no-store' : 'public, max-age=31536000, immutable',
      );
    },
  });
  app.use((req: { method: string; path: string }, res: { sendFile(c: string): void }, proximo: () => void) => {
    if (req.method !== 'GET' || !(req.path === '/app' || req.path.startsWith('/app/'))) return proximo();
    return res.sendFile(indice);
  });
  log.log(`aplicativo do morador servido de ${raiz}`);
}

void iniciar();
