import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/**
 * O app do morador é servido pela própria API, como os painéis, e por isso
 * também não tem endereço de API dentro.
 *
 * Por que web instalável e não um app de loja: ele precisa de login, lista de
 * veículos, liberação de visitante e histórico — nada disso exige recurso
 * nativo. Assim o morador abre por um link, instala na tela inicial se quiser,
 * e a atualização chega sem esperar revisão de loja. O que FALTA em relação a
 * um app nativo é o aviso por push do sistema; está documentado em docs/09 e o
 * registro de dispositivo já existe na API para quando ele entrar.
 */
export default defineConfig({
  base: '/app/',
  plugins: [react()],
  build: { outDir: 'dist', sourcemap: false },
  server: {
    port: 5175,
    proxy: {
      '/auth': 'http://127.0.0.1:4000',
      '/condominios': 'http://127.0.0.1:4000',
      '/eu': 'http://127.0.0.1:4000',
    },
  },
});
