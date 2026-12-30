import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { distanciaKm, BELL_VILLE, dePlano } from '../src/nucleo/geo';
import { evaluar } from '../src/nucleo/estado';
import { MIN } from '../src/nucleo/tiempo';
import type { NucleoSeguido } from '../src/nucleo/nucleos';
import { masNuevas } from '../src/ui/mapa';
import { describirNucleo, listaNucleos } from '../src/ui/seguimiento';
import type { Ventana } from '../src/fuentes/rayos';

const v = (fin: number, ...c: [number, number][]): Ventana => ({ inicio: fin - 5 * MIN, fin, cobertura: 1, cercano: null, celdas: c.map(([e, n]) => ({ e, n, peso: 1 })) });

describe('mapa', () => {
  it('cada celda aparece una vez, con su actividad más nueva', () => {
    const r = masNuevas([v(10 * MIN, [20, 0]), v(5 * MIN, [21.5, 0.5], [40, 0]), v(0, [40.5, 0.4], [-30, 7])]);
    expect(r.map((q) => [q.e, q.fin / MIN])).toEqual([[20, 10], [40, 5], [-30, 0]]);
  });
  it('sin ventanas no inventa nada', () => expect(masNuevas([])).toEqual([]));
});

describe('repetición guardada', () => {
  const a = JSON.parse(fs.readFileSync('public/repeticion/datos.json', 'utf8')) as { ir: { horas: number[] }; cuadros: { t: number; km: number | null; rumbo: number | null; celdas: string }[] };
  it('cubre de 00:00 a 03:00 sin huecos, con su infrarrojo', () => {
    const t = a.cuadros.map((c) => c.t);
    expect(t[0]).toBeLessThanOrEqual(Date.UTC(2026, 11, 30, 2, 31));
    expect(t.at(-1)).toBeGreaterThanOrEqual(Date.UTC(2026, 11, 30, 5, 56));
    t.slice(1).forEach((q, i) => expect(q - t[i]!).toBe(5 * MIN));
    for (const h of a.ir.horas) expect(fs.existsSync(`public/repeticion/ir_${new Date(h).toISOString().slice(11, 16).replace(':', '')}.png`)).toBe(true);
    expect(a.ir.horas.length).toBe(20);
  });
  it('las celdas guardadas dan la misma distancia que la detección', () => {
    for (const c of a.cuadros) {
      const b = Buffer.from(c.celdas, 'base64'), d: number[] = [];
      for (let i = 0; i < b.length; i += 4) d.push(distanciaKm(BELL_VILLE, dePlano(b.readInt16LE(i) / 10, b.readInt16LE(i + 2) / 10)));
      // La celda promedia hasta 4 píxeles, así que puede quedar algo más lejos que su píxel más cercano
      expect(Math.abs(Math.min(...d) - c.km!)).toBeLessThan(5);
    }
  });
});

describe('texto del seguimiento', () => {
  const base: NucleoSeguido = { celdas: [{ e: 0, n: -40, peso: 1 }], e: 0, n: -60, peso: 1, cercaKm: 40, movimiento: null, confiable: false, llegada: { tipo: 'sin-estimar', motivo: 'El seguimiento de este núcleo es dudoso.' } };
  it('si es dudoso, no da hora ni velocidad', () => {
    const d = describirNucleo(base, 0);
    expect(d.titulo).toContain('Al sur');
    expect(String(d.mueve)).toBe('');
    expect(String(d.llega)).toMatch(/no hay hora de llegada/);
    expect(String(d.llega)).not.toMatch(/\d\d:\d\d/);
  });
  it('alejarse nunca se presenta como permiso para salir', () => {
    const d = describirNucleo({ ...base, confiable: true, movimiento: { ve: 0, vn: -40, kmh: 40, hacia: 180, sigma: 8 }, llegada: { tipo: 'se-aleja' } }, 0);
    expect(String(d.llega)).toMatch(/no quiere decir que ya puedas salir/);
  });
  it('un horario que ya empezó o ya pasó no se da como algo que falta', () => {
    const t = Date.UTC(2026, 11, 30, 5, 0);
    const texto = (ahora: number) => {
      const q = describirNucleo({ ...base, confiable: true, movimiento: null, llegada: { tipo: 'llega', desde: t, hasta: t + 20 * MIN, central: t + 10 * MIN } }, ahora);
      return (q.llega as unknown as { strings: string[] }).strings.join('…');
    };
    expect(texto(t - 10 * MIN)).toMatch(/^Si sigue igual, llegaría entre/);
    expect(texto(t + 5 * MIN)).toMatch(/en cualquier momento/);
    expect(texto(t + 25 * MIN)).toMatch(/ya pasó: puede estar cerca/);
  });
  it('de varios núcleos encima se dice uno solo', () => {
    const encima: NucleoSeguido = { ...base, cercaKm: 4, llegada: { tipo: 'encima' } };
    const l = listaNucleos([encima, encima, { ...encima, cercaKm: 7 }], 0);
    expect((l.values[0] as unknown[]).length).toBe(1);
  });
});

it('sin dato de rayos, el estado nunca dice "sin rayos"', () => {
  const e = evaluar(null, Date.now(), 'x');
  expect(e.nivel).toBe('sin-dato');
  expect(e.titulo).not.toMatch(/sin rayos/i);
});
