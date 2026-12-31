/** La leyenda: una barra con unidades, o muestras de color cuando la imagen no mide una sola cosa. */
import { html, nothing, type TemplateResult } from 'lit-html';
import { num } from '../ui/piezas';
import type { Leyenda } from './catalogo';
import { TRAMOS } from './rayos';

/** Sin punto de miles: «1020 hPa», no «1.020» */
export const cifra = (v: number, d = 0) => num(v, d).replace(/\.(?=\d{3})/g, '');

/** Dónde cae un valor en la barra, de 0 a 100 */
export function enBarra(l: Extract<Leyenda, { tipo: 'escala' }>, v: number): number {
  const f = l.log ? Math.log : (x: number) => x, a = f(l.escala[0]![0]), b = f(l.escala.at(-1)![0]);
  return Math.min(100, Math.max(0, ((f(v) - a) / (b - a)) * 100));
}

export const leyendaRayos = () => html`<p class="m-ley rayos-l"><span class="oculto">Color según hace cuánto se vieron: </span>Rayos, hace ${TRAMOS.map((x) => html`<span><i style=${`background:${x.color}`}></i>${x.hasta}</span>`)} min. Error: 10 a 15 km</p>`;

export function leyenda(l: Leyenda, nombre: string): TemplateResult {
  if (l.tipo === 'muestras') return html`<ul class="m-ley muestras" aria-label=${`Colores de ${nombre}`}>${l.items.map(([c, t]) => html`<li><i style=${`background:${c}`}></i>${t}</li>`)}</ul>`;
  const fondo = l.escala.map(([v, c]) => `${c} ${enBarra(l, v).toFixed(1)}%`).join(',');
  const f = (v: number) => cifra(v, v % 1 ? 1 : 0);
  return html`<div class="m-ley tira-c" role="img" aria-label=${`Escala en ${l.unidad}, de ${f(l.marcas[0]!)} a ${f(l.marcas.at(-1)!)}${l.yMas ? ' o más' : ''}`}><span class="uni">${l.unidad}</span>
    <div class="barra-c"><i style=${`background:linear-gradient(90deg,${fondo})`}></i>${l.marcas.map((v, i) => html`<span style=${`left:${enBarra(l, v)}%`}>${f(v)}${l.yMas && i === l.marcas.length - 1 ? '+' : ''}</span>`)}</div>${l.aparte ? html`<span class="aparte"><i style=${`background:${l.aparte[0]}`}></i>${l.aparte[1]}</span>` : nothing}</div>`;
}
