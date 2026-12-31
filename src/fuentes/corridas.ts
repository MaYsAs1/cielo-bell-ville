/** De qué hora es cada modelo. Open-Meteo contesta siempre "ahora", pero detrás hay una corrida que empezó horas antes. */
import { HORA } from '../nucleo/tiempo';
import { horaPedido } from './hora';
import { ErrorFuente, pedirJSON } from './red';

const MODELOS = [['ECMWF', 'ecmwf_ifs'], ['GFS', 'ncep_gfs013']] as const;
export interface Corrida {
  nombre: string;
  /** Hora de los datos con los que arrancó el modelo, ms UTC */
  inicio: number;
  /** Desde cuándo está publicada */
  publicada: number;
}
export interface Corridas { pedido: number; lista: Corrida[] }

interface Meta { last_run_initialisation_time?: unknown; last_run_availability_time?: unknown }

export function leerCorrida(nombre: string, m: Meta): Corrida | null {
  const a = m.last_run_initialisation_time, b = m.last_run_availability_time;
  if (typeof a !== 'number' || typeof b !== 'number' || b < a) return null;
  return { nombre, inicio: a * 1000, publicada: b * 1000 };
}
/** Salen cada 6 horas y tardan hasta 8 en publicarse: más viejo que esto, algo anda mal en la fuente. */
export const CORRIDA_VIEJA = 18 * HORA;

export async function pedirCorridas(): Promise<Corridas> {
  const r = await Promise.allSettled(MODELOS.map(async ([n, id]) => leerCorrida(n, await pedirJSON<Meta>(`https://api.open-meteo.com/data/${id}/static/meta.json`, { cache: 'no-store' }))));
  const lista = r.flatMap((q) => (q.status === 'fulfilled' && q.value ? [q.value] : []));
  if (!lista.length) throw r.find((q) => q.status === 'rejected')?.reason ?? new ErrorFuente('La fuente no dice de qué hora son los modelos.');
  return { pedido: await horaPedido(), lista };
}
