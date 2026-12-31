import { HORA } from '../nucleo/tiempo';

/** Más no se notan, y se bajan igual */
const CUADROS = 10;

/** Los cuadros de una pasada. En lo observado, todo; en un pronóstico, desde la hora puesta, cada tres horas. */
export function pasadaDe(v: readonly number[], desde: number | null): number[] {
  if (desde === null) return [...new Set(Array.from({ length: Math.min(CUADROS, v.length) }, (_, k) => v[Math.round(((v.length - 1) * k) / (Math.min(CUADROS, v.length) - 1))]!))];
  const p = v.filter((t) => t >= desde && (t - desde) % (3 * HORA) === 0).slice(0, CUADROS);
  return p.length > 1 ? p : v.slice(-CUADROS);
}
