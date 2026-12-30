import { describe, expect, it } from 'vitest';
import { MEMORIA_VACIA, decidir, type Aviso, type Memoria } from '../src/app/avisos';
import type { DatosRayos, Ventana } from '../src/fuentes/rayos';
import { evaluar } from '../src/nucleo/estado';
import { BELL_VILLE, destino } from '../src/nucleo/geo';

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 30, 5, 0);

/**
 * Pasa una historia por `evaluar` y `decidir`, minuto a minuto, como en la página.
 * @param rayo distancia del rayo más cercano en el minuto m; null = sin rayos; undefined = la fuente no responde
 */
function correr(minutos: number, rayo: (m: number) => number | null | undefined, desde = -60) {
  let memoria: Memoria = { ...MEMORIA_VACIA };
  const avisos: (Aviso & { m: number })[] = [];
  let dato: DatosRayos | null = null;
  for (let m = 0; m <= minutos; m++) {
    const ahora = T0 + m * MIN;
    if (rayo(m) !== undefined) {
      dato = {
        origen: 'crudo', fin: ahora, radioKm: 300,
        ventanas: Array.from({ length: 7 }, (_, i): Ventana => {
          const kms = Array.from({ length: 5 }, (_, j) => m - i * 5 - j).filter((q) => q >= desde).map(rayo).filter((k): k is number => typeof k === 'number');
          const km = kms.length ? Math.min(...kms) : null;
          return { inicio: ahora - (i + 1) * 5 * MIN, fin: ahora - i * 5 * MIN, celdas: [], cobertura: 1, cercano: km === null ? null : { km, rumbo: 180, punto: destino(BELL_VILLE, 180, km) } };
        }),
      };
    }
    const r = decidir(memoria, evaluar(dato, ahora), ahora);
    memoria = r.memoria;
    if (r.aviso) avisos.push({ ...r.aviso, m });
  }
  return avisos;
}
const resumen = (a: ReturnType<typeof correr>) => a.map((x) => [x.m, x.tipo]);

describe('cuándo avisar', () => {
  it('al entrar a menos de 30 km, una sola vez', () => {
    const a = correr(60, (m) => (m < 10 ? 45 : 22), 0);
    expect(resumen(a)).toEqual([[10, 'cerca']]);
    expect(a[0]!.titulo).toMatch(/^Rayos a unos 20 km al sur/);
    expect(a[0]!.texto).toMatch(/Dato del satélite de las 02:10/);
  });
  it('de nuevo si pasa a menos de 10 km, y no por ir y venir', () => {
    expect(resumen(correr(60, (m) => (m < 5 ? 60 : m < 20 ? 22 : m % 10 < 5 ? 7 : 18), 0))).toEqual([[5, 'cerca'], [20, 'encima']]);
  });
  it('si aparece directamente encima, un solo aviso', () => {
    expect(resumen(correr(30, (m) => (m < 5 ? null : 4), 0))).toEqual([[5, 'encima']]);
  });
  it('si vuelve antes de 30 min no repite; después de 30 min sin rayos cerca, sí', () => {
    // Rayos en los minutos 0 a 5; vuelven a los 25 y paran a los 26
    expect(resumen(correr(27, (m) => (m <= 5 || m >= 25 ? 20 : null), 0))).toEqual([[0, 'cerca']]);
    expect(resumen(correr(60, (m) => (m <= 5 || m >= 50 ? 20 : 80), 0))).toEqual([[0, 'cerca'], [50, 'cerca']]);
  });
  it('cuando se van no avisa nada', () => {
    expect(correr(180, (m) => (m < 1 ? 20 : null), 0)).toHaveLength(1);
    expect(correr(180, () => null)).toEqual([]);
    expect(correr(180, () => 35)).toEqual([]);
  });
  it('si la página estuvo suspendida y los rayos fueron hace un rato, lo dice en pasado', () => {
    const a = correr(0, (m) => (m === -12 ? 14 : null));
    expect(resumen(a)).toEqual([[0, 'cerca']]);
    expect(a[0]!.titulo).toBe('Hubo rayos a unos 15 km hace un rato');
  });
});

describe('sin datos', () => {
  it('avisa a los 10 min, una vez, y nunca dice que no hay rayos', () => {
    const a = correr(60, () => undefined);
    expect(resumen(a)).toEqual([[11, 'sin-dato']]);
    expect(a[0]!.titulo).toBe('Me quedé sin datos de rayos');
    expect(a[0]!.texto).toMatch(/^Desde las 02:00 no se sabe/);
  });
  it('un corte corto no molesta; uno largo se avisa y no hace olvidar lo que ya avisó', () => {
    expect(resumen(correr(60, (m) => (m > 10 && m < 20 ? undefined : 20), 0))).toEqual([[0, 'cerca']]);
    expect(resumen(correr(60, (m) => (m > 10 && m < 35 ? undefined : 20), 0))).toEqual([[0, 'cerca'], [21, 'sin-dato']]);
  });
  it('cuenta desde el último dato, no desde que la página lo da por viejo', () => {
    const a = correr(60, (m) => (m === 0 ? null : undefined));
    expect(resumen(a)).toEqual([[11, 'sin-dato']]);
    expect(a[0]!.texto).toMatch(/^Desde las 02:00 no se sabe/);
  });
  it('si se corta de nuevo, avisa de nuevo', () => {
    expect(resumen(correr(200, (m) => (m === 0 || m === 90 ? null : undefined)))).toEqual([[11, 'sin-dato'], [101, 'sin-dato']]);
  });
});

it('ningún aviso dice ni insinúa que pasó el peligro', () => {
  const todos = [
    ...correr(120, (m) => (m < 20 ? 25 : m < 30 ? 5 : m < 50 ? 28 : null)),
    ...correr(60, () => undefined), ...correr(0, (m) => (m === -12 ? 14 : null)),
  ];
  expect(todos.length).toBeGreaterThan(3);
  for (const a of todos) expect(`${a.titulo} ${a.texto}`).not.toMatch(/segur|ya pas|termin|tranquil|sin rayos|podés salir|se fue/i);
});
