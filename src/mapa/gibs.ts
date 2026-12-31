/** Imágenes de satélite de NASA GIBS: qué horas hay y de dónde sale cada mosaico. */
import { ErrorFuente, pedir } from '../fuentes/red';
import { DIA, MIN } from '../nucleo/tiempo';
import type { CapaGibs } from './catalogo';

const BASE = 'https://gibs.earthdata.nasa.gov';
const iso = (t: number) => new Date(t).toISOString().slice(0, 19) + 'Z';
const fecha = (t: number) => new Date(t).toISOString().slice(0, 10);

/** «desde/hasta/PT10M,desde/hasta/PT10M»: las horas que hay de verdad, con los huecos de las que faltan. */
export function leerHoras(xml: string): number[] {
  const d = /<Domain>([^<]*)<\/Domain>/.exec(xml)?.[1];
  if (d === undefined) throw new ErrorFuente('La fuente no dijo qué horas tiene.');
  const hs: number[] = [];
  for (const tramo of d.split(',')) {
    const [a, b, p] = tramo.trim().split('/');
    const desde = Date.parse(a ?? ''), hasta = Date.parse(b ?? a ?? '');
    const m = /^PT?(?:(\d+)D)?(?:(\d+)H)?(?:(\d+)M)?$/.exec(p ?? 'PT10M');
    const paso = m ? ((+(m[1] ?? 0) * 24 + +(m[2] ?? 0)) * 60 + +(m[3] ?? 0)) * MIN : 0;
    if (!Number.isFinite(desde) || !Number.isFinite(hasta)) continue;
    for (let t = desde, n = 0; t <= hasta && n < 2000; t += paso || DIA, n++) hs.push(t);
  }
  return [...new Set(hs)].sort((x, y) => x - y);
}

/** Las horas publicadas de una capa, de la más vieja a la más nueva. */
export async function pedirHoras(c: CapaGibs, ahora: number): Promise<number[]> {
  const dia = c.cada === 'dia';
  const desde = dia ? ahora - 6 * DIA : ahora - c.atras - 2 * 60 * MIN, hasta = dia ? ahora + DIA : ahora + 10 * MIN;
  const f = dia ? fecha : iso;
  // El límite de arriba cambia en cada pedido: la respuesta queda guardada media hora en el camino
  const xml = await (await pedir(`${BASE}/wmts/epsg3857/best/1.0.0/${c.capa}/default/GoogleMapsCompatible_Level${c.nivel}/all/${f(desde)}--${f(hasta)}.xml`)).text();
  const hs = leerHoras(xml).filter((t) => t <= hasta);
  const u = hs.at(-1);
  if (u === undefined) throw new ErrorFuente('La fuente no publicó imágenes en las últimas horas.');
  return dia ? [u] : hs.filter((t) => t >= u - c.atras);
}

export const urlGibs = (c: CapaGibs, t: number) => `${BASE}/wmts/epsg3857/best/${c.capa}/default/${c.cada === 'dia' ? fecha(t) : iso(t)}/GoogleMapsCompatible_Level${c.nivel}/{z}/{y}/{x}.png`;

/** Los focos no andan como mosaicos en esta proyección, pero sí como imagen a pedido. */
export const FOCOS = ['VIIRS_NOAA20_Thermal_Anomalies_375m_All', 'VIIRS_NOAA21_Thermal_Anomalies_375m_All'] as const;
export const urlFocos = (t: number) => `${BASE}/wms/epsg3857/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=${FOCOS.join()}&CRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=512&HEIGHT=512&FORMAT=image/png&TRANSPARENT=true&TIME=${fecha(t)}`;
/** El último día que tienen los dos satélites */
export async function pedirDiaFocos(ahora: number): Promise<number> {
  const xs = await Promise.all(FOCOS.map(async (capa) => leerHoras(await (await pedir(`${BASE}/wmts/epsg3857/best/1.0.0/${capa}/default/GoogleMapsCompatible_Level8/all/${fecha(ahora - 4 * DIA)}--${fecha(ahora + DIA)}.xml`)).text()).at(-1)));
  const buenos = xs.filter((t) => t !== undefined);
  if (buenos.length < FOCOS.length) throw new ErrorFuente('La fuente no publicó focos en los últimos días.');
  return Math.min(...buenos);
}
