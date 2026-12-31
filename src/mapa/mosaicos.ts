/**
 * Las imágenes del mapa pasan por acá antes de llegar a MapLibre: así se sabe cuáles fallaron, qué hora real trae cada una,
 * y las que ya no hacen falta se cortan. Direcciones: pieza://clave/https://…
 */
import type { AddProtocolAction } from 'maplibre-gl';
import { ErrorFuente, mensajeDe } from '../fuentes/red';

export class Registro {
  bien = 0; vacias = 0; mal = 0;
  /** Pedazos que tendrían que estar y la fuente dice que no tiene */
  faltan = 0;
  error: string | null = null;
  /** Las partes de las imágenes que tienen algo pintado. null: no hace falta mirarlo */
  manchas: Caja[] | null = null;
  /** Hora que mandó la fuente con la imagen. Si los pedazos traen distintas, la más vieja */
  real: number | null = null;
}
const registros = new Map<string, Registro>();
export const registro = (clave: string): Registro => {
  let r = registros.get(clave);
  if (!r) registros.set(clave, (r = new Registro()));
  return r;
};
/** Un pedazo del mapa, en fracciones del planeta (Mercator): de 0 a 1 hacia el este y hacia el sur */
export type Caja = readonly [oeste: number, norte: number, este: number, sur: number];
const PARTES = 16;
let lupa: OffscreenCanvasRenderingContext2D | null = null;
/** Un mapa vacío puede ser «no llueve» o «no llegó». Para saberlo hay que mirar en qué partes de la imagen hay algo pintado. */
export function mirar(r: Registro, img: ImageBitmap, z: number, x: number, y: number): void {
  if (!r.manchas) return;
  try {
    lupa ??= new OffscreenCanvas(512, 512).getContext('2d', { willReadFrequently: true });
    lupa!.clearRect(0, 0, 512, 512);
    lupa!.drawImage(img, 0, 0);
    r.manchas.push(...manchasDe(lupa!.getImageData(0, 0, img.width, img.height).data, img.width, z, x, y));
  } catch { r.manchas = null; /* si no se puede mirar, no se dice nada */ }
}
export function manchasDe(d: Uint8ClampedArray, lado: number, z: number, x: number, y: number): Caja[] {
  const hay = new Set<number>(), n = 2 ** z * PARTES;
  for (let i = 3, k = 0; i < d.length; i += 4, k++) if (d[i]! > 12) hay.add(Math.floor((Math.floor(k / lado) * PARTES) / lado) * PARTES + Math.floor(((k % lado) * PARTES) / lado));
  return [...hay].map((c) => { const a = x * PARTES + (c % PARTES), b = y * PARTES + Math.floor(c / PARTES); return [a / n, b / n, (a + 1) / n, (b + 1) / n] as const; });
}
/** ¿Hay algo pintado en lo que se ve? */
export const hayAlgo = (r: Registro, v: Caja) => !r.manchas || r.manchas.some((m) => m[0] < v[2] && m[2] > v[0] && m[1] < v[3] && m[3] > v[1]);

export const olvidar = (clave: string) => registros.delete(clave);
export const pieza = (clave: string, url: string) => `pieza://${clave}/${url}`;

const ESPERA = 20_000;
const pausa = (ms: number, s: AbortSignal) => new Promise<void>((si, no) => {
  const t = setTimeout(si, ms);
  s.addEventListener('abort', () => { clearTimeout(t); no(new DOMException('', 'AbortError')); }, { once: true });
});

async function traer(url: string, signal: AbortSignal): Promise<{ datos: ArrayBuffer | null; real: number | null }> {
  const r = await fetch(url, { signal: AbortSignal.any ? AbortSignal.any([signal, AbortSignal.timeout(ESPERA)]) : signal });
  // Fuera de la zona o de la hora que cubre, la fuente contesta que no hay: no es una falla
  if (r.status === 404 || r.status === 204) return { datos: null, real: null };
  if (!r.ok) throw new ErrorFuente(`La fuente respondió con error ${r.status}.`);
  if (!r.headers.get('content-type')?.startsWith('image/')) throw new ErrorFuente('La fuente contestó algo que no es una imagen.');
  const t = Date.parse(r.headers.get('layer-time-actual') ?? '');
  return { datos: await r.arrayBuffer(), real: Number.isFinite(t) ? t : null };
}

/** Un punto transparente: MapLibre necesita una imagen aunque no haya nada */
const vacio = () => createImageBitmap(new ImageData(1, 1));

/**
 * El GOES-19 ve medio planeta desde los 75,2° oeste: ahí adentro siempre hay imagen. La NASA anuncia una hora antes de tenerla
 * en todos sus servidores, y según cuál conteste el mismo pedazo está o no está. Un hueco se confundiría con cielo despejado.
 */
export function tieneQueEstar(url: string): boolean {
  const m = /\/GOES-East_.*\/(\d+)\/(\d+)\/(\d+)\.png$/.exec(url);
  if (!m) return false;
  const n = 2 ** +m[1]!, lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * (+m[2]! + 0.5)) / n))), lon = ((+m[3]! + 0.5) / n) * 360 - 180;
  return Math.cos(lat) * Math.cos(((lon + 75.2) * Math.PI) / 180) > 0.45;
}
const REINTENTOS = [300, 500, 700, 1000, 1300];

export const protocolo: AddProtocolAction = async (p, control) => {
  const [, clave, url] = /^pieza:\/\/([^/]+)\/(.*)$/.exec(p.url)!;
  const g = registro(clave!);
  for (let intento = 0, huecos = 0; ; intento++) {
    try {
      const { datos, real } = await traer(url!, control.signal);
      if (!datos) {
        const falta = tieneQueEstar(url!);
        // Si ya falta uno, esa hora no va: insistir con los demás solo demora la anterior
        if (falta && !g.faltan && huecos < REINTENTOS.length) { await pausa(REINTENTOS[huecos++]!, control.signal); intento--; continue; }
        if (falta) g.faltan++; else g.vacias++;
        return { data: await vacio() };
      }
      g.bien++;
      if (real !== null) g.real = Math.min(g.real ?? real, real);
      const m = g.manchas && /\/(\d+)\/(\d+)\/(\d+)\.png$/.exec(url!); // en la NASA va la fila antes que la columna
      if (m) mirar(g, await createImageBitmap(new Blob([datos])), +m[1]!, +m[3]!, +m[2]!);
      return { data: datos };
    } catch (e) {
      if (control.signal.aborted) throw new DOMException('', 'AbortError');
      if (!intento) { await pausa(900, control.signal); continue; }
      g.mal++;
      g.error = e instanceof ErrorFuente ? mensajeDe(e)
        : e instanceof DOMException && e.name === 'TimeoutError' ? 'La fuente tardó demasiado en responder.'
        : navigator.onLine === false ? 'No hay conexión a internet.' : 'No se pudo llegar a la fuente.';
      throw new Error(g.error);
    }
  }
};
