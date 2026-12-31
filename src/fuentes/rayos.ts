/**
 * Rayos GOES-19. Dos caminos, con el mismo resultado:
 *   1. crudo:  GLM-L2-LCFA en el bucket público de NOAA. Atraso de segundos.
 *   2. imagen: GLM EXTENT3 del CDN de NOAA. Atraso de 10 a 30 min. Se usa si falla el crudo.
 */
import { ALTURA_RAYOS_M, BELL_VILLE, SSA, aPixel, aPlano, dePixel, distanciaKm, escalar, type GeometriaImagen, type Punto } from '../nucleo/geo';
import { RADIO_DETECCION_KM, detectarRayos, masCercano, validarImagen, type Raster, type RayoCercano } from '../nucleo/glm';
import { FormatoInesperado, interpretarListado, leerEventos, type ArchivoGLM } from '../nucleo/glmcrudo';
import type { Celda } from '../nucleo/nucleos';
import { MIN, aSello, deSello, reloj } from '../nucleo/tiempo';
import { guardar, recuperar } from './guardado';
import { ErrorFuente, mensajeDe, pedir, porTandas } from './red';

export type Origen = 'crudo' | 'imagen';

/** Actividad acumulada en 5 minutos. */
export interface Ventana {
  inicio: number;
  fin: number;
  /** Hasta 300 km: con estas se hacen todas las cuentas */
  celdas: Celda[];
  /** De 300 a 1200 km, solo para dibujarlas en el mapa */
  lejos?: Celda[];
  cercano: RayoCercano | null;
  /** Fracción de los datos que llegó, 0 a 1. Con menos de 1 no se puede afirmar que no hubo rayos. */
  cobertura: number;
}

export interface DatosRayos {
  origen: Origen;
  /** Fin de la última ventana: la hora del dato. */
  fin: number;
  /** De la más nueva a la más vieja, cada 5 min. */
  ventanas: Ventana[];
  radioKm: number;
  /** Por qué no se pudo usar el dato crudo, si se está usando la imagen. */
  respaldo?: string;
}

export const LARGO_VENTANA = 5 * MIN;
/** Hasta dónde se dibujan rayos en el mapa */
export const RADIO_MAPA_KM = 1200;
export { COBERTURA_MINIMA } from '../nucleo/estado';
const BUCKET = 'https://noaa-goes19.s3.amazonaws.com/';
const CDN = 'https://cdn.star.nesdis.noaa.gov/GOES19/GLM/SECTOR/ssa/EXTENT3/';
const POR_VENTANA = 15;
/** Una pasada no puede durar más que esto: si la conexión anda mal, importa más volver a mirar lo último que completar la historia. */
const TOPE_PASADA = 45_000;

/** Junta eventos en la grilla de celdas del sensor (bloques de 2x2 píxeles de la imagen SSA). */
export const aCeldas = (eventos: readonly Punto[]) => deCuentas([contar(eventos)]);

