/**
 * Retroprueba del seguimiento de tormentas: pasa los rayos reales de una noche por muchos
 * "pueblos virtuales" y mide si las horas de llegada se cumplen.
 * celdas.json sale de: npx tsx herramientas/celdas-de-imagenes.ts datos/tormenta-2026-12-30/glm celdas.json 520
 * Uso: npx tsx herramientas/retroprueba.ts <celdas.json> [paso_km] [parte/total] [salida.json]
 * Con las partes listas: npx tsx herramientas/retroprueba.ts sumar <parte.json>…  (escribe src/datos/seguimiento.json)
 */
import fs from 'node:fs';
import { seguir, type Cuadro } from '../src/nucleo/nucleos';

if (process.argv[2] === 'sumar') {
  sumar(process.argv.slice(3));
  process.exit(0);
}
const datos = JSON.parse(fs.readFileSync(process.argv[2]!, 'utf8')) as { t: number; c: [number, number, number][] }[];
const PASO = +(process.argv[3] ?? 60);
const MIN = 60_000;
const recorte = (d: (typeof datos)[number], e0: number, n0: number): Cuadro => ({
  t: d.t, celdas: d.c.filter(([e, n]) => Math.abs(e - e0) < 200 && Math.abs(n - n0) < 200).map(([e, n, peso]) => ({ e: e - e0, n: n - n0, peso })),
});
const [PARTE, PARTES] = (process.argv[4] ?? '0/1').split('/').map(Number) as [number, number];
const ORDEN = ['viene', 'sin-estimar', 'pasa-lejos', 'se-aleja'] as const;
let lugar = 0;
const llegoIgual: Record<string, number> = {};
const cuenta: Record<string, number> = {};
const errores: number[] = [];
let dentro = 0, nunca = 0, base = 0, baseSi = 0, anchos = 0, confiables = 0, total = 0;
for (let e0 = -260; e0 <= 260; e0 += PASO)
  for (let n0 = -200; n0 <= 200; n0 += PASO) {
    if (lugar++ % PARTES !== PARTE) continue;
    for (let i = 6; i + 12 < datos.length; i++) {
      const ns = seguir(datos.slice(i - 6, i + 1).reverse().map((d) => recorte(d, e0, n0)));
      total += ns.length;
      confiables += ns.filter((n) => n.confiable).length;
      if (ns.some((n) => n.llegada.tipo === 'encima')) { cuenta.encima = (cuenta.encima ?? 0) + 1; continue; }
      const real = datos.slice(i + 1).find((d) => d.c.some(([e, n]) => Math.hypot(e - e0, n - n0) <= 10))?.t ?? null;
      const cerca = ns.filter((n) => n.cercaKm < 100);
      if (cerca.length) { base++; if (real && real - datos[i]!.t <= 60 * MIN) baseSi++; }
      const primera = ns.map((n) => n.llegada).filter((l) => l.tipo === 'llega').sort((a, b) => a.central - b.central)[0];
      // Lo más serio que se dijo de los núcleos cercanos: "se-aleja" es que todos se alejaban
      const k = primera ? 'llega' : (ORDEN.find((o) => cerca.some((q) => q.llegada.tipo === o)) ?? 'nada');
      cuenta[k] = (cuenta[k] ?? 0) + 1;
      if (real && real - datos[i]!.t <= 60 * MIN) llegoIgual[k] = (llegoIgual[k] ?? 0) + 1;
      if (!primera) continue;
      anchos += (primera.hasta - primera.desde) / MIN;
      if (real === null || real > primera.hasta + 30 * MIN) { nunca++; continue; }
      errores.push((real - primera.central) / MIN);
      if (real >= primera.desde && real <= primera.hasta) dentro++;
    }
  }
const crudo = { cuenta, llegoIgual, dentro, nunca, base, baseSi, anchos, confiables, total, errores: errores.map((x) => +x.toFixed(1)) };
if (process.argv[5]) fs.writeFileSync(process.argv[5], JSON.stringify(crudo));
errores.sort((a, b) => a - b);
const q = (p: number) => errores[Math.floor(p * (errores.length - 1))]?.toFixed(0);
const n = cuenta.llega ?? 0;
console.log('situaciones', cuenta, `| seguimientos confiables: ${confiables}/${total}`);
console.log(`avisos con hora: ${n}; margen medio ${(anchos / n).toFixed(0)} min; dentro del margen ${((100 * dentro) / n).toFixed(0)} %; no llegó ${((100 * nunca) / n).toFixed(0)} %`);
console.log(`error (real - previsto) min: p10 ${q(0.1)}, p50 ${q(0.5)}, p90 ${q(0.9)}`);
console.log(`referencia: con rayos a menos de 100 km, llegaron en 1 h el ${((100 * baseSi) / base).toFixed(0)} % de las veces (n=${base})`);
console.log('llegaron rayos a menos de 10 km dentro de la hora, según lo que se había dicho:', Object.fromEntries(Object.keys(cuenta).filter((k) => k !== 'encima').map((k) => [k, `${Math.round((100 * (llegoIgual[k] ?? 0)) / cuenta[k]!)} %`])));

interface Parte { cuenta: Record<string, number>; llegoIgual: Record<string, number>; dentro: number; base: number; baseSi: number; anchos: number }
function sumar(archivos: string[]): void {
  const ps = archivos.map((f) => JSON.parse(fs.readFileSync(f, 'utf8')) as Parte);
  const s = (f: (p: Parte) => number | undefined) => ps.reduce((a, p) => a + (f(p) ?? 0), 0);
  const casos = (k: string) => s((p) => p.cuenta[k]), parte = (k: string) => +(s((p) => p.llegoIgual[k]) / casos(k)).toFixed(2);
  const r = {
    nota: 'herramientas/retroprueba.ts sobre las 43 imágenes de la tormenta del 30/12/2026, pueblos virtuales cada 25 km, todos los instantes',
    avisos: casos('llega'), llegaronEnLaHora: parte('llega'), dentroDelHorario: +(s((p) => p.dentro) / casos('llega')).toFixed(2), anchoMedioMin: Math.round(s((p) => p.anchos) / casos('llega')),
    vieneCasos: casos('viene'), vienePeroSinHora: parte('viene'),
    seAlejaCasos: casos('se-aleja'), seAlejaPeroLlego: parte('se-aleja'),
    pasaLejosCasos: casos('pasa-lejos'), pasaLejosPeroLlego: parte('pasa-lejos'),
    referencia: +(s((p) => p.baseSi) / s((p) => p.base)).toFixed(2),
  };
  fs.writeFileSync('src/datos/seguimiento.json', JSON.stringify(r, null, 1));
  console.log(r);
}
