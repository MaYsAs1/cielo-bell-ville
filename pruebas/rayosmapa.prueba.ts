import { describe, expect, it } from 'vitest';
import { Historia, ratoVivo } from '../src/app/historia';
import type { DatosRayos, Ventana } from '../src/fuentes/rayos';
import { BELL_VILLE, distanciaKm } from '../src/nucleo/geo';
import { MIN } from '../src/nucleo/tiempo';
import { leerRadar, invertir, urlRadar } from '../src/mapa/radar';
import { TRAMOS, enElMapa, tramoDe } from '../src/mapa/rayos';

const T = Date.UTC(2030, 0, 2, 18);
const v = (fin: number, o: Partial<Ventana> = {}): Ventana => ({ inicio: fin - 5 * MIN, fin, celdas: [], cercano: null, cobertura: 1, ...o });
const datos = (fin: number, n = 6, o: Partial<Ventana> = {}): DatosRayos => ({ origen: 'crudo', fin, radioKm: 300, ventanas: Array.from({ length: n }, (_, k) => v(fin - k * 5 * MIN, o)) });

describe('rayos de ahora en el mapa', () => {
  it('con los 30 minutos completos no falta nada', () => expect(ratoVivo(datos(T), null, false, T + MIN)).toMatchObject({ falta: null, cargando: false, inicio: T - 30 * MIN, fin: T }));
  it('si falta una parte lo dice, y mientras baja también', () => {
    expect(ratoVivo(datos(T, 1), null, false, T).falta).toBe('parte');
    expect(ratoVivo(datos(T, 1), null, true, T)).toMatchObject({ falta: 'parte', cargando: true });
    expect(ratoVivo(datos(T, 6, { cobertura: 0.4 }), null, false, T).falta).toBe('parte');
    // Un pedido de rutina, con todo ya puesto, no es estar bajando
    expect(ratoVivo(datos(T), null, true, T).cargando).toBe(false);
  });
  it('un dato viejo no se muestra como actual', () => {
    const r = ratoVivo(datos(T), null, false, T + 45 * MIN);
    expect(r).toMatchObject({ falta: 'todo', ventanas: [] });
    expect(r.motivo).toMatch(/hace 45 min/);
  });
  it('sin dato, dice por qué', () => expect(ratoVivo(null, 'No se pudo llegar a la fuente.', false, T)).toMatchObject({ falta: 'todo', motivo: 'No se pudo llegar a la fuente.' }));
});

describe('rayos de antes en el mapa', () => {
  const con = (vivo: DatosRayos | null, trae: (s: number) => Ventana = (s) => v(s + 5 * MIN)) => {
    const pedidas: number[] = [];
    const h = new Historia(() => {}, () => vivo, async (xs, avance) => { for (const s of xs) { pedidas.push(s); avance(trae(s)); } });
    return { h, pedidas };
  };
  it('baja las seis imágenes de esos 30 minutos, una sola vez', async () => {
    const { h, pedidas } = con(datos(T)), t = T - 90 * MIN;
    expect(h.en(t)).toMatchObject({ falta: 'todo', cargando: true });
    await h.pedir(t);
    expect(pedidas).toHaveLength(6);
    const r = h.en(t);
    expect(r).toMatchObject({ falta: null, cargando: false });
    expect(Math.abs(r.fin! - t)).toBeLessThanOrEqual(4 * MIN);
    expect(r.inicio! - t).toBeGreaterThanOrEqual(-34 * MIN);
    await h.pedir(t);
    expect(pedidas).toHaveLength(6);
  });
  it('lo que ya está en vivo no se vuelve a bajar', async () => {
    const { h, pedidas } = con(datos(T)), t = T - 10 * MIN;
    await h.pedir(t);
    expect(pedidas.length).toBeLessThanOrEqual(3);
    expect(pedidas.every((s) => s + 5 * MIN <= T - 28 * MIN)).toBe(true);
    const r = h.en(t);
    expect(r.falta).toBeNull();
    for (let i = 1; i < r.ventanas.length; i++) expect(Math.abs(r.ventanas[i]!.fin - r.ventanas[i - 1]!.inicio)).toBeLessThanOrEqual(2 * MIN);
  });
  it('en la animación alcanza con los 5 minutos de cada cuadro', async () => {
    const { h, pedidas } = con(datos(T));
    await h.pedir(T - 90 * MIN, 5);
    expect(pedidas).toHaveLength(1);
    expect(h.en(T - 90 * MIN, 5).falta).toBeNull();
  });
  it('una imagen que no llegó es un dato que falta, no «sin rayos»', async () => {
    const { h, pedidas } = con(null, (s) => v(s + 5 * MIN, { cobertura: 0 })), t = T - 90 * MIN;
    await h.pedir(t, 30, Date.now());
    expect(h.en(t)).toMatchObject({ falta: 'todo', cargando: false, motivo: 'NOAA no tiene publicada esa hora.' });
    await h.pedir(t, 30, Date.now());
    expect(pedidas).toHaveLength(6);
    await h.pedir(t, 30, Date.now() + 2 * MIN);
    expect(pedidas).toHaveLength(12);
  });
});

describe('cómo se dibujan', () => {
  it('el color dice hace cuánto fue', () => {
    expect([0, 9, 10, 19, 20, 29, 80].map((m) => tramoDe(T - m * MIN, T))).toEqual([0, 0, 1, 1, 2, 2, 2]);
    expect(TRAMOS.map((x) => x.hasta)).toEqual([10, 20, 30]);
  });
  it('cada celda va a su lugar, también las de más de 300 km', () => {
    const r = enElMapa([v(T, { celdas: [{ e: 0, n: 100, peso: 1 }], lejos: [{ e: 700, n: 0, peso: 1 }] })], T);
    expect(r.map((q) => Math.round(distanciaKm(BELL_VILLE, q)))).toEqual([100, 700]);
    expect(r[0]!.lat).toBeGreaterThan(BELL_VILLE.lat);
    expect(r[1]!.lon).toBeGreaterThan(BELL_VILLE.lon);
  });
});

describe('radar regional', () => {
  const j = { host: 'https://tilecache.rainviewer.com', radar: { past: [{ time: T / 1000, path: '/v2/radar/abc123' }, { time: T / 1000 - 600, path: '/v2/radar/def456' }] } };
  it('lee las horas publicadas, de la más vieja a la más nueva', () => {
    const r = leerRadar(j);
    expect(r.horas.map((h) => h.t)).toEqual([T - 10 * MIN, T]);
    expect(urlRadar(r, T)).toBe('https://tilecache.rainviewer.com/v2/radar/abc123/256/{z}/{x}/{y}/2/1_1.png');
    expect(urlRadar(r, T + 1)).toBeNull();
  });
  it('si contesta otra cosa, lo dice', () => {
    for (const x of [null, {}, { ...j, host: 'https://otro.com' }, { ...j, radar: { past: [] } }, { ...j, radar: { past: [{ time: 'x', path: '../' }] } }]) expect(() => leerRadar(x)).toThrow();
  });
  it('pinta de gris donde no hay radar y sabe dónde sí', () => {
    const d = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 0]), hay = invertir(d);
    expect([hay[3], hay[7]]).toEqual([0, 255]);
    expect(d[3]).toBeGreaterThan(100);
    expect(d[7]).toBe(0);
    expect(d[0]).toBeGreaterThan(100);
  });
});
