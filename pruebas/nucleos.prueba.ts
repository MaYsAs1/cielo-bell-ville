import { describe, expect, it } from 'vitest';
import { agrupar, seguir, type Celda, type Cuadro } from '../src/nucleo/nucleos';

const MIN = 60_000;
/** Mancha elíptica con textura fija, centrada en (e, n). */
function mancha(e: number, n: number, radio = 14): Celda[] {
  const out: Celda[] = [];
  for (let a = -radio; a <= radio; a += 4)
    for (let b = -radio; b <= radio; b += 4)
      if (Math.hypot(a, b * 1.4) <= radio) out.push({ e: e + a, n: n + b, peso: 1 + ((a * 7 + b * 3 + 200) % 9) });
  return out;
}
const T = Date.UTC(2026, 11, 30, 5, 16);
/** Núcleo que termina en (e, n) y viene con velocidad (ve, vn) km/h. */
const pelicula = (e: number, n: number, ve: number, vn: number, k = 7): Cuadro[] =>
  Array.from({ length: k }, (_, i) => ({ t: T - i * 5 * MIN, celdas: mancha(e - (ve * i * 5) / 60, n - (vn * i * 5) / 60) }));

describe('núcleos', () => {
  it('separa dos manchas, y un rayo suelto también cuenta', () => {
    const g = agrupar([...mancha(40, 0), ...mancha(-60, 30), { e: 150, n: 150, peso: 1 }]);
    expect(g.map((q) => q.celdas.length > 1)).toEqual([true, true, false]);
    expect(g[0]!.cercaKm).toBeLessThan(g[1]!.cercaKm);
  });

  it('con celdas del tamaño del sensor, una tormenta es un solo núcleo', () => {
    // 8,6 km de este a oeste y 10,7 de norte a sur; tocándose de costado o en diagonal
    const celda = (i: number, j: number): Celda => ({ e: 40 + i * 8.6, n: 20 + j * 10.7, peso: 3 });
    expect(agrupar([celda(0, 0), celda(1, 0), celda(2, 1), celda(2, 2), celda(3, 3)])).toHaveLength(1);
    expect(agrupar([celda(0, 0), celda(3, 0)])).toHaveLength(2);
  });

  it('y se la puede seguir', () => {
    // Un frente de 5 x 3 celdas que avanza 50 km/h hacia el este, visto en la grilla fija del sensor
    const G = [8.6, 10.7] as const;
    const c = Array.from({ length: 6 }, (_, k): Cuadro => {
      const e0 = -60 - (50 * k * 5) / 60, celdas: Celda[] = [];
      for (let i = -40; i < 40; i++) for (let j = -10; j < 10; j++) {
        const e = i * G[0], n = j * G[1];
        if (Math.abs(e - e0) < 22 && Math.abs(n) < 27) celdas.push({ e, n, peso: 1 + Math.round(8 * Math.exp(-(((e - e0) / 12) ** 2 + (n / 14) ** 2))) });
      }
      return { t: T - k * 5 * MIN, celdas };
    });
    const n = seguir(c);
    expect(n).toHaveLength(1);
    expect(n[0]!.confiable).toBe(true);
    expect(Math.abs(n[0]!.movimiento!.kmh - 50)).toBeLessThan(12);
    expect(n[0]!.llegada.tipo).toBe('llega');
  });

  it('recupera rumbo y velocidad de un núcleo que se acerca, y da hora con margen', () => {
    const [n] = seguir(pelicula(-60, 0, 45, 0));
    expect(n!.confiable).toBe(true);
    expect(n!.movimiento!.kmh).toBeGreaterThan(38);
    expect(n!.movimiento!.kmh).toBeLessThan(52);
    expect(Math.abs(n!.movimiento!.hacia - 90)).toBeLessThan(10);
    expect(n!.llegada.tipo).toBe('llega');
    if (n!.llegada.tipo === 'llega') {
      // Borde a 46 km, radio de llegada 10 km, 45 km/h => 48 min
      expect((n!.llegada.central - T) / MIN).toBeGreaterThan(38);
      expect((n!.llegada.central - T) / MIN).toBeLessThan(58);
      expect(n!.llegada.hasta).toBeGreaterThan(n!.llegada.central);
      expect(n!.llegada.desde).toBeLessThan(n!.llegada.central);
    }
  });

  it('un núcleo que se va no tiene hora de llegada', () => {
    expect(seguir(pelicula(60, 0, 45, 0))[0]!.llegada.tipo).toBe('se-aleja');
  });

  it('un núcleo que cruza lejos tampoco', () => {
    expect(['pasa-lejos', 'se-aleja']).toContain(seguir(pelicula(-60, 90, 45, 0))[0]!.llegada.tipo);
  });

  it('con pocas imágenes no arriesga', () => {
    const [n] = seguir(pelicula(-60, 0, 45, 0, 2));
    expect(n!.confiable).toBe(false);
    expect(n!.llegada.tipo).toBe('sin-estimar');
  });

  it('manchas que saltan al azar no dan un seguimiento confiable', () => {
    const saltos = [[0, 0], [25, -30], [-35, 20], [30, 35], [-20, -38], [38, 5], [-30, 30]];
    const c = saltos.map(([a, b], i) => ({ t: T - i * 5 * MIN, celdas: mancha(-70 + a!, b!) }));
    expect(seguir(c)[0]!.confiable).toBe(false);
  });

  it('encima del pueblo dice encima, aunque no haya movimiento', () => {
    expect(seguir([{ t: T, celdas: mancha(2, 2) }])[0]!.llegada.tipo).toBe('encima');
  });

  it('sin rayos no hay núcleos', () => {
    expect(seguir([{ t: T, celdas: [] }])).toEqual([]);
    expect(seguir([])).toEqual([]);
  });
});
