/** El fondo oscuro del IGN es casi negro: caminos y nombres apenas se ven en un teléfono. Se aclara al llegar, sin cambiar qué muestra. */
import type { AddProtocolAction } from 'maplibre-gl';
import { protocolo } from './mosaicos';

/** El negro pasa a este color, que es el del mapa vacío */
export const SUELO_OSCURO = '#10161c';
const tabla = [1, 3, 5].map((i) => { const c = parseInt(SUELO_OSCURO.slice(i, i + 2), 16); return Uint8ClampedArray.from({ length: 256 }, (_, v) => c + (255 - c) * (v / 255) ** 0.62); });
/** Cambia los colores en el lugar */
export function aclarar(d: Uint8ClampedArray): void {
  for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] = tabla[c]![d[i + c]!]!;
}
let lienzo: OffscreenCanvasRenderingContext2D | null = null;
export const protocoloFondo: AddProtocolAction = async (p, control) => {
  const r = await protocolo({ ...p, url: p.url.replace(/^oscuro:/, 'pieza:') }, control);
  if (!(r.data instanceof ArrayBuffer)) return r;
  const img = await createImageBitmap(new Blob([r.data]));
  lienzo ??= new OffscreenCanvas(256, 256).getContext('2d', { willReadFrequently: true })!;
  lienzo.clearRect(0, 0, 256, 256);
  lienzo.drawImage(img, 0, 0);
  const d = lienzo.getImageData(0, 0, 256, 256);
  aclarar(d.data);
  return { data: await createImageBitmap(d) };
};
