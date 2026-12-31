/** Los rayos del satélite listos para poner en el mapa. */
import type { Ventana } from '../fuentes/rayos';
import { dePlano, type Punto } from '../nucleo/geo';
import { MIN } from '../nucleo/tiempo';

/** De más nuevo a más viejo. El borde oscuro los separa de los topes fríos del infrarrojo, que usan los mismos colores. */
export const TRAMOS = [{ hasta: 10, color: '#ffe95c' }, { hasta: 20, color: '#ff9a2b' }, { hasta: 30, color: '#e0503a' }] as const;
/** En qué tramo cae según hace cuánto terminó su ventana de 5 minutos */
export const tramoDe = (fin: number, ref: number) => { const m = (ref - fin) / MIN, i = TRAMOS.findIndex((x) => m < x.hasta); return i < 0 ? TRAMOS.length - 1 : i; };
export const enElMapa = (rayos: Ventana[], ref: number): (Punto & { tramo: number })[] => masNuevas(rayos).map((q) => ({ ...dePlano(q.e, q.n), tramo: tramoDe(q.fin, ref) }));

/** Cada celda del sensor una sola vez, con la hora de su actividad más nueva. Dos marcas a menos de 4 km son la misma celda. */
const memo = new WeakMap<Ventana, { n: number; v: { e: number; n: number; fin: number }[] }>();
export function masNuevas(rayos: Ventana[]): { e: number; n: number; fin: number }[] {
  if (!rayos[0]) return [];
  const total = rayos.reduce((s, w) => s + w.celdas.length + (w.lejos?.length ?? 0), 0), ya = memo.get(rayos[0]);
  if (ya?.n === total) return ya.v;
  const casillas = new Map<number, { e: number; n: number; fin: number }[]>(), out: { e: number; n: number; fin: number }[] = [];
  const clave = (i: number, j: number) => (i + 500) * 1000 + j + 500;
  for (const w of [...rayos].sort((a, b) => b.fin - a.fin)) for (const c of [...w.celdas, ...(w.lejos ?? [])]) {
    const i = Math.floor(c.e / 4), j = Math.floor(c.n / 4);
    let repetida = false;
    for (let a = -1; a <= 1 && !repetida; a++) for (let b = -1; b <= 1 && !repetida; b++) repetida = !!casillas.get(clave(i + a, j + b))?.some((q) => Math.hypot(q.e - c.e, q.n - c.n) < 4);
    if (repetida) continue;
    const q = { e: c.e, n: c.n, fin: w.fin };
    out.push(q);
    const k = clave(i, j), l = casillas.get(k);
    if (l) l.push(q); else casillas.set(k, [q]);
  }
  memo.set(rayos[0], { n: total, v: out });
  return out;
}
