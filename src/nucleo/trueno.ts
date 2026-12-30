/** Calculadora de trueno y cuenta regresiva de 30 minutos. */

/** Velocidad del sonido en el aire, m/s, según la temperatura en °C. */
export const velocidadSonido = (tC = 20) => 331.3 * Math.sqrt(1 + tC / 273.15);

/** El trueno rara vez se oye a más de unos 20 a 25 km. */
export const MAX_SEGUNDOS_CREIBLE = 70;
export const ESPERA_MS = 30 * 60_000;

export interface MedicionTrueno {
  segundos: number;
  km: number;
  /** Error por la reacción del dedo (±0,5 s en total), km. */
  errorKm: number;
  creible: boolean;
  peligro: 'inmediato' | 'cerca' | 'lejos';
}

export function medirTrueno(relampago: number, trueno: number, tC = 20): MedicionTrueno | null {
  const segundos = (trueno - relampago) / 1000;
  if (!(segundos >= 0)) return null;
  const v = velocidadSonido(tC) / 1000;
  const km = segundos * v;
  return {
    segundos, km, errorKm: 0.5 * v, creible: segundos <= MAX_SEGUNDOS_CREIBLE,
    peligro: km <= 3 ? 'inmediato' : km <= 10 ? 'cerca' : 'lejos',
  };
}

/** Milisegundos que faltan para cumplir 30 min sin truenos. 0 = ya pasaron. */
export const restanteEspera = (ultimoTrueno: number, ahora: number) => Math.min(ESPERA_MS, Math.max(0, ultimoTrueno + ESPERA_MS - ahora));

export function relojito(ms: number): string {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
