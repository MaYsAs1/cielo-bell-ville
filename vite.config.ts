/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import { apiLocal } from './herramientas/api-local.ts';
import { cascara } from './herramientas/cascara.ts';

export default defineConfig({
  plugins: [apiLocal(), cascara()],
  server: { port: 5173 },
  preview: { port: 4173 },
  build: { target: 'es2022', sourcemap: true },
  test: { include: ['pruebas/**/*.prueba.ts'] },
});
