import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common';
import { pedidoDeInscricaoSchema } from '@sg/protocolo';
import type { Request } from 'express';

import { Limite, Publico } from '../../nucleo/http/guardas.js';
import { validar } from '../../nucleo/http/validar.js';
import { SyncService } from './sync.service.js';

@Controller('sync')
export class SyncController {
  constructor(private readonly sync: SyncService) {}

  @Publico()
  @Limite(5, 60_000)
  @Post('inscricao')
  @HttpCode(200)
  inscrever(@Body() corpo: unknown, @Req() req: Request) {
    const d = validar(pedidoDeInscricaoSchema, corpo);
    return this.sync.inscrever(d.token, d.chavePublica, req.ip ?? null);
  }
}
