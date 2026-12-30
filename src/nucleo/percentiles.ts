/** Percentiles y posiciones, siempre con la misma definición en toda la página. */

/**
 * Percentil `p` (0 a 100) por interpolación lineal entre los dos valores ordenados más cercanos:
 * posición h = (n − 1)·p/100. Es la definición 7 de Hyndman y Fan, la que usa numpy por defecto.
 * null si no hay valores.
 */
export function percentil(valores: readonly number[], p: number): number | null {
  if (!valores.length) return null;
  return percentilOrdenado([...valores].sort((a, b) => a - b), p);
}

export function percentilOrdenado(o: readonly number[], p: number): number {
  const h = ((o.length - 1) * Math.min(100, Math.max(0, p))) / 100;
  const i = Math.floor(h);
  const a = o[i]!, b = o[Math.min(o.length - 1, i + 1)]!;
  return a + (b - a) * (h - i);
}

/** Corridas con menos que esto no alcanzan para hablar de un rango p10–p90. */
export const MINIMO_CORRIDAS = 10;

export interface Rango { p10: number; p50: number; p90: number; n: number }

/** p10, mediana y p90. Los nulos no cuentan; con menos de 10 valores no hay rango. */
export function rango(valores: readonly (number | null | undefined)[]): Rango | null {
  const o = valores.filter((v): v is number => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  if (o.length < MINIMO_CORRIDAS) return null;
  return { p10: percentilOrdenado(o, 10), p50: percentilOrdenado(o, 50), p90: percentilOrdenado(o, 90), n: o.length };
}

export interface Cuenta { si: number; de: number }

/** Cuántas corridas pasan de un umbral (estrictamente más), sobre cuántas traen el dato. */
export function cuantasPasan(valores: readonly (number | null | undefined)[], umbral: number): Cuenta | null {
  const v = valores.filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
  return v.length ? { si: v.filter((x) => x > umbral).length, de: v.length } : null;
}
