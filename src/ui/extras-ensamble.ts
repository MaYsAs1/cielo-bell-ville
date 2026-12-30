/** Rango probable de los próximos días según las 31 corridas del ensamble GFS. */
import { html, nothing, svg, type TemplateResult } from 'lit-html';
import type { Extras } from '../app/extras';
import { CORRIDAS, type Ensamble } from '../fuentes/extras';
import { cuantasPasan, rango, type Cuenta, type Rango } from '../nucleo/percentiles';
import { DIA, HORA, claveDia, diaCorto, diaSemana, fechaCorta } from '../nucleo/tiempo';
import { inicioDia, marco, pedidoA, recorrer, techo } from './extras';
import { con, falta, mayuscula, num } from './piezas';

export const RAFAGA_FUERTE = 60;
export interface DiaEnsamble {
  t: number;
  max: Rango | null; min: Rango | null; lluvia: Rango | null; rafaga: Rango | null;
  mas1: Cuenta | null; mas10: Cuenta | null; mas60: Cuenta | null;
}

/** Resumen de cada día desde hoy. Los días ya pasados de una copia guardada no se muestran. */
export function resumir(e: Ensamble, ahora: number): DiaEnsamble[] {
  const hoy = inicioDia(ahora);
  return e.dias.flatMap((t, i) => (t < hoy ? [] : [{
    t, max: rango(e.v.max[i]!), min: rango(e.v.min[i]!), lluvia: rango(e.v.lluvia[i]!), rafaga: rango(e.v.rafaga[i]!),
    mas1: cuantasPasan(e.v.lluvia[i]!, 1), mas10: cuantasPasan(e.v.lluvia[i]!, 10), mas60: cuantasPasan(e.v.rafaga[i]!, RAFAGA_FUERTE),
  }]));
}

const nombreDia = (t: number, ahora: number) => {
  const m = t + 12 * HORA;
  return claveDia(m) === claveDia(ahora) ? 'hoy' : claveDia(m) === claveDia(ahora + DIA) ? 'mañana' : diaSemana(m);
};
/** "25 a 29 °C, mediana 27". Si al redondear no queda rango, un solo número. */
export function enPalabras(r: Rango | null, unidad: string, dec = 0): string {
  if (!r) return 'sin dato';
  const a = num(r.p10, dec), b = num(r.p90, dec), m = num(r.p50, dec);
  return a === b ? con(r.p50, unidad, dec) : `${a} a ${con(r.p90, unidad, dec)}, mediana ${m}`;
}

const CUENTAS = [['mas1', 'más de 1 mm de lluvia'], ['mas10', 'más de 10 mm de lluvia'], ['mas60', `ráfagas de más de ${RAFAGA_FUERTE} km/h`]] as const;
const CAB = 32, SEP = 12, TOPE = 22, FILA = 46;

