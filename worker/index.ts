/** Cloudflare Worker: /api/ lo atiende api.ts; el resto son los archivos de dist/. */
import { crearApi } from './api';

interface Env { ASSETS: Fetcher }

const api = crearApi();

export default {
  async fetch(req, env, ctx) {
    if (new URL(req.url).pathname.startsWith('/api/')) return api(req, caches.default, (p) => ctx.waitUntil(p));
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Env>;
