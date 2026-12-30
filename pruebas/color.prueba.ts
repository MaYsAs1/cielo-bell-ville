import { describe, expect, it } from 'vitest';
import { colores, contraste, css } from '../src/ui/color';
import { colorNube } from '../src/ui/mapa';

describe('contraste con cualquier cielo', () => {
  it('la letra se lee a toda hora y con cualquier nubosidad', () => {
    const malos: string[] = [];
    for (let sol = -60; sol <= 80; sol += 0.5) for (const nube of [0, 0.3, 0.6, 1]) {
      const c = colores(sol, nube);
      for (let z = 0; z <= 19; z += 0.5) for (const [k, min] of [['c-tinta', 7], ['c-tinta2', 4.5]] as const) {
        const r = contraste(c.tinta[k], c.cielo(z));
        if (r < min) malos.push(`${k} sol ${sol} nube ${nube} z ${z}: ${r.toFixed(2)}`);
      }
      for (const f of ['suelo', 'suelo-b', 'hondo', 'noche'] as const) for (const [k, min] of [['tinta', 7], ['tinta2', 4.5]] as const) {
        const r = contraste(c.tinta[k], c.tinta[f]);
        if (r < min) malos.push(`${k} sobre ${f}: ${r.toFixed(2)}`);
      }
      for (const [a, b] of [['riesgo-t', 'riesgo'], ['barra-t', 'barra-f'], ['boton-on-t', 'boton-on'], ['tinta', 'boton'], ['tinta2', 'boton'], ['riesgo', 'hondo'], ['lluvia', 'hondo']] as const) {
        const r = contraste(c.tinta[a], c.tinta[b]);
        if (r < 4.5) malos.push(`${a} sobre ${b}: ${r.toFixed(2)}`);
      }
    }
    expect([...new Set(malos)].slice(0, 12)).toEqual([]);
  });
  it('los rayos de ahora se distinguen sobre cualquier nube, de día y de noche', () => {
    for (const sol of [-30, 40]) {
      const c = colores(sol, 1);
      for (let t = 10; t >= -85; t -= 5) expect(contraste(c.tinta.rayo, colorNube(t, c.oscuro)), `sol ${sol}, ${t} °C`).toBeGreaterThan(3);
    }
  });
  it('convierte bien blanco y negro', () => {
    expect(css([1, 0, 0])).toBe('#ffffff');
    expect(css([0, 0, 0])).toBe('#000000');
  });
});
