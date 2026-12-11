import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/**
 * Os painéis são servidos pela PRÓPRIA API (ver `servirPainel` em
 * `apps/api/src/main.ts`), então aqui também não existe endereço de API: tudo
 * é caminho relativo. Isso elimina CORS e deixa o cookie da renovação
 * (HttpOnly) funcionar sem configuração.
 */
export default defineConfig({
  base: '/',
  plugins: [react()],
  build: { outDir: 'dist', sourcemap: false },
  server: {
    port: 5174,
    proxy: {
      '/auth': 'http://127.0.0.1:4000',
      '/condominios': 'http://127.0.0.1:4000',
      '/plataforma': 'http://127.0.0.1:4000',
      '/eu': 'http://127.0.0.1:4000',
      '/saude': 'http://127.0.0.1:4000',
    },
  },
});