/** Eventos por celda. Se hace una sola vez por archivo: con una tormenta encima son decenas de miles. */
function contar(eventos: readonly Punto[]): Map<number, number> {
  const m = new Map<number, number>();
  for (const e of eventos) {
    const p = aPixel(SSA, e, ALTURA_RAYOS_M);
    if (!p) continue;
    const k = Math.floor(Math.round(p.px) / 2) * 4096 + Math.floor((Math.round(p.py) - 1) / 2);
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

/** Dónde queda cada celda, en km. Son siempre las mismas. */
const lugares = new Map<number, { e: number; n: number } | null>();
function lugar(k: number) {
  let q = lugares.get(k);
  if (q === undefined) {
    const p = dePixel(SSA, Math.floor(k / 4096) * 2 + 0.5, (k % 4096) * 2 + 1.5, ALTURA_RAYOS_M);
    lugares.set(k, (q = p && aPlano(p)));
  }
  return q;
}

function deCuentas(cuentas: readonly Map<number, number>[]): Celda[] {
  const m = new Map<number, number>();
  for (const c of cuentas) for (const [k, n] of c) m.set(k, (m.get(k) ?? 0) + n);
  const out: Celda[] = [];
  for (const [k, n] of m) {
    const q = lugar(k);
    if (q) out.push({ e: q.e, n: q.n, peso: 1 + Math.min(26, Math.round(4 * Math.log(n))) });
  }
  return out;
}

/* ---------------- Dato crudo ---------------- */

interface Leido extends ArchivoGLM { cuentas: Map<number, number>; lejos: Map<number, number>; cercano: RayoCercano | null }
const CLAVE_LEIDOS = 'rayos-leidos-3';

export class RayosCrudos {
  private leidos = new Map<string, Leido>();
  private fallas = new Map<string, { n: number; desde: number }>();
  private avisoFormato: string | null = null;
  private previos: Promise<void> | null = null;

  /** Los archivos ya leídos se guardan: recargar la página no vuelve a bajar los 30 minutos (unos 6 MB). */
  private async recuperarLeidos(): Promise<void> {
    const g = await recuperar<Leido[]>(CLAVE_LEIDOS);
    const limite = reloj.ahora() - 40 * MIN;
    if (!Array.isArray(g?.v)) return;
    for (const a of g.v) if (a.fin > limite && a.cuentas instanceof Map) this.leidos.set(a.clave, a);
  }

  private guardarLeidos(): Promise<void> {
    return guardar(CLAVE_LEIDOS, [...this.leidos.values()]);
  }

  private async listar(desde: number): Promise<ArchivoGLM[]> {
    const s = aSello(desde);
    // Las claves van en orden de tiempo, también de un día o de un año al otro: con un pedido llega todo lo publicado
    // desde esa hora, aunque el reloj del teléfono esté atrasado
    const despues = `GLM-L2-LCFA/${s.slice(0, 4)}/${s.slice(4, 7)}/${s.slice(7, 9)}/OR_GLM-L2-LCFA_G19_s${s}`;
    const r = await pedir(`${BUCKET}?list-type=2&prefix=GLM-L2-LCFA/&start-after=${despues}`, { cache: 'no-store', limiteMs: 12_000 });
    const xml = await r.text();
    if (/<IsTruncated>true/.test(xml)) throw new ErrorFuente('El teléfono tiene la hora muy atrasada. Corregila para ver los rayos de ahora.');
    return interpretarListado(xml).sort((a, b) => b.inicio - a.inicio);
  }

  private async leer(a: ArchivoGLM, tope: number): Promise<void> {
    if (this.leidos.has(a.clave) || performance.now() > tope) return;
    // Uno que ya falló tres veces se prueba más espaciado, pero no se abandona: quedaría un hueco de media hora
    const f = this.fallas.get(a.clave);
    if (f && f.n >= 3 && performance.now() - f.desde < 3 * MIN) return;
    try {
      const ev = await leerEventos(async (x, y) => {
        const r = await pedir(BUCKET + a.clave, { headers: { Range: `bytes=${x}-${y - 1}` }, limiteMs: 15_000 });
        if (r.status !== 206) throw new ErrorFuente('El servidor no aceptó la lectura parcial.');
        return new Uint8Array(await r.arrayBuffer());
      });
      const cerca: Punto[] = [], lejos: Punto[] = [];
      for (const e of ev) {
        if (Math.abs(e.lat - BELL_VILLE.lat) > 11 || Math.abs(e.lon - BELL_VILLE.lon) > 15) continue;
        const km = distanciaKm(BELL_VILLE, e);
        if (km <= RADIO_DETECCION_KM) cerca.push(e); else if (km <= RADIO_MAPA_KM) lejos.push(e);
      }
      this.leidos.set(a.clave, { ...a, cuentas: contar(cerca), lejos: contar(lejos), cercano: masCercano(cerca) });
    } catch (e) {
      this.fallas.set(a.clave, { n: (f?.n ?? 0) + 1, desde: performance.now() });
      if (e instanceof FormatoInesperado) this.avisoFormato = e.message;
    }
  }

  private armar(fin: number, cuantas: number): Ventana[] {
    const todos = [...this.leidos.values()];
    return Array.from({ length: cuantas }, (_, k) => {
      const b = fin - k * LARGO_VENTANA, a = b - LARGO_VENTANA;
      // El punto medio decide la ventana: así cada archivo cae en una sola
      const v = todos.filter((q) => (q.inicio + q.fin) / 2 > a && (q.inicio + q.fin) / 2 <= b);
      const cercano = v.reduce<RayoCercano | null>((m, q) => (q.cercano && (!m || q.cercano.km < m.km) ? q.cercano : m), null);
      return { inicio: a, fin: b, celdas: deCuentas(v.map((q) => q.cuentas)), lejos: deCuentas(v.map((q) => q.lejos)), cercano, cobertura: Math.min(1, v.length / POR_VENTANA) };
    });
  }

  /**
   * Llama a `avance` apenas están los últimos 5 min, y otra vez cuando termina la historia.
   * Con `minutos` = 5 baja solo eso, pero igual muestra lo que ya tenía leído de los 30 min.
   */
  async actualizar(minutos: number, avance: (d: DatosRayos) => void): Promise<void> {
    const atras = (minutos + 4) * MIN;
    let [lista] = await Promise.all([this.listar(reloj.ahora() - atras), (this.previos ??= this.recuperarLeidos())]);
    // Nada publicado puede ser por haber corregido de más la hora del teléfono
    if (!lista.length && reloj.desfase > 0) lista = await this.listar(Date.now() - atras);
    const ultimo = lista[0];
    if (!ultimo) throw new ErrorFuente(`NOAA no publicó datos crudos de rayos en los últimos ${minutos + 4} minutos, o el teléfono tiene la hora adelantada.`);
    const fin = ultimo.fin, tope = performance.now() + TOPE_PASADA;
    reloj.ajustar(fin, true);
    const cuantas = Math.max(1, Math.round((minutos * MIN) / LARGO_VENTANA));
    const utiles = lista.filter((a) => (a.inicio + a.fin) / 2 > fin - cuantas * LARGO_VENTANA);
    const armar = (n: number): DatosRayos => ({ origen: 'crudo', fin, ventanas: this.armar(fin, n), radioKm: RADIO_DETECCION_KM });

    await porTandas(utiles.filter((a) => (a.inicio + a.fin) / 2 > fin - LARGO_VENTANA), 6, (a) => this.leer(a, tope));
    const TODAS = 6;
    const pronto = armar(TODAS);
    if (pronto.ventanas[0]!.cobertura === 0) throw new ErrorFuente(this.avisoFormato ? `NOAA cambió el formato del archivo de rayos (${this.avisoFormato})` : 'No se pudo bajar ningún archivo crudo de rayos.');
    // Si ya había historia de una pasada anterior, se muestra de entrada
    const recortar = (q: DatosRayos) => { while (q.ventanas.length > 1 && q.ventanas.at(-1)!.cobertura === 0) q.ventanas.pop(); return q; };
    avance(recortar(pronto));
    const habia = this.leidos.size;
    await porTandas(utiles, 6, (a) => this.leer(a, tope));
    if (this.leidos.size !== habia) avance(recortar(armar(TODAS)));
    for (const [k, a] of this.leidos) if (a.fin < fin - 40 * MIN) this.leidos.delete(k);
    void this.guardarLeidos();
    for (const k of this.fallas.keys()) if (!lista.some((a) => a.clave === k)) this.fallas.delete(k);
  }
}

/* ---------------- Imagen ---------------- */

/** NOAA escribe la hora real en un comentario del JPG: "GLM:AAAADDDHHMM". */
export function selloEnJPG(b: Uint8Array): string | null {
  return /GLM:(\d{11})/.exec(String.fromCharCode(...b.subarray(0, 400)))?.[1] ?? null;
}

async function decodificar(b: Blob): Promise<Raster> {
  const bmp = await createImageBitmap(b, { colorSpaceConversion: 'none' });
  const c = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d', { willReadFrequently: true })!;
  c.drawImage(bmp, 0, 0);
  const { data } = c.getImageData(0, 0, bmp.width, bmp.height);
  const r = { data, width: bmp.width, height: bmp.height };
  bmp.close();
  return r;
}

/** Una celda del sensor son 2x2 píxeles: se juntan para que imagen y crudo pesen igual. */
function unir(det: ReturnType<typeof detectarRayos>, g: GeometriaImagen): Celda[] {
  if (g.ancho < 1800) return det.map(({ e, n, peso }) => ({ e, n, peso }));
  const m = new Map<number, Celda & { k: number }>();
  for (const d of det) {
    const p = aPixel(g, d, ALTURA_RAYOS_M)!;
    const k = Math.floor(Math.round(p.px) / 2) * 4096 + Math.floor((Math.round(p.py) - 1) / 2);
    const c = m.get(k);
    if (c) {
      c.e += (d.e - c.e) / ++c.k;
      c.n += (d.n - c.n) / c.k;
      c.peso = Math.max(c.peso, d.peso);
    } else m.set(k, { e: d.e, n: d.n, peso: d.peso, k: 1 });
  }
  return [...m.values()].map(({ e, n, peso }) => ({ e, n, peso }));
}

const GRANDE = { nombre: '1800x1080', g: SSA };
const CHICA = { nombre: '900x540', g: escalar(SSA, 0.5) };

async function bajarImagen(sello: string | null, tam: typeof GRANDE): Promise<Ventana> {
  const url = sello ? `${CDN}${sello}_GOES19-GLM-ssa-EXTENT3-${tam.nombre}.jpg` : `${CDN}${tam.nombre}.jpg`;
  const r = await pedir(url, { cache: sello ? 'default' : 'no-store', limiteMs: 40_000 });
  const blob = await r.blob();
  const real = selloEnJPG(new Uint8Array(await blob.slice(0, 400).arrayBuffer())) ?? sello;
  if (!real) throw new ErrorFuente('La imagen de rayos vino sin su hora.');
  const img = await decodificar(blob);
  const mal = validarImagen(img, tam.g);
  if (mal) throw new ErrorFuente(mal);
  const det = detectarRayos(img, { geometria: tam.g });
  const lejos = detectarRayos(img, { geometria: tam.g, radioKm: RADIO_MAPA_KM }).filter((c) => Math.hypot(c.e, c.n) > RADIO_DETECCION_KM);
  // El nombre es el inicio de la ventana de 5 min, no el final (comprobado contra el dato crudo)
  const inicio = deSello(real);
  return { inicio, fin: inicio + LARGO_VENTANA, celdas: unir(det, tam.g), lejos: unir(lejos, tam.g), cercano: masCercano(det), cobertura: 1 };
}

const guardadas = new Map<string, Ventana>();

async function imagen(sello: string, tam = GRANDE): Promise<Ventana> {
  const k = sello + tam.nombre;
  const v = guardadas.get(k) ?? (await bajarImagen(sello, tam));
  guardadas.set(k, v);
  if (guardadas.size > 80) guardadas.delete(guardadas.keys().next().value!);
  return v;
}

export async function rayosPorImagen(minutos: number, respaldo: string, avance: (d: DatosRayos) => void): Promise<void> {
  const ultima = await bajarImagen(null, GRANDE);
  reloj.ajustar(ultima.fin);
  const cuantas = Math.max(1, Math.round((minutos * MIN) / LARGO_VENTANA));
  const falta = (k: number): Ventana => ({ inicio: ultima.inicio - k * LARGO_VENTANA, fin: ultima.fin - k * LARGO_VENTANA, celdas: [], cercano: null, cobertura: 0 });
  const ventanas = [ultima, ...Array.from({ length: cuantas - 1 }, (_, i) => falta(i + 1))];
  const armar = (): DatosRayos => ({ origen: 'imagen', fin: ultima.fin, ventanas: [...ventanas], radioKm: RADIO_DETECCION_KM, respaldo });
  avance(armar());
  await porTandas(ventanas.map((_, i) => i).slice(1), 3, async (i) => {
    try {
      ventanas[i] = await imagen(aSello(ventanas[i]!.inicio));
    } catch {
      // Queda con cobertura 0: la página lo muestra como faltante, no como "sin rayos"
    }
  });
  if (cuantas > 1) avance(armar());
}

/** Ventanas viejas para la animación, con las imágenes livianas. Las que faltan quedan con cobertura 0. */
export async function historiaPorImagen(inicios: number[], avance: (v: Ventana) => void): Promise<void> {
  await porTandas(inicios, 4, async (t) => {
    try {
      avance(await imagen(aSello(t), CHICA));
    } catch (e) {
      avance({ inicio: t, fin: t + LARGO_VENTANA, celdas: [], cercano: null, cobertura: 0 });
      console.warn('Imagen de rayos faltante', aSello(t), mensajeDe(e));
    }
  });
}
