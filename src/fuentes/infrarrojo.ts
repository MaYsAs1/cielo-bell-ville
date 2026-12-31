/** Infrarrojo GOES-19 desde NASA GIBS: el color de cada píxel se vuelve a pasar a temperatura con la paleta oficial. */
import { BELL_VILLE, aAngulos, aLatLon, destino, type Punto } from '../nucleo/geo';
import { invertirIR } from '../nucleo/invertirIR';
import { ErrorFuente, pedir } from './red';

const Z = 6;
const LADO = 256;
const MUNDO = 2 ** Z * LADO;
const CAPA = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/GOES-East_ABI_Band13_Clean_Infrared/default';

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

/** `tiempo` en ms UTC (múltiplo de 10 min) o null para la última. Si la última sigue siendo `previo`, no vuelve a bajar el resto. */
export async function pedirIR(tiempo: number | null, radioKm: number, previo: CampoIR | null = null): Promise<CampoIR> {
  const m = mosaicos(radioKm);
  const iso = (t: number) => new Date(t).toISOString().slice(0, 19) + 'Z';
  const primero = await leerMosaico(m[0]!.x, m[0]!.y, tiempo === null ? 'default' : iso(tiempo));
  if (tiempo !== null && Math.abs(primero.t - tiempo) > 60_000) throw new ErrorFuente('No hay imagen infrarroja para esa hora.');
  if (tiempo === null && previo?.t === primero.t) return previo;
  // Los demás se piden con la hora exacta del primero, para no mezclar dos imágenes
  const resto = await Promise.all(m.slice(1).map((q) => leerMosaico(q.x, q.y, iso(primero.t))));
  const todos = [primero, ...resto];
  if (todos.some((q) => q.t !== primero.t)) throw new ErrorFuente('Los pedazos de la imagen infrarroja son de horas distintas.');
  // Solo se interpreta el recuadro que hace falta, con margen para el corrimiento de las nubes altas
  const [n, su, e, o] = [0, 180, 90, 270].map((r) => destino(BELL_VILLE, r, radioKm + 20)) as [Punto, Punto, Punto, Punto];
  const tx0 = Math.min(...m.map((q) => q.x)) * LADO, ty0 = Math.min(...m.map((q) => q.y)) * LADO;
  const tx1 = (Math.max(...m.map((q) => q.x)) + 1) * LADO, ty1 = (Math.max(...m.map((q) => q.y)) + 1) * LADO;
  const x0 = Math.max(tx0, Math.floor(mercX(o.lon))), y0 = Math.max(ty0, Math.floor(mercY(n.lat)));
  const w = Math.min(tx1, Math.ceil(mercX(e.lon))) - x0, h = Math.min(ty1, Math.ceil(mercY(su.lat))) - y0;
  const px = new Uint8ClampedArray(w * h * 4);
  todos.forEach((q, k) => {
    const mx = m[k]!.x * LADO, my = m[k]!.y * LADO;
    const desde = Math.max(x0, mx), hasta = Math.min(x0 + w, mx + LADO);
    if (hasta <= desde) return;
    for (let y = Math.max(y0, my); y < Math.min(y0 + h, my + LADO); y++) {
      const i = ((y - my) * LADO + desde - mx) * 4;
      px.set(q.px.subarray(i, i + (hasta - desde) * 4), ((y - y0) * w + desde - x0) * 4);
    }
  });
  const temp = invertirIR(px, w, h);
  let validos = 0;
  for (const t of temp) if (!Number.isNaN(t)) validos++;
  if (validos < 0.5 * w * h) throw new ErrorFuente('La imagen infrarroja vino vacía o con otra paleta.');
  return { t: primero.t, x0, y0, w, h, temp };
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

/** Si en el cuadrado de `radioKm` alrededor de Bell Ville nada es tan frío como una nube alta. Con huecos en la imagen, no se sabe: false. */
export function sinNubesAltas(c: CampoIR, radioKm: number): boolean {
  const [n, s, e, o] = [0, 180, 90, 270].map((r) => destino(BELL_VILLE, r, radioKm)) as [Punto, Punto, Punto, Punto];
  const x0 = Math.floor(mercX(o.lon)) - c.x0, x1 = Math.floor(mercX(e.lon)) - c.x0, y0 = Math.floor(mercY(n.lat)) - c.y0, y1 = Math.floor(mercY(s.lat)) - c.y0;
  let total = 0, tibios = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    total++;
    // Los valores de afuera de la imagen y los NaN no cuentan como tibios
    if (x >= 0 && y >= 0 && x < c.w && y < c.h && c.temp[y * c.w + x]! > -10) tibios++;
  }
  return tibios >= total * 0.99;
}
