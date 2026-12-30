/**
 * Cuánto coinciden varios modelos entre sí en las próximas horas.
 *
 * Se miden tres cosas, cada una con dos límites, y el acuerdo general es el peor de los tres:
 *
 *   Temperatura  la mayor diferencia entre el modelo más cálido y el más frío a una misma hora.
 *                Hasta 3 °C coinciden bastante; hasta 6, a medias; más, poco.
 *   Lluvia       se parte el período en tramos de 6 horas. En cada uno, un modelo "da lluvia" si junta 1 mm o más.
 *                Coinciden bastante si todos dicen lo mismo en 7 de cada 8 tramos; a medias, en 5 de cada 8; menos, poco.
 *   Ráfagas      en los mismos tramos se toma el pico de cada modelo, y vale la mayor diferencia entre picos de un mismo tramo.
 *                Así no castiga un frente corrido una o dos horas, pero sí un viento que un solo modelo ve. Hasta 15 km/h coinciden bastante; hasta 30, a medias; más, poco.
 *
 * La lluvia y la ráfaga de cada hora son de los 60 minutos anteriores: la de la hora en curso ya pasó y no se cuenta.
 *
 * Son límites elegidos para esta página, no una norma. Y miden parecido, no acierto.
 */
import { HORA } from './tiempo';

export type SerieN = readonly (number | null)[];
export interface SeriesModelo { temp: SerieN; lluvia: SerieN; rafaga: SerieN }
/** 2 bastante, 1 a medias, 0 poco */
export type Grado = 0 | 1 | 2;

export const HORAS_ACUERDO = 48;
export const TRAMO_H = 6;
/** Desde cuántos mm en 6 horas se cuenta que un modelo da lluvia */
export const LLUVIA_TRAMO = 1;
export const LIMITES = { temp: [3, 6], lluvia: [7 / 8, 5 / 8], rafaga: [15, 30] } as const;
/** Diferencia en mm de un tramo que se toma como grande para comparar discrepancias de distinta clase */
const LLUVIA_GRANDE = 10;

export interface Par<M extends string> { cuando: number; dif: number; alto: M; bajo: M; vAlto: number; vBajo: number }
export interface Tramo<M extends string> {
  desde: number; hasta: number;
  /** mm en el tramo; null si al modelo le falta alguna de sus horas */
  mm: Record<M, number | null>;
  /** null si hay menos de dos modelos para comparar */
  coinciden: boolean | null;
}
export interface Acuerdo<M extends string> {
  desde: number; hasta: number; horas: number;
  temp: { grado: Grado; mayor: Par<M>; promedio: number; modelos: M[] } | null;
  lluvia: { grado: Grado; iguales: number; de: number; tramos: Tramo<M>[]; mayor: Par<M> | null; total: Record<M, number | null>; modelos: M[]; todosSecos: boolean } | null;
  /** `picos` es el máximo de todo el período, solo de los modelos que lo traen completo */
  rafaga: { grado: Grado; mayor: Par<M>; picos: Partial<Record<M, { v: number; t: number }>>; modelos: M[] } | null;
  /** Modelos sin ningún dato de una variable, o con horas faltantes */
  faltan: Record<keyof SeriesModelo, { modelo: M; todo: boolean }[]>;
  /** El peor de los tres; null si no hay nada para comparar */
  grado: Grado | null;
  /** La discrepancia más grande en proporción al límite de cada variable. En lluvia y ráfagas, `cuando` es el comienzo del tramo de 6 horas. */
  peor: ({ que: 'temp' | 'lluvia' | 'rafaga' } & Par<M>) | null;
}

const esNum = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v);
const menorMejor = (v: number, [a, b]: readonly [number, number]): Grado => (v <= a ? 2 : v <= b ? 1 : 0);
const mayorMejor = (v: number, [a, b]: readonly [number, number]): Grado => (v >= a ? 2 : v >= b ? 1 : 0);

/** Índices desde la hora en curso hasta `n` horas después (n + 1 puntos), sin saltos. */
export function ventana(horas: readonly number[], ahora: number, n = HORAS_ACUERDO): number[] {
  const h0 = Math.floor(ahora / HORA) * HORA;
  const i0 = horas.indexOf(h0);
  if (i0 < 0) return [];
  const r = [i0];
  while (r.length <= n && horas[i0 + r.length] === h0 + r.length * HORA) r.push(i0 + r.length);
  return r;
}

/** El mayor y el menor entre los modelos que traen el dato. null si no hay al menos dos. */
function par<M extends string>(ids: readonly M[], v: (m: M) => number | null | undefined, cuando: number): Par<M> | null {
  const c = ids.flatMap((m) => { const x = v(m); return esNum(x) ? [{ m, x }] : []; });
  if (c.length < 2) return null;
  const alto = c.reduce((a, b) => (b.x > a.x ? b : a)), bajo = c.reduce((a, b) => (b.x < a.x ? b : a));
  return { cuando, dif: alto.x - bajo.x, alto: alto.m, bajo: bajo.m, vAlto: alto.x, vBajo: bajo.x };
}
const elMayor = <M extends string>(p: (Par<M> | null)[]) => p.reduce<Par<M> | null>((a, b) => (b && (!a || b.dif > a.dif + 1e-9) ? b : a), null);

/**
 * Lluvia acumulada desde el comienzo de la ventana. Cada valor horario es lo caído en la hora anterior,
 * así que el primer punto vale 0 y no suma. Se corta en el primer hueco: después de eso no se sabe.
 */
export function acumulada(lluvia: SerieN, ix: readonly number[]): (number | null)[] {
  // Si no hay ni un valor para sumar, tampoco se puede decir "0 mm"
  let s: number | null = ix.length > 1 && esNum(lluvia[ix[1]!]) ? 0 : null;
  return ix.map((i, k) => {
    if (k) { const v = lluvia[i]; s = s !== null && esNum(v) ? s + v : null; }
    return s;
  });
}

