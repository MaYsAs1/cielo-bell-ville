import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MODELOS, leerAire, leerEnsamble, leerModelos, URL_AIRE, URL_ENSAMBLE, URL_MODELOS, type ModeloId } from '../src/fuentes/extras';
import { acumulada, acuerdo, ventana, type SeriesModelo } from '../src/nucleo/acuerdo';
import { contornoLuna, franjaUV, nombreAQI, nombreUV } from '../src/nucleo/escalas';
import { P_TEMP, casillero, casillerosDe, climatologia, codificar, decodificar, epoca, p50, posicion, rareza, type DiaHistorico, type NormalTemp } from '../src/nucleo/normal';
import { cuantasPasan, percentil, rango } from '../src/nucleo/percentiles';
import { HORA, MIN } from '../src/nucleo/tiempo';
import { colores, contraste } from '../src/ui/color';
import { TINTAS_EXTRA, TRAZO, cuando, deA, enumerar, inicioDia, momento } from '../src/ui/extras';
import { fraseUV } from '../src/ui/extras-cielo';
import { enPalabras, resumir } from '../src/ui/extras-ensamble';
import { ausentes, lineas } from '../src/ui/extras-modelos';
import { frase, fraseLluvia } from '../src/ui/extras-normal';

const leer = (f: string) => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));
/** Hora de las muestras reales: 30/12/2026, 03:46 de Córdoba */
const AHORA = Date.UTC(2026, 11, 30, 6, 46);
const H0 = Date.UTC(2026, 11, 30, 6);

describe('percentiles', () => {
  it('interpola como numpy', () => {
    expect([0, 10, 25, 50, 90, 100].map((p) => percentil([4, 1, 3, 2], p))).toEqual([1, 1.3, 1.75, 2.5, 3.7, 4].map((v) => expect.closeTo(v, 9)));
    expect(percentil([7], 10)).toBe(7);
    expect(percentil([], 50)).toBeNull();
  });
  it('no arma un rango con pocas corridas y no cuenta los huecos', () => {
    expect(rango([1, 2, 3, null, undefined])).toBeNull();
    expect(rango([...Array.from({ length: 11 }, (_, i) => i), null])).toEqual({ p10: 1, p50: 5, p90: 9, n: 11 });
    expect(cuantasPasan([1, 1.1, null, 5], 1)).toEqual({ si: 2, de: 3 });
    expect(cuantasPasan([null], 1)).toBeNull();
  });
});

describe('ensamble', () => {
  const e = leerEnsamble(leer('datos/extras-ensamble.json'), AHORA);
  const ds = resumir(e, AHORA);
  it('da lo mismo que numpy con la respuesta real', () => {
    expect(ds).toHaveLength(7);
    const r = (k: 'max' | 'min' | 'lluvia' | 'rafaga', i: number) => [ds[i]![k]!.p10, ds[i]![k]!.p50, ds[i]![k]!.p90].map((v) => +v.toFixed(3));
    expect(r('max', 0)).toEqual([25.1, 26.9, 28.9]);
    expect(r('min', 6)).toEqual([19.6, 21.3, 22.2]);
    expect(r('lluvia', 6)).toEqual([0, 0.6, 16.5]);
    expect(r('rafaga', 5)).toEqual([19.1, 31.7, 42.1]);
    expect(ds.map((d) => d.mas1!.si)).toEqual([28, 0, 0, 1, 13, 13, 10]);
    expect(ds.map((d) => d.mas10!.si)).toEqual([2, 0, 0, 0, 2, 2, 6]);
    expect(ds.map((d) => d.mas60!.si)).toEqual([3, 0, 0, 0, 0, 0, 0]);
    expect(ds.every((d) => d.mas1!.de === 31)).toBe(true);
  });
  it('no muestra los días que ya pasaron', () => {
    expect(resumir(e, AHORA + 24 * HORA)).toHaveLength(6);
    expect(resumir(e, AHORA + 30 * 24 * HORA)).toHaveLength(0);
  });
  it('una columna que no vino queda sin dato', () => {
    const b = leer('datos/extras-ensamble.json');
    for (const k of Object.keys(b.daily)) if (k.startsWith('wind')) delete b.daily[k];
    const d = resumir(leerEnsamble(b, AHORA), AHORA)[0]!;
    expect(d.rafaga).toBeNull();
    expect(d.mas60).toBeNull();
    expect(enPalabras(d.rafaga, 'km/h')).toBe('sin dato');
  });
  it('dice un solo número si el rango no existe', () => {
    expect(enPalabras({ p10: 0, p50: 0, p90: 0.02, n: 31 }, 'mm')).toBe('0\u00a0mm');
    expect(enPalabras(ds[0]!.max, '°C')).toBe('25 a 29\u00a0°C, mediana 27');
  });
});

