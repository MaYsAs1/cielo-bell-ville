/**
 * Lector mínimo del archivo crudo de rayos GLM-L2-LCFA (NOAA, bucket público noaa-goes19).
 *
 * Cada archivo cubre 20 segundos, se publica unos 15 segundos después y pesa ~450 KB. Son netCDF-4
 * (HDF5) y S3 acepta lecturas parciales con CORS: se leen solo los índices y las posiciones de los
 * eventos, unos 70 KB. Un "evento" es una celda del sensor (~8 km) que se iluminó.
 *
 * Las direcciones de los índices son fijas en los 1.163 archivos revisados, de 6 días distintos.
 * Igual se verifican firmas y rangos: si NOAA cambia el formato esto falla a la vista y se usa la imagen.
 */
import type { Punto } from './geo';
import { DIA, HORA, MIN } from './tiempo';

/** Lee [desde, hasta) del archivo. */
export type LectorParcial = (desde: number, hasta: number) => Promise<Uint8Array>;

const INDICE_LON = 101897;
const INDICE_LAT = 116569;
const BLOQUE = [99900, 118700] as const;
/** Encabezado de event_lat: ahí está la cantidad real de eventos. */
const CABECERA = [8278, 8306] as const;
// Empaquetado de event_lat / event_lon (enteros de 16 bits sin signo)
const ESCALA = { lat: { m: 0.00203128, b: -66.56 }, lon: { m: 0.00203128, b: -141.56 } };

export class FormatoInesperado extends Error {}

interface Trozo { desde: number; largo: number }

function leerIndice(b: Uint8Array, pos: number): Trozo[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (pos + 24 > b.length || String.fromCharCode(b[pos]!, b[pos + 1]!, b[pos + 2]!, b[pos + 3]!) !== 'TREE') throw new FormatoInesperado('No está el índice esperado.');
  if (b[pos + 4] !== 1 || b[pos + 5] !== 0) throw new FormatoInesperado('El índice tiene otro tipo o más de un nivel.');
  const n = v.getUint16(pos + 6, true);
  const out: Trozo[] = [];
  // Clave: tamaño (4), filtros (4), desplazamiento en 2 dimensiones (16). Después, la dirección (8).
  for (let i = 0; i < n; i++) {
    const p = pos + 24 + i * 32;
    if (p + 32 > b.length) throw new FormatoInesperado('Índice más largo de lo previsto.');
    if (v.getUint32(p + 4, true) !== 0) throw new FormatoInesperado('Bloque sin los filtros habituales.');
    out.push({ largo: v.getUint32(p, true), desde: Number(v.getBigUint64(p + 24, true)) });
  }
  return out;
}

