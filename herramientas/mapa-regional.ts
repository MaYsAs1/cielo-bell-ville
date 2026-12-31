/**
 * Arma src/geo/regional.json: costas, límites y ciudades del sur de Sudamérica para dibujar sobre el satélite y los modelos,
 * y para que el mapa no quede vacío si falla el fondo del IGN. Correr con: npx tsx herramientas/mapa-regional.ts
 * Datos: Natural Earth (dominio público).
 */
import { writeFile } from 'node:fs/promises';

const DE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/';
const [O, S, E, N] = [-84, -57, -40, -14];
type P = [number, number];
interface Cosa { properties: Record<string, unknown>; geometry: { type: string; coordinates: never } | null }
const traer = async (n: string) => ((await (await fetch(`${DE}${n}.geojson`)).json()) as { features: Cosa[] }).features;
const lineas = (f: Cosa): P[][] => {
  const g = f.geometry;
  if (!g) return [];
  if (g.type === 'LineString') return [g.coordinates];
  if (g.type === 'MultiLineString' || g.type === 'Polygon') return g.coordinates;
  if (g.type === 'MultiPolygon') return (g.coordinates as P[][][]).flat();
  return [];
};
const adentro = ([x, y]: P) => x >= O && x <= E && y >= S && y <= N;
/** Tramos dentro del recuadro */
function recortar(l: P[]): P[][] {
  const r: P[][] = [[]];
  for (const p of l) if (adentro(p)) r.at(-1)!.push(p); else if (r.at(-1)!.length) r.push([]);
  return r.filter((t) => t.length > 1);
}
/** Douglas-Peucker: saca los puntos que se apartan menos de `tol` grados */
function aliviar(l: P[], tol: number): P[] {
  if (l.length < 3) return l;
  const a = l[0]!, b = l.at(-1)!, dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
  let k = 0, m = 0;
  for (let i = 1; i < l.length - 1; i++) {
    const p = l[i]!, d = L ? Math.abs(dx * (a[1] - p[1]) - (a[0] - p[0]) * dy) / L : Math.hypot(p[0] - a[0], p[1] - a[1]);
    if (d > m) { m = d; k = i; }
  }
  return m <= tol ? [a, b] : [...aliviar(l.slice(0, k + 1), tol).slice(0, -1), ...aliviar(l.slice(k), tol)];
}
const redondo = (l: P[]): P[] => l.map(([x, y]) => [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000]);
const listas = (fs: Cosa[], tol: number) => fs.flatMap(lineas).flatMap(recortar).map((l) => redondo(aliviar(l, tol)));

const [costa, paises, provincias, lagos, lugares] = await Promise.all(
  ['ne_50m_coastline', 'ne_50m_admin_0_boundary_lines_land', 'ne_10m_admin_1_states_provinces_lines', 'ne_50m_lakes', 'ne_10m_populated_places_simple'].map(traer));
const ciudades = lugares!
  .map((f) => ({ p: f.properties as { name: string; scalerank: number; pop_max: number; adm0name: string }, c: f.geometry!.coordinates as unknown as P }))
  .filter(({ p, c }) => adentro(c) && (p.adm0name === 'Argentina' || p.scalerank <= 6))
  .sort((a, b) => a.p.scalerank - b.p.scalerank || b.p.pop_max - a.p.pop_max)
  .map(({ p, c }) => [p.name === 'Tucumán' ? 'San Miguel de Tucumán' : p.name, ...redondo([c])[0]!, p.scalerank]);
const sale = {
  costa: listas(costa!, 0.01), paises: listas(paises!, 0.01),
  provincias: listas(provincias!.filter((f) => ['ARG', 'BRA', 'CHL', 'URY', 'PRY', 'BOL'].includes(String(f.properties.ADM0_A3))), 0.008),
  lagos: listas(lagos!, 0.01), ciudades,
};
const texto = JSON.stringify(sale);
await writeFile(new URL('../src/geo/regional.json', import.meta.url), texto);
console.log(`${Math.round(texto.length / 1024)} KB, ${Object.entries(sale).map(([k, v]) => `${k} ${v.length}`).join(', ')}`);