describe('acuerdo entre modelos', () => {
  const horas = Array.from({ length: 52 }, (_, i) => H0 + i * HORA);
  const m = (temp: number, lluvia: (i: number) => number | null, rafaga: number): SeriesModelo => ({ temp: horas.map(() => temp), lluvia: horas.map((_, i) => lluvia(i)), rafaga: horas.map(() => rafaga) });
  const seco = () => 0;

  it('da lo mismo que numpy con la respuesta real', () => {
    const d = leerModelos(leer('datos/extras-modelos.json'), AHORA);
    const a = acuerdo(d.horas, d.m, AHORA)!;
    expect(a.horas).toBe(48);
    expect(a.temp!.mayor).toMatchObject({ dif: expect.closeTo(4.4, 9), cuando: H0 + 6 * HORA, alto: 'ecmwf', bajo: 'icon' });
    expect(a.temp!.promedio).toBeCloseTo(1.98163, 4);
    expect(a.lluvia).toMatchObject({ iguales: 7, de: 8, grado: 2 });
    expect(a.lluvia!.total).toEqual({ gfs: expect.closeTo(1, 9), ecmwf: 0, icon: expect.closeTo(1.1, 9) });
    // Picos por tramo de 6 h: el séptimo da 43,6 (GFS), 16,2 (ECMWF) y 14,8 (ICON)
    expect(a.rafaga!.mayor).toMatchObject({ dif: expect.closeTo(28.8, 9), cuando: H0 + 42 * HORA, alto: 'gfs', bajo: 'icon' });
    expect(a.rafaga!.picos).toEqual({ gfs: { v: 53.6, t: H0 + 6 * HORA }, ecmwf: { v: 65.9, t: H0 + 10 * HORA }, icon: { v: 67.7, t: H0 + 10 * HORA } });
    expect([a.temp!.grado, a.rafaga!.grado, a.grado]).toEqual([1, 1, 1]);
    expect(a.peor).toMatchObject({ que: 'rafaga', cuando: H0 + 42 * HORA, alto: 'gfs', bajo: 'icon' });
    expect(lineas(a, AHORA)[2]!.texto).toBe('Donde más se separan es mañana de 21 a 3: GFS da 44\u00a0km/h e ICON, 15. Pico de todo el período, en km/h: GFS 54; ECMWF 66; ICON 68.');
  });
  it('tres modelos iguales coinciden bastante y no tienen discrepancia', () => {
    const s = m(20, seco, 30), a = acuerdo(horas, { a: s, b: s, c: s }, AHORA)!;
    expect([a.grado, a.peor, a.lluvia!.todosSecos]).toEqual([2, null, true]);
  });
  it('los límites son inclusivos y manda el peor', () => {
    const g = (t: number, r: number) => { const a = acuerdo(horas, { a: m(20, seco, 30), b: m(20 + t, seco, 30 + r) }, AHORA)!; return [a.temp!.grado, a.rafaga!.grado, a.grado]; };
    expect(g(3, 15)).toEqual([2, 2, 2]);
    expect(g(3.1, 30)).toEqual([1, 1, 1]);
    expect(g(6.1, 0)).toEqual([0, 2, 0]);
    expect(g(0, 30.1)).toEqual([2, 0, 0]);
  });
  it('la lluvia y la ráfaga de la hora en curso ya pasaron: no cuentan', () => {
    const b = m(20, (i) => (i === 0 ? 9 : 0), 30), c = m(20, seco, 30);
    (b.rafaga as number[])[0] = 99;
    const a = acuerdo(horas, { b, c }, AHORA)!;
    expect(a.lluvia!.total).toEqual({ b: 0, c: 0 });
    expect(a.lluvia!.iguales).toBe(8);
    expect(a.rafaga!.mayor.dif).toBe(0);
  });
  it('las ráfagas toleran un frente corrido dentro del tramo, pero no un pico que da un solo modelo', () => {
    const con = (...k: number[]): SeriesModelo => ({ ...m(20, seco, 20), rafaga: horas.map((_, i) => (k.includes(i) ? 70 : 20)) });
    expect(acuerdo(horas, { a: con(8), b: con(10) }, AHORA)!.rafaga!.grado).toBe(2);
    // Mismo pico máximo en los dos, pero un día después: no coinciden
    expect(acuerdo(horas, { a: con(8), b: con(32) }, AHORA)!.rafaga!).toMatchObject({ grado: 0, mayor: { dif: 50, cuando: H0 + 6 * HORA } });
  });
  it('1 mm en 6 horas es lluvia, 0,9 no', () => {
    const una = (mm: number) => acuerdo(horas, { a: m(20, seco, 30), b: m(20, (i) => (i === 7 ? mm : 0), 30) }, AHORA)!.lluvia!;
    expect(una(0.9).iguales).toBe(8);
    expect(una(1).iguales).toBe(7);
    expect(una(1).tramos.map((t) => t.coinciden)).toEqual([true, false, true, true, true, true, true, true]);
    expect(una(1).tramos[1]).toMatchObject({ desde: H0 + 6 * HORA, hasta: H0 + 12 * HORA });
  });
  it('si a un modelo le falta una variable se compara sin él y se dice', () => {
    const s: Record<ModeloId, SeriesModelo> = { gfs: m(20, seco, 30), ecmwf: { ...m(21, seco, 40), rafaga: horas.map(() => null) }, icon: m(22, seco, 50) };
    const a = acuerdo(horas, s, AHORA)!;
    expect(a.rafaga!.modelos).toEqual(['gfs', 'icon']);
    expect(ausentes(a)).toEqual(['ECMWF no trae ráfagas. Se comparan solo GFS e ICON.']);
    s.icon = { ...s.icon, rafaga: horas.map(() => null) };
    const b = acuerdo(horas, s, AHORA)!;
    expect(b.rafaga).toBeNull();
    expect(b.grado).toBe(2);
    expect(ausentes(b)).toEqual(['ECMWF e ICON no traen ráfagas. No quedan dos modelos para comparar.']);
    s.icon = { ...m(22, seco, 50), temp: horas.map((_, i) => (i > 3 && i < 9 ? null : 22)) };
    expect(ausentes(acuerdo(horas, s, AHORA)!)[0]).toBe('A ICON le faltan horas de temperatura. Ahí se comparan los otros.');
    expect(lineas(b, AHORA)[2]).toMatchObject({ grado: null, texto: 'Sin datos suficientes para comparar.' });
  });
  it('sin ningún dato de lluvia no se muestra 0 mm', () => {
    expect(acumulada([null, null, null], [0, 1, 2])).toEqual([null, null, null]);
    expect(acumulada([0.4, 0, 0], [0, 1, 2])).toEqual([0, 0, 0]);
  });

  it('un hueco corta la lluvia acumulada y anula solo su tramo', () => {
    const b = m(20, (i) => (i === 8 ? null : 0.5), 30);
    expect(acumulada(b.lluvia, [0, 1, 2, 7, 8, 9])).toEqual([0, 0.5, 1, 1.5, null, null]);
    const a = acuerdo(horas, { a: m(20, () => 0.5, 30), b }, AHORA)!;
    expect(a.lluvia).toMatchObject({ iguales: 7, de: 7, total: { a: 24, b: null } });
  });
  it('sin la hora actual en la serie no hay comparación', () => {
    expect(ventana(horas, AHORA + 100 * HORA)).toEqual([]);
    expect(acuerdo(horas, { a: m(20, seco, 30), b: m(20, seco, 30) }, AHORA + 100 * HORA)).toBeNull();
    expect(acuerdo(horas, { a: m(20, seco, 30), b: m(20, seco, 30) }, AHORA + 20 * HORA)!.horas).toBe(31);
  });
});