async function inflar(b: Uint8Array): Promise<Uint8Array> {
  const r = new Response(new Blob([b as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate')));
  return new Uint8Array(await r.arrayBuffer());
}

/** Junta trozos cercanos en pocas lecturas. */
async function leerTrozos(leer: LectorParcial, trozos: Trozo[], previo: { base: number; datos: Uint8Array }): Promise<Uint8Array[]> {
  const dentro = (t: Trozo) => t.desde >= previo.base && t.desde + t.largo <= previo.base + previo.datos.length;
  const faltan = trozos.filter((t) => !dentro(t)).sort((a, b) => a.desde - b.desde);
  const tramos: { desde: number; hasta: number }[] = [];
  for (const t of faltan) {
    const u = tramos.at(-1);
    if (u && t.desde - u.hasta < 6000) u.hasta = Math.max(u.hasta, t.desde + t.largo);
    else tramos.push({ desde: t.desde, hasta: t.desde + t.largo });
  }
  const leidos = await Promise.all(tramos.map(async (t) => ({ base: t.desde, datos: await leer(t.desde, t.hasta) })));
  return trozos.map((t) => {
    const o = dentro(t) ? previo : leidos.find((l) => t.desde >= l.base && t.desde + t.largo <= l.base + l.datos.length);
    if (!o) throw new FormatoInesperado('Lectura parcial incompleta.');
    return o.datos.subarray(t.desde - o.base, t.desde - o.base + t.largo);
  });
}

async function desempaquetar(trozos: Uint8Array[]): Promise<Uint16Array> {
  const partes = await Promise.all(trozos.map(inflar));
  const n = partes.reduce((s, p) => s + p.length / 2, 0);
  const out = new Uint16Array(n);
  let k = 0;
  for (const p of partes) {
    // Filtro "shuffle": primero todos los bytes bajos y después todos los altos
    const m = p.length / 2;
    for (let i = 0; i < m; i++) out[k++] = p[i]! | (p[m + i]! << 8);
  }
  return out;
}

export async function leerEventos(leer: LectorParcial): Promise<Punto[]> {
  const [datos, cab] = await Promise.all([leer(BLOQUE[0], BLOQUE[1]), leer(CABECERA[0], CABECERA[1])]);
  if (datos.length < BLOQUE[1] - BLOQUE[0]) throw new FormatoInesperado('Archivo más corto de lo previsto.');
  // "OHDR", y a 14 bytes el espacio de datos: versión 2, una dimensión, con máximo, simple
  if (cab.length < 28 || String.fromCharCode(...cab.subarray(0, 4)) !== 'OHDR' || [2, 1, 1, 1].some((x, i) => cab[14 + i] !== x)) {
    throw new FormatoInesperado('No está el encabezado esperado.');
  }
  const cantidad = Number(new DataView(cab.buffer, cab.byteOffset).getBigUint64(18, true));
  const tLat = leerIndice(datos, INDICE_LAT - BLOQUE[0]);
  const tLon = leerIndice(datos, INDICE_LON - BLOQUE[0]);
  if (tLat.length !== tLon.length) throw new FormatoInesperado('Latitudes y longitudes no coinciden.');
  const crudos = await leerTrozos(leer, [...tLat, ...tLon], { base: BLOQUE[0], datos });
  const [la, lo] = await Promise.all([desempaquetar(crudos.slice(0, tLat.length)), desempaquetar(crudos.slice(tLat.length))]);
  // El último bloque viene completo hasta 4096 con restos: solo valen los primeros `cantidad`
  if (la.length !== lo.length || cantidad > la.length || la.length - cantidad >= 4096) throw new FormatoInesperado('La cantidad de eventos no coincide.');
  const out: Punto[] = [];
  let raros = 0;
  for (let i = 0; i < cantidad; i++) {
    const lat = ESCALA.lat.b + ESCALA.lat.m * la[i]!;
    const lon = ESCALA.lon.b + ESCALA.lon.m * lo[i]!;
    // El sensor ve hasta ±57° de latitud y de unos 133° O a 17° O
    if (Math.abs(lat) > 58 || lon < -135 || lon > -15) raros++;
    else out.push({ lat, lon });
  }
  if (raros > 0.02 * (out.length + raros)) throw new FormatoInesperado('Las posiciones caen fuera del campo del satélite.');
  return out;
}

/* ---- Nombres de archivo ---- */

export interface ArchivoGLM {
  clave: string;
  inicio: number;
  fin: number;
}

const deSelloLargo = (s: string) =>
  Date.UTC(+s.slice(0, 4), 0, 1) + (+s.slice(4, 7) - 1) * DIA + +s.slice(7, 9) * HORA + +s.slice(9, 11) * MIN + +s.slice(11, 14) * 100;

export function interpretarClave(clave: string): ArchivoGLM | null {
  const m = /OR_GLM-L2-LCFA_G\d\d_s(\d{14})_e(\d{14})_c\d{14}\.nc$/.exec(clave);
  return m && { clave, inicio: deSelloLargo(m[1]!), fin: deSelloLargo(m[2]!) };
}

export function interpretarListado(xml: string): ArchivoGLM[] {
  return [...xml.matchAll(/<Key>([^<]+)<\/Key>/g)].map((m) => interpretarClave(m[1]!)).filter((a): a is ArchivoGLM => a !== null);
}