function grafico(ex: Extras, ds: DiaEnsamble[], sel: number, W: number, ahora: number): TemplateResult {
  const x0 = 34, x1 = W, n = ds.length, cw = (x1 - x0) / n;
  const cx = (k: number) => x0 + cw * (k + 0.5);
  const val = (f: (d: DiaEnsamble) => Rango | null, p: 'p10' | 'p90') => ds.flatMap((d) => { const r = f(d); return r ? [r[p]] : []; });
  const tM = val((d) => d.max, 'p90'), tm = val((d) => d.min, 'p10');
  const piso = tm.length ? Math.floor(Math.min(...tm) / 5) * 5 : 0;
  const ps = [
    { titulo: 'Máxima y mínima del día, °C', alto: 118, r: [piso, tM.length ? Math.max(techo(Math.max(...tM), 5), piso + 10) : 10] as const, marcas: [], series: [{ v: (d: DiaEnsamble) => d.max, dx: 5, tinta: 'var(--tinta)' }, { v: (d: DiaEnsamble) => d.min, dx: -5, tinta: 'var(--tinta2)' }] },
    { titulo: 'Lluvia del día, mm', alto: 66, r: [0, Math.max(10, techo(Math.max(0, ...val((d) => d.lluvia, 'p90')), 10))] as const, marcas: [], series: [{ v: (d: DiaEnsamble) => d.lluvia, dx: 0, tinta: 'var(--lluvia)' }] },
    { titulo: 'Ráfaga más fuerte del día, km/h', alto: 74, r: [0, Math.max(80, techo(Math.max(0, ...val((d) => d.rafaga, 'p90')), 20))] as const, marcas: [RAFAGA_FUERTE], series: [{ v: (d: DiaEnsamble) => d.rafaga, dx: 0, tinta: 'var(--tinta)' }] },
  ];
  let y = TOPE;
  const lugar = ps.map((p) => { const c = y; y += CAB + p.alto + SEP; return c; });
  const yC = y + 6, H = yC + 20 + CUENTAS.length * FILA;
  const { punta, tecla } = recorrer({ W, x0, x1, n, sel: () => Math.min(ex.diaEnsamble, n - 1), pagina: 2, centrado: true }, (k) => { ex.diaEnsamble = k; ex.cambio(); });
  const d0 = ds[sel]!;
  return html`<svg class="horas ens" viewBox=${`0 0 ${W} ${H}`} width=${W} height=${H} tabindex="0" role="slider" aria-label="Día del ensamble"
      aria-valuemin="0" aria-valuemax=${n - 1} aria-valuenow=${sel} aria-valuetext=${`${nombreDia(d0.t, ahora)}. ${lectura(d0).map(([a, b]) => `${a}: ${b}`).join('. ')}`}
      @pointerdown=${punta} @pointermove=${punta} @pointerup=${punta} @keydown=${tecla}>
    ${[[0, TOPE - 1], ...ps.map((p, q) => [lugar[q]! + CAB, p.alto]), ...CUENTAS.map((_, q) => [yC + 30 + q * FILA, 29])].map(([a, h]) => svg`<rect x=${x0 + cw * sel} width=${cw} y=${a!} height=${h!} fill="var(--tinta)" opacity=".12" />`)}
    ${ds.map((d, k) => svg`<text class=${k === sel ? 'nom' : 'ej'} x=${cx(k)} y="14" text-anchor="middle">${claveDia(d.t + 12 * HORA) === claveDia(ahora) ? 'Hoy' : mayuscula(diaCorto(d.t + 12 * HORA))}</text>`)}
    ${ps.map((p, q) => {
      const y1 = lugar[q]! + CAB, y0 = y1 + p.alto, [a, b] = p.r;
      const yv = (v: number) => y0 - ((v - a) / (b - a)) * p.alto;
      return svg`<text class="nom" x="0" y=${y1 - 13}>${p.titulo}</text>
        <line x1=${x0} x2=${x1} y1=${y1} y2=${y1} stroke="var(--linea)" /><line x1=${x0} x2=${x1} y1=${y0} y2=${y0} stroke="var(--tinta2)" />
        ${p.marcas.map((v) => svg`<line x1=${x0} x2=${x1} y1=${yv(v)} y2=${yv(v)} stroke="var(--tinta2)" stroke-dasharray="1 3" />`)}
        ${[a, ...p.marcas, b].map((v) => svg`<text class="ej" x=${x0 - 6} y=${yv(v) + 4} text-anchor="end">${num(v)}</text>`)}
        ${ds.map((d, k) => p.series.map((s) => {
          const r = s.v(d);
          if (!r) return svg`<text class="ej" x=${cx(k)} y=${y0 - 6} text-anchor="middle">s/d</text>`;
          const X = cx(k) + s.dx, A = yv(r.p10), B = yv(r.p90);
          return svg`<g stroke=${s.tinta} stroke-width="2"><line x1=${X} x2=${X} y1=${A} y2=${B} stroke-dasharray="5 2.5" />
            <path d=${`M${X - 4.5} ${A}h9M${X - 4.5} ${B}h9`} /></g><circle cx=${X} cy=${yv(r.p50)} r="4" fill=${s.tinta} stroke="var(--hondo)" stroke-width="1.25" />`;
        }))}`;
    })}
    <text class="nom" x="0" y=${yC + 8}>Cuántas corridas dan…</text>
    ${CUENTAS.map(([c, titulo], q) => {
      const yt = yC + 26 + q * FILA;
      return svg`<text x="0" y=${yt}>${titulo}</text>
        ${ds.map((d, k) => {
          const v = d[c], w = Math.min(34, cw - 8), a = cx(k) - w / 2;
          return v ? svg`<text class=${v.si ? 'lee' : 'ej'} x=${cx(k)} y=${yt + 17} text-anchor="middle">${v.si}${v.de === CORRIDAS ? '' : `/${v.de}`}</text>
            <line x1=${a} x2=${a + w} y1=${yt + 22.5} y2=${yt + 22.5} stroke="var(--linea)" stroke-width="4" />
            ${v.si ? svg`<line x1=${a} x2=${a + (w * v.si) / v.de} y1=${yt + 22.5} y2=${yt + 22.5} stroke="var(--tinta)" stroke-width="4" stroke-dasharray="5 1.5" />` : nothing}`
            : svg`<text class="ej" x=${cx(k)} y=${yt + 17} text-anchor="middle">s/d</text>`;
        })}`;
    })}
  </svg>`;
}

