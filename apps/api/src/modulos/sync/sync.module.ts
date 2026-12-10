import { Module } from '@nestjs/common';

import { SyncController } from './sync.controller.js';
import { SyncGateway } from './sync.gateway.js';
import { SyncHub } from './sync.hub.js';
import { SyncService } from './sync.service.js';

@Module({
  controllers: [SyncController],
  providers: [SyncService, SyncHub, SyncGateway],
  exports: [SyncHub, SyncGateway],
})
export class SyncModule {}
