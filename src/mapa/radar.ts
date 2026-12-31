/** Radar regional de RainViewer: qué horas hay, y dónde no hay ningún radar. */
import type { AddProtocolAction } from 'maplibre-gl';
import { ErrorFuente, pedirJSON } from '../fuentes/red';
import { manchasDe, olvidar, protocolo, registro } from './mosaicos';

export interface Radar { base: string; horas: { t: number; camino: string }[] }

export function leerRadar(j: unknown): Radar {
  const o = j as { host?: unknown; radar?: { past?: unknown } } | null, xs = Array.isArray(o?.radar?.past) ? (o.radar.past as { time?: unknown; path?: unknown }[]) : [];
  if (typeof o?.host !== 'string' || !/^https:\/\/[a-z0-9.-]+\.rainviewer\.com$/.test(o.host)) throw new ErrorFuente('El radar contestó algo que no se pudo leer.');
  const horas = xs.flatMap((x) => (typeof x.time === 'number' && typeof x.path === 'string' && /^\/v2\/radar\/[\w-]+$/.test(x.path) ? [{ t: x.time * 1000, camino: x.path }] : [])).sort((a, b) => a.t - b.t);
  if (!horas.length) throw new ErrorFuente('La fuente no publicó imágenes de radar en las últimas horas.');
  return { base: o.host, horas };
}
export const pedirRadar = async (): Promise<Radar> => leerRadar(await pedirJSON('https://api.rainviewer.com/public/weather-maps.json', { cache: 'no-store' }));

/** Colores número 2, los únicos que quedan; suavizado, y con la nieve en su propio color */
export const urlRadar = (r: Radar, t: number): string | null => { const h = r.horas.find((x) => x.t === t); return h ? `${r.base}${h.camino}/256/{z}/{x}/{y}/2/1_1.png` : null; };

/** Donde no hay radar, la fuente no pinta nada, igual que donde no llueve. Su mapa de cobertura dice cuál es cuál. */
export const COBERTURA = 'cobertura', SIN_RADAR = '#8d979f';
export const urlCobertura = `cobertura://${COBERTURA}/https://tilecache.rainviewer.com/v2/coverage/0/256/{z}/{x}/{y}/0/0_0.png`;
export const olvidarCobertura = () => olvidar(COBERTURA);

let lienzo: OffscreenCanvasRenderingContext2D | null = null;
export const protocoloCobertura: AddProtocolAction = async (p, control) => {
  const r = await protocolo({ ...p, url: p.url.replace(/^cobertura:/, 'pieza:') }, control);
  if (!(r.data instanceof ArrayBuffer)) return r;
  const g = registro(COBERTURA), m = /\/(\d+)\/(\d+)\/(\d+)\/0\/0_0\.png$/.exec(p.url)!, img = await createImageBitmap(new Blob([r.data]));
  lienzo ??= new OffscreenCanvas(256, 256).getContext('2d', { willReadFrequently: true })!;
  lienzo.clearRect(0, 0, 256, 256);
  lienzo.drawImage(img, 0, 0);
  const d = lienzo.getImageData(0, 0, 256, 256), hay = invertir(d.data);
  (g.manchas ??= []).push(...manchasDe(hay, 256, +m[1]!, +m[2]!, +m[3]!));
  return { data: await createImageBitmap(d) };
};
/** Negro donde no hay radar → gris. Devuelve lo contrario: opaco donde sí hay. */
export function invertir(d: Uint8ClampedArray): Uint8ClampedArray {
  const hay = new Uint8ClampedArray(d.length), [r, g, b] = [1, 3, 5].map((i) => parseInt(SIN_RADAR.slice(i, i + 2), 16)) as [number, number, number];
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3]!;
    hay[i + 3] = 255 - a;
    d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = a * 0.5;
  }
  return hay;
}