describe('lo normal', () => {
  it('la ventana cruza el año y cuida el 29 de febrero', () => {
    expect(casillero(1, 1)).toBe(0);
    expect(casillero(12, 31)).toBe(365);
    const ene2 = casillerosDe('2015-01-02');
    expect(ene2).toHaveLength(15);
    expect(ene2).toContain(casillero(12, 26));
    expect(ene2).not.toContain(casillero(12, 25));
    // Año común: el 22/2 y el 7/3 llegan al 29/2; el 21/2 y el 8/3, no
    expect(['2015-02-21', '2015-02-22', '2015-03-07', '2015-03-08'].map((f) => casillerosDe(f).includes(casillero(2, 29)))).toEqual([false, true, true, false]);
    // Año bisiesto: del 22/2 al 7/3, contando el propio 29
    expect(['2016-02-21', '2016-02-22', '2016-02-29', '2016-03-07', '2016-03-08'].map((f) => casillerosDe(f).includes(casillero(2, 29)))).toEqual([false, true, true, true, false]);
    // En un año común el 28/2 está a un día del 1/3, y nunca se cuenta dos veces la misma fecha
    expect(casillerosDe('2015-02-28')).toContain(casillero(3, 7));
    expect(new Set(casillerosDe('2015-03-01')).size).toBe(casillerosDe('2015-03-01').length);
  });
  const dias: DiaHistorico[] = Array.from({ length: 366 + 365 }, (_, i) => {
    const d = new Date(Date.UTC(1996, 0, 1 + i));
    return { fecha: d.toISOString().slice(0, 10), max: 20 + (i % 7), min: 10 - (i % 5), lluvia: i % 3 ? 0 : 1 + (i % 9) };
  });
  it('se guarda y se lee sin perder más que el redondeo', () => {
    const n = climatologia(dias), v = decodificar(JSON.parse(JSON.stringify(codificar(n, [-32.75, -62.75]))));
    n.forEach((d, i) => {
      expect(Math.abs(p50(d.max) - p50(v[i]!.max))).toBeLessThan(0.0501);
      expect(v[i]!.min.bajoAnio).toBe(d.min.bajoAnio);
      expect(Math.abs(d.lluvia.prob - v[i]!.lluvia.prob)).toBeLessThan(0.000501);
    });
    expect(() => decodificar({ ...codificar(n, [0, 0]), max: [] })).toThrow();
  });
  // Valores de referencia calculados con numpy sobre la respuesta de ERA5
  const c = decodificar(leer('../public/clima-normal.json'));
  const fin = c[casillero(12, 30)]!;
  it('el archivo publicado coincide con numpy', () => {
    expect(c).toHaveLength(366);
    expect(fin.max.p).toEqual([22.9, 24.3, 25.7, 28, 30.6, 32.9, 34.8, 35.7, 36.8]);
    expect(fin.max).toMatchObject({ bajo: 19.4, bajoAnio: 2009, alto: 37.8, altoAnio: 2022 });
    expect(fin.lluvia).toMatchObject({ prob: 0.28, record: 105.5, recordAnio: 2003 });
    expect(c[casillero(2, 29)]!.max).toMatchObject({ bajo: 19.6, bajoAnio: 2006, alto: 36.9, altoAnio: 2025 });
    for (const d of c) for (const t of [d.max, d.min]) {
      const s = [t.bajo, ...t.p, t.alto];
      expect(s.every((v, i) => !i || v >= s[i - 1]!)).toBe(true);
    }
  });
  it('ubica un valor y dice cada cuánto pasa', () => {
    expect(posicion(fin.max, 30.6)).toBeCloseTo(0.5, 9);
    // En los 450 días la proporción exacta con 25,3 o menos es 0,082
    expect(posicion(fin.max, 25.3)).toBeCloseTo(0.0857, 3);
    expect(rareza(fin.max, 25.3)).toEqual({ clase: 'raro', lado: 'bajo', cada: 12 });
    expect(rareza(fin.max, 31).clase).toBe('habitual');
    expect(rareza(fin.max, 37.2)).toEqual({ clase: 'extremo', lado: 'alto', cada: 50 });
    expect(rareza(fin.max, 38)).toMatchObject({ clase: 'record', lado: 'alto' });
    const n: NormalTemp = { ...fin.max, p: P_TEMP.map(() => 20), bajo: 20, alto: 20 };
    expect(Number.isFinite(posicion(n, 20))).toBe(true);
  });
  it('arma las frases', () => {
    const f = (v: number) => frase('max', v, fin.max, 12, 30, { desde: 1996, hasta: 2025 });
    expect(f(25.3)).toEqual({ titulo: 'Máxima de 25\u00a0°C: 5 menos que lo habitual para fines de diciembre', detalle: 'En estas fechas, cerca de 1 de cada 12 días tiene una máxima así de baja o más.' });
    expect(f(30.7).titulo).toBe('Máxima de 31\u00a0°C: lo habitual para fines de diciembre');
    expect(f(30.7).detalle).toContain('entre 28 y 33\u00a0°C');
    expect(f(39).detalle).toBe('Queda por encima de todas las de estas fechas entre 1996 y 2025: la más alta fue de 37,8\u00a0°C, en 2022.');
    expect(fraseLluvia(fin.lluvia)).toBe('En estas fechas llueve 1 mm o más cerca de 3 de cada 10 días. Cuando llueve, la mitad de las veces pasa de 7\u00a0mm y 1 de cada 10, de 26. El récord en un día es de 106\u00a0mm, en 2003.');
    expect([epoca(1, 10), epoca(1, 11), epoca(1, 21)]).toEqual(['principios de enero', 'mediados de enero', 'fines de enero']);
  });
});

