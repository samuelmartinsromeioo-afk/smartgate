import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';

import { BancoModule } from './nucleo/banco/banco.module.js';
import { CONFIG, type Config } from './nucleo/config.js';
import { AutenticacaoGuard, LimiteGuard } from './nucleo/http/guardas.js';
import { AuthController } from './modulos/auth/auth.controller.js';
import { AuthService } from './modulos/auth/auth.service.js';
import { ContaService } from './modulos/auth/conta.service.js';
import { RecuperacaoService } from './modulos/auth/recuperacao.service.js';
import { EmailService } from './modulos/email/email.service.js';
import { CondominioController } from './modulos/plataforma/condominio.controller.js';
import { PlataformaController } from './modulos/plataforma/plataforma.controller.js';
import { CondominioModule } from './modulos/condominio/condominio.module.js';
import { SyncModule } from './modulos/sync/sync.module.js';
import { VigilanciaModule } from './modulos/vigilancia/vigilancia.module.js';
import { SaudeController } from './nucleo/http/saude.controller.js';

export function criarAppModule(config: Config) {
  @Global()
  @Module({ providers: [{ provide: CONFIG, useValue: config }], exports: [CONFIG] })
  class ConfigModule {}

  @Module({
    imports: [
      ConfigModule,
      BancoModule,
      SyncModule,
      VigilanciaModule,
      CondominioModule,
      JwtModule.register({ global: true, secret: config.JWT_SEGREDO, signOptions: { algorithm: 'HS256', issuer: 'smartgate' } }),
    ],
    controllers: [SaudeController, AuthController, PlataformaController, CondominioController],
    providers: [
      AuthService,
      RecuperacaoService,
      ContaService,
      EmailService,
      // Ordem importa: limite antes de autenticação (barra força bruta sem tocar no banco).
      { provide: APP_GUARD, useClass: LimiteGuard },
      { provide: APP_GUARD, useClass: AutenticacaoGuard },
    ],
  })
  class AppModule {}
  return AppModule;
}
