/** Fallas silenciosas: servidores que se callan, datos que retroceden, relojes mal puestos, almacenamiento que no contesta. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Espera, Fuente } from '../src/app/fuente';
import { Trueno } from '../src/app/trueno';
import { recuperar } from '../src/fuentes/guardado';
import { RayosCrudos } from '../src/fuentes/rayos';
import { pedir } from '../src/fuentes/red';
import { Reloj, reloj } from '../src/nucleo/tiempo';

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
  describe('hora del teléfono', () => {
    const T = Date.UTC(2026, 11, 30, 5, 0);
    /** @param error cuánto adelanta (+) o atrasa (−) el teléfono, min */
    const telefono = (error: number) => { vi.useFakeTimers({ now: T + error * MIN, toFake: ['Date', 'performance'] }); return new Reloj(); };
    const real = () => T + performance.now();
    const pasa = (min: number) => vi.advanceTimersByTime(min * MIN);

    it('un dato del futuro delata al teléfono atrasado; uno con el atraso normal, no', () => {
      const r = telefono(0);
      r.ajustar(real() - 20_000, true);
      expect(r.desfase).toBe(0);
      const a = telefono(-60);
      a.ajustar(real() - 20_000, true);
      expect(Math.abs(a.ahora() - real())).toBeLessThan(MIN);
    });
    it('un dato más viejo no deshace la corrección: falla el directo y la imagen viene con 25 min de atraso', () => {
      const r = telefono(-60);
      r.ajustar(real() - 20_000, true);
      pasa(3);
      r.ajustar(real() - 25 * MIN);
      expect(Math.abs(r.ahora() - real())).toBeLessThan(MIN);
    });
    it('el servidor corrige para los dos lados', () => {
      for (const error of [-90, -5, 5, 40, 90]) {
        const r = telefono(error);
        r.fijar(real());
        expect(Math.abs(r.ahora() - real())).toBeLessThan(1000);
      }
      const bien = telefono(1);
      bien.fijar(real());
      expect(bien.desfase).toBe(0);
    });
    it('un servidor con la hora atrasada no le gana al satélite', () => {
      const r = telefono(0);
      r.ajustar(real() - 20_000, true);
      r.fijar(real() - 45 * MIN);
      expect(r.desfase).toBe(0);
      const otro = telefono(0);
      otro.fijar(real() - 45 * MIN);
      otro.ajustar(real() - 20_000, true);
      expect(Math.abs(otro.ahora() - real())).toBeLessThan(MIN);
    });
    it('si lo corrigen con la página abierta, la hora no se corre', () => {
      for (const error of [-60, 60]) {
        const r = telefono(error);
        r.fijar(real());
        const inicio = r.instante();
        pasa(5);
        vi.setSystemTime(real());
        // Para adelante no se distingue de haber dormido: hasta preguntar, los datos parecen más viejos y no más nuevos
        expect(r.ahora() - real()).toBeGreaterThanOrEqual(-1000);
        r.fijar(real());
        expect(Math.abs(r.ahora() - real())).toBeLessThan(1000);
        expect(r.pasaron(inicio) / MIN).toBeCloseTo(5, 1);
      }
    });
    it('con siestas y correcciones mezcladas, nunca parece que pasó más tiempo del que pasó', () => {
      let semilla = 7;
      const azar = () => (semilla = (semilla * 16807) % 2147483647) / 2147483647;
      let dudas = 0;
      for (let n = 0; n < 1500; n++) {
        let verdad = T;                                    // hora verdadera
        const r = telefono(azar() < 0.5 ? 0 : Math.round(azar() * 180 - 90));
        const marcas: { v: number; i: number }[] = [];
        const hora = () => verdad;
        // Quién dice la hora al empezar: el servidor, el dato directo, la imagen (que llega tarde) o nadie
        const quien = azar();
        if (quien < 0.4) r.fijar(hora()); else if (quien < 0.65) r.ajustar(hora() - 20_000, true); else if (quien < 0.8) r.ajustar(hora() - 25 * MIN);
        for (let k = 0; k < 8; k++) {
          const que = azar(), min = 1 + Math.floor(azar() * 40);
          if (que < 0.35) { pasa(min); verdad += min * MIN; }
          else if (que < 0.6) { verdad += min * MIN; vi.setSystemTime(Date.now() + min * MIN); }   // durmió: el cronómetro no avanzó
          else if (que < 0.75) vi.setSystemTime(verdad);                                           // le corrigieron la hora
          else if (que < 0.82) r.fijar(hora());
          else if (que < 0.9) r.ajustar(hora() - 20_000, true);
          else marcas.push({ v: verdad, i: r.instante() });
          for (const m of marcas) {
            const mal = r.pasaron(m.i) - (verdad - m.v);
            expect(mal, `caso ${n}, paso ${k}`).toBeLessThan(2.3 * MIN);
            if (mal < -3 * MIN) dudas++;
          }
        }
        r.fijar(hora());
        expect(Math.abs(r.ahora() - verdad)).toBeLessThan(2.1 * MIN);
      }
      expect(dudas).toBeGreaterThan(0); // la duda se resuelve para el lado de esperar más
    });
    it('dormido y sin servidor, el dato directo confirma que había dormido', () => {
      const r = telefono(-60);
      r.ajustar(real() - 20_000, true);
      const i = r.instante();
      vi.setSystemTime(Date.now() + 20 * MIN); // la hora verdadera también avanzó 20
      expect(r.pasaron(i)).toBeLessThan(MIN);
      r.ajustar(real() + 20 * MIN - 20_000, true);
      expect(r.pasaron(i) / MIN).toBeCloseTo(20, 1);
      expect(r.salto).toBe(false);
    });
    it('sin servidor, después de corregirlo alcanza con el dato directo', () => {
      const r = telefono(-60);
      r.ajustar(real() - 20_000, true);
      vi.setSystemTime(real());
      expect(r.ahora() - real()).toBeGreaterThan(50 * MIN);
      r.ajustar(real() - 25 * MIN); // la imagen no alcanza
      expect(r.ahora() - real()).toBeGreaterThan(50 * MIN);
      r.ajustar(real() - 20_000, true);
      expect(r.ahora()).toBe(real());
    });
  });
  it('se piden todos los archivos desde hace media hora, sin suponer qué hora es: sirve en el cambio de año y con el reloj atrasado', async () => {
    vi.useFakeTimers({ now: Date.UTC(2027, 0, 1, 0, 10), toFake: ['Date'] });
    Object.assign(reloj, new Reloj());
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
