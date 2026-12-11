import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      // Os testes usam o código-fonte dos pacotes, nunca um dist desatualizado.
      '@sg/protocolo': fileURLToPath(new URL('./packages/protocolo/src/index.ts', import.meta.url)),
      '@sg/regras': fileURLToPath(new URL('./packages/regras/src/index.ts', import.meta.url)),
      '@sg/reconhecimento': fileURLToPath(new URL('./packages/reconhecimento/src/index.ts', import.meta.url)),
      '@sg/portao': fileURLToPath(new URL('./packages/portao/src/index.ts', import.meta.url)),
      '@sg/drivers': fileURLToPath(new URL('./packages/drivers/src/index.ts', import.meta.url)),
    },
  },
  test: {
    include: ['packages/**/src/**/*.test.ts', 'apps/**/src/**/*.test.ts', 'apps/**/src/**/*.test.tsx'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    environment: 'node',
    // Testes de integração usam o mesmo banco; em paralelo, um limparia o outro.
    fileParallelism: false,
    testTimeout: 30_000,
  },
});
