/** Fallas silenciosas: servidores que se callan, datos que retroceden, relojes mal puestos, almacenamiento que no contesta. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Espera, Fuente } from '../src/app/fuente';
import { Trueno } from '../src/app/trueno';
import { recuperar } from '../src/fuentes/guardado';
import { RayosCrudos } from '../src/fuentes/rayos';
import { pedir } from '../src/fuentes/red';
import { reloj } from '../src/nucleo/tiempo';

const MIN = 60_000;
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); reloj.ajustar(Date.now()); });

describe('pedidos', () => {
  it('un servidor que manda los encabezados y se calla también vence', async () => {
    vi.stubGlobal('fetch', async (_: string, o: RequestInit) => new Response(new ReadableStream({
      start(c) { c.enqueue(new Uint8Array(100)); o.signal!.addEventListener('abort', () => c.error(new DOMException('', 'AbortError'))); },
    }), { status: 206 }));
    await expect(pedir('https://x/', { limiteMs: 40 })).rejects.toThrow('La fuente tardó demasiado en responder.');
  });
  it('uno lento pero que avanza no se corta, y el cuerpo llega entero', async () => {
    vi.stubGlobal('fetch', async () => new Response(new ReadableStream({
      async start(c) { for (let i = 0; i < 4; i++) { await new Promise((ok) => setTimeout(ok, 30)); c.enqueue(new Uint8Array([i])); } c.close(); },
    }), { status: 206, headers: { 'layer-time-actual': 'z' } }));
    const r = await pedir('https://x/', { limiteMs: 60 });
    expect([r.status, r.headers.get('layer-time-actual'), ...new Uint8Array(await r.arrayBuffer())]).toEqual([206, 'z', 0, 1, 2, 3]);
  });
});

describe('una fuente no retrocede', () => {
  const crear = (serie: number[], avanza: boolean) => new Fuente<number>({ clave: 'x', cada: MIN, hora: (v) => v, avanza, pedir: async (listo) => listo(serie.shift()!) }, () => {});
  it('conserva el dato nuevo y cuenta que falló', async () => {
    const f = crear([200, 100, 300], true);
    await f.pedir(); await f.pedir();
    expect([f.v, f.error]).toEqual([200, 'Lo que llegó es más viejo que lo que ya había.']);
    await f.pedir();
    expect([f.v, f.error]).toEqual([300, null]);
  });
});

describe('relojes', () => {
  it('si el teléfono se corrige para atrás, la espera no queda en el futuro', () => {
    vi.useFakeTimers({ now: 1e12, toFake: ['Date', 'performance'] });
    const e = new Espera();
    e.poner(MIN);
    vi.setSystemTime(1e12 - 180 * MIN);
    expect(e.cumplida).toBe(false);
    vi.advanceTimersByTime(MIN + 1);
    expect(e.cumplida).toBe(true);
  });
  it('un dato del futuro delata al teléfono atrasado; uno con el atraso normal, no', () => {
    reloj.ajustar(Date.now() - 20_000);
    expect(reloj.desfase).toBe(0);
    const real = Date.now() + 60 * MIN;
    reloj.ajustar(real);
    expect(Math.abs(reloj.ahora() - real)).toBeLessThan(MIN);
  });
  it('se piden todos los archivos desde hace media hora, sin suponer qué hora es: sirve en el cambio de año y con el reloj atrasado', async () => {
    vi.useFakeTimers({ now: Date.UTC(2027, 0, 1, 0, 10), toFake: ['Date'] });
    const urls: string[] = [];
    vi.stubGlobal('fetch', async (u: string) => { urls.push(u); return new Response('<ListBucketResult></ListBucketResult>'); });
    await expect(new RayosCrudos().actualizar(30, () => {})).rejects.toThrow(/no publicó/);
    expect(urls).toEqual(['https://noaa-goes19.s3.amazonaws.com/?list-type=2&prefix=GLM-L2-LCFA/&start-after=GLM-L2-LCFA/2026/365/23/OR_GLM-L2-LCFA_G19_s20263652336']);
  });
});

describe('almacenamiento', () => {
  it('si IndexedDB no contesta nunca, se sigue sin copia', async () => {
    vi.stubGlobal('indexedDB', { open: () => ({}) });
    expect(await recuperar('x')).toBeNull();
  });
  it('con localStorage y sessionStorage bloqueados, la calculadora de trueno arranca igual', () => {
    for (const n of ['localStorage', 'sessionStorage']) Object.defineProperty(globalThis, n, { configurable: true, get() { throw new DOMException('bloqueado', 'SecurityError'); } });
    try {
      expect(new Trueno(() => {}, () => 20).mediciones).toEqual([]);
    } finally {
      for (const n of ['localStorage', 'sessionStorage']) delete (globalThis as Record<string, unknown>)[n];
    }
  });
});
