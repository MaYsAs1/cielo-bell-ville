/**
 * Lo normal para cada día del año: distribución de máximas, mínimas y lluvia de 1996 a 2025,
 * juntando para cada fecha los 7 días anteriores y los 7 posteriores de todos los años.
 */
import { percentilOrdenado } from './percentiles';

export const DESDE = 1996, HASTA = 2025, VENTANA = 7;
/** Un día cuenta como lluvioso desde este valor, mm (criterio de la OMM) */
export const DIA_LLUVIOSO = 1;
/** Percentiles que se guardan de máxima y mínima. Los extremos sirven para decir "1 de cada N". */
export const P_TEMP = [2, 5, 10, 25, 50, 75, 90, 95, 98] as const;
export const P_LLUVIA = [10, 25, 50, 75, 90] as const;

export interface DiaHistorico { fecha: string; max: number | null; min: number | null; lluvia: number | null }

export interface NormalTemp {
  /** En el orden de P_TEMP */
  p: number[];
  media: number;
  bajo: number; bajoAnio: number;
  alto: number; altoAnio: number;
}
export interface NormalLluvia {
  /** Proporción de días con 1 mm o más, 0 a 1 */
  prob: number;
  /** Percentiles de los días lluviosos, en el orden de P_LLUVIA */
  p: number[];
  record: number; recordAnio: number;
}
export interface NormalDia { max: NormalTemp; min: NormalTemp; lluvia: NormalLluvia }

const DIAS_MES = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const ANTES = DIAS_MES.map((_, i) => DIAS_MES.slice(0, i).reduce((a, b) => a + b, 0));
/** Casillero 0 a 365 de una fecha. El 29 de febrero tiene el suyo (59) aunque el año no sea bisiesto. */
export const casillero = (mes: number, dia: number) => ANTES[mes - 1]! + dia - 1;
const FEB29 = casillero(2, 29);

const bisiesto = (a: number) => new Date(Date.UTC(a, 1, 29)).getUTCMonth() === 1;

/**
 * Casilleros a los que aporta un día. La distancia se cuenta en días de calendario reales y pasa de un año al otro:
 * el 2 de enero aporta al 28 de diciembre. El 29 de febrero junta, en los años que no lo tienen,
 * del 22 de febrero al 7 de marzo: siete días de cada lado.
 */
export function casillerosDe(fecha: string): number[] {
  const t = Date.parse(`${fecha}T00:00:00Z`);
  const r: number[] = [];
  for (let k = -VENTANA; k <= VENTANA; k++) {
    const d = new Date(t + k * 86_400_000);
    r.push(casillero(d.getUTCMonth() + 1, d.getUTCDate()));
  }
  if (!bisiesto(+fecha.slice(0, 4))) {
    const c = casillero(+fecha.slice(5, 7), +fecha.slice(8, 10));
    if (c >= FEB29 - VENTANA && c <= FEB29 + VENTANA) r.push(FEB29);
  }
  return r;
}

export function climatologia(dias: readonly DiaHistorico[]): NormalDia[] {
  type Muestra = { v: number; anio: number };
  const cubos = Array.from({ length: 366 }, () => ({ max: [] as Muestra[], min: [] as Muestra[], lluvia: [] as Muestra[] }));
  for (const d of dias) {
    const anio = +d.fecha.slice(0, 4);
    if (anio < DESDE || anio > HASTA) continue;
    for (const c of casillerosDe(d.fecha)) for (const k of ['max', 'min', 'lluvia'] as const) {
      const v = d[k];
      if (v !== null) cubos[c]![k].push({ v, anio });
    }
  }
  const temp = (m: Muestra[]): NormalTemp => {
    const o = [...m].sort((a, b) => a.v - b.v);
    const v = o.map((x) => x.v);
    return {
      p: P_TEMP.map((p) => percentilOrdenado(v, p)), media: v.reduce((a, b) => a + b, 0) / v.length,
      bajo: v[0]!, bajoAnio: o[0]!.anio, alto: v.at(-1)!, altoAnio: o.at(-1)!.anio,
    };
  };
  return cubos.map((c) => {
    const mojados = c.lluvia.filter((x) => x.v >= DIA_LLUVIOSO).sort((a, b) => a.v - b.v);
    const v = mojados.map((x) => x.v);
    return {
      max: temp(c.max), min: temp(c.min),
      lluvia: { prob: mojados.length / c.lluvia.length, p: P_LLUVIA.map((p) => percentilOrdenado(v, p)), record: v.at(-1)!, recordAnio: mojados.at(-1)!.anio },
    };
  });
}

/* El archivo: una columna por estadística, en décimas, y de cada día solo el cambio respecto del anterior.
   Así pesa la quinta parte y se arma con una suma. */

export interface ArchivoClima {
  version: 1;
  desde: number; hasta: number; ventana: number;
  /** Centro de la celda de ERA5 */
  celda: [number, number];
  max: number[][]; min: number[][]; lluvia: number[][];
}

