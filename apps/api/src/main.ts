import 'reflect-metadata';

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
  app.enableShutdownHooks();
  app.get(SyncGateway).anexar(app.getHttpServer());
  await app.listen(config.PORTA);
  new Logger('SmartGate').log(`API na porta ${config.PORTA}`);
}

void iniciar();
