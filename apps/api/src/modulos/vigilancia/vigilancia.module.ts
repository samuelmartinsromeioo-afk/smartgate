import { Module } from '@nestjs/common';

import { VigilanciaService } from './vigilancia.service.js';

/**
 * A vigilância é usada em dois lugares distantes: no caminho do 403 (pelo
 * CondominioService) e na rota de manutenção da plataforma. Por isso módulo
 * próprio, exportado, em vez de um provider repetido nos dois.
 */
@Module({ providers: [VigilanciaService], exports: [VigilanciaService] })
export class VigilanciaModule {}
