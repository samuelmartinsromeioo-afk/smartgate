import { Module } from '@nestjs/common';

import { PushService } from '../avisos/push.service.js';
import { SyncModule } from '../sync/sync.module.js';
import { VigilanciaModule } from '../vigilancia/vigilancia.module.js';
import { AvisosService } from './avisos.service.js';
import { CadastroController, PedidosDaGestaoController } from './cadastro.controller.js';
import { CadastroService } from './cadastro.service.js';
import { CondominioService } from './condominio.service.js';
import { EmergenciasController } from './emergencias.controller.js';
import { EuController } from './eu.controller.js';
import { GestaoController } from './gestao.controller.js';
import { HistoricoController } from './historico.controller.js';
import { MoradoresController } from './moradores.controller.js';
import { PortariaController } from './portaria.controller.js';
import { RetencaoService } from './retencao.service.js';
import { VeiculosController } from './veiculos.controller.js';
import { VisitantesController } from './visitantes.controller.js';

@Module({
  imports: [SyncModule, VigilanciaModule],
  controllers: [
    GestaoController,
    MoradoresController,
    VeiculosController,
    VisitantesController,
    EmergenciasController,
    HistoricoController,
    EuController,
    PortariaController,
    CadastroController,
    PedidosDaGestaoController,
  ],
  providers: [CondominioService, RetencaoService, AvisosService, PushService, CadastroService],
  exports: [RetencaoService, AvisosService, PushService],
})
export class CondominioModule {}
