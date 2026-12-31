/**
 * Los modelos que publica Open-Meteo: qué horas y variables hay, y cómo se convierten en dibujo.
 * Lee el archivo y pinta @openmeteo/weather-map-layer, que se baja recién al elegir una de estas capas.
 */
import { ErrorFuente, mensajeDe, pedirJSON } from '../fuentes/red';
import { HORA, MIN } from '../nucleo/tiempo';
import { CAPAS, type CapaModelo, type IdModelo } from './catalogo';
import type { Escala } from './escalas';
import { mirar, registro } from './mosaicos';

type Libreria = typeof import('@openmeteo/weather-map-layer');
type Ajustes = import('@openmeteo/weather-map-layer').OmProtocolSettings;

const BASE = 'https://openmeteo.s3.amazonaws.com/data_spatial';
/** Hasta cuándo se ofrece: después de cinco días un mapa hora por hora engaña más de lo que ayuda */
const ADELANTE = 120 * HORA;
/** Los modelos salen cada 6 horas y tardan entre 4 y 8 en publicarse */
export const CORRIDA_VIEJA = 15 * HORA;

export interface Corrida { modelo: IdModelo; salida: number; horas: readonly number[]; variables: ReadonlySet<string> }

export function leerCorrida(modelo: IdModelo, j: unknown): Corrida {
  const d = j as { reference_time?: unknown; valid_times?: unknown; variables?: unknown } | null;
  const salida = Date.parse(String(d?.reference_time)), horas = Array.isArray(d?.valid_times) ? d.valid_times.map((x) => Date.parse(String(x))).filter(Number.isFinite).sort((a, b) => a - b) : [];
  if (!Number.isFinite(salida) || !horas.length || !Array.isArray(d?.variables)) throw new ErrorFuente('Open-Meteo devolvió algo que no se pudo leer.');
  return { modelo, salida, horas, variables: new Set(d.variables.map(String)) };
}

const FRESCA = 4 * MIN;
const guardadas = new Map<IdModelo, { t: number; p: Promise<Corrida> }>();
/** La última corrida publicada. Varias capas del mismo modelo comparten el pedido. */
export function pedirCorrida(m: IdModelo, ahora: number): Promise<Corrida> {
  const g = guardadas.get(m);
  if (g && ahora - g.t < FRESCA) return g.p;
  const p = pedirJSON(`${BASE}/${m}/latest.json`).then((j) => leerCorrida(m, j));
  guardadas.set(m, { t: ahora, p });
  p.catch(() => { if (guardadas.get(m)?.p === p) guardadas.delete(m); });
  return p;
}

/** En los archivos el viento viene partido en dos: hacia el este y hacia el norte */
const partes = (v: string) => (v.startsWith('wind_speed_') ? ['u', 'v'].map((x) => v.replace('wind_speed_', `wind_${x}_component_`)) : [v]);

/** Las horas que se pueden mostrar: desde la que está corriendo, hasta cinco días */
export function horasDe(c: Corrida, variable: string, ahora: number): number[] {
  if (!partes(variable).every((v) => c.variables.has(v))) throw new ErrorFuente('El modelo no publicó este dato en su última corrida.');
  const hs = c.horas.filter((t) => t > ahora - HORA && t <= ahora + ADELANTE);
  if (!hs.length) throw new ErrorFuente('El modelo dejó de actualizarse: no tiene horas que sigan vigentes.');
  return hs;
}

/** La hora publicada más cercana, o null si no hay ninguna a menos de una hora y media */
export function masCercana(horas: readonly number[], t: number): number | null {
  const c = horas.reduce<number | null>((x, y) => (x === null || Math.abs(y - t) < Math.abs(x - t) ? y : x), null);
  return c !== null && Math.abs(c - t) <= 1.5 * HORA ? c : null;
}

