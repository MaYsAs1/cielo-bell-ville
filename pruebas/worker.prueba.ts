import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FRESCA_MS, RESPALDO_MS, crearApi, type Copias } from '../worker/api';

const INFORME = { icaoId: 'SACO', rawOb: 'METAR SACO 300600Z 24009KT CAVOK 19/17 Q1005', obsTime: 1798610400, lat: -31.3, name: 'x' };
const bien = (v: unknown = [INFORME]) => async () => new Response(JSON.stringify(v), { status: 200 });
const pedido = (ruta = '/api/metar', o?: RequestInit) => new Request(`https://cielo.prueba${ruta}`, o);
const cuerpo = async (r: Response) => (await r.json()) as { error?: string } & Record<string, unknown>[];

/** Cache API de mentira, compartida entre "máquinas" */
function copias() {
  const m = new Map<string, Response>();
  return { m, match: async (k: string) => m.get(k)?.clone(), put: async (k: string, r: Response) => void m.set(k, r) } satisfies Copias & { m: unknown };
}

const fuente = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 30, 6, 10) });
  fuente.mockReset().mockImplementation(bien());
  vi.stubGlobal('fetch', fuente);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('/api/metar', () => {
  it('devuelve los informes, solo con los campos que se usan', async () => {
    const r = await crearApi()(pedido());
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toMatch(/application\/json/);
    expect(await r.json()).toEqual([{ icaoId: INFORME.icaoId, rawOb: INFORME.rawOb, obsTime: INFORME.obsTime }]);
  });

  it('nada de lo que manda el cliente llega a la fuente', async () => {
    const api = crearApi();
    await api(pedido('/api/metar?ids=KJFK&url=https://malo.example/', { headers: { cookie: 'a=1', authorization: 'x' } }));
    const [url, o] = fuente.mock.calls[0]!;
    expect(url).toBe('https://aviationweather.gov/api/data/metar?ids=SACO,SAOC,SAAR&format=json&hours=3');
    expect(Object.keys(o!.headers!).sort()).toEqual(['accept', 'user-agent']);
    // Otros parámetros, misma copia
    await api(pedido('/api/metar?ids=OTRO'));
    expect(fuente).toHaveBeenCalledTimes(1);
  });

  it('pregunta a la fuente cada 5 minutos como mucho', async () => {
    const api = crearApi();
    await api(pedido());
    vi.advanceTimersByTime(FRESCA_MS - 1000);
    const r = await api(pedido());
    expect(fuente).toHaveBeenCalledTimes(1);
    expect(r.headers.get('age')).toBe('299');
    vi.advanceTimersByTime(2000);
    await api(pedido());
    expect(fuente).toHaveBeenCalledTimes(2);
  });

  it('la copia de la Cache API sirve para otra máquina', async () => {
    const c = copias();
    const esperas: Promise<unknown>[] = [];
    await crearApi()(pedido(), c, (p) => esperas.push(p));
    expect(esperas).toHaveLength(1);
    await esperas[0];
    expect((await crearApi()(pedido('/api/metar?x=1'), c)).status).toBe(200);
    expect(fuente).toHaveBeenCalledTimes(1);
    expect([...c.m.keys()]).toEqual(['https://cielo.prueba/api/metar']);
  });

  it('una Cache API rota no rompe nada', async () => {
    const rota: Copias = { match: () => Promise.reject(new Error('x')), put: () => Promise.reject(new Error('x')) };
    expect((await crearApi()(pedido(), rota)).status).toBe(200);
  });

  it('si la fuente falla usa la copia y lo indica; pasadas 3 h ya no', async () => {
    const api = crearApi();
    await api(pedido());
    fuente.mockImplementation(async () => new Response('', { status: 503 }));
    vi.advanceTimersByTime(FRESCA_MS + 1000);
    const r = await api(pedido());
    expect(r.status).toBe(200);
    expect(r.headers.get('x-copia')).toBeTruthy();
    expect(r.headers.get('age')).toBe('301');
    expect(await cuerpo(r)).toHaveLength(1);
    vi.advanceTimersByTime(RESPALDO_MS);
    expect((await api(pedido())).status).toBe(502);
  });

  it.each([
    ['error de la fuente', async () => new Response('<html>', { status: 500 }), /respondió con error 500/],
    ['sin conexión', async () => { throw new TypeError('fetch failed'); }, /No se pudo llegar/],
    ['demora', async () => { throw new DOMException('x', 'TimeoutError'); }, /tardó demasiado/],
    ['basura', async () => new Response('<html>'), /no se pudo leer/],
    ['otra forma', bien({ status: 'error' }), /ningún informe/],
    ['lista vacía', bien([]), /ningún informe/],
    ['204', async () => new Response(null, { status: 204 }), /ningún informe/],
  ])('%s: 502 con un mensaje en castellano', async (_, f, texto) => {
    fuente.mockImplementation(f);
    const r = await crearApi()(pedido());
    expect(r.status).toBe(502);
    expect((await cuerpo(r)).error).toMatch(texto);
  });

  it('tiene límite de tiempo', async () => {
    await crearApi()(pedido());
    expect(fuente.mock.calls[0]![1]!.signal).toBeInstanceOf(AbortSignal);
  });

  it('solo GET y HEAD, y ninguna otra ruta', async () => {
    const api = crearApi();
    const p = await api(pedido('/api/metar', { method: 'POST', body: '{}' }));
    expect([p.status, p.headers.get('allow')]).toEqual([405, 'GET, HEAD']);
    expect((await api(pedido('/api/https://malo.example'))).status).toBe(404);
    expect((await api(pedido('/api/metar/otro'))).status).toBe(404);
    expect(fuente).not.toHaveBeenCalled();
    const h = await api(pedido('/api/metar', { method: 'HEAD' }));
    expect([h.status, await h.text()]).toEqual([200, '']);
  });
});

describe('el Worker', () => {
  it('manda /api/ a la función y el resto a los archivos', async () => {
    // Con la ruta en una variable, el tsc de la página no mezcla los tipos de Cloudflare con los del navegador
    const ruta = '../worker/index.ts';
    const { default: worker } = (await import(ruta)) as { default: { fetch(r: Request, env: unknown, ctx: unknown): Promise<Response> } };
    vi.stubGlobal('caches', { default: copias() });
    const env = { ASSETS: { fetch: async (r: Request) => new Response(`archivo ${new URL(r.url).pathname}`) } };
    const ctx = { waitUntil: vi.fn() };
    expect(await (await worker.fetch(pedido('/index.html'), env, ctx)).text()).toBe('archivo /index.html');
    expect(fuente).not.toHaveBeenCalled();
    expect(await cuerpo(await worker.fetch(pedido(), env, ctx))).toHaveLength(1);
    expect(ctx.waitUntil).toHaveBeenCalledOnce();
  });
});
