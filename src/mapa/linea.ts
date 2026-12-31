/** La línea de tiempo: a la izquierda lo observado, a la derecha lo pronosticado, y en el medio, ahora. */
import { html, nothing, type TemplateResult } from 'lit-html';
import { live } from 'lit-html/directives/live.js';
import { HORA, horaConDia, partesLocales } from '../nucleo/tiempo';

export interface Linea {
  tiempo: 'observado' | 'pronosticado';
  horas: readonly number[];
  /** La que está puesta */
  t: number;
  ahora: number;
  elegir: (t: number) => void;
  /** Se tocó la mitad que esta capa no tiene */
  afuera: () => void;
}

/** Qué parte del ancho ocupa la mitad que la capa no tiene, en %. Alcanza para que se vea que existe. */
const RESTO = 17;

/** Dónde cae cada hora, de 0 a 100 */
export function lugarDe(l: Pick<Linea, 'tiempo' | 'horas' | 'ahora'>) {
  const a = l.tiempo === 'observado' ? l.horas[0]! : Math.min(l.ahora, l.horas[0]!), b = l.tiempo === 'observado' ? Math.max(l.ahora, l.horas.at(-1)!) : l.horas.at(-1)!;
  const desde = l.tiempo === 'observado' ? 0 : RESTO, ancho = 100 - RESTO;
  return {
    pct: (t: number) => desde + ((t - a) / (b - a || 1)) * ancho,
    /** null si cae en la otra mitad */
    hora: (pct: number): number | null => {
      if (l.tiempo === 'observado' ? pct > ancho + 1.5 : pct < desde - 1.5) return null;
      const t = a + ((pct - desde) / ancho) * (b - a);
      return l.horas.reduce((x, y) => (Math.abs(y - t) < Math.abs(x - t) ? y : x));
    },
  };
}

/** Las horas en punto que se escriben debajo, sin que se toquen */
export function marcasDe(horas: readonly number[]): number[] {
  const a = horas[0]!, b = horas.at(-1)!, total = (b - a) / HORA;
  const cada = [1, 2, 3, 6, 12, 24].find((h) => total / h <= 6) ?? 24;
  const r: number[] = [];
  for (let t = Math.ceil(a / HORA) * HORA; t <= b; t += HORA) if (partesLocales(t).hora % cada === 0) r.push(t);
  return r;
}

export function linea(l: Linea): TemplateResult {
  const { pct, hora } = lugarDe(l), obs = l.tiempo === 'observado', i = l.horas.indexOf(l.t);
  const mover = (e: KeyboardEvent) => {
    const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -6, PageUp: 6, Home: -1e6, End: 1e6 }[e.key];
    if (d === undefined) return;
    e.preventDefault();
    l.elegir(l.horas[Math.min(l.horas.length - 1, Math.max(0, i + d))]!);
  };
  const entrar = (e: Event) => { const t = hora(Number((e.target as HTMLInputElement).value) / 10); if (t === null) l.afuera(); else l.elegir(t); };
  const ya = Math.min(100, Math.max(0, pct(l.ahora)));
  return html`<div class="linea ${l.tiempo}">
    <p class="mitades" aria-hidden="true"><span class=${obs ? 'si' : ''}>Observado</span><span class=${obs ? '' : 'si'}>Pronosticado</span></p>
    <div class="riel">
      <i class="pasado" style=${`width:${obs ? pct(l.horas.at(-1)!) : ya}%`}></i>${obs ? html`<i class="espera" style=${`left:${pct(l.horas.at(-1)!)}%;width:${ya - pct(l.horas.at(-1)!)}%`}></i>` : nothing}
      <i class="futuro" style=${`left:${ya}%`}></i><i class="ya" style=${`left:${ya}%`}></i>
      ${l.horas.length <= 80 ? l.horas.map((t) => html`<i class="paso" style=${`left:${pct(t)}%`}></i>`) : nothing}
      <i class="perilla" style=${`left:${pct(l.t)}%`}></i>
      <input type="range" min="0" max="1000" step="1" .value=${live(String(Math.round(pct(l.t) * 10)))} aria-label="Hora del mapa" aria-valuetext=${`${obs ? 'observado' : 'pronosticado'}, ${horaConDia(l.t, l.ahora)}`} @input=${entrar} @keydown=${mover} />
    </div>
    <p class="marcas" aria-hidden="true">${marcasDe(l.horas).filter((t) => Math.abs(pct(t) - ya) > 7).map((t) => { const h = partesLocales(t); return html`<span style=${`left:${pct(t)}%`}>${h.hora === 0 && !obs ? horaConDia(t, l.ahora).replace(/ 00:00$/, '').replace(/^(\S+) \S+$/, '$1') : h.hora}</span>`; })}<span class="ya-t" style=${`left:${ya}%`}>ahora</span></p>
  </div>`;
}
