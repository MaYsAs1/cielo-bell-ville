/** Índice de tormenta propio, de 0 a 100. La fórmula se muestra en la página: si cambia acá, cambia allá. */

export interface EntradaIndice {
  /** J/kg */
  cape: number | null;
  /** °C; negativo = inestable */
  indiceLevantamiento: number | null;
  /** J/kg; se usa en valor absoluto */
  inhibicion: number | null;
  /** Ráfaga máxima, km/h */
  rafaga: number | null;
  /** % */
  probLluvia: number | null;
  /** Distancia al rayo más cercano de los últimos 30 min, km. Infinity = dato bueno, sin rayos. null = FALTA el dato. */
  rayoKm: number | null;
}

export interface Factor {
  id: keyof EntradaIndice;
  nombre: string;
  /** Regla en palabras, tal como se muestra. */
  regla: string;
  maximo: number;
  /** null = falta el dato */
  aporte: number | null;
  valor: number | null;
}

export interface Indice {
  /** Suma de los aportes disponibles, redondeada. null si no hay ninguno. */
  total: number | null;
  /** Suma de los máximos de los factores con dato: 100 si no falta nada. */
  sobre: number;
  completo: boolean;
  factores: Factor[];
  nivel: { nombre: string; desde: number } | null;
}

const rampa = (x: number, desde: number, hasta: number) => Math.min(1, Math.max(0, (x - desde) / (hasta - desde)));

export const NIVELES_INDICE = [
  { desde: 0, nombre: 'Bajo' },
  { desde: 25, nombre: 'Moderado' },
  { desde: 45, nombre: 'Alto' },
  { desde: 65, nombre: 'Muy alto' },
  { desde: 85, nombre: 'Extremo' },
] as const;

export function calcularIndice(e: EntradaIndice): Indice {
  const con = (v: number | null, f: (x: number) => number) => (v === null || Number.isNaN(v) ? null : f(v));
  const factores: Factor[] = [
    { id: 'cape', nombre: 'Energía (CAPE)', regla: '0 a 2.500 J/kg', maximo: 25, valor: e.cape, aporte: con(e.cape, (v) => 25 * rampa(v, 0, 2500)) },
    { id: 'indiceLevantamiento', nombre: 'Inestabilidad (índice de levantamiento)', regla: '0 a −8 °C', maximo: 15, valor: e.indiceLevantamiento, aporte: con(e.indiceLevantamiento, (v) => 15 * rampa(-v, 0, 8)) },
    {
      id: 'inhibicion', nombre: 'Falta de tapa (inhibición)', regla: '200 a 0 J/kg, y solo si hay energía', maximo: 10, valor: e.inhibicion,
      // Sin CAPE no hay nada que tapar: un día estable no tiene que sumar por "no tener tapa".
      aporte: e.cape === null ? null : con(e.inhibicion, (v) => 10 * (1 - rampa(Math.abs(v), 0, 200)) * rampa(e.cape!, 0, 500)),
    },
    { id: 'probLluvia', nombre: 'Probabilidad de lluvia', regla: '0 a 100 %', maximo: 15, valor: e.probLluvia, aporte: con(e.probLluvia, (v) => 15 * rampa(v, 0, 100)) },
    { id: 'rafaga', nombre: 'Ráfagas', regla: '40 a 90 km/h', maximo: 10, valor: e.rafaga, aporte: con(e.rafaga, (v) => 10 * rampa(v, 40, 90)) },
    { id: 'rayoKm', nombre: 'Rayos cerca', regla: '100 a 10 km, con el más cercano de los últimos 30 minutos', maximo: 25, valor: e.rayoKm, aporte: con(e.rayoKm, (v) => 25 * (1 - rampa(v, 10, 100))) },
  ];
  const conDato = factores.filter((f) => f.aporte !== null);
  const sobre = conDato.reduce((s, f) => s + f.maximo, 0);
  const total = conDato.length ? Math.round(conDato.reduce((s, f) => s + f.aporte!, 0)) : null;
  return {
    total, sobre, completo: conDato.length === factores.length, factores,
    nivel: total === null ? null : [...NIVELES_INDICE].reverse().find((n) => total >= n.desde)!,
  };
}
