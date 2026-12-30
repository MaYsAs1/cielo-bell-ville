/** Escalas oficiales de radiación ultravioleta y de calidad del aire, y la forma de la luna. */
import { HORA, MIN } from './tiempo';

/** Índice UV solar mundial, OMS y OMM: desde 3 hace falta protegerse. */
export const UV_CUIDADO = 3;
const UV: [number, string][] = [[11, 'extremo'], [8, 'muy alto'], [6, 'alto'], [3, 'moderado'], [0, 'bajo']];
/** La escala se lee con el índice redondeado al entero. */
export const nombreUV = (v: number) => UV.find(([d]) => Math.round(v) >= d)![1];

export interface FranjaUV {
  /** null si no llega a 3 en todo el día */
  desde: number | null; hasta: number | null;
  max: number; cuandoMax: number;
}
/**
 * Entre qué horas de un día el índice UV llega a 3 o más. Entre dos horas se interpola en línea recta y se redondea
 * para afuera al cuarto de hora, del lado de cuidarse. null si no hay ningún dato de ese día.
 */
export function franjaUV(horas: readonly number[], uv: readonly (number | null)[], inicio: number): FranjaUV | null {
  const d = horas.flatMap((t, i) => (t >= inicio && t < inicio + 24 * HORA && typeof uv[i] === 'number' ? [{ t, v: uv[i]! }] : []));
  if (!d.length) return null;
  const pico = d.reduce((a, b) => (b.v > a.v ? b : a));
  const r: FranjaUV = { desde: null, hasta: null, max: pico.v, cuandoMax: pico.t };
  if (pico.v < UV_CUIDADO) return r;
  const cruce = (a: { t: number; v: number }, b: { t: number; v: number }) => a.t + ((UV_CUIDADO - a.v) / (b.v - a.v)) * (b.t - a.t);
  const i = d.findIndex((x) => x.v >= UV_CUIDADO), j = d.findLastIndex((x) => x.v >= UV_CUIDADO), q = 15 * MIN;
  r.desde = Math.floor((i ? cruce(d[i - 1]!, d[i]!) : d[i]!.t) / q) * q;
  r.hasta = Math.ceil((j < d.length - 1 ? cruce(d[j]!, d[j + 1]!) : d[j]!.t) / q) * q;
  return r;
}

/** Índice de calidad del aire de Estados Unidos (EPA). Nombres de la tabla en español de AirNow: https://espanol.airnow.gov/aqi/aqi-basics/ */
export const AQI: { hasta: number; nombre: string }[] = [
  { hasta: 50, nombre: 'Bueno' }, { hasta: 100, nombre: 'Moderado' }, { hasta: 150, nombre: 'Insalubre para grupos sensibles' },
  { hasta: 200, nombre: 'Insalubre' }, { hasta: 300, nombre: 'Muy insalubre' }, { hasta: Infinity, nombre: 'Peligroso' },
];
export const nombreAQI = (v: number) => AQI.find((c) => Math.round(v) <= c.hasta)!.nombre;

/**
 * Contorno de la parte iluminada de la luna vista desde el hemisferio sur, centrada en 0,0.
 * Mirando al norte, la creciente se ilumina del lado izquierdo y la menguante del derecho.
 * El borde recto entre luz y sombra se ve como media elipse de semieje |1 − 2·iluminada| · radio.
 */
export function contornoLuna(iluminada: number, creciente: boolean, radio: number): string {
  const f = Math.min(1, Math.max(0, iluminada)), rx = (Math.abs(1 - 2 * f) * radio).toFixed(3);
  // En SVG el arco 0 gira contra las agujas del reloj: de arriba a abajo pasa por la izquierda
  const borde = creciente ? 0 : 1;
  const vuelta = f > 0.5 ? borde : 1 - borde;
  return `M0 ${-radio}A${radio} ${radio} 0 0 ${borde} 0 ${radio}A${rx} ${radio} 0 0 ${vuelta} 0 ${-radio}Z`;
}
