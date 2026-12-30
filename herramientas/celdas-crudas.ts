/**
 * Baja el dato crudo de rayos de NOAA y lo pasa a las mismas celdas que usa la página, cada 5 minutos.
 * Uso: npx tsx herramientas/celdas-crudas.ts <inicio ISO> <horas> <salida.json.gz>
 * Cubre 480 km a cada lado, para que la retroprueba pueda mirar la tormenta desde otros puntos.
 */
import fs from 'node:fs';
import { gzipSync } from 'node:zlib';
import { LARGO_VENTANA, aCeldas } from '../src/fuentes/rayos';
import { porTandas } from '../src/fuentes/red';
import { aPlano, type Punto } from '../src/nucleo/geo';
import { interpretarListado, leerEventos, type ArchivoGLM } from '../src/nucleo/glmcrudo';
import { HORA, aSello } from '../src/nucleo/tiempo';

const BUCKET = 'https://noaa-goes19.s3.amazonaws.com/', LADO_KM = 480;
const desde = Date.parse(process.argv[2]!), hasta = desde + +process.argv[3]! * HORA;
const archivos: ArchivoGLM[] = [];
for (let t = desde; t < hasta; t += HORA) {
  const s = aSello(t);
  const xml = await (await fetch(`${BUCKET}?list-type=2&prefix=GLM-L2-LCFA/${s.slice(0, 4)}/${s.slice(4, 7)}/${s.slice(7, 9)}/`)).text();
  archivos.push(...interpretarListado(xml));
}
const ventanas = Array.from({ length: (hasta - desde) / LARGO_VENTANA }, (_, i) => ({ t: desde + (i + 1) * LARGO_VENTANA, n: 0, eventos: [] as Punto[] }));
let mal = 0;
await porTandas(archivos, 16, async (a) => {
  const v = ventanas[Math.floor(((a.inicio + a.fin) / 2 - desde) / LARGO_VENTANA)];
  if (!v) return;
  for (let intento = 0; ; intento++) {
    try {
      const ev = await leerEventos(async (x, y) => {
        const r = await fetch(BUCKET + a.clave, { headers: { Range: `bytes=${x}-${y - 1}` } });
        if (r.status !== 206) throw new Error(`respondió ${r.status}`);
        return new Uint8Array(await r.arrayBuffer());
      });
      for (const e of ev) { const q = aPlano(e); if (Math.abs(q.e) < LADO_KM && Math.abs(q.n) < LADO_KM) v.eventos.push(e); }
      v.n++;
      return;
    } catch (e) { if (intento === 3) { mal++; console.warn(a.clave, String(e)); return; } }
  }
});
const salida = ventanas.map((v) => ({ t: v.t, n: v.n, c: aCeldas(v.eventos).map((q) => [+q.e.toFixed(1), +q.n.toFixed(1), q.peso]) }));
fs.writeFileSync(process.argv[4]!, gzipSync(JSON.stringify(salida), { level: 9 }));
console.log(process.argv[4], `${archivos.length} archivos, ${mal} sin leer; menos archivos por ventana: ${Math.min(...salida.map((v) => v.n))}; celdas: ${salida.map((v) => v.c.length).join(' ')}`);
