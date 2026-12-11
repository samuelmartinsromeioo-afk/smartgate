import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/**
 * A tela da portaria é servida pelo PRÓPRIO servidor local, no condomínio.
 * Por isso tudo aqui é caminho relativo e não existe endereço de API em
 * lugar nenhum: a tela fala com quem a entregou. Sem isso, não funcionaria
 * sem internet, que é o requisito do §12.3 do prompt mestre.
 */
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    outDir: 'dist',
    // Sem mapa de fontes em produção: o servidor da portaria é público na
    // rede local do condomínio.
    sourcemap: false,
  },
  server: {
    port: 5173,
    // No desenvolvimento, a API da portaria roda em 8081.
    proxy: { '/portaria': 'http://127.0.0.1:8081', '/saude': 'http://127.0.0.1:8081' },
  },
});
