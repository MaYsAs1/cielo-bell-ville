/**
 * Geometría: proyección geoestacionaria GOES-R (barrido en x), distancia y rumbo.
 *
 * Fórmulas del "GOES-R Product Definition and Users' Guide", vol. 5, sección 5.1.2.8,
 * con una altura opcional sobre el elipsoide para poder corregir el paralaje.
 * Convención de este proyecto: x positivo hacia el este, y positivo hacia el norte, en radianes.
 */

export interface Punto {
  lat: number;
  lon: number;
}

export const BELL_VILLE: Readonly<Punto> = { lat: -32.6259, lon: -62.6887 };
/** Altura aproximada del terreno en Bell Ville, en metros sobre el nivel del mar. */
export const ELEVACION_M = 130;

const RAD = Math.PI / 180;

/** Distancia del satélite al centro de la Tierra, m. */
export const H_SAT = 42164160;
/** Semiejes de GRS80, m. */
export const R_EC = 6378137;
export const R_POL = 6356752.31414;
const E2 = (R_EC * R_EC - R_POL * R_POL) / (R_EC * R_EC);

export interface Angulos {
  x: number;
  y: number;
}

/** Lat/lon (grados) y altura (m) a ángulos de barrido. Devuelve null si el satélite no ve el punto. */
export function aAngulos(lat: number, lon: number, lonSat: number, alturaM = 0): Angulos | null {
  const phi = lat * RAD;
  const lam = (lon - lonSat) * RAD;
  // Latitud geocéntrica
  const phiC = Math.atan((R_POL * R_POL) / (R_EC * R_EC) * Math.tan(phi));
  const rc = R_POL / Math.sqrt(1 - E2 * Math.cos(phiC) ** 2);
  // La altura se suma sobre la normal al elipsoide (latitud geodésica)
  const p = rc * Math.cos(phiC) + alturaM * Math.cos(phi);
  const z = rc * Math.sin(phiC) + alturaM * Math.sin(phi);
  const sx = H_SAT - p * Math.cos(lam);
  const sEste = p * Math.sin(lam);
  // Visibilidad: el punto tiene que estar de este lado del limbo
  if (H_SAT * (H_SAT - sx) < sEste * sEste + ((R_EC * R_EC) / (R_POL * R_POL)) * z * z) return null;
  const n = Math.hypot(sx, sEste, z);
  return { x: Math.asin(sEste / n), y: Math.atan(z / sx) };
}

/** Ángulos de barrido a lat/lon sobre el elipsoide (altura 0). Null si el rayo no toca la Tierra. */
export function aLatLon(x: number, y: number, lonSat: number): Punto | null {
  const cosX = Math.cos(x);
  const sinX = Math.sin(x);
  const cosY = Math.cos(y);
  const sinY = Math.sin(y);
  const q = (R_EC * R_EC) / (R_POL * R_POL);
  const a = sinX * sinX + cosX * cosX * (cosY * cosY + q * sinY * sinY);
  const b = -2 * H_SAT * cosX * cosY;
  const c = H_SAT * H_SAT - R_EC * R_EC;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const rs = (-b - Math.sqrt(disc)) / (2 * a);
  const sx = rs * cosX * cosY;
  const sEste = rs * sinX;
  const sz = rs * cosX * sinY;
  const lat = Math.atan((q * sz) / Math.hypot(H_SAT - sx, sEste)) / RAD;
  const lon = lonSat + Math.atan(sEste / (H_SAT - sx)) / RAD;
  return { lat, lon };
}

/** Igual que aLatLon, pero suponiendo que lo observado está a `alturaM` (corrección de paralaje). */
export function aLatLonConAltura(x: number, y: number, lonSat: number, alturaM: number): Punto | null {
  const base = aLatLon(x, y, lonSat);
  if (!base || alturaM === 0) return base;
  let { lat, lon } = base;
  for (let i = 0; i < 8; i++) {
    const ida = aAngulos(lat, lon, lonSat, alturaM);
    if (!ida) return null;
    // Punto al nivel del suelo que se vería en el mismo píxel que la estimación actual
    const visto = aLatLon(ida.x, ida.y, lonSat);
    if (!visto) return null;
    lat += base.lat - visto.lat;
    lon += base.lon - visto.lon;
  }
  return { lat, lon };
}

const R_MEDIO_KM = 6371.0088;