const deltas = (v: number[]) => v.map((x, i) => (i ? x - v[i - 1]! : x));
const sumas = (v: number[]) => { let s = 0; return v.map((x) => (s += x)); };
const dec = (x: number) => Math.round(x * 10);

const COLS_TEMP: ((n: NormalTemp) => number)[] = [
  ...P_TEMP.map((_, i) => (n: NormalTemp) => dec(n.p[i]!)),
  (n) => dec(n.media), (n) => dec(n.bajo), (n) => n.bajoAnio - DESDE, (n) => dec(n.alto), (n) => n.altoAnio - DESDE,
];
const COLS_LLUVIA: ((n: NormalLluvia) => number)[] = [
  (n) => Math.round(n.prob * 1000), ...P_LLUVIA.map((_, i) => (n: NormalLluvia) => dec(n.p[i]!)),
  (n) => dec(n.record), (n) => n.recordAnio - DESDE,
];

export function codificar(n: readonly NormalDia[], celda: [number, number]): ArchivoClima {
  return {
    version: 1, desde: DESDE, hasta: HASTA, ventana: VENTANA, celda,
    max: COLS_TEMP.map((f) => deltas(n.map((d) => f(d.max)))),
    min: COLS_TEMP.map((f) => deltas(n.map((d) => f(d.min)))),
    lluvia: COLS_LLUVIA.map((f) => deltas(n.map((d) => f(d.lluvia)))),
  };
}

export function decodificar(a: ArchivoClima): NormalDia[] {
  if (a.version !== 1 || a.max?.length !== COLS_TEMP.length || a.min?.length !== COLS_TEMP.length || a.lluvia?.length !== COLS_LLUVIA.length
    || ![...a.max, ...a.min, ...a.lluvia].every((c) => c.length === 366)) throw new Error('El archivo de lo normal no tiene el formato esperado.');
  const [M, m, L] = [a.max, a.min, a.lluvia].map((c) => c.map(sumas)) as [number[][], number[][], number[][]];
  const nt = P_TEMP.length, nl = P_LLUVIA.length;
  const temp = (c: number[][], i: number): NormalTemp => ({
    p: P_TEMP.map((_, k) => c[k]![i]! / 10), media: c[nt]![i]! / 10,
    bajo: c[nt + 1]![i]! / 10, bajoAnio: c[nt + 2]![i]! + a.desde, alto: c[nt + 3]![i]! / 10, altoAnio: c[nt + 4]![i]! + a.desde,
  });
  return Array.from({ length: 366 }, (_, i) => ({
    max: temp(M, i), min: temp(m, i),
    lluvia: { prob: L[0]![i]! / 1000, p: P_LLUVIA.map((_, k) => L[k + 1]![i]! / 10), record: L[nl + 1]![i]! / 10, recordAnio: L[nl + 2]![i]! + a.desde },
  }));
}

export const p50 = (n: NormalTemp) => n.p[P_TEMP.indexOf(50)]!;
export const pTemp = (n: NormalTemp, p: (typeof P_TEMP)[number]) => n.p[P_TEMP.indexOf(p)]!;

/**
 * Proporción de los días de estas fechas con un valor menor, 0 a 1, interpolando entre los percentiles guardados y los récords.
 * Fuera de los récords da 0 o 1.
 */
export function posicion(n: NormalTemp, v: number): number {
  const xs = [n.bajo, ...n.p, n.alto], ps = [0, ...P_TEMP, 100];
  if (v <= xs[0]!) return 0;
  for (let i = 1; i < xs.length; i++) {
    if (v > xs[i]!) continue;
    const a = xs[i - 1]!, b = xs[i]!;
    return (ps[i - 1]! + (b > a ? (v - a) / (b - a) : 0.5) * (ps[i]! - ps[i - 1]!)) / 100;
  }
  return 1;
}

export type Lado = 'bajo' | 'alto';
export interface Rareza {
  /** habitual: dentro de la mitad central. raro: 1 de cada `cada`. extremo: menos de 1 de cada 50. record: fuera de lo registrado. */
  clase: 'habitual' | 'raro' | 'extremo' | 'record';
  lado: Lado;
  cada: number;
}

/** Cada cuántos días de estas fechas pasa algo así o más. Con 450 días muy parecidos entre sí no tiene sentido afinar más allá de 1 en 50. */
export function rareza(n: NormalTemp, v: number): Rareza {
  const f = posicion(n, v);
  const lado: Lado = f < 0.5 ? 'bajo' : 'alto';
  const cola = Math.min(f, 1 - f);
  if (v < n.bajo || v > n.alto) return { clase: 'record', lado, cada: Infinity };
  if (cola >= 0.25) return { clase: 'habitual', lado, cada: Math.round(1 / cola) };
  if (cola < 0.02) return { clase: 'extremo', lado, cada: 50 };
  const c = 1 / cola;
  return { clase: 'raro', lado, cada: c < 20 ? Math.round(c) : Math.round(c / 5) * 5 };
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
/** "fines de diciembre" */
export const epoca = (mes: number, dia: number) => `${dia <= 10 ? 'principios' : dia <= 20 ? 'mediados' : 'fines'} de ${MESES[mes - 1]!}`;
