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

/** Cuánto baja la temperatura entre dos niveles, °C por km */
const gradiente = (a: Nivel, b: Nivel) => (-(b.t - a.t) / (b.z - a.z)) * 1000;

/** Nivel más bajo, por encima de 500 hPa, donde el gradiente cae a `limite` o menos y se mantiene los 2 km siguientes. */
function quiebre(perfil: Nivel[], limite: number): number | null {
  for (let i = 0; i + 1 < perfil.length; i++) {
    const a = perfil[i]!;
    if (a.p > 500 || a.z < 5000 || gradiente(a, perfil[i + 1]!) > limite) continue;
    const t2 = temperaturaA(perfil, a.z + 2000);
    if (perfil.every((n) => n.z <= a.z || n.z > a.z + 2000 || gradiente(a, n) <= limite) && (t2 === null || (a.t - t2) / 2 <= limite)) return i;
  }
  return null;
}

export interface Tropopausa {
  z: number;
  /** Si el quiebre no es neto, hasta dónde puede estar. null = clara */
  hasta: number | null;
}

/**
 * Tropopausa térmica. La OMM pide 2 °C/km, pero acá el perfil trae un nivel cada 1,5 a 2,5 km: a veces el quiebre no llega
 * a verse neto, y entonces se da un rango. Medido contra la tropopausa propia del GFS en 88 perfiles de dos años sobre Bell Ville:
 * cuando es clara, 94 % a menos de 1 km; cuando es un rango, 92 a 95 % adentro (con 1 km de tolerancia, según el lote de sondeos).
 */
export function tropopausa(perfil: Nivel[]): Tropopausa | null {
  const baja = quiebre(perfil, 3), omm = quiebre(perfil, 2);
  if (baja === null) return null;
  if (baja === omm) return { z: perfil[baja]!.z, hasta: null };
  return { z: perfil[baja]!.z, hasta: omm === null ? perfil.at(-1)!.z : perfil[omm]!.z };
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
      /** Rango probable */
      zMin: number;
      zMax: number;
      /** Más alta que el nivel donde ya debería haber frenado */
      perfora: boolean;
      t: number;
    };

/**
 * Altura del tope de una nube a partir de su temperatura infrarroja.
 * En la troposfera es un cruce directo con el perfil. Cerca de la tropopausa el perfil del modelo pasa de largo el punto más frío
 * (no tiene niveles ahí), así que cruzarlo directo da topes altos de más: 1 a 1,6 km en promedio con −60 °C o menos.
 * Por eso se promedian dos cuentas: seguir subiendo con el gradiente de abajo, y el cruce directo con un máximo de 1,5 km más.
 * Contra la tropopausa del GFS en 46 perfiles de temporada cálida: sesgo de 0,1 km y error de 0,8 a 1,3 km en el 80 % de los casos.
 */
export function topeNube(perfil: Nivel[], tIR: number, tSuelo: number): Tope {
  if (!perfil.length) return { tipo: 'sin-nube', motivo: 'Falta el perfil del modelo.' };
  if (tIR > tSuelo - 12) {
    return { tipo: 'sin-nube', motivo: 'El satélite ve casi la temperatura del suelo: no hay nube alta. Puede haber nubes bajas.' };
  }
  const n = perfil.length, ultimo = perfil[n - 1]!;
  const porEncima = ultimo.z + ((ultimo.t - tIR) / GRADIENTE_PERFORANTE) * 1000;
  let directo = porEncima, siguiendo = porEncima, techoQuiebre = Infinity;
  for (let i = 0; i + 1 < n; i++) {
    const a = perfil[i]!, b = perfil[i + 1]!;
    if (a.t >= tIR && tIR >= b.t && a.t !== b.t) { directo = a.z + ((a.t - tIR) / (a.t - b.t)) * (b.z - a.z); break; }
  }
  for (let i = 0; i + 1 < n; i++) {
    const a = perfil[i]!, b = perfil[i + 1]!, g = gradiente(a, b);
    if (i && a.z > 8000 && g <= 3.5) {
      siguiendo = a.z + (Math.max(0, a.t - tIR) / Math.max(6, gradiente(perfil[i - 1]!, a))) * 1000;
      techoQuiebre = b.z;
      break;
    }
    if (a.t >= tIR && tIR >= b.t && a.t !== b.t) { siguiendo = a.z + ((a.t - tIR) / (a.t - b.t)) * (b.z - a.z); break; }
  }
  // Una inversión baja puede cruzar la temperatura antes; el tope nunca queda por debajo de la cuenta más baja
  const lo = Math.min(siguiendo, directo), hi = Math.max(siguiendo, Math.min(directo, siguiendo + 1500));
  return { tipo: 'nube', z: (lo + hi) / 2, zMin: lo - 500, zMax: hi + 500, perfora: siguiendo > techoQuiebre, t: tIR };
}
