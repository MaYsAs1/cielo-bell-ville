/** Los rayos del satélite listos para poner en el mapa. */
import type { Ventana } from '../fuentes/rayos';

/** Cada celda del sensor una sola vez, con la hora de su actividad más nueva. Dos marcas a menos de 4 km son la misma celda. */
const memo = new WeakMap<Ventana, { n: number; v: { e: number; n: number; fin: number }[] }>();
export function masNuevas(rayos: Ventana[]): { e: number; n: number; fin: number }[] {
  if (!rayos[0]) return [];
  const total = rayos.reduce((s, w) => s + w.celdas.length, 0), ya = memo.get(rayos[0]);
  if (ya?.n === total) return ya.v;
  const casillas = new Map<number, { e: number; n: number; fin: number }[]>(), out: { e: number; n: number; fin: number }[] = [];
  const clave = (i: number, j: number) => (i + 500) * 1000 + j + 500;
  for (const w of [...rayos].sort((a, b) => b.fin - a.fin)) for (const c of w.celdas) {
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
