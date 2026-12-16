import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      // Único módulo nativo trocado: ver src/testes/expo-secure-store.ts.
      'expo-secure-store': fileURLToPath(new URL('./src/testes/expo-secure-store.ts', import.meta.url)),
    },
  },
  test: {
    // Só a LÓGICA: formatação, erros, sessão e chamadas à API. Renderizar tela
    // de React Native exigiria o jest-expo e um ambiente nativo de mentira —
    // caro, e não é onde moram os erros que doem.
    include: ['src/**/*.test.ts'],
    exclude: ['src/testes/**'],
    environment: 'node',
  },
});
