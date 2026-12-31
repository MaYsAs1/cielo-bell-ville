/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import { apiLocal } from './herramientas/api-local.ts';
import { cascara } from './herramientas/cascara.ts';

export default defineConfig({
  plugins: [apiLocal(), cascara()],
  server: { port: 5173 },
  preview: { port: 4173 },
  build: {
    target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 1500,
    // Lo del mapa va aparte: es lo más pesado, y el service worker lo guarda recién cuando se usa
    rolldownOptions: { output: {
      chunkFileNames: 'assets/aparte/[name]-[hash].js',
      assetFileNames: (a) => (/^(pagina|maplibre|om_|worker)/.test(a.names[0] ?? '') ? 'assets/aparte/[name]-[hash][extname]' : 'assets/[name]-[hash][extname]'),
    } },
  },
  test: { include: ['pruebas/**/*.prueba.ts'] },
});
