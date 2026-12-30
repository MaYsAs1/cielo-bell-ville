/** Pasa una carpeta de imágenes GLM a celdas (km al este y norte de Bell Ville). Uso: tsx celdas-de-imagenes.ts <carpeta> <salida.json> [radioKm] */
import fs from 'node:fs';
import path from 'node:path';
import jpeg from 'jpeg-js';
import { detectarRayos } from '../src/nucleo/glm';
import { MIN, deSello } from '../src/nucleo/tiempo';
const [, , dir, salida, radio] = process.argv;
const out = fs.readdirSync(dir!).filter((f) => f.endsWith('.jpg')).sort().map((f) => {
  const c = detectarRayos(jpeg.decode(fs.readFileSync(path.join(dir!, f)), { useTArray: true }), { radioKm: +(radio ?? 300) });
  return { t: deSello(f.slice(0, 11)) + 5 * MIN, c: c.map((q) => [+q.e.toFixed(1), +q.n.toFixed(1), q.peso]) };
});
fs.writeFileSync(salida!, JSON.stringify(out));
console.log(out.length, out.map((o) => o.c.length).join(' '));
