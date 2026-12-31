import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, CADA } from '../src/app/app';
import { Fuente } from '../src/app/fuente';
import { leerCorrida } from '../src/fuentes/corridas';
import type { Pronostico } from '../src/fuentes/openmeteo';
import { ErrorFuente } from '../src/fuentes/red';
import { MIN } from '../src/nucleo/tiempo';

const archivos = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? archivos(path.join(d, f.name)) : [path.join(d, f.name)]));

describe('la página no trae datos viejos adentro', () => {
  const de = [...archivos('src'), ...archivos('public'), 'index.html'];
  it('no hay fechas fijas ni restos de la tormenta guardada', () => {
    for (const a of de.filter((f) => /\.(ts|js|css|html|json|webmanifest)$/.test(f))) {
      const t = fs.readFileSync(a, 'utf8');
      expect(t, a).not.toMatch(/2026\d{7}|\b\d{1,2}\/\d{1,2}\/20\d\d|20\d\d-\d\d-\d\dT|validacion\.json|repeticion\/datos/);
    }
  });
  it('las únicas imágenes son los íconos', () => {
    for (const a of de.filter((f) => /\.(png|jpe?g|webp|gif|svg)$/.test(f))) expect(a).toMatch(/^public\/(iconos\/|favicon\.svg)/);
  });
});

describe('lo último disponible', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('document', { hidden: false }); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  const crear = async (pedir: () => Promise<void>) => {
    const f = new Fuente<number>({ clave: 'x', cada: CADA, hora: (v) => v, pedir: async (l) => { await pedir(); l(Date.now()); } }, () => {});
    await f.empezar();
    await vi.advanceTimersByTimeAsync(10);
    return f;
  };
  it('se pide al abrir, y a los 5 minutos otra vez', async () => {
    const pedir = vi.fn(async () => {});
    const f = await crear(pedir);
    expect(pedir).toHaveBeenCalledTimes(1);
    f.latido();
    expect(pedir).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5 * MIN);
    f.latido();
    expect(pedir).toHaveBeenCalledTimes(2);
  });
  it('al volver se pide enseguida, pero no si recién se pidió', async () => {
    const pedir = vi.fn(async () => {});
    const f = await crear(pedir);
    f.refrescar();
    expect(pedir).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(MIN);
    f.refrescar();
    expect(pedir).toHaveBeenCalledTimes(2);
  });
  it('si la fuente dice que esperemos, volver a la página no la apura', async () => {
    let n = 0;
    const f = await crear(async () => { n++; throw new ErrorFuente('Límite', 10 * MIN); });
    await vi.advanceTimersByTimeAsync(3 * MIN);
    f.refrescar(); f.latido();
    expect(n).toBe(1);
    await vi.advanceTimersByTimeAsync(8 * MIN);
    f.refrescar();
    expect(n).toBe(2);
  });
  it('los valores actuales dejan de ser actuales a la media hora', () => {
    const app = new App(() => {});
    expect(app.actual(0)).toBeNull();
    app.pronostico.v = { actual: { t: 0, temperature_2m: 20 } } as unknown as Pronostico;
    expect(app.actual(20 * MIN)!.vigente).toBe(true);
    expect(app.actual(31 * MIN)!.vigente).toBe(false);
  });
  it('una corrida sin hora no se inventa', () => {
    expect(leerCorrida('GFS', {})).toBeNull();
    expect(leerCorrida('GFS', { last_run_initialisation_time: 100, last_run_availability_time: 200 })).toEqual({ nombre: 'GFS', inicio: 100_000, publicada: 200_000 });
  });
});