describe('sol, UV, aire y luna', () => {
  const a = leerAire(leer('datos/extras-aire.json'), AHORA), ini = inicioDia(AHORA);
  it('encuentra la franja de cuidado y redondea para afuera', () => {
    expect(ini).toBe(Date.UTC(2026, 11, 30, 3));
    const f = franjaUV(a.horas, a.uv, ini)!;
    // 2,85 a las 9 y 5,85 a las 10: cruza 9:03. 3,9 a las 17 y 1,65 a las 18: cruza 17:24
    expect([f.desde! - ini, f.hasta! - ini]).toEqual([9 * HORA, 17.5 * HORA]);
    expect([f.max, f.cuandoMax - ini]).toEqual([12.95, 13 * HORA]);
    expect(fraseUV(f, null, AHORA)).toBe('Hoy cuidate del sol de 09:00 a 17:30: el índice UV llega a 3 o más, con un máximo de 13 (extremo) cerca de las 13:00.');
    // Mañana, 1,4 a las 8 y 3,55 a las 9: cruza 8:44, que para afuera es 8:30
    expect(fraseUV(f, franjaUV(a.horas, a.uv, ini + 24 * HORA), ini + 19 * HORA)).toMatch(/^Por hoy ya pasó la franja de cuidado\. Mañana, de 08:30 a 17:30/);
  });
  it('en un día de invierno puede no hacer falta, y sin datos no inventa', () => {
    const h = Array.from({ length: 24 }, (_, i) => ini + i * HORA);
    expect(franjaUV(h, h.map((_, i) => (i === 13 ? 2.4 : 0)), ini)).toMatchObject({ desde: null, max: 2.4 });
    expect(franjaUV(h, h.map(() => null), ini)).toBeNull();
    expect(fraseUV(null, null, ini)).toBe('No hay índice UV para hoy.');
  });
  it('usa las categorías oficiales con el valor redondeado', () => {
    expect([0, 2.4, 2.5, 5, 6, 7.6, 10, 11].map(nombreUV)).toEqual(['bajo', 'bajo', 'moderado', 'moderado', 'alto', 'muy alto', 'muy alto', 'extremo']);
    expect([0, 50, 51, 100, 101, 151, 201, 301, 600].map(nombreAQI)).toEqual(['Bueno', 'Bueno', 'Moderado', 'Moderado', 'Insalubre para grupos sensibles', 'Insalubre', 'Muy insalubre', 'Peligroso', 'Peligroso']);
  });
  /** Área y centro del contorno, siguiendo los arcos de SVG: de arriba a abajo, el sentido 0 pasa por la izquierda. */
  const medir = (d: string) => {
    const p = [...d.matchAll(/A([\d.]+) ([\d.]+) 0 0 ([01]) 0 (-?[\d.]+)/g)];
    expect(p).toHaveLength(2);
    const pts: [number, number][] = [];
    for (const [, rx, ry, giro, y] of p) for (let k = 0; k <= 400; k++) {
      const baja = +y! > 0, s = -1 + (2 * k) / 400, izquierda = (giro === '0') === baja;
      const yy = (baja ? s : -s) * +ry!;
      pts.push([(izquierda ? -1 : 1) * +rx! * Math.sqrt(Math.max(0, 1 - (yy / +ry!) ** 2)), yy]);
    }
    let area = 0, cx = 0;
    pts.forEach(([x, y], i) => { const [u, v] = pts[(i + 1) % pts.length]!; const c = x * v - u * y; area += c / 2; cx += ((x + u) * c) / 6; });
    return { area: Math.abs(area), cx: cx / area };
  };
  it('dibuja la luna con el área justa y del lado que se ve desde el sur', () => {
    for (const f of [0.1, 0.3, 0.5, 0.7, 0.95]) for (const crece of [true, false]) {
      const { area, cx } = medir(contornoLuna(f, crece, 10));
      expect(area / (Math.PI * 100)).toBeCloseTo(f, 2);
      expect(Math.sign(cx)).toBe(crece ? -1 : 1);
    }
  });
});

