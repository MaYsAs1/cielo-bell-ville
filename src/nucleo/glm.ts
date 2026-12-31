/**
 * Detección de rayos en la imagen GLM "EXTENT3" de NOAA (densidad de destellos, 5 min).
 *
 * La imagen superpone los rayos, en una paleta muy saturada de verde a violeta, sobre un fondo con
 * nubes grises, nubes bajas celestes, luces de ciudades naranja pálido y límites blancos.
 * Un píxel cuenta como rayo solo si su color cae cerca de la paleta y es muy saturado.
 */
import { ALTURA_RAYOS_M, BELL_VILLE, SSA, aPixel, aPlano, dePixel, distanciaKm, rumbo, type GeometriaImagen, type Punto } from './geo';
import { agrupar, type Celda } from './nucleos';

export interface Raster {
  data: Uint8Array | Uint8ClampedArray;
  width: number;
  height: number;
}

/** Paleta medida en la imagen de 3600x2160 de una tormenta real, de menos a más actividad. */
export const PALETA_GLM: readonly (readonly [number, number, number])[] = [
  [80, 221, 52], [97, 225, 41], [122, 232, 35], [144, 244, 22], [179, 246, 21], [208, 247, 21], [230, 241, 23],
  [242, 219, 22], [242, 191, 19], [243, 161, 17], [242, 128, 16], [244, 102, 16], [242, 70, 17], [246, 40, 17],
  [248, 22, 27], [248, 22, 59], [250, 21, 84], [250, 22, 122], [251, 22, 151], [252, 22, 181], [251, 22, 213],
  [251, 22, 239], [236, 35, 248], [214, 78, 255], [199, 87, 255], [164, 99, 248], [130, 125, 250],
];
/** Desde acá el color se confunde con las nubes bajas celestes: solo vale pegado a uno anterior. */
const DESDE_VIOLETA = 23;
const TOLERANCIA2 = 58 * 58;

/** Posición en la paleta (0 = primer verde) o -1 si el color no es de rayo. */
export function indicePaleta(r: number, g: number, b: number): number {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  if (mx < 140 || mx - mn < 0.52 * mx) return -1;
  let mejor = TOLERANCIA2;
  let k = -1;
  for (let i = 0; i < PALETA_GLM.length; i++) {
    const p = PALETA_GLM[i]!;
    const d = (r - p[0]) ** 2 + (g - p[1]) ** 2 + (b - p[2]) ** 2;
    if (d < mejor) {
      mejor = d;
      k = i;
    }
  }
  return k;
}

export interface CeldaRayo extends Celda, Punto {
  /** 0 a 1, posición en la paleta */
  intensidad: number;
}

export interface OpcionesDeteccion {
  geometria?: GeometriaImagen;
  centro?: Punto;
  radioKm?: number;
  /** Píxel de la imagen completa que corresponde a (0, 0) del raster, si vino recortado. */
  origen?: { x: number; y: number };
  /** Mínimo de píxeles unidos: una celda GLM ocupa 2x2, así que un píxel suelto es ruido o una ciudad. */
  minimo?: number;
}

export const RADIO_DETECCION_KM = 300;

/** Recorte de la imagen que hace falta leer para cubrir `radioKm`. */
export function ventana(g: GeometriaImagen = SSA, centro: Punto = BELL_VILLE, radioKm = RADIO_DETECCION_KM) {
  const c = aPixel(g, centro, ALTURA_RAYOS_M)!;
  const m = Math.ceil((radioKm / 4) * (112e-6 / g.paso)) + 4;
  const x = Math.max(0, Math.floor(c.px) - m);
  const y = Math.max(0, Math.floor(c.py) - m);
  return { x, y, w: Math.min(g.ancho, Math.floor(c.px) + m) - x, h: Math.min(g.alto, Math.floor(c.py) + m) - y };
}

/**
 * Comprueba que la imagen sea la que esperamos. Si NOAA cambia el tamaño o el diseño, o si llega
 * una imagen negra o cortada, tiene que fallar a la vista y no decir "sin rayos".
 */
export function validarImagen(img: Raster, g: GeometriaImagen = SSA): string | null {
  if (img.width !== g.ancho || img.height !== g.alto) return `La imagen mide ${img.width}x${img.height} y se esperaba ${g.ancho}x${g.alto}.`;
  const f = g.ancho / 1800;
  const px = (x: number, y: number) => {
    const i = (Math.round(y * f) * img.width + Math.round(x * f)) * 4;
    return [img.data[i]!, img.data[i + 1]!, img.data[i + 2]!] as const;
  };
  // Pie blanco con el título: si falta, la descarga vino cortada
  let blancos = 0;
  for (let x = 20; x < 380; x += 10) if (Math.min(...px(x, 1066)) > 225) blancos++;
  if (blancos < 30) return 'La imagen llegó cortada o NOAA cambió el diseño.';
  // Fondo del continente: si es un plano uniforme, no hay imagen
  let suma = 0, suma2 = 0, k = 0;
  for (let y = 300; y < 800; y += 5)
    for (let x = 450; x < 1100; x += 5) {
      const [r, gg, b] = px(x, y);
      const l = (r + gg + b) / 3;
      suma += l;
      suma2 += l * l;
      k++;
    }
  const desvio = Math.sqrt(Math.max(0, suma2 / k - (suma / k) ** 2));
  if (desvio < 6) return 'La imagen vino vacía.';
  return null;
}