/** Distancia de círculo máximo, km (haversine). */
export function distanciaKm(a: Punto, b: Punto): number {
  const dLat = (b.lat - a.lat) * RAD;
  const dLon = (b.lon - a.lon) * RAD;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * R_MEDIO_KM * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Rumbo inicial de a hacia b, grados desde el norte en sentido horario, [0, 360). */
export function rumbo(a: Punto, b: Punto): number {
  const f1 = a.lat * RAD;
  const f2 = b.lat * RAD;
  const dl = (b.lon - a.lon) * RAD;
  const y = Math.sin(dl) * Math.cos(f2);
  const x = Math.cos(f1) * Math.sin(f2) - Math.sin(f1) * Math.cos(f2) * Math.cos(dl);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}

/** Punto a `km` de `a` con rumbo `grados`. */
export function destino(a: Punto, grados: number, km: number): Punto {
  const d = km / R_MEDIO_KM;
  const t = grados * RAD;
  const f1 = a.lat * RAD;
  const l1 = a.lon * RAD;
  const f2 = Math.asin(Math.sin(f1) * Math.cos(d) + Math.cos(f1) * Math.sin(d) * Math.cos(t));
  const l2 = l1 + Math.atan2(Math.sin(t) * Math.sin(d) * Math.cos(f1), Math.cos(d) - Math.sin(f1) * Math.sin(f2));
  return { lat: f2 / RAD, lon: ((l2 / RAD + 540) % 360) - 180 };
}

/** Plano local en km alrededor de un punto: e = este, n = norte. Error menor a 0,5 % hasta 300 km. */
export function aPlano(p: Punto, centro: Punto = BELL_VILLE): { e: number; n: number } {
  const d = distanciaKm(centro, p);
  const r = rumbo(centro, p) * RAD;
  return { e: d * Math.sin(r), n: d * Math.cos(r) };
}

export function dePlano(e: number, n: number, centro: Punto = BELL_VILLE): Punto {
  return destino(centro, (Math.atan2(e, n) / RAD + 360) % 360, Math.hypot(e, n));
}

const NOMBRES_8 = ['norte', 'noreste', 'este', 'sudeste', 'sur', 'sudoeste', 'oeste', 'noroeste'] as const;
export type Direccion = (typeof NOMBRES_8)[number];

/** Nombre del rumbo en 8 direcciones: "sudeste", "norte"... */
export function nombreRumbo(grados: number): Direccion {
  return NOMBRES_8[Math.round((((grados % 360) + 360) % 360) / 45) % 8]!;
}

const SIGLAS_16 = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'];
export function siglaRumbo(grados: number): string {
  return SIGLAS_16[Math.round((((grados % 360) + 360) % 360) / 22.5) % 16]!;
}

/** Relación entre píxeles de una imagen y ángulos de barrido. */
export interface GeometriaImagen {
  ancho: number;
  alto: number;
  lonSat: number;
  /** Radianes por píxel. */
  paso: number;
  /** px = ox + x / paso */
  ox: number;
  /** py = oy - y / paso */
  oy: number;
}

/**
 * Ajuste refinado para las imágenes SSA de 1800x1080, cruzando la imagen infrarroja con el dato
 * crudo del canal 13 (ABI-L2-CMIPF, 30/12/2026 03:10 y 05:10 UTC). Correlación 0,979 contra 0,945
 * del ajuste inicial. La grilla de NOAA usa la longitud nominal -75,0 aunque el satélite esté en -75,2.
 * Error residual: menos de medio píxel (unos 2 km).
 */
export const SSA: GeometriaImagen = {
  ancho: 1800, alto: 1080, lonSat: -75, paso: 112e-6, ox: 472.2, oy: -330.3,
};

/** La misma geometría para las versiones reducidas (900x540, 450x270). */
export function escalar(g: GeometriaImagen, f: number): GeometriaImagen {
  // Los centros de píxel se corren medio píxel al reducir
  return { ...g, ancho: g.ancho * f, alto: g.alto * f, paso: g.paso / f, ox: (g.ox + 0.5) * f - 0.5, oy: (g.oy + 0.5) * f - 0.5 };
}

/**
 * Los rayos de la imagen están dibujados donde el satélite ve el tope de la nube, no sobre el suelo.
 * Comparando 41 imágenes con las posiciones crudas del GLM, 12 km es la altura que los devuelve a su
 * lugar (resto: 0,2 píxeles). Sin esto las distancias salen corridas unos 8 a 10 km.
 */
export const ALTURA_RAYOS_M = 12000;

/** Ajuste a ojo entregado con el pedido, con límites provinciales (error declarado 10 a 15 km). */
export const SSA_INICIAL: GeometriaImagen = {
  ancho: 1800, alto: 1080, lonSat: -75.2, paso: 112e-6, ox: 468.7, oy: -329.7,
};

export interface Pixel {
  px: number;
  py: number;
}

export function aPixel(g: GeometriaImagen, p: Punto, alturaM = 0): Pixel | null {
  const a = aAngulos(p.lat, p.lon, g.lonSat, alturaM);
  return a && { px: g.ox + a.x / g.paso, py: g.oy - a.y / g.paso };
}

export function dePixel(g: GeometriaImagen, px: number, py: number, alturaM = 0): Punto | null {
  return aLatLonConAltura((px - g.ox) * g.paso, (g.oy - py) * g.paso, g.lonSat, alturaM);
}
