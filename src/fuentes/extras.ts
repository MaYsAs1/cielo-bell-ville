/** Pedidos de las secciones complementarias: comparación de modelos, ensamble, aire y lo normal. */
import type { SeriesModelo } from '../nucleo/acuerdo';
import { decodificar, type ArchivoClima, type NormalDia } from '../nucleo/normal';
import { LUGAR, type Serie } from './openmeteo';
import { ErrorFuente, pedirJSON } from './red';
import { horaPedido } from './hora';

type Columnas = Record<string, Serie | undefined>;
const tiempos = (c: Columnas | undefined): number[] => {
  const t = c?.time;
  if (!Array.isArray(t) || !t.length || t.some((x) => typeof x !== 'number')) throw new ErrorFuente('La fuente devolvió algo que no se pudo leer.');
  return (t as number[]).map((x) => x * 1000);
};
/** La columna pedida, o toda en null si no vino: lo que falta se muestra como faltante. */
const columna = (c: Columnas, k: string, n: number): Serie => {
  const v = c[k];
  return Array.isArray(v) && v.length === n ? v.map((x) => (typeof x === 'number' ? x : null)) : new Array<null>(n).fill(null);
};

/* Comparación de modelos */
export const MODELOS = ['gfs', 'ecmwf', 'icon'] as const;
export type ModeloId = (typeof MODELOS)[number];
export const FICHA: Record<ModeloId, { clave: string; nombre: string }> = {
  gfs: { clave: 'gfs_seamless', nombre: 'GFS' },
  ecmwf: { clave: 'ecmwf_ifs025', nombre: 'ECMWF' },
  icon: { clave: 'icon_seamless', nombre: 'ICON' },
};
export interface Modelos { pedido: number; horas: number[]; m: Record<ModeloId, SeriesModelo> }

/** 52 horas: las 48 que se muestran, más margen para que la copia siga sirviendo hasta el próximo pedido. */
export const URL_MODELOS = `https://api.open-meteo.com/v1/forecast?${LUGAR}&models=${MODELOS.map((m) => FICHA[m].clave).join()}&hourly=temperature_2m,precipitation,wind_gusts_10m&forecast_hours=52`;

export function leerModelos(r: { hourly?: Columnas }, pedido: number): Modelos {
  const horas = tiempos(r.hourly), n = horas.length;
  return {
    pedido, horas,
    m: Object.fromEntries(MODELOS.map((m) => [m, {
      temp: columna(r.hourly!, `temperature_2m_${FICHA[m].clave}`, n),
      lluvia: columna(r.hourly!, `precipitation_${FICHA[m].clave}`, n),
      rafaga: columna(r.hourly!, `wind_gusts_10m_${FICHA[m].clave}`, n),
    } satisfies SeriesModelo])) as Record<string, SeriesModelo> as Modelos['m'],
  };
}
export const pedirModelos = async () => leerModelos(await pedirJSON(URL_MODELOS), await horaPedido());

/* Ensamble: se piden los valores diarios ya calculados por la fuente, 124 columnas de 7 números en vez de 93 de 168 */
export const CORRIDAS = 31;
export const DIAS_ENSAMBLE = 7;
const DIARIAS = { max: 'temperature_2m_max', min: 'temperature_2m_min', lluvia: 'precipitation_sum', rafaga: 'wind_gusts_10m_max' } as const;
export type VarEnsamble = keyof typeof DIARIAS;
export interface Ensamble {
  pedido: number;
  /** Comienzo de cada día, ms UTC */
  dias: number[];
  /** [día][corrida] */
  v: Record<VarEnsamble, (number | null)[][]>;
}
export const URL_ENSAMBLE = `https://ensemble-api.open-meteo.com/v1/ensemble?${LUGAR}&models=gfs_seamless&daily=${Object.values(DIARIAS).join()}&forecast_days=${DIAS_ENSAMBLE}`;

export function leerEnsamble(r: { daily?: Columnas }, pedido: number): Ensamble {
  const dias = tiempos(r.daily);
  const v = Object.fromEntries((Object.keys(DIARIAS) as VarEnsamble[]).map((k) => {
    const c = Array.from({ length: CORRIDAS }, (_, i) => columna(r.daily!, DIARIAS[k] + (i ? `_member${String(i).padStart(2, '0')}` : ''), dias.length));
    return [k, dias.map((_, d) => c.map((s) => s[d] ?? null))];
  })) as Ensamble['v'];
  return { pedido, dias, v };
}
export const pedirEnsamble = async () => leerEnsamble(await pedirJSON(URL_ENSAMBLE), await horaPedido());

/* Aire y radiación ultravioleta */
const CONTAMINANTES = { pm25: 'pm2_5', pm10: 'pm10', o3: 'ozone', no2: 'nitrogen_dioxide', aqi: 'us_aqi' } as const;
export interface Aire {
  pedido: number;
  /** Hora de los valores actuales */
  t: number;
  ahora: Record<keyof typeof CONTAMINANTES, number | null>;
  horas: number[];
  aqi: Serie;
  uv: Serie;
}
export const URL_AIRE = `https://air-quality-api.open-meteo.com/v1/air-quality?${LUGAR}&current=${Object.values(CONTAMINANTES).join()}&hourly=us_aqi,uv_index&forecast_days=2`;

export function leerAire(r: { current?: Record<string, number | null>; hourly?: Columnas }, pedido: number): Aire {
  const horas = tiempos(r.hourly);
  const t = r.current?.time;
  if (typeof t !== 'number') throw new ErrorFuente('La fuente devolvió algo que no se pudo leer.');
  return {
    pedido, t: t * 1000,
    ahora: Object.fromEntries(Object.entries(CONTAMINANTES).map(([k, c]) => [k, typeof r.current![c] === 'number' ? r.current![c] : null])) as Aire['ahora'],
    horas, aqi: columna(r.hourly!, 'us_aqi', horas.length), uv: columna(r.hourly!, 'uv_index', horas.length),
  };
}
export const pedirAire = async () => leerAire(await pedirJSON(URL_AIRE), await horaPedido());

/* Lo normal: archivo propio, hecho con herramientas/clima-normal.ts */
export interface Clima { desde: number; hasta: number; dias: NormalDia[] }
export async function pedirClima(): Promise<Clima> {
  const a = await pedirJSON<ArchivoClima>(`${import.meta.env.BASE_URL}clima-normal.json`);
  return { desde: a.desde, hasta: a.hasta, dias: decodificar(a) };
}