export function detectarRayos(img: Raster, o: OpcionesDeteccion = {}): CeldaRayo[] {
  const g = o.geometria ?? SSA;
  const centro = o.centro ?? BELL_VILLE;
  const radio = o.radioKm ?? RADIO_DETECCION_KM;
  const org = o.origen ?? { x: 0, y: 0 };
  const minimo = o.minimo ?? 3;
  const v = ventana(g, centro, radio);
  const x0 = Math.max(0, v.x - org.x), y0 = Math.max(0, v.y - org.y);
  const x1 = Math.min(img.width, v.x + v.w - org.x), y1 = Math.min(img.height, v.y + v.h - org.y);
  const w = x1 - x0, h = y1 - y0;
  if (w <= 0 || h <= 0) return [];

  const idx = new Int8Array(w * h).fill(-1);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = ((y + y0) * img.width + x + x0) * 4;
      idx[y * w + x] = indicePaleta(img.data[i]!, img.data[i + 1]!, img.data[i + 2]!);
    }

  // Componentes conexas de 8 vecinos. Cada una necesita `minimo` píxeles no violetas para valer.
  const visto = new Uint8Array(w * h);
  const out: CeldaRayo[] = [];
  for (let s = 0; s < idx.length; s++) {
    if (idx[s]! < 0 || visto[s]) continue;
    visto[s] = 1;
    const pila = [s];
    const grupo: number[] = [];
    let firmes = 0;
    while (pila.length) {
      const p = pila.pop()!;
      grupo.push(p);
      if (idx[p]! < DESDE_VIOLETA) firmes++;
      const px = p % w, py = (p - px) / w;
      for (let b = -1; b <= 1; b++)
        for (let a = -1; a <= 1; a++) {
          const xx = px + a, yy = py + b;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const q = yy * w + xx;
          if (idx[q]! >= 0 && !visto[q]) {
            visto[q] = 1;
            pila.push(q);
          }
        }
    }
    if (firmes < minimo) continue;
    for (const p of grupo) {
      const px = p % w, py = (p - px) / w;
      const q = dePixel(g, px + x0 + org.x, py + y0 + org.y, ALTURA_RAYOS_M);
      if (!q || distanciaKm(centro, q) > radio) continue;
      const { e, n } = aPlano(q, centro);
      const k = idx[p]!;
      out.push({ ...q, e, n, peso: 1 + k, intensidad: k / (PALETA_GLM.length - 1) });
    }
  }
  return out;
}

export interface RayoCercano {
  km: number;
  rumbo: number;
  punto: Punto;
}

export function masCercano(celdas: readonly Punto[], centro: Punto = BELL_VILLE): RayoCercano | null {
  let mejor: RayoCercano | null = null;
  for (const c of celdas) {
    const km = distanciaKm(centro, c);
    if (!mejor || km < mejor.km) mejor = { km, rumbo: 0, punto: { lat: c.lat, lon: c.lon } };
  }
  if (mejor) mejor.rumbo = rumbo(centro, mejor.punto);
  return mejor;
}

/** Una celda del GLM mide unos 8 x 10 km a esta latitud: la distancia no puede ser más fina que esto. */
export const ERROR_DISTANCIA_KM = 8;

export type Tendencia = 'acerca' | 'aleja' | 'estable' | 'sin-datos';

export interface ResultadoTendencia {
  tendencia: Tendencia;
  /** Cambio de la distancia, km por hora (negativo = se acerca) */
  kmh: number | null;
  /** Imágenes con rayos usadas */
  usadas: number;
}

/**
 * Acercamiento o alejamiento en los últimos 30 min, por mediana de pendientes (Theil-Sen): una imagen
 * rara no cambia el resultado. `serie` = distancia mínima por imagen; km null = imagen buena, sin rayos.
 */
export function tendencia(serie: { t: number; km: number | null }[]): ResultadoTendencia {
  const v = serie.filter((s): s is { t: number; km: number } => s.km !== null).sort((a, b) => a.t - b.t);
  const lapso = v.length ? v.at(-1)!.t - v[0]!.t : 0;
  if (v.length < 4 || lapso < 14 * 60_000) return { tendencia: 'sin-datos', kmh: null, usadas: v.length };
  const p: number[] = [];
  for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) p.push((v[j]!.km - v[i]!.km) / ((v[j]!.t - v[i]!.t) / 3_600_000));
  p.sort((a, b) => a - b);
  const m = p.length >> 1;
  const kmh = p.length % 2 ? p[m]! : (p[m - 1]! + p[m]!) / 2;
  // Cambio neto en el lapso: menos que el tamaño de una celda no se puede distinguir de ruido
  const neto = (kmh * lapso) / 3_600_000;
  // La mediana tarda en enterarse: si en los últimos 10 min apareció un rayo bastante más cerca, no se está alejando
  const [x, y, z] = [v.at(-1)!.km, v.at(-2)!.km, v.at(-3)!.km];
  const salto = x < y - ERROR_DISTANCIA_KM || Math.min(x, y) < z - ERROR_DISTANCIA_KM;
  return { tendencia: Math.abs(neto) < ERROR_DISTANCIA_KM || (neto > 0 && salto) ? 'estable' : neto < 0 ? 'acerca' : 'aleja', kmh, usadas: v.length };
}

/** Cantidad de núcleos separados. */
export const contarNucleos = (c: Celda[]) => agrupar(c).length;
