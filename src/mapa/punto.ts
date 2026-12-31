/** Los valores de Open-Meteo en el lugar que se tocó. */
import { ErrorFuente } from '../fuentes/red';
import type { Punto } from '../nucleo/geo';

const PIDE = ['temperature_2m', 'relative_humidity_2m', 'precipitation', 'weather_code', 'cloud_cover', 'pressure_msl', 'wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m'] as const;
export type ValoresPunto = Record<(typeof PIDE)[number], number | null> & { t: number };

export async function pedirPunto(p: Punto, signal: AbortSignal): Promise<ValoresPunto> {
  let r: Response;
  try {
    r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${p.lat.toFixed(4)}&longitude=${p.lon.toFixed(4)}&timeformat=unixtime&current=${PIDE.join()}`, { signal: AbortSignal.any ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : signal });
  } catch (e) {
    if (signal.aborted) throw e;
    throw new ErrorFuente(e instanceof DOMException && e.name === 'TimeoutError' ? 'Open-Meteo tardó demasiado en responder.' : navigator.onLine === false ? 'No hay conexión a internet.' : 'No se pudo llegar a Open-Meteo.');
  }
  if (!r.ok) throw new ErrorFuente(r.status === 429 ? 'Se alcanzó el límite de consultas de Open-Meteo.' : `Open-Meteo respondió con error ${r.status}.`);
  const c = ((await r.json()) as { current?: Record<string, number | null> }).current;
  if (!c || typeof c.time !== 'number') throw new ErrorFuente('Open-Meteo devolvió algo que no se pudo leer.');
  return { ...Object.fromEntries(PIDE.map((k) => [k, typeof c[k] === 'number' ? c[k] : null])), t: c.time * 1000 } as ValoresPunto;
}
