/** Qué se está viendo: sale de la dirección, o de la última vez, y vuelve a la dirección para poder compartirla. */
import { BELL_VILLE } from '../nucleo/geo';
import { CAPAS, FONDOS, SOBRE, type IdFondo, type IdSobre } from './catalogo';

export interface EstadoMapa {
  /** null: solo el fondo */
  capa: string | null;
  sobre: ReadonlySet<IdSobre>;
  fondo: IdFondo;
  lat: number; lon: number; z: number;
}
export const Z_MIN = 2.5, Z_MAX = 12;
export const INICIAL: EstadoMapa = { capa: 'color', sobre: new Set(['rayos', 'ciudades', 'circulos']), fondo: 'oscuro', lat: BELL_VILLE.lat, lon: BELL_VILLE.lon, z: 6 };

const NADA = 'ninguna';
const numero = (v: string | null, a: number, b: number) => { const n = v === null || v.trim() === '' ? NaN : Number(v); return n >= a && n <= b ? n : null; };

/** Lee «?capa=…». Lo que falte o no se entienda queda como en `base`. null si la dirección no dice nada del mapa. */
export function leerConsulta(q: string, base: EstadoMapa = INICIAL): EstadoMapa | null {
  const p = new URLSearchParams(q);
  if (!['capa', 'con', 'fondo', 'lat', 'lon', 'z'].some((k) => p.has(k))) return null;
  const capa = p.get('capa'), con = p.get('con'), fondo = p.get('fondo');
  const lat = numero(p.get('lat'), -80, 80), lon = numero(p.get('lon'), -180, 180);
  return {
    capa: capa === NADA ? null : CAPAS.some((c) => c.id === capa) ? capa : base.capa,
    sobre: con === null ? base.sobre : new Set(SOBRE.map((s) => s.id).filter((id) => con.split(',').includes(id))),
    fondo: FONDOS.find((f) => f.id === fondo)?.id ?? base.fondo,
    ...(lat !== null && lon !== null ? { lat, lon } : { lat: base.lat, lon: base.lon }),
    z: numero(p.get('z'), Z_MIN, Z_MAX) ?? base.z,
  };
}

export function escribirConsulta(e: EstadoMapa): string {
  const d = e.z >= 9 ? 4 : e.z >= 5 ? 3 : 2;
  // Sin URLSearchParams: escribiría las comas como %2C
  return `?capa=${e.capa ?? NADA}&con=${SOBRE.filter((s) => e.sobre.has(s.id)).map((s) => s.id).join(',')}&fondo=${e.fondo}&lat=${+e.lat.toFixed(d)}&lon=${+e.lon.toFixed(d)}&z=${+e.z.toFixed(1)}`;
}