export function acuerdo<M extends string>(horas: readonly number[], series: Record<M, SeriesModelo>, ahora: number, n = HORAS_ACUERDO): Acuerdo<M> | null {
  const ix = ventana(horas, ahora, n);
  if (ix.length < TRAMO_H + 1) return null;
  const ids = Object.keys(series) as M[];
  const t = (k: number) => horas[ix[k]!]!;
  // La lluvia y la ráfaga de la hora en curso ya pasaron
  const fut = ix.slice(1);
  const faltan = (c: keyof SeriesModelo) => ids.flatMap((modelo) => {
    const x = c === 'temp' ? ix : fut, hay = x.filter((i) => esNum(series[modelo][c][i])).length;
    return hay === x.length ? [] : [{ modelo, todo: !hay }];
  });
  const r: Acuerdo<M> = {
    desde: t(0), hasta: t(ix.length - 1), horas: ix.length - 1, temp: null, lluvia: null, rafaga: null,
    faltan: { temp: faltan('temp'), lluvia: faltan('lluvia'), rafaga: faltan('rafaga') }, grado: null, peor: null,
  };
  const conAlgo = (c: keyof SeriesModelo) => ids.filter((m) => !r.faltan[c].some((f) => f.modelo === m && f.todo));

  // Temperatura: hora por hora
  const dT = ix.map((i, k) => par(ids, (m) => series[m].temp[i], t(k)));
  const mT = elMayor(dT);
  if (mT) {
    const v = dT.flatMap((d) => (d ? [d.dif] : []));
    r.temp = { grado: menorMejor(mT.dif, LIMITES.temp), mayor: mT, promedio: v.reduce((a, b) => a + b, 0) / v.length, modelos: conAlgo('temp') };
  }

  // Lluvia: tramos completos de 6 horas contados desde la hora en curso
  const ac = Object.fromEntries(ids.map((m) => [m, acumulada(series[m].lluvia, ix)])) as Record<M, (number | null)[]>;
  const suma = (m: M, k: number): number | null => {
    const v = Array.from({ length: TRAMO_H }, (_, j) => series[m].lluvia[ix[k + 1 + j]!]);
    return v.every(esNum) ? v.reduce<number>((a, b) => a + b!, 0) : null;
  };
  const tramos: Tramo<M>[] = [];
  const dL: (Par<M> | null)[] = [];
  for (let k = 0; k + TRAMO_H < ix.length; k += TRAMO_H) {
    const mm = Object.fromEntries(ids.map((m) => [m, suma(m, k)])) as Record<M, number | null>;
    const dan = ids.flatMap((m) => (mm[m] === null ? [] : [mm[m]! >= LLUVIA_TRAMO - 1e-9]));
    tramos.push({ desde: t(k), hasta: t(k + TRAMO_H), mm, coinciden: dan.length < 2 ? null : dan.every((d) => d === dan[0]) });
    dL.push(par(ids, (m) => mm[m], t(k)));
  }
  const comparables = tramos.filter((x) => x.coinciden !== null);
  if (comparables.length) {
    const iguales = comparables.filter((x) => x.coinciden).length;
    r.lluvia = {
      grado: mayorMejor(iguales / comparables.length, LIMITES.lluvia), iguales, de: comparables.length, tramos, mayor: elMayor(dL),
      total: Object.fromEntries(ids.map((m) => [m, ac[m].at(-1) ?? null])) as Record<M, number | null>, modelos: conAlgo('lluvia'),
      todosSecos: comparables.every((x) => ids.every((m) => x.mm[m] === null || x.mm[m]! < LLUVIA_TRAMO - 1e-9)),
    };
  }

  // Ráfagas: el pico de cada modelo en los mismos tramos
  const pico = (m: M, k: number): number | null => {
    const v = Array.from({ length: TRAMO_H }, (_, j) => series[m].rafaga[ix[k + 1 + j]!]);
    return v.every(esNum) ? Math.max(...(v as number[])) : null;
  };
  const mR = elMayor(tramos.map((x, q) => par(ids, (m) => pico(m, q * TRAMO_H), x.desde)));
  if (mR) {
    const picos: Partial<Record<M, { v: number; t: number }>> = {};
    for (const m of ids) {
      if (r.faltan.rafaga.some((f) => f.modelo === m)) continue;
      const i = fut.reduce((a, b) => (series[m].rafaga[b]! > series[m].rafaga[a]! ? b : a));
      picos[m] = { v: series[m].rafaga[i]!, t: horas[i]! };
    }
    r.rafaga = { grado: menorMejor(mR.dif, LIMITES.rafaga), mayor: mR, picos, modelos: conAlgo('rafaga') };
  }

  const grados = [r.temp, r.lluvia, r.rafaga].flatMap((x) => (x ? [x.grado] : []));
  if (grados.length) r.grado = Math.min(...grados) as Grado;
  const c = [
    r.temp && { que: 'temp' as const, ...r.temp.mayor, peso: r.temp.mayor.dif / LIMITES.temp[1] },
    r.lluvia?.mayor && { que: 'lluvia' as const, ...r.lluvia.mayor, peso: r.lluvia.mayor.dif / LLUVIA_GRANDE },
    r.rafaga && { que: 'rafaga' as const, ...r.rafaga.mayor, peso: r.rafaga.mayor.dif / LIMITES.rafaga[1] },
  ].filter((x) => !!x).sort((a, b) => b.peso - a.peso)[0];
  if (c && c.dif > 0) { const { peso: _, ...resto } = c; r.peor = resto; }
  return r;
}
