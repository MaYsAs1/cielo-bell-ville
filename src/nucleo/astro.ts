/** Sol y luna. Precisión de sobra para dibujar el cielo y nombrar la fase. */
import type { Punto } from './geo';

const RAD = Math.PI / 180;
const DIAS_J2000 = (t: number) => t / 86_400_000 + 2440587.5 - 2451545.0;
const mod = (a: number, n: number) => ((a % n) + n) % n;

/** Altura del sol sobre el horizonte, grados (sin refracción). */
export function alturaSol(t: number, p: Punto): number {
  const d = DIAS_J2000(t);
  const M = mod(357.529 + 0.98560028 * d, 360) * RAD;
  const L = mod(280.459 + 0.98564736 * d, 360);
  const lam = (L + 1.915 * Math.sin(M) + 0.02 * Math.sin(2 * M)) * RAD;
  const eps = (23.439 - 0.00000036 * d) * RAD;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam)) / RAD;
  const dec = Math.asin(Math.sin(eps) * Math.sin(lam));
  const gmst = mod(280.46061837 + 360.98564736629 * d, 360);
  const ha = (gmst + p.lon - ra) * RAD;
  return Math.asin(Math.sin(p.lat * RAD) * Math.sin(dec) + Math.cos(p.lat * RAD) * Math.cos(dec) * Math.cos(ha)) / RAD;
}

const SINODICO = 29.530588853;

export interface Luna {
  /** 0 = nueva, 0,5 = llena, [0, 1) */
  fase: number;
  /** Fracción iluminada, 0 a 1 */
  iluminada: number;
  creciente: boolean;
  nombre: string;
  /** Próximas luna nueva y llena, ms UTC (error de unas pocas horas) */
  proximaLlena: number;
  proximaNueva: number;
}

/** Elongación Luna-Sol en grados, con los términos principales (Meeus, cap. 47 abreviado). */
function elongacion(t: number): number {
  const T = DIAS_J2000(t) / 36525;
  const D = 297.8501921 + 445267.1114034 * T;
  const M = (357.5291092 + 35999.0502909 * T) * RAD;
  const Mp = (134.9633964 + 477198.8675055 * T) * RAD;
  const F = (93.272095 + 483202.0175233 * T) * RAD;
  const Dr = D * RAD;
  const lonLuna =
    6.288774 * Math.sin(Mp) + 1.274027 * Math.sin(2 * Dr - Mp) + 0.658314 * Math.sin(2 * Dr) +
    0.213618 * Math.sin(2 * Mp) - 0.185116 * Math.sin(M) - 0.114332 * Math.sin(2 * F) +
    0.058793 * Math.sin(2 * Dr - 2 * Mp) + 0.057066 * Math.sin(2 * Dr - M - Mp) +
    0.053322 * Math.sin(2 * Dr + Mp) + 0.045758 * Math.sin(2 * Dr - M);
  const centroSol = 1.914602 * Math.sin(M) + 0.019993 * Math.sin(2 * M);
  return mod(D + lonLuna - centroSol, 360);
}

/** Próximo instante en que la elongación vale `objetivo` grados. */
function proxima(t: number, objetivo: number): number {
  let x = t + (mod(objetivo - elongacion(t), 360) / 360) * SINODICO * 86_400_000;
  for (let i = 0; i < 6; i++) {
    const dif = mod(objetivo - elongacion(x) + 180, 360) - 180;
    x += (dif / 360) * SINODICO * 86_400_000;
  }
  return x;
}

export function luna(t: number): Luna {
  const e = elongacion(t);
  const fase = e / 360;
  const nombre =
    e < 7 || e >= 353 ? 'Luna nueva' : e < 83 ? 'Creciente' : e < 97 ? 'Cuarto creciente' : e < 173 ? 'Gibosa creciente'
      : e < 187 ? 'Luna llena' : e < 263 ? 'Gibosa menguante' : e < 277 ? 'Cuarto menguante' : 'Menguante';
  return {
    fase, iluminada: (1 - Math.cos(e * RAD)) / 2, creciente: e < 180, nombre,
    proximaLlena: proxima(t, 180), proximaNueva: proxima(t, 0),
  };
}
