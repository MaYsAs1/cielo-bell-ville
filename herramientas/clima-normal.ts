/**
 * Arma public/clima-normal.json: lo normal para cada día del año en Bell Ville, 1996 a 2025.
 * Se corre una sola vez:
 *
 *   npx tsx herramientas/clima-normal.ts                 baja los datos (cuesta unas 235 de las 10.000 consultas diarias de Open-Meteo)
 *   npx tsx herramientas/clima-normal.ts respuesta.json  usa una respuesta ya guardada de la misma URL
 *
 * El modelo se pide por su nombre (era5). Sin eso el archivo de Open-Meteo mezcla: hasta 2016 da la lluvia de ERA5 y
 * desde 2017 la de otro modelo más fino, y la mezcla corre las mínimas alrededor de medio grado a mitad de la serie.
 * Para una distribución de 30 años conviene una sola vara, aunque sea más gruesa.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { BELL_VILLE } from '../src/nucleo/geo';
import { DESDE, HASTA, climatologia, codificar, type DiaHistorico } from '../src/nucleo/normal';

export const URL_ERA5 = `https://archive-api.open-meteo.com/v1/archive?latitude=${BELL_VILLE.lat}&longitude=${BELL_VILLE.lon}`
  + `&timezone=America%2FArgentina%2FCordoba&start_date=${DESDE}-01-01&end_date=${HASTA}-12-31`
  + '&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&models=era5';

interface Respuesta {
  latitude: number; longitude: number;
  daily: { time: string[]; temperature_2m_max: (number | null)[]; temperature_2m_min: (number | null)[]; precipitation_sum: (number | null)[] };
}

async function traer(): Promise<Respuesta> {
  const local = process.argv[2];
  if (local) return JSON.parse(readFileSync(local, 'utf8')) as Respuesta;
  const r = await fetch(URL_ERA5);
  if (!r.ok) throw new Error(`Open-Meteo respondió ${r.status}: ${await r.text()}`);
  return (await r.json()) as Respuesta;
}

const r = await traer();
const n = r.daily.time.length;
const esperados = Math.round((Date.UTC(HASTA, 11, 31) - Date.UTC(DESDE, 0, 1)) / 86_400_000) + 1;
if (n !== esperados || r.daily.time[0] !== `${DESDE}-01-01`) throw new Error(`Se esperaban ${esperados} días desde el ${DESDE}-01-01 y hay ${n} desde el ${r.daily.time[0]}.`);
// La grilla de ERA5 va de a cuarto de grado: si la celda no cae ahí, la respuesta es de otro modelo
if ((r.latitude * 4) % 1 || (r.longitude * 4) % 1) throw new Error(`La celda ${r.latitude}, ${r.longitude} no es de ERA5. Pedila con models=era5.`);

const dias = r.daily.time.map((fecha, i): DiaHistorico => ({ fecha, max: r.daily.temperature_2m_max[i] ?? null, min: r.daily.temperature_2m_min[i] ?? null, lluvia: r.daily.precipitation_sum[i] ?? null }));
const huecos = dias.filter((d) => d.max === null || d.min === null || d.lluvia === null).length;
const texto = JSON.stringify(codificar(climatologia(dias), [r.latitude, r.longitude]));
const destino = new URL('../public/clima-normal.json', import.meta.url);
writeFileSync(destino, texto);
console.log(`${n} días, ${huecos} con huecos. ${destino.pathname}: ${texto.length} bytes, ${gzipSync(texto, { level: 9 }).length} comprimido.`);
