/**
 * Deja los informes de los aeropuertos como archivo, para un alojamiento sin servidor (GitHub Pages). Lo corre
 * .github/workflows/publicar.yml cada media hora, con el mismo código que usa el Worker.
 * Uso: tsx herramientas/metar-estatico.ts dist/api/metar
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { crearApi } from '../worker/api.ts';

const salida = process.argv[2];
if (!salida) throw new Error('Falta el archivo de salida.');
const r = await crearApi()(new Request('http://local/api/metar'));
const texto = await r.text();
await mkdir(dirname(salida), { recursive: true });
// Si la fuente falló, el archivo dice por qué y la página lo muestra: el resto se publica igual
await writeFile(salida, texto);
console.log(r.ok ? `${JSON.parse(texto).length} informes` : `Sin informes: ${texto}`);