const p2 = (n: number) => String(n).padStart(2, '0');
/** El archivo de una corrida para una hora. La lluvia viene sumada desde el paso anterior, y hay que decir cuánto dura ese paso. */
export function urlModelo(c: Corrida, variable: string, t: number, extra = ''): string {
  const s = new Date(c.salida), h = new Date(t), i = c.horas.indexOf(t);
  const paso = (i > 0 ? t - c.horas[i - 1]! : (c.horas[1] ?? t + HORA) - t) / HORA;
  return `${BASE}/${c.modelo}/${s.getUTCFullYear()}/${p2(s.getUTCMonth() + 1)}/${p2(s.getUTCDate())}/${p2(s.getUTCHours())}${p2(s.getUTCMinutes())}Z/`
    + `${h.toISOString().slice(0, 10)}T${p2(h.getUTCHours())}${p2(h.getUTCMinutes())}.om?variable=${variable}${variable === 'precipitation' ? `&delta_time_hours=${paso}` : ''}${extra}`;
}

export const rgba = (c: string): [number, number, number, number] => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).concat(c.length > 7 ? parseInt(c.slice(7, 9), 16) / 255 : 1) as [number, number, number, number];
/** La escala de la leyenda, en la unidad del archivo */
const paraLibreria = (e: Escala, factor: number, unit: string) => ({ type: 'breakpoint' as const, unit, breakpoints: e.map(([v]) => v / factor), colors: e.map(([, c]) => rgba(c)) });

let libreria: Promise<{ l: Libreria; ajustes: Ajustes }> | null = null;
const traer = () => (libreria ??= import('@openmeteo/weather-map-layer').then((l) => ({
  l, ajustes: {
    ...l.defaultOmProtocolSettings,
    // La capa que se ve, la que entra, viento e isobaras
    maxStatesWithData: 6,
    colorScales: { ...l.defaultOmProtocolSettings.colorScales, ...Object.fromEntries(CAPAS.flatMap((c) => (c.clase === 'modelo' ? [[c.variable, paraLibreria(c.leyenda.escala, c.factor ?? 1, c.leyenda.unidad)]] : []))) },
  } satisfies Ajustes,
})).catch((e: unknown) => { libreria = null; throw e; }));

export type Limites = [oeste: number, sur: number, este: number, norte: number];
let limites: () => Limites | null = () => null;
/** Con esto la librería baja solo la parte del planeta que está a la vista */
export function seguirVista(f: () => Limites | null): void { limites = f; }

export const piezaModelo = (clave: string, url: string) => `modelo://${clave}/${url}/{z}/{x}/{y}`;

function mensaje(e: unknown): string {
  if (e instanceof ErrorFuente) return e.message;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'No hay conexión a internet.';
  return /timeout/i.test(mensajeDe(e)) ? 'Open-Meteo tardó demasiado en responder.' : 'No se pudo bajar el dato del modelo.';
}

/** Igual que el de las imágenes: cada pedazo que llega o falla queda anotado en el registro de su capa. */
export async function protocoloModelo(p: { url: string; type?: string }, c: AbortController): Promise<{ data: ImageBitmap | ArrayBuffer }> {
  const [, clave, resto] = /^modelo:\/\/([^/]+)\/(.+)$/s.exec(p.url)!;
  const r = registro(clave!);
  try {
    const { l, ajustes } = await traer();
    c.signal.throwIfAborted();
    const v = limites();
    if (v) l.updateCurrentBounds(v);
    const x = await l.omProtocol({ ...p, url: `om://${resto}` } as Parameters<Libreria['omProtocol']>[0], c, ajustes);
    c.signal.throwIfAborted();
    r.bien++;
    const m = /\/(\d+)\/(\d+)\/(\d+)$/.exec(resto!);
    if (m && x.data instanceof ImageBitmap) mirar(r, x.data, +m[1]!, +m[2]!, +m[3]!);
    return x as { data: ImageBitmap | ArrayBuffer };
  } catch (e) {
    if (c.signal.aborted || (e as Error)?.name === 'AbortError') throw new DOMException('', 'AbortError');
    r.mal++;
    r.error = mensaje(e);
    throw e;
  }
}

/** El valor de la capa en un punto, sacado de lo que ya está bajado. null si no se puede saber. */
export async function valorEn(c: CapaModelo, corrida: Corrida, t: number, p: { lat: number; lon: number }, z: number): Promise<{ v: number; rumbo: number | null } | null> {
  try {
    const { l } = await traer();
    const x = await l.getValueFromLatLong(p.lat, p.lon, `om://${urlModelo(corrida, c.variable, t)}`, z);
    return Number.isFinite(x.value) ? { v: x.value * (c.factor ?? 1), rumbo: x.direction ?? null } : null;
  } catch { return null; }
}
