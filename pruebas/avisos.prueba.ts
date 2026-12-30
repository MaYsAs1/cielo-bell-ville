import { describe, expect, it, vi } from 'vitest';
import { Reloj, reloj } from '../src/nucleo/tiempo';
import { Avisos, MEMORIA_VACIA, decidir, type Aviso, type Memoria } from '../src/app/avisos';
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
    avisos.push(...r.avisos.map((a) => ({ ...a, m })));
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
    expect(a[0]!.titulo).toBe('Hubo rayos a unos 15 km cerca de la 01:50');
  });
  it('si vuelven apenas pasada la media hora, avisa: las ventanas se corren con cada dato', () => {
    // Un rayo a 4 km en el minuto `s`, y otra tormenta a 6 km desde `pausa` minutos después. Un dato por minuto
    for (const s of [5.2, 7.9]) for (const pausa of [30, 31, 32, 33, 34, 35, 40]) {
      const rayos = [s, ...Array.from({ length: 40 }, (_, i) => s + pausa + i / 2)];
      let mem: Memoria = { ...MEMORIA_VACIA };
      const avisados: number[] = [];
      for (let m = 0; m < 60; m++) {
        const t = T0 + m * MIN;
        const ventanas = Array.from({ length: 6 }, (_, i): Ventana => {
          const fin = t - i * 5 * MIN, inicio = fin - 5 * MIN, hay = rayos.filter((r) => T0 + r * MIN > inicio && T0 + r * MIN <= fin);
          const km = hay.includes(s) && hay.length === 1 ? 4 : 6;
          return { inicio, fin, celdas: [], cobertura: 1, cercano: hay.length ? { km, rumbo: 180, punto: destino(BELL_VILLE, 180, km) } : null };
        });
        const r = decidir(mem, evaluar({ origen: 'crudo', fin: t, radioKm: 300, ventanas }, t), t);
        mem = r.memoria;
        if (r.avisos.length) avisados.push(m);
      }
      expect(avisados.length, `pausa ${pausa}`).toBe(2);
      expect(avisados[1]! - (s + pausa), `pausa ${pausa}`).toBeLessThan(2);
    }
  });
  it('si vuelven a menos de 10 km después de media hora, avisa aunque nunca se hayan ido del todo', () => {
    expect(resumen(correr(80, (m) => (m < 5 || m >= 60 ? 6 : 20), 0))).toEqual([[0, 'encima'], [60, 'encima']]);
  });
  it('un rayo cerca que se perdió durante un corte se avisa en pasado, aunque los de ahora estén lejos', () => {
    const a = correr(40, (m) => (m === 0 ? 60 : m < 25 ? undefined : m < 27 ? 35 : 35), 0);
    expect(resumen(a)).toEqual([[11, 'sin-dato']]);
    // La historia que llega al volver trae uno a 4 km de hace 12 minutos
    const v = [35, 33, 4, 12, 50, 60].map((km, i): Ventana => ({ inicio: T0 - (i + 1) * 5 * MIN, fin: T0 - i * 5 * MIN, celdas: [], cobertura: 1, cercano: { km, rumbo: 180, punto: destino(BELL_VILLE, 180, km) } }));
    const { avisos } = decidir({ ...MEMORIA_VACIA, sinDatoDesde: T0 - 25 * MIN, avisadoSinDato: true }, evaluar({ origen: 'crudo', fin: T0, radioKm: 300, ventanas: v }, T0), T0);
    expect(avisos.map((x) => x.titulo)).toEqual(['Hubo rayos a menos de 10 km cerca de la 01:50']);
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
    // Al volver, si sigue habiendo rayos, se avisa de nuevo: lo último que se había oído era "sin datos"
    expect(resumen(correr(60, (m) => (m > 10 && m < 35 ? undefined : 20), 0))).toEqual([[0, 'cerca'], [21, 'sin-dato'], [35, 'cerca']]);
    expect(resumen(correr(60, (m) => (m > 10 && m < 35 ? undefined : m < 35 ? 5 : 60), 0))).toEqual([[0, 'encima'], [21, 'sin-dato']]);
  });
  it('cuenta desde el último dato, no desde que la página lo da por viejo', () => {
    const a = correr(60, (m) => (m === 0 ? null : undefined));
    expect(resumen(a)).toEqual([[11, 'sin-dato']]);
    expect(a[0]!.texto).toMatch(/^Desde las 02:00 no se sabe/);
  });
  it('recién abierta o despierta no dice que se quedó sin datos: todavía no tuvo tiempo de pedirlos', () => {
    const viejo = evaluar(null, T0);
    const m: Memoria = { ...MEMORIA_VACIA, sinDatoDesde: T0 - 50 * MIN };
    const r = decidir(m, viejo, T0, true);
    expect(r.avisos).toEqual([]);
    // y no lo da por dicho
    expect(decidir(r.memoria, viejo, T0 + MIN).avisos.map((a) => a.tipo)).toEqual(['sin-dato']);
  });
  it('si faltan datos y a la vez hay rayos cerca, se dicen las dos cosas', () => {
    const v: Ventana = { inicio: T0 - 5 * MIN, fin: T0, celdas: [], cobertura: 1, cercano: { km: 7, rumbo: 180, punto: destino(BELL_VILLE, 180, 7) } };
    const t = T0 + 12 * MIN;
    expect(decidir(MEMORIA_VACIA, evaluar({ origen: 'crudo', fin: T0, radioKm: 300, ventanas: [v] }, t), t).avisos.map((a) => a.tipo)).toEqual(['encima', 'sin-dato']);
  });
  it('si se corta de nuevo, avisa de nuevo', () => {
    expect(resumen(correr(200, (m) => (m === 0 || m === 90 ? null : undefined)))).toEqual([[11, 'sin-dato'], [101, 'sin-dato']]);
  });
});

