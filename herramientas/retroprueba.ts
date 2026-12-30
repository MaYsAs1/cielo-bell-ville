/**
 * Retroprueba del seguimiento de tormentas: pasa los rayos reales de varias noches por muchos "pueblos
 * virtuales", con las mismas celdas y los mismos 30 minutos que usa la página, y mide si lo que dice se cumple.
 * Las noches salen de herramientas/celdas-crudas.ts.
 *
 *   npx tsx herramientas/retroprueba.ts <salida.json> <noche>…     (por ejemplo 2026-12-24T03; tarda unos 20 s cada una)
 *   npx tsx herramientas/retroprueba.ts sumar <salida.json>…       (escribe src/datos/seguimiento.json)
 */
import fs from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { RADIO_LLEGADA_KM, SEGUIR_HASTA_KM, seguir } from '../src/nucleo/nucleos';

/** Con estas se eligieron los parámetros: no cuentan para medir el acierto */
const AJUSTE = ['2026-11-03T18', '2026-11-16T20', '2026-12-13T00', '2026-12-18T03', '2026-12-29T23'];
/** Estas se corrieron recién con todo elegido */
const PRUEBA = ['2026-11-13T20', '2026-11-19T21', '2026-12-06T03', '2026-12-08T04', '2026-12-09T08', '2026-12-21T22', '2026-12-22T23', '2026-12-24T03'];

const MIN = 60_000, PASO_KM = 80, VENTANAS = 6;
/** Lo más serio que se dijo de los núcleos a menos de 100 km; "se-aleja" es que todos se alejaban */
const ORDEN = ['viene', 'sin-estimar', 'pasa-lejos', 'se-aleja'] as const;
/** real, desde, hasta: minutos desde ese momento; real = null si no llegó en lo que resta de la noche */
interface Caso { dijo: string; real: number | null; desde?: number; hasta?: number; hay: boolean }
type Resultado = Record<string, Caso[]>;

function noche(nombre: string): Caso[] {
  const datos = JSON.parse(gunzipSync(fs.readFileSync(`datos/validacion/noches/${nombre}.json.gz`)).toString()) as { t: number; c: [number, number, number][] }[];
  const casos: Caso[] = [];
  for (let e0 = -240; e0 <= 240; e0 += PASO_KM) for (let n0 = -240; n0 <= 240; n0 += PASO_KM) {
    const visto = datos.map((d) => ({ t: d.t, celdas: d.c.filter(([e, n]) => Math.abs(e - e0) < 235 && Math.abs(n - n0) < 235).map(([e, n, peso]) => ({ e: e - e0, n: n - n0, peso })) }));
    const encima = visto.map((d) => d.celdas.some((c) => Math.hypot(c.e, c.n) <= RADIO_LLEGADA_KM));
    // Hace falta una hora por delante para saber qué pasó
    for (let i = VENTANAS - 1; i + 12 < datos.length; i++) {
      if (encima[i] || !visto[i]!.celdas.some((c) => Math.hypot(c.e, c.n) < SEGUIR_HASTA_KM)) continue;
      const t = datos[i]!.t, j = encima.indexOf(true, i + 1), real = j < 0 ? null : (datos[j]!.t - t) / MIN;
      const ns = seguir(visto.slice(i - VENTANAS + 1, i + 1).reverse()), cerca = ns.filter((q) => q.cercaKm < 100);
      const llega = ns.flatMap((q) => (q.llegada.tipo === 'llega' ? [q.llegada] : [])).sort((a, b) => a.central - b.central)[0];
      casos.push(llega
        ? { dijo: 'llega', real, desde: (llega.desde - t) / MIN, hasta: (llega.hasta - t) / MIN, hay: cerca.length > 0 }
        : { dijo: ORDEN.find((o) => cerca.some((q) => q.llegada.tipo === o)) ?? 'nada', real, hay: cerca.length > 0 });
    }
  }
  return casos;
}

function resumen(casos: Caso[]) {
  const enUnaHora = (c: Caso) => c.real !== null && c.real <= 60;
  const parte = (v: Caso[], f: (c: Caso) => boolean) => (v.length ? +(v.filter(f).length / v.length).toFixed(2) : null);
  const de = (k: string) => casos.filter((c) => c.dijo === k), avisos = de('llega');
  return {
    avisos: avisos.length, llegaronEnLaHora: parte(avisos, enUnaHora),
    dentroDelHorario: parte(avisos, (c) => c.real !== null && c.real >= c.desde! && c.real <= c.hasta!),
    anchoMedioMin: Math.round(avisos.reduce((s, c) => s + c.hasta! - c.desde!, 0) / avisos.length),
    vieneCasos: de('viene').length, vienePeroSinHora: parte(de('viene'), enUnaHora),
    sinEstimarCasos: de('sin-estimar').length, sinEstimar: parte(de('sin-estimar'), enUnaHora),
    seAlejaCasos: de('se-aleja').length, seAlejaPeroLlego: parte(de('se-aleja'), enUnaHora),
    pasaLejosCasos: de('pasa-lejos').length, pasaLejosPeroLlego: parte(de('pasa-lejos'), enUnaHora),
    referencia: parte(casos.filter((c) => c.hay), enUnaHora),
  };
}

const [orden, ...resto] = process.argv.slice(2);
if (orden === 'sumar') {
  const todo = Object.assign({}, ...resto.map((f) => JSON.parse(fs.readFileSync(f, 'utf8')))) as Resultado;
  const juntar = (noches: string[]) => resumen(noches.flatMap((n) => todo[n] ?? []));
  for (const n of Object.keys(todo).sort()) console.log(AJUSTE.includes(n) ? 'ajuste' : 'prueba', n, JSON.stringify(resumen(todo[n]!)));
  const ajuste = juntar(AJUSTE), prueba = juntar(PRUEBA);
  console.log('AJUSTE', ajuste, '\nPRUEBA', prueba);
  const faltan = PRUEBA.filter((n) => !todo[n]);
  if (faltan.length) throw new Error(`Faltan noches de prueba: ${faltan.join(', ')}`);
  fs.writeFileSync('src/datos/seguimiento.json', `${JSON.stringify({ nota: 'herramientas/retroprueba.ts, solo las noches que no se usaron para ajustar', noches: PRUEBA.length, ...prueba }, null, 1)}\n`);
} else fs.writeFileSync(orden!, JSON.stringify(Object.fromEntries(resto.map((n) => [n, noche(n)]))));
