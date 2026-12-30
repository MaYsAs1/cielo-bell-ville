/**
 * Lo único que la página no puede pedir sola: los informes de los aeropuertos. aviationweather.gov no deja que otras
 * páginas los lean desde el navegador, así que hace falta un intermediario.
 *
 * No es un proxy: la dirección de la fuente está fija acá y nada de lo que manda el cliente llega a ella.
 * Este archivo no usa nada propio de Cloudflare: corre igual en el Worker y en el servidor local de Vite.
 */
const FUENTE = 'https://aviationweather.gov/api/data/metar?ids=SACO,SAOC,SAAR&format=json&hours=3';
/** Hasta esta edad se responde con la copia sin preguntarle a la fuente. */
export const FRESCA_MS = 5 * 60_000;
/** Si la fuente falla, la copia sirve hasta esta edad. */
export const RESPALDO_MS = 3 * 3_600_000;
/** La fuente a veces tarda más de 10 s. La página espera hasta 20 (src/fuentes/red.ts). */
const LIMITE_MS = 15_000;

/** Lo que se usa de la Cache API. Ojo: en los dominios workers.dev no guarda nada, por eso hay además una copia en memoria. */
export interface Copias {
  match(clave: string): Promise<Response | undefined>;
  put(clave: string, r: Response): Promise<void>;
}
interface Copia { texto: string; t: number }

class Falla extends Error {}

async function pedirFuente(): Promise<string> {
  let r: Response;
  let v: unknown;
  try {
    r = await fetch(FUENTE, { headers: { accept: 'application/json', 'user-agent': 'pagina-meteorologica/1.0' }, signal: AbortSignal.timeout(LIMITE_MS) });
    if (r.ok && r.status !== 204) v = JSON.parse(await r.text());
  } catch (e) {
    if ((e as Error).name === 'TimeoutError') throw new Falla('El servicio de aeropuertos tardó demasiado en responder.');
    if (e instanceof SyntaxError) throw new Falla('El servicio de aeropuertos devolvió algo que no se pudo leer.');
    throw new Falla('No se pudo llegar al servicio de aeropuertos.');
  }
  if (!r.ok) throw new Falla(`El servicio de aeropuertos respondió con error ${r.status}.`);
  // Solo pasan los tres campos que usa la página
  const informes = (Array.isArray(v) ? v : []).flatMap((m: { icaoId?: unknown; rawOb?: unknown; obsTime?: unknown } | null) =>
    m && typeof m.icaoId === 'string' && typeof m.rawOb === 'string' && typeof m.obsTime === 'number' ? [{ icaoId: m.icaoId, rawOb: m.rawOb, obsTime: m.obsTime }] : []);
  // Córdoba y Rosario informan las 24 horas: si no hay ninguno, la que falla es la fuente
  if (!informes.length) throw new Falla('El servicio de aeropuertos no devolvió ningún informe.');
  return JSON.stringify(informes);
}

export type Api = (req: Request, copias?: Copias, despues?: (p: Promise<unknown>) => void) => Promise<Response>;

/** @returns el que atiende todo lo que empieza con /api/ */
export function crearApi(): Api {
  let memoria: Copia | null = null;

  async function leerCopia(clave: string, copias?: Copias): Promise<Copia | null> {
    if (memoria && Date.now() - memoria.t < FRESCA_MS) return memoria;
    const r = await copias?.match(clave).catch(() => undefined);
    const t = Number(r?.headers.get('x-pedido'));
    if (r && t && (!memoria || t > memoria.t)) memoria = { texto: await r.text(), t };
    return memoria;
  }

  return async (req, copias, despues) => {
    const responder = (texto: string, status = 200, extra: Record<string, string> = {}) =>
      new Response(req.method === 'HEAD' ? null : texto, {
        status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extra },
      });
    const error = (status: number, mensaje: string, extra?: Record<string, string>) => responder(JSON.stringify({ error: mensaje }), status, extra);

    const url = new URL(req.url);
    if (url.pathname !== '/api/metar') return error(404, 'Esa dirección no existe.');
    if (req.method !== 'GET' && req.method !== 'HEAD') return error(405, 'Esta dirección solo se puede leer.', { allow: 'GET, HEAD' });

    // Sin los parámetros: que nadie pueda llenar la caché con variantes
    const clave = `${url.origin}/api/metar`;
    const copia = await leerCopia(clave, copias);
    const edad = copia ? Date.now() - copia.t : Infinity;
    const conEdad = (extra = {}) => responder(copia!.texto, 200, { age: String(Math.max(0, Math.round(edad / 1000))), ...extra });
    if (edad < FRESCA_MS) return conEdad();

    try {
      const texto = await pedirFuente();
      const t = Date.now();
      memoria = { texto, t };
      const guardar = copias?.put(clave, new Response(texto, {
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': `public, max-age=${RESPALDO_MS / 1000}`, 'x-pedido': String(t) },
      })).catch(() => {});
      if (guardar) despues?.(guardar);
      return responder(texto);
    } catch (e) {
      if (!(e instanceof Falla)) throw e;
      // La hora de cada informe viene adentro: la página la muestra y lo marca como viejo
      if (edad < RESPALDO_MS) return conEdad({ 'x-copia': 'la fuente no respondio' });
      return error(502, e.message);
    }
  };
}
