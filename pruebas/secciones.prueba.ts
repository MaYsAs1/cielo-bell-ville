import { describe, expect, it } from 'vitest';
import { MENU, RUTAS, leerRuta, ruta } from '../src/app/rutas';
import type { Pronostico } from '../src/fuentes/openmeteo';
import { DIA, HORA } from '../src/nucleo/tiempo';
import { cambioPresion, columnas, lluviaQueViene } from '../src/ui/ahora';
import { restoDeHoy } from '../src/ui/horas';

describe('direcciones', () => {
  it.each(['/', '/cielo-bell-ville/'])('cada sección tiene la suya, con base %s', (base) => {
    for (const r of RUTAS) {
      expect(leerRuta(base + r.camino, base)).toBe(r);
      expect(leerRuta(`${base}${r.camino}index.html`, base)).toBe(r);
      if (r.camino) expect(leerRuta(base + r.camino.slice(0, -1), base)).toBe(r);
    }
    expect(leerRuta(base.replace(/(.)\/$/, '$1'), base)?.id).toBe('ahora');
  });
  it('lo que no existe no se confunde con otra sección', () => {
    expect(leerRuta('/cielo-bell-ville/otra/', '/cielo-bell-ville/')).toBeNull();
    expect(leerRuta('/cielo-bell-ville/mapa/otra', '/cielo-bell-ville/')).toBeNull();
    expect(leerRuta('/otro-sitio/mapa/', '/cielo-bell-ville/')).toBeNull();
  });
  it('las cinco del menú, y las de adentro cuelgan de una de ellas', () => {
    expect(MENU.map((id) => ruta(id).titulo)).toEqual(['Ahora', 'Mapa', 'Pronóstico', 'Tormentas', 'Más']);
    for (const r of RUTAS) expect(MENU).toContain(r.menu);
  });
});

/** Un pronóstico de juguete que empieza `antes` horas antes de `ahora` */
const pron = (inicio: number, n: number, h: Partial<Record<string, (i: number) => number | null>>): Pronostico => ({
  horas: Array.from({ length: n }, (_, i) => inicio + i * HORA),
  h: new Proxy({}, { get: (_, k: string) => Array.from({ length: n }, (_x, i) => h[k]?.(i) ?? null) }),
}) as unknown as Pronostico;

describe('lo que dice Ahora', () => {
  const t0 = Date.UTC(2030, 5, 15, 15), ahora = t0 + 4 * HORA + 20 * 60_000;
  it('la lluvia que viene: cuándo pasa del 40 %, o cuánto es lo más', () => {
    const p = (f: (i: number) => number | null) => pron(t0, 54, { precipitation_probability: f });
    expect(lluviaQueViene(p((i) => (i >= 8 ? 70 : 10)), ahora)).toBe('70\u00a0% desde las 20:00');
    expect(lluviaQueViene(p(() => 60), ahora)).toBe('60\u00a0% de probabilidad en esta hora');
    expect(lluviaQueViene(p((i) => (i === 3 ? 90 : 0)), ahora)).toBe('0\u00a0% de probabilidad en 12\u00a0h');
    expect(lluviaQueViene(p((i) => (i === 9 ? 25 : 0)), ahora)).toBe('hasta 25\u00a0% de probabilidad en 12\u00a0h');
    expect(lluviaQueViene(p(() => null), ahora)).toBeNull();
    expect(lluviaQueViene(p(() => 60), ahora + 4 * DIA)).toBeNull();
  });
  it('el cambio de presión en 3 horas', () => {
    const p = (f: (i: number) => number | null) => pron(t0, 54, { pressure_msl: f });
    expect(cambioPresion(p((i) => 1010 - i), ahora)).toBe('bajó 3,0\u00a0hPa en 3\u00a0h');
    expect(cambioPresion(p(() => 1010), ahora)).toBe('estable en 3\u00a0h');
    expect(cambioPresion(p((i) => (i === 1 ? null : 1010)), ahora)).toBeNull();
    expect(cambioPresion(p(() => 1010), t0 + HORA)).toBeNull();
  });
  it('las próximas horas empiezan en la actual y entran a lo ancho', () => {
    const p = pron(t0, 54, {});
    expect(columnas(p, ahora, 354)).toHaveLength(12);
    expect(columnas(p, ahora, 354)[0]).toBe(4);
    expect(columnas(p, ahora, 1020)).toHaveLength(24);
    expect(columnas(p, ahora + 4 * DIA, 354)).toHaveLength(0);
  });
  it('en la fila de hoy, la lluvia y las ráfagas que ya pasaron no cuentan', () => {
    const p = pron(t0, 54, { precipitation_probability: (i) => (i < 3 ? 95 : 5), precipitation: (i) => (i < 3 ? 10 : 0.1), wind_gusts_10m: (i) => (i < 3 ? 90 : 20), weather_code: (i) => (i < 3 ? 95 : 1) });
    const r = restoDeHoy(p, ahora)!;
    expect(r).toMatchObject({ codigo: 1, prob: 5, rafaga: 20 });
    expect(r.mm).toBeCloseTo(0.8); // de 16 a 24 horas
    expect(restoDeHoy(p, ahora + 4 * DIA)).toBeNull();
  });
});
