/**
 * Corte vertical: alturas de base, 0 °C, tope y tropopausa.
 * Todas las alturas en metros sobre el nivel del mar, temperaturas en °C.
 */

export interface Nivel {
  /** Presión, hPa. */
  p: number;
  /** Temperatura, °C. */
  t: number;
  /** Altura geopotencial, m. */
  z: number;
}

/** Deja solo niveles completos, por encima del suelo y ordenados de abajo hacia arriba. */
export function ordenarPerfil(niveles: Nivel[], sueloM: number): Nivel[] {
  return niveles
    .filter((n) => Number.isFinite(n.t) && Number.isFinite(n.z) && n.z > sueloM)
    .sort((a, b) => a.z - b.z);
}

export function temperaturaA(perfil: Nivel[], z: number): number | null {
  for (let i = 0; i + 1 < perfil.length; i++) {
    const a = perfil[i]!;
    const b = perfil[i + 1]!;
    if (z >= a.z && z <= b.z) return a.t + ((b.t - a.t) * (z - a.z)) / (b.z - a.z);
  }
  return null;
}

/**
 * Tropopausa térmica (definición de la OMM): el nivel más bajo donde el gradiente cae a
 * 2 °C/km o menos y se mantiene, en promedio, durante los 2 km siguientes.
 * Con niveles cada 50 hPa el resultado tiene un error propio de varios cientos de metros.
 */
export function tropopausa(perfil: Nivel[]): { z: number; t: number } | null {
  for (let i = 0; i + 1 < perfil.length; i++) {
    const a = perfil[i]!;
    if (a.p > 500 || a.z < 5000) continue;
    const b = perfil[i + 1]!;
    if ((-(b.t - a.t) / (b.z - a.z)) * 1000 > 2) continue;
    const arriba = perfil.filter((n) => n.z > a.z && n.z <= a.z + 2000);
    const t2 = temperaturaA(perfil, a.z + 2000);
    const cumple =
      arriba.every((n) => (-(n.t - a.t) / (n.z - a.z)) * 1000 <= 2) &&
      (t2 === null || -(t2 - a.t) / 2 <= 2);
    if (cumple) return { z: a.z, t: a.t };
  }
  return null;
}

/** Primer cruce de 0 °C contando desde arriba (el que importa para el hielo). */
export function isotermaCero(perfil: Nivel[]): number | null {
  for (let i = perfil.length - 1; i > 0; i--) {
    const a = perfil[i - 1]!;
    const b = perfil[i]!;
    if (a.t >= 0 && b.t < 0) return a.z + (a.t / (a.t - b.t)) * (b.z - a.z);
  }
  return null;
}

/** Base de nube convectiva por la regla de Espy: 125 m por cada °C entre temperatura y punto de rocío. */
export function baseEstimada(tC: number, rocioC: number, sueloM: number): number {
  return sueloM + 125 * Math.max(0, tC - rocioC);
}

/** Enfriamiento típico de un tope que perfora la tropopausa, °C/km (Griffin y otros, 2016). */
export const GRADIENTE_PERFORANTE = 7.34;

export type Tope =
  | { tipo: 'sin-nube'; motivo: string }
  | {
      tipo: 'nube';
      z: number;
      /** Rango por ±2 °C en la temperatura y por el perfil casi vertical cerca de la tropopausa. */
      zMin: number;
      zMax: number;
      /** El tope es más frío que la tropopausa modelada. */
      perfora: boolean;
      /** Temperatura infrarroja usada, °C. */
      t: number;
    };

function cruce(perfil: Nivel[], t: number, techo: number): number | null {
  // De arriba (techo) hacia abajo: así una inversión cerca del suelo no engaña.
  const v = perfil.filter((n) => n.z <= techo);
  for (let i = v.length - 1; i > 0; i--) {
    const a = v[i - 1]!;
    const b = v[i]!;
    if (a.t >= t && b.t <= t && a.t !== b.t) return a.z + ((a.t - t) / (a.t - b.t)) * (b.z - a.z);
  }
  return null;
}

/**
 * Altura del tope a partir de la temperatura infrarroja de brillo.
 * Con cielo despejado el satélite ve el suelo: si la temperatura se parece a la del suelo
 * no se informa ninguna nube (podría haber nubes bajas que el infrarrojo no separa).
 */
export function topeNube(perfil: Nivel[], tIR: number, tSuelo: number): Tope {
  if (!perfil.length) return { tipo: 'sin-nube', motivo: 'Falta el perfil del modelo.' };
  if (tIR > tSuelo - 12) {
    return { tipo: 'sin-nube', motivo: 'El satélite ve casi la temperatura del suelo: no hay nube alta. Puede haber nubes bajas.' };
  }
  const trop = tropopausa(perfil) ?? { z: perfil.at(-1)!.z, t: perfil.at(-1)!.t };
  const altura = (t: number): number => {
    if (t < trop.t) return trop.z + ((trop.t - t) / GRADIENTE_PERFORANTE) * 1000;
    return cruce(perfil, t, trop.z) ?? trop.z;
  };
  const z = altura(tIR);
  return { tipo: 'nube', z, zMin: altura(tIR + 2), zMax: altura(tIR - 2), perfora: tIR < trop.t, t: tIR };
}
