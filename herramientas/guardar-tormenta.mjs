/**
 * Baja del CDN de NOAA las imágenes GLM (cada 5 min) e infrarrojas (cada 10 min) de un período.
 * Uso: node herramientas/guardar-tormenta.mjs <carpeta> <desde ISO UTC> <hasta ISO UTC>
 * NOAA las borra a los 10 días aproximadamente. No pisa las que ya están.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const correr = promisify(execFile);
const [, , carpeta, desde, hasta] = process.argv;
const B = 'https://cdn.star.nesdis.noaa.gov/GOES19';
const dos = (n) => String(n).padStart(2, '0');
const sello = (t) => { const d = new Date(t); const j = Math.floor((t - Date.UTC(d.getUTCFullYear(), 0, 1)) / 864e5) + 1; return `${d.getUTCFullYear()}${String(j).padStart(3, '0')}${dos(d.getUTCHours())}${dos(d.getUTCMinutes())}`; };
const tareas = [];
for (let t = Date.parse(desde); t <= Date.parse(hasta); t += 6e4) {
  const m = new Date(t).getUTCMinutes(), s = sello(t);
  if (m % 5 === 1) tareas.push([`${B}/GLM/SECTOR/ssa/EXTENT3/${s}_GOES19-GLM-ssa-EXTENT3-1800x1080.jpg`, path.join(carpeta, 'glm', `${s}.jpg`)]);
  if (m % 10 === 0) tareas.push([`${B}/ABI/SECTOR/ssa/13/${s}_GOES19-ABI-ssa-13-1800x1080.jpg`, path.join(carpeta, 'ir13', `${s}.jpg`)]);
}
const faltan = [];
async function una([url, f]) {
  if (fs.existsSync(f)) return;
  const { stdout } = await correr('curl', ['-sS', '--retry', '3', '-m', '90', '-o', f + '.parcial', '-w', '%{http_code} %{content_type}', url]);
  if (stdout.startsWith('200 image/')) fs.renameSync(f + '.parcial', f);
  else { fs.rmSync(f + '.parcial', { force: true }); faltan.push(`${stdout} ${url}`); }
}
const cola = [...tareas];
await Promise.all(Array.from({ length: 6 }, async () => { while (cola.length) await una(cola.shift()); }));
console.log(`pedidas ${tareas.length}, faltan ${faltan.length}`); if (faltan.length) console.log(faltan.join('\n'));
