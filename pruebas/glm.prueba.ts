import fs from 'node:fs';
import jpeg from 'jpeg-js';
import { beforeAll, describe, expect, it } from 'vitest';
import { ALTURA_RAYOS_M, BELL_VILLE, SSA, aPixel, distanciaKm, nombreRumbo } from '../src/nucleo/geo';
import { detectarRayos, indicePaleta, masCercano, tendencia, validarImagen, type CeldaRayo, type Raster } from '../src/nucleo/glm';
import { FormatoInesperado, interpretarClave, leerEventos } from '../src/nucleo/glmcrudo';
import { agrupar } from '../src/nucleo/nucleos';
import ref from './datos/glm-l2-20263640516.json';

const abrir = (f: string): Raster => jpeg.decode(fs.readFileSync(f), { useTArray: true });
const CASO = 'datos/tormenta-2026-12-30/glm/20263640516.jpg';
const MIN = 60_000;

describe('caso real 20263640516', () => {
  let img: Raster;
  let c: CeldaRayo[];
  beforeAll(() => {
    img = abrir(CASO);
    c = detectarRayos(img);
  });

  it('la imagen pasa la validación', () => expect(validarImagen(img)).toBeNull());

  it('la distancia mínima coincide con el dato crudo del GLM (5 km al este) dentro de 5 km', () => {
    const crudo = JSON.parse(fs.readFileSync('datos/tormenta-2026-12-30/glm-crudo.json', 'utf8'))['20263640516'].eventos.map(([lat, lon]: [number, number]) => ({ lat, lon }));
    const a = masCercano(c)!;
    const b = masCercano(crudo)!;
    expect(Math.abs(a.km - b.km)).toBeLessThan(5);
  });

  it('hay corazones intensos al sur y al noreste, como se veía a ojo', () => {
    // Medición a ojo del pedido: "núcleos a unos 60 km al sur y al noreste". Se comprueba con margen amplio.
    const k = agrupar(c.filter((q) => q.intensidad > 0.65), 9, 4).map((n) => ({ km: Math.hypot(n.e, n.n), dir: nombreRumbo((Math.atan2(n.e, n.n) * 180) / Math.PI) }));
    const sur = k.filter((n) => ['sur', 'sudoeste'].includes(n.dir) && n.km > 40 && n.km < 110);
    const ne = k.filter((n) => ['noreste', 'norte'].includes(n.dir) && n.km > 30 && n.km < 90);
    expect(sur.length).toBeGreaterThan(0);
    expect(ne.length).toBeGreaterThan(0);
  });

  it('no toma como rayos los límites blancos, las luces de ciudad ni las nubes', () => {
    expect(indicePaleta(255, 255, 255)).toBe(-1);
    expect(indicePaleta(235, 175, 115)).toBe(-1); // ciudad
    expect(indicePaleta(200, 140, 90)).toBe(-1); // ciudad tenue
    expect(indicePaleta(105, 155, 215)).toBe(-1); // nube baja celeste
    expect(indicePaleta(180, 180, 185)).toBe(-1); // yunque
    expect(indicePaleta(80, 221, 52)).toBe(0);
    expect(indicePaleta(252, 22, 181)).toBeGreaterThan(15);
  });

  it('Rosario y Córdoba iluminadas de noche no aparecen como rayos', () => {
    const v = abrir('datos/validacion/20263630901.jpg');
    expect(validarImagen(v)).toBeNull();
    expect(detectarRayos(v)).toEqual([]);
  });
});

describe('fallas que no pueden pasar por "sin rayos"', () => {
  const vacia = (w: number, h: number, l: number): Raster => ({ width: w, height: h, data: new Uint8Array(w * h * 4).fill(l) });
  it('imagen negra, blanca o de otro tamaño', () => {
    expect(validarImagen(vacia(1800, 1080, 0))).toMatch(/cortada|vacía/);
    expect(validarImagen(vacia(1800, 1080, 255))).toMatch(/vacía/);
    expect(validarImagen(vacia(900, 540, 0))).toMatch(/900x540/);
  });
  it('imagen cortada a la mitad', () => {
    const m = abrir(CASO);
    m.data.fill(128, (m.data.length * 0.6) | 0);
    expect(validarImagen(m)).toMatch(/cortada/);
  });
});