describe('piezas comunes', () => {
  it('escribe fechas y listas como se dicen', () => {
    expect(enumerar(['GFS', 'ECMWF', 'ICON'])).toBe('GFS, ECMWF e ICON');
    expect(enumerar(['ICON', 'GFS'])).toBe('ICON y GFS');
    expect(cuando(H0, AHORA)).toBe('ahora');
    expect(cuando(Date.UTC(2026, 11, 31, 4), AHORA)).toBe('mañana a la 1');
    expect(cuando(Date.UTC(2027, 0, 1, 18), AHORA)).toBe('el viernes a las 15');
    expect(deA(Date.UTC(2026, 11, 31, 0), Date.UTC(2026, 11, 31, 6), AHORA)).toBe('hoy de 21 a 3');
    expect(momento(AHORA - 5 * HORA, AHORA)).toBe('ayer a las 22:46');
    expect(inicioDia(AHORA + 30 * MIN + 12_345)).toBe(Date.UTC(2026, 11, 30, 3));
  });
  it('cada modelo tiene su trazo, ninguno lleno, y contraste de 3:1 en los tres fondos de cada modo', () => {
    expect(new Set(MODELOS.map((m) => TRAZO[m])).size).toBe(3);
    for (const [modo, sol] of [['noche', -30], ['dia', 50]] as const) {
      const { tinta } = colores(sol, 0.5);
      for (const m of MODELOS) for (const f of ['suelo-b', 'hondo', 'noche'] as const) expect(contraste(TINTAS_EXTRA[modo][m], tinta[f])).toBeGreaterThanOrEqual(3);
    }
  });
  it('las direcciones piden solo lo que se usa', () => {
    expect(URL_MODELOS).toContain('models=gfs_seamless,ecmwf_ifs025,icon_seamless&hourly=temperature_2m,precipitation,wind_gusts_10m&forecast_hours=52');
    expect(URL_ENSAMBLE).toContain('models=gfs_seamless&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,wind_gusts_10m_max&forecast_days=7');
    expect(URL_AIRE).toContain('current=pm2_5,pm10,ozone,nitrogen_dioxide,us_aqi&hourly=us_aqi,uv_index&forecast_days=2');
    expect(() => leerModelos({}, AHORA)).toThrow('no se pudo leer');
  });
});
