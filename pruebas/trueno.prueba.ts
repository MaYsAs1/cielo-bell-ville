import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Trueno, comparar, distancia, margen, transcurrido, type Medicion } from '../src/app/trueno';
import { Reloj, reloj } from '../src/nucleo/tiempo';
import { medirTrueno } from '../src/nucleo/trueno';

const MIN = 60_000;
const almacen = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 30, 5, 0), toFake: ['setInterval', 'clearInterval', 'Date', 'performance'] });
  Object.assign(reloj, new Reloj());
  vi.stubGlobal('localStorage', almacen());
  vi.stubGlobal('sessionStorage', almacen());
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const crear = () => new Trueno(vi.fn(), () => 20);

describe('medición', () => {
  it('cuenta desde el instante del toque, no desde que se atendió', () => {
    const t = crear();
    const toque = performance.now();
    vi.advanceTimersByTime(120); // la página estaba ocupada
    t.vi(toque);
    vi.advanceTimersByTime(8880);
    t.oi(performance.now());
    expect(t.fase).toBe('medido');
    expect(t.mediciones[0]!.segundos).toBeCloseTo(9, 3);
    expect(t.mediciones[0]!.km).toBeCloseTo(3.09, 2);
    expect(t.ultimo).toBe(Date.now());
  });

  it('un rebote del dedo no es un trueno', () => {
    const t = crear();
    t.vi(performance.now());
    vi.advanceTimersByTime(200);
    t.oi(performance.now());
    expect(t.fase).toBe('esperando');
    expect(t.ultimo).toBeNull();
  });

  it('otro relámpago antes del trueno empieza de nuevo', () => {
    const t = crear();
    t.vi(performance.now());
    vi.advanceTimersByTime(10_000);
    t.vi(performance.now());
    vi.advanceTimersByTime(3000);
    t.oi(performance.now());
    expect(t.mediciones).toHaveLength(1);
    expect(t.mediciones[0]!.segundos).toBeCloseTo(3, 3);
  });

  it('a los 70 s sin trueno se corta, y no toca la cuenta de 30 minutos', () => {
    const t = crear();
    t.oi(performance.now());
    const antes = t.ultimo;
    vi.advanceTimersByTime(MIN);
    t.vi(performance.now());
    vi.advanceTimersByTime(69_900);
    expect(t.fase).toBe('esperando');
    vi.advanceTimersByTime(300);
    expect(t.fase).toBe('sin-trueno');
    expect(t.mediciones).toHaveLength(0);
    expect(t.ultimo).toBe(antes);
  });

  it('cancelar descarta', () => {
    const t = crear();
    t.vi(performance.now());
    vi.advanceTimersByTime(3000);
    t.cerrar();
    expect([t.fase, t.relampago, t.ultimo]).toEqual([null, null, null]);
  });

  it('si el reloj fijo se frenó con la pantalla apagada, vale la hora', () => {
    expect(transcurrido({ fijo: 0, hora: 0 }, { fijo: 3000, hora: 3010 })).toBe(3000);
    expect(transcurrido({ fijo: 0, hora: 0 }, { fijo: 3000, hora: 40_000 })).toBe(40_000);
    // La hora corrida hacia atrás no arruina la medición
    expect(transcurrido({ fijo: 0, hora: 0 }, { fijo: 3000, hora: -5000 })).toBe(3000);
  });
});

