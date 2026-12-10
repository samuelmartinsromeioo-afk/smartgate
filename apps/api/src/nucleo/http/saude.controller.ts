import { Controller, Get } from '@nestjs/common';

import { Publico } from './guardas.js';

@Controller('saude')
export class SaudeController {
  @Publico()
  @Get()
  saude() {
    return { ok: true };
  }
}