describe('detección sintética', () => {
  const lienzo = () => {
    const r: Raster = { width: 1800, height: 1080, data: new Uint8Array(1800 * 1080 * 4).fill(20) };
    return r;
  };
  const pintar = (r: Raster, x: number, y: number, lado: number, rgb: number[]) => {
    for (let b = 0; b < lado; b++) for (let a = 0; a < lado; a++) rgb.forEach((v, k) => (r.data[((y + b) * 1800 + x + a) * 4 + k] = v));
  };
  it('un bloque dibujado sobre Bell Ville (con paralaje) da distancia casi nula', () => {
    const r = lienzo();
    const p = aPixel(SSA, BELL_VILLE, ALTURA_RAYOS_M)!;
    pintar(r, Math.round(p.px), Math.round(p.py), 2, [246, 40, 17]);
    expect(masCercano(detectarRayos(r))!.km).toBeLessThan(4);
  });
  it('un píxel suelto se descarta y un bloque de 2x2 no', () => {
    const r = lienzo();
    pintar(r, 760, 480, 1, [80, 221, 52]);
    expect(detectarRayos(r)).toEqual([]);
    pintar(r, 760, 480, 2, [80, 221, 52]);
    expect(detectarRayos(r)).toHaveLength(4);
  });
  it('un violeta aislado se descarta: se confunde con nubes bajas', () => {
    const r = lienzo();
    pintar(r, 760, 480, 4, [140, 120, 250]);
    expect(detectarRayos(r)).toEqual([]);
  });
});

describe('tendencia en 30 min', () => {
  const serie = (...km: (number | null)[]) => km.map((k, i) => ({ t: i * 5 * MIN, km: k }));
  it('distingue acercarse, alejarse y quedarse', () => {
    expect(tendencia(serie(80, 74, 66, 61, 55, 49, 44)).tendencia).toBe('acerca');
    expect(tendencia(serie(20, 27, 33, 41, 46, 52, 60)).tendencia).toBe('aleja');
    expect(tendencia(serie(30, 33, 29, 31, 30, 32, 30)).tendencia).toBe('estable');
  });
  it('un rayo aislado cerca no da vuelta la tendencia', () => {
    expect(tendencia(serie(80, 74, 12, 61, 55, 49, 44)).tendencia).toBe('acerca');
  });
  it('con pocos datos no opina', () => {
    expect(tendencia(serie(80, 40)).tendencia).toBe('sin-datos');
    expect(tendencia(serie(null, null, null, null, 20, 18, 15)).tendencia).toBe('sin-datos');
    expect(tendencia([]).tendencia).toBe('sin-datos');
  });
});

describe('archivo crudo GLM-L2-LCFA', () => {
  const b = fs.readFileSync('pruebas/datos/glm-l2-20263640516.nc');
  let leidos = 0;
  const lector = async (a: number, z: number) => {
    leidos += z - a;
    return new Uint8Array(b.subarray(a, z));
  };
  it('lee lo mismo que h5py, bajando menos de la cuarta parte del archivo', async () => {
    const ev = await leerEventos(lector);
    expect(ev).toHaveLength(ref.n);
    expect(ev.reduce((s, e) => s + e.lat, 0)).toBeCloseTo(ref.sumaLat, 0);
    expect(ev.reduce((s, e) => s + e.lon, 0)).toBeCloseTo(ref.sumaLon, 0);
    expect(distanciaKm(ev[0]!, { lat: ref.primeros[0]![0]!, lon: ref.primeros[0]![1]! })).toBeLessThan(0.05);
    expect(distanciaKm(ev.at(-1)!, { lat: ref.ultimo[0]!, lon: ref.ultimo[1]! })).toBeLessThan(0.05);
    expect(leidos).toBeLessThan(b.length / 4);
  });
  it('si cambia el formato, falla en vez de devolver cero rayos', async () => {
    await expect(leerEventos(async (a, z) => new Uint8Array(z - a))).rejects.toThrow(FormatoInesperado);
    await expect(leerEventos(async (a, z) => new Uint8Array(b.subarray(a + 64, z + 64)))).rejects.toThrow(FormatoInesperado);
    await expect(leerEventos(async () => new Uint8Array(10))).rejects.toThrow(FormatoInesperado);
  });
  it('interpreta el nombre', () => {
    const a = interpretarClave('GLM-L2-LCFA/2026/364/05/OR_GLM-L2-LCFA_G19_s20263640516000_e20263640516200_c20263640516216.nc')!;
    expect(a.inicio).toBe(Date.UTC(2026, 11, 30, 5, 16));
    expect(a.fin - a.inicio).toBe(20_000);
    expect(interpretarClave('otro.nc')).toBeNull();
  });
});
