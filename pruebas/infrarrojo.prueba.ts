import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { invertirIR } from '../src/nucleo/invertirIR';
import { PALETA_IR } from '../src/nucleo/paletaIR';
import crudo from './datos/ir-crudo-202612300510.json';

describe('temperatura a partir de la imagen de GIBS', () => {
  const png = PNG.sync.read(readFileSync(new URL('./datos/ir-gibs-202612300510.png', import.meta.url)));
  const t = invertirIR(png.data, png.width, png.height);

  it('coincide con el dato crudo del satélite de la misma hora', () => {
    let mal = 0, frios = 0;
    t.forEach((v, i) => {
      if (Number.isNaN(v) || v < crudo.min[i]! - 3 || v > crudo.max[i]! + 3) mal++;
      if (crudo.max[i]! < -65) frios++;
    });
    expect(frios).toBeGreaterThan(500); // el recorte tiene núcleos de verdad
    expect(mal / t.length).toBeLessThan(0.003);
  });
  it('sin imagen no hay temperatura', () => {
    expect([...invertirIR(new Uint8Array(4 * 9), 3, 3)].every(Number.isNaN)).toBe(true);
  });
  it('los colores exactos de la paleta dan su temperatura', () => {
    for (const [r, g, b, c] of PALETA_IR) {
      if (Math.max(r, g, b) - Math.min(r, g, b) <= 8) continue;
      const px = new Uint8Array(4 * 9).map((_, i) => [r, g, b, 255][i % 4]!);
      expect(Math.abs(invertirIR(px, 3, 3)[4]! - c)).toBeLessThan(0.6);
    }
  });
});
