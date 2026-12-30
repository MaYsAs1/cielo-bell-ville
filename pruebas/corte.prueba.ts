import { describe, expect, it } from 'vitest';
import { mercX, mercY, temperaturaIR, type CampoIR } from '../src/fuentes/infrarrojo';
import { armarCorte, topeSobre } from '../src/nucleo/corte';
import { BELL_VILLE, aAngulos, aLatLon, dePlano, type Punto } from '../src/nucleo/geo';
import { ordenarPerfil, topeNube } from '../src/nucleo/perfil';
import guardado from './datos/gfs_tormenta.json';

const niveles = guardado['5'].niveles;
const perfil = ordenarPerfil(niveles, 130);
const T_SUELO = 25;

/** Imagen simulada: una nube cuyo borde norte está en `borde` km, a la altura que corresponde a `tIR`. */
function escena(tIR: number, borde: number): CampoIR {
  const x0 = Math.floor(mercX(BELL_VILLE.lon)) - 100, y0 = Math.floor(mercY(BELL_VILLE.lat)) - 100, w = 200;
  const temp = new Float32Array(w * w).fill(24);
  const nube = topeNube(perfil, tIR, T_SUELO);
  const alt = nube.tipo === 'nube' ? nube.z : 0;
  // Se proyecta cada punto de la nube a donde lo ve el satélite
  for (let e = -60; e <= 60; e += 0.5) for (let n = -190; n <= borde; n += 0.5) {
    const p = dePlano(e, n), a = aAngulos(p.lat, p.lon, -75, alt)!, q = aLatLon(a.x, a.y, -75) as Punto;
    const i = Math.floor(mercX(q.lon)) - x0, j = Math.floor(mercY(q.lat)) - y0;
    if (i >= 0 && j >= 0 && i < w && j < w) temp[j * w + i] = tIR;
  }
  return { t: 0, x0, y0, w, h: w, temp };
}

describe('tope con el satélite mirando de costado', () => {
  it('cielo despejado: sin nube', () => {
    const c = escena(24, -200);
    expect(topeSobre(c, BELL_VILLE, perfil, T_SUELO)?.tipo).toBe('sin-nube');
  });
  it('la nube termina donde termina, y no corrida unos 10 km', () => {
    for (const borde of [-20, 0, 20]) {
      const c = escena(-55, borde);
      const hasta = (nube: (p: Punto) => boolean) => Math.max(...Array.from({ length: 81 }, (_, i) => i - 40).filter((n) => nube(dePlano(0, n))));
      const corregido = hasta((p) => { const t = topeSobre(c, p, perfil, T_SUELO); return t?.tipo === 'nube'; });
      const crudo = hasta((p) => temperaturaIR(c, p)! < -50);
      // Un píxel de la escena y uno de la lectura: hasta 4 km de tolerancia
      expect(Math.abs(corregido - borde)).toBeLessThanOrEqual(4);
      expect(Math.abs(crudo - borde)).toBeGreaterThan(7);
    }
  });
  it('fuera de la imagen no inventa: sin dato', () => {
    expect(topeSobre(escena(-55, 0), { lat: -20, lon: -40 }, perfil, T_SUELO)).toBeNull();
  });
});

describe('corte completo', () => {
  it('noche de la tormenta: alturas verosímiles y en orden', () => {
    const c = armarCorte(niveles, 25, 20, escena(-62, 50));
    expect(c.base).toBeCloseTo(130 + 625, 0);
    expect(c.cero!).toBeGreaterThan(3500);
    expect(c.cero!).toBeLessThan(5000);
    expect(c.tropo!.z).toBeGreaterThan(12000);
    expect(c.tope?.tipo).toBe('nube');
  });
  it('sin imagen no afirma que no hay nube', () => {
    expect(armarCorte(niveles, 25, 20, null).tope).toBeNull();
  });
});
