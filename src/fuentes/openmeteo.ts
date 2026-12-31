import { BELL_VILLE } from '../nucleo/geo';
import type { Nivel } from '../nucleo/perfil';
import { pedirJSON } from './red';
import { horaPedido } from './hora';

export const LUGAR = `latitude=${BELL_VILLE.lat}&longitude=${BELL_VILLE.lon}&timezone=America%2FArgentina%2FCordoba&timeformat=unixtime`;
const API = 'https://api.open-meteo.com/v1/forecast';

export type Serie = (number | null)[];

const HORARIAS = [
  'temperature_2m', 'dew_point_2m', 'precipitation', 'precipitation_probability', 'wind_gusts_10m', 'wind_speed_10m', 'wind_direction_10m', 'weather_code', 'pressure_msl',
  'cape', 'lifted_index', 'convective_inhibition', 'freezing_level_height', 'cloud_cover', 'cloud_cover_low', 'cloud_cover_mid', 'cloud_cover_high',
] as const;
const DIARIAS = [
  'temperature_2m_max', 'temperature_2m_min', 'precipitation_sum', 'precipitation_probability_max', 'wind_gusts_10m_max', 'weather_code', 'sunrise', 'sunset',
] as const;
const ACTUALES = [
  'temperature_2m', 'relative_humidity_2m', 'dew_point_2m', 'apparent_temperature', 'precipitation', 'weather_code', 'cloud_cover', 'pressure_msl',
  'wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m', 'is_day',
] as const;

export interface Pronostico {
  /** Cuándo se pidió, ms UTC */
  pedido: number;
  elevacion: number;
  actual: Record<(typeof ACTUALES)[number], number | null> & { t: number };
  /** Tiempos en ms UTC */
  horas: number[];
  h: Record<(typeof HORARIAS)[number], Serie>;
  dias: number[];
  d: Record<(typeof DIARIAS)[number], Serie>;
}

interface Bruto {
  elevation: number;
  current: Record<string, number | null>;
  hourly: Record<string, Serie>;
  daily: Record<string, Serie>;
}

const serie = (o: Record<string, Serie>, k: string, n: number): Serie => {
  const v = o[k];
  return Array.isArray(v) && v.length === n ? v : new Array<null>(n).fill(null);
};

export async function pedirPronostico(): Promise<Pronostico> {
  const r = await pedirJSON<Bruto>(`${API}?${LUGAR}&current=${ACTUALES.join()}&hourly=${HORARIAS.join()}&daily=${DIARIAS.join()}&forecast_days=7&past_hours=4&forecast_hours=50`);
  const horas = (r.hourly.time as number[]).map((t) => t * 1000);
  const dias = (r.daily.time as number[]).map((t) => t * 1000);
  return {
    pedido: await horaPedido(),
    elevacion: r.elevation,
    actual: { ...(Object.fromEntries(ACTUALES.map((k) => [k, r.current[k] ?? null])) as Pronostico['actual']), t: r.current.time! * 1000 },
    horas,
    h: Object.fromEntries(HORARIAS.map((k) => [k, serie(r.hourly, k, horas.length)])) as Pronostico['h'],
    dias,
    d: Object.fromEntries(DIARIAS.map((k) => [k, serie(r.daily, k, dias.length)])) as Pronostico['d'],
  };
}

/** 70 hPa sirve solo para reconocer una tropopausa cerca de los 16 km */
export const NIVELES_HPA = [1000, 975, 950, 925, 900, 850, 800, 700, 600, 500, 400, 300, 250, 200, 150, 100, 70];

export interface PerfilGFS {
  pedido: number;
  elevacion: number;
  horas: number[];
  /** Un perfil por hora */
  niveles: (Nivel & { hr: number | null })[][];
  ceroGrados: Serie;
}

export async function pedirPerfil(): Promise<PerfilGFS> {
  const v = NIVELES_HPA.flatMap((p) => [`temperature_${p}hPa`, `geopotential_height_${p}hPa`, `relative_humidity_${p}hPa`]);
  const r = await pedirJSON<Bruto>(`${API}?${LUGAR}&models=gfs_seamless&hourly=${v.join()},freezing_level_height&past_hours=2&forecast_hours=5`);
  const n = (r.hourly.time as number[]).length;
  return {
    pedido: await horaPedido(),
    elevacion: r.elevation,
    horas: (r.hourly.time as number[]).map((t) => t * 1000),
    niveles: Array.from({ length: n }, (_, i) =>
      NIVELES_HPA.flatMap((p) => {
        const t = r.hourly[`temperature_${p}hPa`]?.[i];
        const z = r.hourly[`geopotential_height_${p}hPa`]?.[i];
        return typeof t === 'number' && typeof z === 'number' ? [{ p, t, z, hr: r.hourly[`relative_humidity_${p}hPa`]?.[i] ?? null }] : [];
      })),
    ceroGrados: serie(r.hourly, 'freezing_level_height', n),
  };
}

/** Índice de la hora más cercana a `t`, o -1 si la serie no la cubre (más de 45 min de diferencia). */
export function indiceHora(horas: readonly number[], t: number): number {
  let k = -1, d = 45 * 60_000;
  horas.forEach((h, i) => {
    const x = Math.abs(h - t);
    if (x <= d) { d = x; k = i; }
  });
  return k;
}

const WMO: Record<number, string> = {
  0: 'Despejado', 1: 'Casi despejado', 2: 'Parcialmente nublado', 3: 'Nublado', 45: 'Niebla', 48: 'Niebla con escarcha',
  51: 'Llovizna débil', 53: 'Llovizna', 55: 'Llovizna fuerte', 56: 'Llovizna helada', 57: 'Llovizna helada fuerte',
  61: 'Lluvia débil', 63: 'Lluvia', 65: 'Lluvia fuerte', 66: 'Lluvia helada', 67: 'Lluvia helada fuerte',
  71: 'Nieve débil', 73: 'Nieve', 75: 'Nieve fuerte', 77: 'Nieve granulada', 80: 'Chaparrones débiles', 81: 'Chaparrones', 82: 'Chaparrones fuertes',
  85: 'Chaparrones de nieve', 86: 'Chaparrones de nieve fuertes', 95: 'Tormenta', 96: 'Tormenta con granizo', 99: 'Tormenta con granizo fuerte',
};
export const nombreTiempo = (c: number | null | undefined) => (c === null || c === undefined ? 'Sin dato' : (WMO[c] ?? 'Sin dato'));