describe('cuenta de 30 minutos', () => {
  it('«Oí un trueno» solo la reinicia', () => {
    const t = crear();
    t.oi(performance.now());
    vi.advanceTimersByTime(10 * MIN);
    expect(t.restante()).toBe(20 * MIN);
    t.oi(performance.now());
    expect(t.restante()).toBe(30 * MIN);
    expect([t.fase, t.mediciones.length]).toEqual([null, 0]);
  });

  it('sobrevive a recargar la página', () => {
    reloj.fijar(Date.now());
    crear().oi(performance.now());
    vi.advanceTimersByTime(12 * MIN);
    const t = crear();
    expect(t.restante()).toBe(18 * MIN);
    // y sigue andando sola
    vi.advanceTimersByTime(18 * MIN);
    expect(t.anuncio).toMatch(/Pasaron 30 minutos desde el último trueno que marcaste/);
  });

  /** Le corrigen la hora al teléfono, sin que pase el tiempo */
  const corregir = (min: number) => vi.setSystemTime(Date.now() + min * MIN);
  it('si le corrigen la hora al teléfono, la cuenta no se acorta ni se alarga', () => {
    for (const min of [10, -10]) {
      const real = Date.now() + min * MIN;
      reloj.fijar(real); // el teléfono está mal por `min`
      const t = crear();
      t.oi(performance.now());
      vi.advanceTimersByTime(5 * MIN);
      corregir(min);
      reloj.fijar(real + 5 * MIN);
      expect(t.restante()! / MIN).toBeCloseTo(25, 1);
      // y tampoco si justo después se recarga
      expect(crear().restante()! / MIN).toBeCloseTo(25, 1);
      t.borrarCuenta();
      Object.assign(reloj, new Reloj());
    }
  });
  it('corregir un teléfono atrasado no da la cuenta por cumplida, tampoco hasta que contesta el servidor', () => {
    for (const quien of ['servidor', 'satélite'] as const) {
      Object.assign(reloj, new Reloj());
      const real0 = Date.now() + 60 * MIN, p0 = performance.now(), real = () => real0 + performance.now() - p0;
      quien === 'servidor' ? reloj.fijar(real()) : reloj.ajustar(real() - 20_000, true);
      const t = crear(); // atrasa 60
      t.oi(performance.now());
      vi.advanceTimersByTime(5 * MIN);
      corregir(60);
      vi.advanceTimersByTime(2000);
      expect(t.restante()! / MIN, quien).toBeCloseTo(25, 0);
      expect(t.anuncio).not.toMatch(/Pasaron 30/);
      quien === 'servidor' ? reloj.fijar(real()) : reloj.ajustar(real() - 20_000, true);
      expect(Math.abs(t.restante()! / MIN - 25), quien).toBeLessThan(quien === 'servidor' ? 0.1 : 0.6);
      vi.advanceTimersByTime(26 * MIN);
      expect(t.anuncio).toMatch(/Pasaron 30/);
      t.borrarCuenta();
    }
  });
  it('si lo corrigen con la página cerrada, al abrir no dice que ya pasaron; y si parecía cumplida, sigue', () => {
    const real0 = Date.now() + 60 * MIN, p0 = performance.now(), real = () => real0 + performance.now() - p0;
    reloj.fijar(real());
    crear().oi(performance.now());
    vi.advanceTimersByTime(5 * MIN);
    corregir(60);
    Object.assign(reloj, new Reloj());
    const t = crear();
    expect(t.restante()! / MIN).toBeGreaterThan(24.9);
    reloj.fijar(real());
    t.revisar();
    expect(t.restante()! / MIN).toBeCloseTo(25, 1);
    // Una marca vieja sin atraso anotado: parece cumplida hasta que contesta el servidor
    localStorage.setItem('ultimo-trueno', JSON.stringify({ pared: Date.now() - 60 * MIN, real: real() - 5 * MIN, atraso: 0 }));
    Object.assign(reloj, new Reloj());
    const u = crear();
    expect(u.restante()).toBe(0);
    reloj.fijar(real());
    u.revisar();
    expect(u.restante()! / MIN).toBeCloseTo(25, 1);
    vi.advanceTimersByTime(25.1 * MIN);
    expect(u.anuncio).toMatch(/Pasaron 30/);
  });
  it('con el teléfono dormido el tiempo pasa igual', () => {
    reloj.fijar(Date.now());
    const t = crear();
    t.oi(performance.now());
    corregir(20); // el cronómetro se frenó 20 min
    // Unos segundos espera a que alguien diga si durmió; sin señal, lo da por dormido
    expect(t.restante()).toBe(30 * MIN);
    vi.advanceTimersByTime(6000);
    expect(t.restante()).toBe(10 * MIN - 6000);
    reloj.fijar(Date.now());
    expect(t.restante()).toBe(10 * MIN - 6000);
  });
  it('sin haber podido comprobar la hora, un salto no se cuenta: pudo ser una corrección', () => {
    const t = crear(); // sin conexión: nadie dijo si anda bien
    t.oi(performance.now());
    vi.advanceTimersByTime(5 * MIN);
    corregir(60);
    vi.advanceTimersByTime(MIN);
    expect(t.restante()! / MIN).toBeCloseTo(24, 1);
    reloj.fijar(Date.now());
    vi.advanceTimersByTime(MIN);
    expect(t.restante()! / MIN).toBeCloseTo(23, 1);
    expect(t.anuncio).not.toMatch(/Pasaron 30/);
    vi.advanceTimersByTime(23.1 * MIN);
    expect(t.anuncio).toMatch(/Pasaron 30/);
  });
  it('si adelantan un teléfono en hora, el servidor lo aclara antes de que se dé por cumplida', () => {
    const real0 = Date.now(), p0 = performance.now(), real = () => real0 + performance.now() - p0;
    reloj.fijar(real());
    const t = crear();
    t.oi(performance.now());
    vi.advanceTimersByTime(5 * MIN);
    corregir(60);
    vi.advanceTimersByTime(3000);
    expect(t.anuncio).not.toMatch(/Pasaron 30/);
    reloj.fijar(real());
    vi.advanceTimersByTime(MIN);
    expect(t.restante()! / MIN).toBeCloseTo(24, 0);
    expect(t.anuncio).not.toMatch(/Pasaron 30/);
  });
  it('sin servidor, una marca que quedó en el futuro cuenta desde que se abrió la página', () => {
    crear().oi(performance.now());
    corregir(-60);
    Object.assign(reloj, new Reloj());
    const t = crear();
    expect(t.restante()).toBe(30 * MIN);
    vi.advanceTimersByTime(12 * MIN);
    expect(t.restante()).toBe(18 * MIN);
  });

  it('al cumplirse lo dice una vez y nunca habla de seguridad', () => {
    const t = crear();
    t.oi(performance.now());
    vi.advanceTimersByTime(30 * MIN);
    expect(t.restante()).toBe(0);
    expect(t.anuncio).toMatch(/Mirá también los rayos/);
    expect(t.anuncio).not.toMatch(/segur|peligro|salir/i);
  });

  it('una marca de otro día se olvida; un valor roto también', () => {
    crear().oi(performance.now());
    vi.setSystemTime(Date.now() + 5 * 60 * MIN);
    expect(crear().restante()).toBeNull();
    for (const v of ['{"x', '5', '"x"', '{}']) {
      localStorage.setItem('ultimo-trueno', v);
      expect(crear().restante()).toBeNull();
    }
  });

  it('borrar', () => {
    const t = crear();
    t.oi(performance.now());
    t.borrarCuenta();
    expect(t.restante()).toBeNull();
    expect(crear().restante()).toBeNull();
  });
});

