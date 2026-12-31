/**
 * Las imágenes del mapa pasan por acá antes de llegar a MapLibre: así se sabe cuáles fallaron, qué hora real trae cada una,
 * y las que ya no hacen falta se cortan. Direcciones: pieza://clave/https://…
 */
import type { AddProtocolAction } from 'maplibre-gl';
import { ErrorFuente, mensajeDe } from '../fuentes/red';

export class Registro {
  bien = 0; vacias = 0; mal = 0;
  error: string | null = null;
  /** Hora que mandó la fuente con la imagen */
  real: number | null = null;
}
const registros = new Map<string, Registro>();
export const registro = (clave: string): Registro => {
  let r = registros.get(clave);
  if (!r) registros.set(clave, (r = new Registro()));
  return r;
};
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

export const protocolo: AddProtocolAction = async (p, control) => {
  const [, clave, url] = /^pieza:\/\/([^/]+)\/(.*)$/.exec(p.url)!;
  const g = registro(clave!);
  for (let intento = 0; ; intento++) {
    try {
      const { datos, real } = await traer(url!, control.signal);
      if (!datos) { g.vacias++; return { data: await vacio() }; }
      g.bien++;
      if (real !== null) g.real = real;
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
