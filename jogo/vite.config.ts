import { defineConfig } from 'vite';

// O servidor do jogo roda ao lado; em produção quem faz esta ponte é o Caddy.
const ponte = { '/ws': { target: 'ws://127.0.0.1:5110', ws: true } };

export default defineConfig({
  server: { fs: { allow: ['..'] }, port: 5173, strictPort: true, proxy: ponte },
  preview: { port: 4173, strictPort: true, proxy: ponte },
  build: {
    target: 'es2022',
    // A política de conteúdo do site não aceita data: em fonte nem script embutido.
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    chunkSizeWarningLimit: 900,
  },
});
