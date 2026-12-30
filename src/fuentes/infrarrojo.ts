/** Infrarrojo GOES-19 desde NASA GIBS: el color de cada píxel se vuelve a pasar a temperatura con la paleta oficial. */
import { BELL_VILLE, aAngulos, aLatLon, destino, type Punto } from '../nucleo/geo';
import { PALETA_IR } from '../nucleo/paletaIR';
import { ErrorFuente, pedir } from './red';

const Z = 6;
const LADO = 256;
const MUNDO = 2 ** Z * LADO;
const CAPA = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/GOES-East_ABI_Band13_Clean_Infrared/default';

const TABLA = new Map(PALETA_IR.map(([r, g, b, t]) => [(r << 16) | (g << 8) | b, t]));

export const mercX = (lon: number) => ((lon + 180) / 360) * MUNDO;
export const mercY = (lat: number) => {
  const f = (lat * Math.PI) / 180;
  return ((1 - Math.asinh(Math.tan(f)) / Math.PI) / 2) * MUNDO;
};

export interface CampoIR {
  /** Hora real de la imagen, ms UTC */
  t: number;
  x0: number;
  y0: number;
  w: number;
  h: number;
  /** °C por píxel; NaN = sin dato */
  temp: Float32Array;
}

function mosaicos(radioKm: number) {
  const n = destino(BELL_VILLE, 0, radioKm), s = destino(BELL_VILLE, 180, radioKm), e = destino(BELL_VILLE, 90, radioKm), o = destino(BELL_VILLE, 270, radioKm);
  const f = (v: number) => Math.floor(v / LADO);
  const out: { x: number; y: number }[] = [];
  for (let y = f(mercY(n.lat)); y <= f(mercY(s.lat)); y++) for (let x = f(mercX(o.lon)); x <= f(mercX(e.lon)); x++) out.push({ x, y });
  return out;
}

async function leerMosaico(x: number, y: number, tiempo: string): Promise<{ t: number; px: Uint8ClampedArray }> {
  const r = await pedir(`${CAPA}/${tiempo}/GoogleMapsCompatible_Level${Z}/${Z}/${y}/${x}.png`, { cache: 'no-store' });
  const real = r.headers.get('layer-time-actual');
  const t = real ? Date.parse(real) : NaN;
  if (!Number.isFinite(t)) throw new ErrorFuente('La imagen infrarroja vino sin su hora real.');
  const bmp = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = new OffscreenCanvas(LADO, LADO).getContext('2d', { willReadFrequently: true })!;
  c.drawImage(bmp, 0, 0);
  bmp.close();
  return { t, px: c.getImageData(0, 0, LADO, LADO).data };
}

/** `tiempo` en ms UTC (múltiplo de 10 min) o null para la última. */
export async function pedirIR(tiempo: number | null, radioKm: number): Promise<CampoIR> {
  const m = mosaicos(radioKm);
  const iso = (t: number) => new Date(t).toISOString().slice(0, 19) + 'Z';
  const primero = await leerMosaico(m[0]!.x, m[0]!.y, tiempo === null ? 'default' : iso(tiempo));
  if (tiempo !== null && Math.abs(primero.t - tiempo) > 60_000) throw new ErrorFuente('No hay imagen infrarroja para esa hora.');
  // Los demás se piden con la hora exacta del primero, para no mezclar dos imágenes
  const resto = await Promise.all(m.slice(1).map((q) => leerMosaico(q.x, q.y, iso(primero.t))));
  const todos = [primero, ...resto];
  if (todos.some((q) => q.t !== primero.t)) throw new ErrorFuente('Los pedazos de la imagen infrarroja son de horas distintas.');
  const x0 = Math.min(...m.map((q) => q.x)), y0 = Math.min(...m.map((q) => q.y));
  const w = (Math.max(...m.map((q) => q.x)) - x0 + 1) * LADO, h = (Math.max(...m.map((q) => q.y)) - y0 + 1) * LADO;
  const temp = new Float32Array(w * h).fill(NaN);
  let validos = 0;
  todos.forEach(({ px }, k) => {
    const dx = (m[k]!.x - x0) * LADO, dy = (m[k]!.y - y0) * LADO;
    for (let i = 0; i < LADO * LADO; i++) {
      if (px[i * 4 + 3]! < 250) continue;
      const t = TABLA.get((px[i * 4]! << 16) | (px[i * 4 + 1]! << 8) | px[i * 4 + 2]!);
      if (t === undefined) continue;
      temp[(dy + ((i / LADO) | 0)) * w + dx + (i % LADO)] = t;
      validos++;
    }
  });
  if (validos < 0.5 * w * h) throw new ErrorFuente('La imagen infrarroja vino vacía o con otra paleta.');
  return { t: primero.t, x0: x0 * LADO, y0: y0 * LADO, w, h, temp };
}

/** Temperatura del tope que se ve sobre `p`, suponiendo que está a `alturaM` (corrige el paralaje). */
export function temperaturaIR(c: CampoIR, p: Punto, alturaM = 0): number | null {
  let q: Punto | null = p;
  if (alturaM > 0) {
    const a = aAngulos(p.lat, p.lon, -75, alturaM);
    q = a && aLatLon(a.x, a.y, -75);
  }
  if (!q) return null;
  const x = Math.floor(mercX(q.lon)) - c.x0, y = Math.floor(mercY(q.lat)) - c.y0;
  if (x < 0 || y < 0 || x >= c.w || y >= c.h) return null;
  const t = c.temp[y * c.w + x]!;
  return Number.isNaN(t) ? null : t;
}
