/**
 * Arma los datos livianos de la repetición del 30/12/2026.
 * Rayos: de las imágenes guardadas en datos/tormenta-2026-12-30. Infrarrojo: de NASA GIBS, pasado a temperatura.
 * Uso: npx tsx herramientas/preparar-repeticion.ts   (el infrarrojo se baja una sola vez)
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { promisify } from 'node:util';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { mercX, mercY } from '../src/fuentes/infrarrojo';
import { detectarRayos, masCercano } from '../src/nucleo/glm';
import { ALTURA_RAYOS_M, BELL_VILLE, SSA, aPixel, destino } from '../src/nucleo/geo';
import { invertirIR } from '../src/nucleo/invertirIR';
import { deSello } from '../src/nucleo/tiempo';

const correr = promisify(execFile);
const DIR = 'datos/tormenta-2026-12-30/glm', SALIDA = 'public/repeticion';
fs.mkdirSync(SALIDA, { recursive: true });
const valid = JSON.parse(fs.readFileSync('datos/validacion/resultado.json', 'utf8')) as { filas: { sello: string; imagenKm: number | null; realKm: number | null; imagenRumbo: string | null; realRumbo: string | null }[] };

// Celdas en pares de Int16, en pasos de 100 m
const cuadros = fs.readdirSync(DIR).filter((f) => f.endsWith('.jpg')).sort().map((f) => {
  const sello = f.slice(0, 11);
  const det = detectarRayos(jpeg.decode(fs.readFileSync(`${DIR}/${f}`), { useTArray: true }));
  const m = new Map<number, { e: number; n: number; k: number }>();
  for (const d of det) {
    const p = aPixel(SSA, d, ALTURA_RAYOS_M)!;
    const k = Math.floor(Math.round(p.px) / 2) * 4096 + Math.floor((Math.round(p.py) - 1) / 2);
    const c = m.get(k);
    if (c) { c.e += (d.e - c.e) / ++c.k; c.n += (d.n - c.n) / c.k; } else m.set(k, { e: d.e, n: d.n, k: 1 });
  }
  const cs = [...m.values()].filter((c) => Math.abs(c.e) < 254 && Math.abs(c.n) < 254);
  const b = Buffer.from(Int16Array.from(cs.flatMap((c) => [Math.round(c.e * 10), Math.round(c.n * 10)])).buffer);
  const a = masCercano(det), v = valid.filas.find((q) => q.sello === sello);
  return { t: deSello(sello), km: a && +a.km.toFixed(1), rumbo: a && Math.round(a.rumbo), realKm: v?.realKm ?? null, celdas: b.toString('base64') };
});

const R = 270, n = destino(BELL_VILLE, 0, R), s = destino(BELL_VILLE, 180, R), e = destino(BELL_VILLE, 90, R), o = destino(BELL_VILLE, 270, R);
const x0 = Math.floor(mercX(o.lon)), y0 = Math.floor(mercY(n.lat)), w = Math.ceil(mercX(e.lon)) - x0, h = Math.ceil(mercY(s.lat)) - y0;
const horas: number[] = [];
for (let t = Date.UTC(2026, 11, 30, 2, 50); t <= Date.UTC(2026, 11, 30, 6, 0); t += 600_000) horas.push(t);
async function ir(t: number): Promise<number | null> {
  const archivo = `${SALIDA}/ir_${new Date(t).toISOString().slice(11, 16).replace(':', '')}.png`;
  if (fs.existsSync(archivo)) return t;
  const px = new Uint8Array(w * h * 4);
  for (let ty = y0 >> 8; ty <= (y0 + h - 1) >> 8; ty++) for (let tx = x0 >> 8; tx <= (x0 + w - 1) >> 8; tx++) {
    const url = `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/GOES-East_ABI_Band13_Clean_Infrared/default/${new Date(t).toISOString().slice(0, 19)}Z/GoogleMapsCompatible_Level6/6/${ty}/${tx}.png`;
    const { stdout } = await correr('curl', ['-sf', '--retry', '2', '--max-time', '20', url], { encoding: 'buffer', maxBuffer: 5e6 });
    const p = PNG.sync.read(stdout);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
      const i = ty * 256 + y - y0, j = tx * 256 + x - x0;
      if (i >= 0 && j >= 0 && i < h && j < w) px.set(p.data.subarray((y * 256 + x) * 4, (y * 256 + x) * 4 + 4), (i * w + j) * 4);
    }
  }
  const temp = invertirIR(px, w, h);
  // Un byte por píxel: 2 pasos por grado desde −100 °C; 0 = sin dato
  const g = new PNG({ width: w, height: h, colorType: 0, inputColorType: 0 });
  g.data = Buffer.from(Uint8Array.from(temp, (v) => (Number.isNaN(v) ? 0 : Math.max(1, Math.min(255, Math.round((v + 100) * 2))))));
  fs.writeFileSync(archivo, PNG.sync.write(g, { colorType: 0, inputColorType: 0, deflateLevel: 9 }));
  return t;
}
const listos: number[] = [];
for (let i = 0; i < horas.length; i += 5) for (const t of await Promise.all(horas.slice(i, i + 5).map((q) => ir(q).catch((er) => { console.log('falta', new Date(q).toISOString(), String(er).slice(0, 120)); return null; })))) if (t) listos.push(t);
fs.writeFileSync(`${SALIDA}/datos.json`, JSON.stringify({ ir: { x0, y0, w, h, horas: listos }, cuadros }));
console.log(cuadros.length, 'cuadros,', listos.length, 'infrarrojos,', (fs.statSync(`${SALIDA}/datos.json`).size / 1024).toFixed(0), 'KB');