it('al despertar un teléfono atrasado no dice que se quedó sin datos: todavía no los pidió', async () => {
  vi.stubGlobal('document', { addEventListener: () => {}, hidden: false });
  vi.stubGlobal('window', {});
  vi.useFakeTimers({ now: T0 - 60 * MIN, toFake: ['Date', 'performance'] });
  try {
    Object.assign(reloj, new Reloj());
    reloj.fijar(T0);
    const a = new Avisos(() => {});
    await a.prender(true);
    const lejos = (fin: number) => evaluar({ origen: 'crudo', fin, radioKm: 300, ventanas: Array.from({ length: 6 }, (_, i): Ventana => ({ inicio: fin - (i + 1) * 5 * MIN, fin: fin - i * 5 * MIN, celdas: [], cobertura: 1, cercano: null })) }, reloj.ahora());
    a.revisar(lejos(T0), reloj.ahora());
    vi.setSystemTime(Date.now() + 40 * MIN);
    a.revisar(lejos(T0), reloj.ahora());
    expect(a.visibles).toEqual([]);
    // Si pasado el minuto y medio sigue sin haber dato, sí
    vi.advanceTimersByTime(2 * MIN);
    a.revisar(lejos(T0), reloj.ahora());
    expect(a.visibles.map((q) => q.tipo)).toEqual(['sin-dato']);
  } finally { vi.useRealTimers(); vi.unstubAllGlobals(); Object.assign(reloj, new Reloj()); }
});

describe('el cartel', () => {
  const con = (km: number | null, fin: number, ahora: number) => evaluar({ origen: 'crudo', fin, radioKm: 300, ventanas: Array.from({ length: 6 }, (_, i): Ventana => ({ inicio: fin - (i + 1) * 5 * MIN, fin: fin - i * 5 * MIN, celdas: [], cobertura: 1, cercano: km === null ? null : { km, rumbo: 180, punto: destino(BELL_VILLE, 180, km) } })) }, ahora);
  it('el de rayos queda hasta que alguien lo cierra, aunque se corte el dato y vuelva', async () => {
    vi.stubGlobal('document', { addEventListener: () => {}, hidden: false });
    vi.stubGlobal('window', {});
    vi.useFakeTimers({ now: T0, toFake: ['Date', 'performance'] });
    try {
      const a = new Avisos(() => {});
      await a.prender(true);
      let ahora = T0;
      const pasa = (min: number, km: number | null, atraso = 0) => { vi.advanceTimersByTime(min * MIN); ahora += min * MIN; a.revisar(con(km, ahora - atraso * MIN, ahora), ahora); return a.visibles.map((q) => q.tipo); };
      expect(pasa(0, 4)).toEqual(['encima']);
      for (let i = 1; i < 11; i++) pasa(1, 4, i);
      expect(pasa(1, 4, 11)).toEqual(['encima', 'sin-dato']);
      expect(pasa(1, 60)).toEqual(['encima']);
      a.cerrar();
      expect(a.visibles).toEqual([]);
      a.probar();
      expect(a.visibles.map((q) => q.tipo)).toEqual(['prueba']);
    } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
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
