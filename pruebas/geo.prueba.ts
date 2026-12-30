import { describe, expect, it } from 'vitest';
import * as g from '../src/nucleo/geo';
import ref from './datos/angulos_referencia.json';

describe('proyección GOES-R', () => {
  it('coincide con el ejemplo resuelto de la guía de NOAA (PUG vol. 5)', () => {
    // Punto del ejemplo: x = -0.024052, y = 0.095340, satélite en -75 => 33.846162, -84.690932
    const p = g.aLatLon(-0.024052, 0.09534, -75)!;
    expect(p.lat).toBeCloseTo(33.846162, 4);
    expect(p.lon).toBeCloseTo(-84.690932, 4);
    const a = g.aAngulos(33.846162, -84.690932, -75)!;
    expect(a.x).toBeCloseTo(-0.024052, 6);
    expect(a.y).toBeCloseTo(0.09534, 6);
  });

  it('coincide con una implementación independiente en Python, con y sin altura', () => {
    for (const r of ref) {
      const a = g.aAngulos(r.lat, r.lon, -75, r.h)!;
      expect(a.x, r.n).toBeCloseTo(r.x, 9);
      expect(a.y, r.n).toBeCloseTo(r.y, 9);
    }
  });

  it('ida y vuelta: menos de 1 m en toda la región', () => {
    for (let lat = -50; lat <= 5; lat += 5)
      for (let lon = -75; lon <= -40; lon += 5) {
        const a = g.aAngulos(lat, lon, -75.2);
        if (!a) continue;
        const p = g.aLatLon(a.x, a.y, -75.2)!;
        expect(g.distanciaKm({ lat, lon }, p)).toBeLessThan(0.001);
      }
  });

  it('ida y vuelta con altura: menos de 5 m a 14 km', () => {
    const a = g.aAngulos(g.BELL_VILLE.lat, g.BELL_VILLE.lon, -75, 14000)!;
    expect(g.distanciaKm(g.BELL_VILLE, g.aLatLonConAltura(a.x, a.y, -75, 14000)!)).toBeLessThan(0.005);
  });

  it('una nube a 14 km sobre Bell Ville se ve corrida hacia el sudeste, lejos del satélite', () => {
    const a = g.aAngulos(g.BELL_VILLE.lat, g.BELL_VILLE.lon, -75, 14000)!;
    const visto = g.aLatLon(a.x, a.y, -75)!;
    expect(g.distanciaKm(g.BELL_VILLE, visto)).toBeGreaterThan(8);
    expect(g.distanciaKm(g.BELL_VILLE, visto)).toBeLessThan(18);
    expect(['sur', 'sudeste']).toContain(g.nombreRumbo(g.rumbo(g.BELL_VILLE, visto)));
  });

  it('devuelve null fuera del disco', () => {
    expect(g.aAngulos(0, 105, -75)).toBeNull();
    expect(g.aLatLon(0.16, 0, -75)).toBeNull();
  });

  it('Bell Ville cae cerca de (749, 495) con el ajuste inicial', () => {
    const p = g.aPixel(g.SSA_INICIAL, g.BELL_VILLE)!;
    expect(Math.abs(p.px - 749)).toBeLessThan(1.5);
    expect(Math.abs(p.py - 495)).toBeLessThan(1.5);
  });

  it('píxel ida y vuelta', () => {
    const q = g.dePixel(g.SSA_INICIAL, 749, 495)!;
    const p = g.aPixel(g.SSA_INICIAL, q)!;
    expect(p.px).toBeCloseTo(749, 5);
    expect(p.py).toBeCloseTo(495, 5);
  });
});

describe('distancia y rumbo', () => {
  const cba = { lat: -31.4135, lon: -64.181 };
  it('un grado de latitud mide 111,2 km', () => {
    expect(g.distanciaKm({ lat: -32, lon: -62 }, { lat: -33, lon: -62 })).toBeCloseTo(111.195, 2);
  });
  it('Bell Ville a Córdoba: unos 194 km al noroeste', () => {
    expect(g.distanciaKm(g.BELL_VILLE, cba)).toBeGreaterThan(190);
    expect(g.distanciaKm(g.BELL_VILLE, cba)).toBeLessThan(198);
    expect(g.nombreRumbo(g.rumbo(g.BELL_VILLE, cba))).toBe('noroeste');
  });
  it('es simétrica y vale cero en el mismo punto', () => {
    expect(g.distanciaKm(g.BELL_VILLE, cba)).toBeCloseTo(g.distanciaKm(cba, g.BELL_VILLE), 9);
    expect(g.distanciaKm(cba, cba)).toBe(0);
  });
  it('rumbos cardinales', () => {
    const c = g.BELL_VILLE;
    expect(g.rumbo(c, { lat: c.lat + 1, lon: c.lon })).toBeCloseTo(0, 6);
    expect(g.rumbo(c, { lat: c.lat - 1, lon: c.lon })).toBeCloseTo(180, 6);
    expect(g.rumbo(c, { lat: c.lat, lon: c.lon + 0.1 })).toBeCloseTo(90, 0);
    expect(g.rumbo(c, { lat: c.lat, lon: c.lon - 0.1 })).toBeCloseTo(270, 0);
  });
  it('destino es la inversa de distancia y rumbo', () => {
    for (const r of [0, 37, 90, 181, 275, 359]) {
      const p = g.destino(g.BELL_VILLE, r, 80);
      expect(g.distanciaKm(g.BELL_VILLE, p)).toBeCloseTo(80, 6);
      expect(g.rumbo(g.BELL_VILLE, p)).toBeCloseTo(r, 4);
    }
  });
  it('nombres de rumbo en los bordes', () => {
    expect(g.nombreRumbo(0)).toBe('norte');
    expect(g.nombreRumbo(359)).toBe('norte');
    expect(g.nombreRumbo(22.6)).toBe('noreste');
    expect(g.nombreRumbo(-90)).toBe('oeste');
    expect(g.siglaRumbo(200)).toBe('SSO');
  });
});
