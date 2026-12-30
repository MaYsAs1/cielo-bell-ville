/** /api/ dentro del servidor de Vite (dev y preview), con el mismo código que corre en Cloudflare: un solo proceso y nada que publicar. */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Connect, Plugin } from 'vite';
import { crearApi } from '../worker/api.ts';

/** El fetch de Node ignora HTTPS_PROXY. undici ya viene con wrangler; si no está, se sigue sin proxy. */
async function usarProxy(): Promise<void> {
  if (!(process.env.HTTPS_PROXY ?? process.env.https_proxy) || process.env.NODE_USE_ENV_PROXY) return;
  try {
    const { EnvHttpProxyAgent, setGlobalDispatcher } = await import('undici');
    setGlobalDispatcher(new EnvHttpProxyAgent());
  } catch {
    console.warn('Hay un proxy configurado pero no se pudo usar: puede fallar /api/metar.');
  }
}

export function apiLocal(): Plugin {
  const api = crearApi();
  const atender = (req: IncomingMessage, res: ServerResponse, sigue: Connect.NextFunction) => {
    const ruta = (req as Connect.IncomingMessage).originalUrl ?? req.url ?? '/';
    if (!ruta.startsWith('/api/')) return sigue();
    void (async () => {
      const r = await api(new Request(new URL(ruta, 'http://local'), { method: req.method ?? 'GET' }));
      res.writeHead(r.status, Object.fromEntries(r.headers));
      res.end(await r.text());
    })().catch(sigue);
  };
  return {
    name: 'api-local',
    async configureServer(s) { await usarProxy(); s.middlewares.use(atender); },
    async configurePreviewServer(s) { await usarProxy(); s.middlewares.use(atender); },
  };
}