function lectura(d: DiaEnsamble): [string, string][] {
  const c = (v: Cuenta | null) => (v ? `${v.si} de ${v.de}` : 'sin dato');
  return [
    ['Máxima', enPalabras(d.max, '°C')], ['Mínima', enPalabras(d.min, '°C')], ['Lluvia', enPalabras(d.lluvia, 'mm', d.lluvia && d.lluvia.p90 < 10 ? 1 : 0)], ['Ráfagas', enPalabras(d.rafaga, 'km/h')],
    ['Más de 1 mm', c(d.mas1)], ['Más de 10 mm', c(d.mas10)], [`Más de ${RAFAGA_FUERTE} km/h`, c(d.mas60)],
  ];
}

export function ensamble(ex: Extras, ahora: number, ancho = ex.ancho('ensamble')): TemplateResult {
  const f = ex.ensamble;
  const cab = html`<div class="cab"><h2>Qué tan seguro es el pronóstico</h2>
    <p class="bajada">Un ensamble es el mismo modelo corrido muchas veces con arranques apenas distintos: acá, ${CORRIDAS} corridas del GFS. Si se separan, el pronóstico es menos seguro.</p></div>`;
  if (!f.v) return marco(ahora, html`${cab}${falta('ensamble', f)}`, !!f.error);
  const ds = resumir(f.v, ahora);
  if (!ds.length) return marco(ahora, html`${cab}<p class="falta">El ensamble guardado ya no llega hasta hoy. Hace falta conexión para traer uno nuevo.</p>${pedidoA('mod', 'por NOAA, vía Open-Meteo', f, ahora)}`);
  const sel = Math.min(ex.diaEnsamble, ds.length - 1), d = ds[sel]!;
  return marco(ahora, html`${cab}
    <p class="elegida">${mayuscula(nombreDia(d.t, ahora))} <span>${fechaCorta(d.t + 12 * HORA)}</span></p>
    <dl class="lect">${lectura(d).slice(0, 4).map(([a, b]) => html`<div><dt>${a}</dt><dd>${b}</dd></div>`)}</dl>
    ${ancho ? grafico(ex, ds, sel, ancho, ahora) : nothing}
    <p class="nota">El trazo va del percentil 10 al 90: 8 de cada 10 corridas caen ahí. El punto es la mediana, con la mitad de las corridas a cada lado. Cada día se cuenta entero, de 0 a 24, también hoy.</p>
    <p class="nota"><b>Lo real se sale del rango más seguido de lo que parece.</b> Las corridas de un solo modelo suelen parecerse demasiado entre sí, así que “20 de 31” no es una probabilidad exacta.</p>
    ${pedidoA('mod', 'por NOAA (ensamble GFS), vía Open-Meteo', f, ahora)}
    <details><summary>Ver los días en una tabla</summary><div class="corre"><table>
      <thead><tr><th>Día</th><th>Máxima, °C</th><th>Mínima, °C</th><th>Lluvia, mm</th><th>Ráfagas, km/h</th><th>Más de 1 mm</th><th>Más de 10 mm</th><th>Más de ${RAFAGA_FUERTE} km/h</th></tr></thead>
      <tbody>${ds.map((q) => html`<tr><td>${mayuscula(diaCorto(q.t + 12 * HORA))} ${fechaCorta(q.t + 12 * HORA)}</td>
        ${([[q.max, 1], [q.min, 1], [q.lluvia, 1], [q.rafaga, 0]] as const).map(([r, dec]) => html`<td>${r ? html`${num(r.p10, dec)} a ${num(r.p90, dec)}<br /><b>${num(r.p50, dec)}</b>` : 's/d'}</td>`)}
        ${[q.mas1, q.mas10, q.mas60].map((c) => html`<td>${c ? `${c.si} de ${c.de}` : 's/d'}</td>`)}</tr>`)}</tbody>
    </table></div><p class="nota">Percentil 10 a 90 y, debajo, la mediana. Percentiles con interpolación lineal entre corridas ordenadas.</p></details>`);
}
