/**
 * Valida la detección de rayos por imagen contra las posiciones crudas del GLM (GLM-L2-LCFA).
 * Uso: npx tsx herramientas/validar-rayos.ts [carpeta ...]
 * Cada carpeta tiene los JPG y un glm-crudo.json. Escribe datos/validacion/resultado.json y src/datos/validacion.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import jpeg from 'jpeg-js';
import { detectarRayos, masCercano, validarImagen } from '../src/nucleo/glm';
import { ALTURA_RAYOS_M, BELL_VILLE, SSA, SSA_INICIAL, aPixel, distanciaKm, nombreRumbo } from '../src/nucleo/geo';

const carpetas = process.argv.length > 2 ? process.argv.slice(2) : ['datos/tormenta-2026-12-30', 'datos/validacion'];
const filas: Record<string, unknown>[] = [];
const err: number[] = [], errIni: number[] = [];
let vp = 0, fp = 0, fn = 0, imgFP = 0, imgSin = 0;
for (const c of carpetas) {
  const crudo = JSON.parse(fs.readFileSync(path.join(c, 'glm-crudo.json'), 'utf8')) as Record<string, { destellos: number; eventos: [number, number][] }>;
  const dir = fs.existsSync(path.join(c, 'glm')) ? path.join(c, 'glm') : c;
  for (const [s, v] of Object.entries(crudo)) {
    const img = jpeg.decode(fs.readFileSync(path.join(dir, `${s}.jpg`)), { useTArray: true });
    const mal = validarImagen(img);
    if (mal) { console.log(s, 'IMAGEN RECHAZADA:', mal); continue; }
    const det = detectarRayos(img);
    const real = v.eventos.map(([lat, lon]) => ({ lat, lon })).filter((p) => distanciaKm(BELL_VILLE, p) <= 300);
    const a = masCercano(det), b = masCercano(real);
    // Coincidencia espacial: el centro de una celda y el de un evento pueden diferir hasta ~14 km
    const R = 14;
    const cerca = (p: { lat: number; lon: number }, q: { lat: number; lon: number }[]) => q.some((x) => Math.abs(x.lat - p.lat) < 0.2 && distanciaKm(x, p) <= R);
    const f = det.filter((p) => !cerca(p, real)).length, n = real.filter((p) => distanciaKm(BELL_VILLE, p) < 285 && !cerca(p, det)).length;
    fp += f; fn += n; vp += det.length - f;
    if (!real.length) { imgSin++; if (det.length) imgFP++; }
    let ini: number | null = null;
    if (a && b) {
      err.push(a.km - b.km);
      // Qué distancia hubiera dado la geometría inicial, sin paralaje
      const viejo = detectarRayos(img, { radioKm: 330 }).map((p) => aPixel(SSA, p, ALTURA_RAYOS_M)!).map((q) => ({ e: (q.px - aPixel(SSA_INICIAL, BELL_VILLE)!.px), n: q.py - aPixel(SSA_INICIAL, BELL_VILLE)!.py }));
      ini = Math.min(...viejo.map((q) => Math.hypot(q.e * 4.3, q.n * 5.2)));
      errIni.push(ini - b.km);
    }
    filas.push({ sello: s, imagenKm: a && Math.round(a.km), imagenRumbo: a && nombreRumbo(a.rumbo), realKm: b && Math.round(b.km), realRumbo: b && nombreRumbo(b.rumbo), pixeles: det.length, falsos: f, eventos: real.length, perdidos: n });
    console.log(s, `imagen ${a ? `${a.km.toFixed(0)} km ${nombreRumbo(a.rumbo)}` : 'sin rayos'} | real ${b ? `${b.km.toFixed(0)} km ${nombreRumbo(b.rumbo)}` : 'sin rayos'} | sin paralaje ni ajuste ${ini?.toFixed(0) ?? '-'} | px ${det.length} (${f} sin respaldo) | eventos ${real.length} (${n} sin detectar)`);
  }
}
const st = (v: number[]) => { const s = v.map(Math.abs).sort((x, y) => x - y); return { medio: +(s.reduce((x, y) => x + y, 0) / s.length).toFixed(1), mediana: +s[s.length >> 1]!.toFixed(1), p90: +s[Math.floor(s.length * 0.9)]!.toFixed(1), maximo: +s.at(-1)!.toFixed(1), sesgo: +(v.reduce((x, y) => x + y, 0) / v.length).toFixed(1) }; };
const otro = filas.filter((f) => f.realRumbo && f.imagenRumbo !== f.realRumbo);
const resumen = { imagenes: filas.length, errorDistanciaKm: st(err), errorConGeometriaInicialKm: st(errIni), pixelesConRespaldo: +(vp / (vp + fp)).toFixed(4), eventosPerdidos: +(fn / filas.reduce((s, f) => s + (f.eventos as number), 0)).toFixed(4), imagenesSinRayosReales: imgSin, deEllasConFalsaAlarma: imgFP, conRayos: err.length, cambiaRumbo: otro.length, cambiaRumboCerca: otro.filter((f) => (f.realKm as number) <= 12).length };
console.log(resumen);
fs.writeFileSync('datos/validacion/resultado.json', JSON.stringify({ resumen, filas }, null, 1));
// La página muestra estos números tal cual salen de acá
fs.mkdirSync('src/datos', { recursive: true });
fs.writeFileSync('src/datos/validacion.json', JSON.stringify(resumen, null, 1) + '\n');