describe('textos', () => {
  it('distancias', () => {
    expect([0.04, 0.31, 0.97, 2.46, 9.96, 14.4].map(distancia)).toEqual(['100 m', '300 m', '1,0 km', '2,5 km', '10 km', '14 km']);
    expect(margen(medirTrueno(0, 7300)!)).toBe('entre 2,3 km y 2,7 km');
    expect(margen(medirTrueno(0, 600)!)).toBe('a menos de 400 m');
  });

  const serie = (...km: number[]) => km.map((k, i): Medicion => ({ ...medirTrueno(0, k * 2914)!, hora: Date.now() - i * 4 * MIN, tC: 20 }));
  it('compara con prudencia', () => {
    expect(comparar(serie(3))).toBeNull();
    expect(comparar(serie(3, 8))).toMatch(/más cerca que el anterior: puede que/);
    expect(comparar(serie(12, 6, 5))).toMatch(/más lejos que los anteriores: puede que.*puede caer cerca igual/);
    expect(comparar(serie(6, 6.5))).toMatch(/misma distancia/);
    for (const s of [serie(3, 8), serie(12, 6), serie(6, 6.5)]) expect(comparar(s)).toMatch(/pista/);
  });
  it('no compara con mediciones de hace más de media hora', () => {
    const [a, b] = serie(3, 8);
    expect(comparar([a!, { ...b!, hora: b!.hora - 31 * MIN }])).toBeNull();
  });
});
