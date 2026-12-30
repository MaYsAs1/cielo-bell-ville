/**
 * De los colores de la imagen infrarroja de GIBS a temperatura.
 * No alcanza con buscar el color exacto en la paleta oficial: GIBS reproyecta la imagen ya coloreada y casi la mitad
 * de los píxeles son mezclas de dos colores vecinos. Además la paleta usa dos veces el gris: de −19 a 55 °C y de −71 a −80 °C.
 */
import { PALETA_IR } from './paletaIR';

type Fila = readonly [number, number, number, number];
const P: Fila[] = [...PALETA_IR].map((q) => [q[0], q[1], q[2], q[3]] as Fila).sort((a, b) => a[3] - b[3]);
const esGris = (r: number, g: number, b: number) => Math.max(r, g, b) - Math.min(r, g, b) <= 8;
const GRIS_CALIDO = P.filter((q) => esGris(q[0], q[1], q[2]) && q[3] > -30);
const GRIS_FRIO = P.filter((q) => esGris(q[0], q[1], q[2]) && q[3] < -65 && q[3] > -80);

function porGris(tabla: Fila[], v: number): number {
  let m = Infinity, t = NaN;
  for (let i = 0; i + 1 < tabla.length; i++) {
    const a = tabla[i]!, b = tabla[i + 1]!;
    const u = a[0] === b[0] ? 0 : Math.min(1, Math.max(0, (v - a[0]) / (b[0] - a[0])));
    const e = Math.abs(a[0] + u * (b[0] - a[0]) - v);
    if (e < m) { m = e; t = a[3] + u * (b[3] - a[3]); }
  }
  return t;
}

const memo = new Map<number, number>();
/** Punto más cercano sobre la línea que une los colores de la paleta. NaN si el color no se parece a ninguno. */
function porColor(r: number, g: number, b: number): number {
  const k = (r << 16) | (g << 8) | b;
  const ya = memo.get(k);
  if (ya !== undefined) return ya;
  let m = Infinity, t = NaN;
  for (let i = 0; i + 1 < P.length; i++) {
    const a = P[i]!, c = P[i + 1]!;
    if (esGris(a[0], a[1], a[2]) && esGris(c[0], c[1], c[2])) continue; // los grises se resuelven aparte
    const dr = c[0] - a[0], dg = c[1] - a[1], db = c[2] - a[2], l = dr * dr + dg * dg + db * db;
    if (l > 3600) continue; // salto de la paleta, no una mezcla de vecinos
    const u = l ? Math.min(1, Math.max(0, (dr * (r - a[0]) + dg * (g - a[1]) + db * (b - a[2])) / l)) : 0;
    const e = Math.hypot(r - a[0] - u * dr, g - a[1] - u * dg, b - a[2] - u * db);
    if (e < m) { m = e; t = a[3] + u * (c[3] - a[3]); }
  }
  // Celeste mezclado con gris (el salto de la paleta a −19 °C): no hay color que valga, lo dan los vecinos
  const celesteSucio = r >= 6 && b > r && g > r && b > 0.8 * g;
  if (m > 14 || celesteSucio) t = NaN;
  if (memo.size > 50_000) memo.clear();
  memo.set(k, t);
  return t;
}

/** @param px RGBA de `w` x `h`. Devuelve °C por píxel; NaN donde no hay imagen o no se pudo interpretar. */
export function invertirIR(px: Uint8ClampedArray | Uint8Array, w: number, h: number): Float32Array {
  const n = w * h;
  const temp = new Float32Array(n).fill(NaN);
  const gris = new Uint8Array(n); // 1 = gris sin decidir
  const hay = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (px[i * 4 + 3]! < 250) continue;
    hay[i] = 1;
    const r = px[i * 4]!, g = px[i * 4 + 1]!, b = px[i * 4 + 2]!;
    if (esGris(r, g, b)) gris[i] = 1;
    else temp[i] = porColor(r, g, b);
  }
  // Cada mancha gris es toda cálida o toda fría: lo dice el color que la rodea (celeste o rojo oscuro)
  const pila = new Int32Array(n);
  const mancha: number[] = [];
  for (let s = 0; s < n; s++) {
    if (gris[s] !== 1) continue;
    let frio = 0, calido = 0, tope = 0;
    mancha.length = 0;
    pila[tope++] = s;
    gris[s] = 2;
    while (tope) {
      const i = pila[--tope]!;
      mancha.push(i);
      const x = i % w, y = (i / w) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const u = x + dx, v = y + dy;
        if (u < 0 || v < 0 || u >= w || v >= h) continue;
        const j = v * w + u;
        if (gris[j] === 1) { gris[j] = 2; pila[tope++] = j; }
        else if (!gris[j] && temp[j]! < -58) frio++;
        else if (!gris[j] && temp[j]! > -40) calido++;
      }
    }
    const tabla = frio > calido ? GRIS_FRIO : GRIS_CALIDO;
    for (const i of mancha) temp[i] = porGris(tabla, (px[i * 4]! + px[i * 4 + 1]! + px[i * 4 + 2]!) / 3);
  }
  // Las mezclas que no se parecen a ningún color se completan con el promedio de los píxeles pegados
  for (let vuelta = 0; vuelta < 3; vuelta++) {
    const nuevos: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      if (!hay[i] || !Number.isNaN(temp[i]!)) continue;
      const x = i % w, y = (i / w) | 0;
      let suma = 0, k = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const u = x + dx, v = y + dy;
        if (u < 0 || v < 0 || u >= w || v >= h) continue;
        const t = temp[v * w + u]!;
        if (!Number.isNaN(t)) { suma += t; k++; }
      }
      if (k >= 3) nuevos.push([i, suma / k]);
    }
    if (!nuevos.length) break;
    for (const [i, t] of nuevos) temp[i] = t;
  }
  return temp;
}
