/** Lo que se puede decir, con cuidado, sobre hacia dónde va cada tormenta. */
import { html, nothing, type TemplateResult } from 'lit-html';
import type { App } from '../app/app';
import { distanciaTexto, type EstadoAhora } from '../nucleo/estado';
import { nombreRumbo } from '../nucleo/geo';
import { SEGUIR_HASTA_KM, type NucleoSeguido } from '../nucleo/nucleos';
import type { Ventana } from '../fuentes/rayos';
import S from '../datos/seguimiento.json';
import { MIN, las } from '../nucleo/tiempo';
import { con, mayuscula, num, minuscula, procedencia, valor, type Trozo } from './piezas';

const ORDEN = { encima: 0, llega: 1, viene: 2, 'sin-estimar': 3, 'pasa-lejos': 4, 'se-aleja': 5 } as const;
const pct = (x: number) => `${Math.round(x * 100)}\u00a0%`;
const a5 = (t: number, arriba: boolean) => (arriba ? Math.ceil : Math.floor)(t / (5 * MIN)) * 5 * MIN;

export function relevantes(n: NucleoSeguido[], maximo = 3): NucleoSeguido[] {
  return n.filter((q) => q.cercaKm <= SEGUIR_HASTA_KM).sort((a, b) => ORDEN[a.llegada.tipo] - ORDEN[b.llegada.tipo] || a.cercaKm - b.cercaKm).slice(0, maximo);
}

/** El horario sale del último dato, que puede tener un rato: si ya empezó o ya pasó, no se lo da como algo que falta. */
function horario(desde: number, hasta: number, ahora: number): Trozo {
  const a = a5(desde, false), b = a5(hasta, true);
  if (b <= ahora) return html`Podía llegar entre ${valor('est', las(a))} y ${valor('est', las(b))}, y esa hora ya pasó: puede estar cerca. Mirá el estado de arriba.`;
  if (a <= ahora) return html`Si sigue igual, puede llegar en cualquier momento, hasta ${valor('est', las(b))}.`;
  return html`Si sigue igual, llegaría entre ${valor('est', las(a))} y ${valor('est', las(b))}.`;
}

export function describirNucleo(q: NucleoSeguido, ahora: number): { titulo: string; mueve: Trozo; llega: Trozo } {
  const l = q.llegada;
  // El rumbo se toma de la celda más cercana, que es de donde vendría
  const c = q.celdas.reduce((a, b) => (Math.hypot(b.e, b.n) < Math.hypot(a.e, a.n) ? b : a));
  const hacia = nombreRumbo((Math.atan2(c.e, c.n) * 180) / Math.PI);
  return {
    titulo: l.tipo === 'encima' ? `A menos de ${con(10, 'km')}` : `Al ${hacia}, con el borde a unos ${con(Math.round(q.cercaKm / 5) * 5, 'km')}`,
    mueve: q.movimiento && q.confiable
      ? html`Va hacia el ${nombreRumbo(q.movimiento.hacia)} a unos ${valor('est', con(Math.round(q.movimiento.kmh / 5) * 5, 'km/h'))}.`
      : '',
    llega: l.tipo === 'encima' ? 'Quedate adentro.'
      : l.tipo === 'llega' ? horario(l.desde, l.hasta, ahora)
      : l.tipo === 'viene' ? 'Viene hacia acá. Al borde le falta más de una hora, así que no doy un horario, pero puede haber rayos cerca antes.'
      : l.tipo === 'pasa-lejos' ? 'No viene derecho hacia acá, pero puede cambiar de rumbo o pueden formarse otros núcleos: no lo tomes como seguro.'
      : l.tipo === 'se-aleja' ? 'Por ahora se mueve en otra dirección. Eso no quiere decir que ya puedas salir.'
      : l.motivo.includes('dudoso') ? 'No se puede seguir bien su movimiento, así que no hay hora de llegada.' : `Sin hora de llegada. ${l.motivo}`,
  };
}

const dudoso = (q: NucleoSeguido) => q.llegada.tipo === 'sin-estimar' && q.llegada.motivo.includes('dudoso');
const unir = (v: string[]) => (v.length < 2 ? v.join('') : `${v.slice(0, -1).join(', ')} y ${v.at(-1)}`);

/** Los que no se pueden seguir van juntos en un solo renglón: repetir la misma duda no agrega nada. */
export function listaNucleos(n: NucleoSeguido[], ahora: number): TemplateResult {
  const cerca = relevantes(n, 99), dudas = cerca.filter(dudoso).slice(0, 4);
  // De los que están encima alcanza con uno: todos dirían lo mismo
  const claros = cerca.filter((q, i) => !dudoso(q) && !(q.llegada.tipo === 'encima' && i > 0)).slice(0, 3);
  const lugares = [...new Set(dudas.map((q) => minuscula(describirNucleo(q, ahora).titulo.replace(', con el borde', ''))))];
  return html`<ul class="nucleos">${claros.map((q) => {
      const d = describirNucleo(q, ahora);
      return html`<li class=${q.llegada.tipo}><h3>${d.titulo}</h3><p>${d.mueve} ${d.llega}</p></li>`;
    })}
    ${dudas.length ? html`<li><h3>${claros.length ? (lugares.length > 1 ? 'Otros sin seguimiento claro' : 'Otro sin seguimiento claro') : 'Sin seguimiento claro'}</h3>
      <p>${mayuscula(unir(lugares))}. No se puede seguir bien su movimiento, así que no hay hora de llegada.</p></li>` : nothing}</ul>`;
}

/** Los núcleos salen de los últimos 5 minutos y el estado de arriba mira más: que uno no diga que no hay nada cuando el otro dice que sí. */
export function sinNucleos(v: Ventana[], lejos: number): Trozo {
  const u = v.find((q) => q.cercano && q.cercano.km <= SEGUIR_HASTA_KM);
  if (u) return html`En los últimos minutos no quedó ningún núcleo para seguir a menos de ${con(SEGUIR_HASTA_KM, 'km')}, pero hasta ${las(u.fin)} hubo rayos ${distanciaTexto(u.cercano!.km)}. Mirá el estado de arriba.`;
  return html`No hay núcleos con rayos a menos de ${con(SEGUIR_HASTA_KM, 'km')}${lejos ? `, aunque sí más lejos (${lejos})` : ''}. Una tormenta también puede formarse acá mismo, sin venir de ningún lado.`;
}

/** El título compara el rayo más cercano de cada momento; el seguimiento, hacia dónde se mueve cada núcleo. */
export const seContradicen = (e: EstadoAhora, r: NucleoSeguido[]) =>
  e.tendencia.tendencia === 'acerca' && r.some((q) => q.llegada.tipo === 'se-aleja' || q.llegada.tipo === 'pasa-lejos') && !r.some((q) => ['encima', 'llega', 'viene'].includes(q.llegada.tipo));

export function seguimiento(app: App, e: EstadoAhora, ahora: number): TemplateResult {
  const n = app.nucleos(ahora), r = relevantes(n), d = app.rayos.v;
  const lejos = n.length - n.filter((q) => q.cercaKm <= SEGUIR_HASTA_KM).length;
  return html`<div class="cab"><h2>Hacia dónde van las tormentas</h2></div>
    ${e.nivel === 'sin-dato' || !d ? html`<p class="falta">Sin un dato de rayos bueno y reciente no se pueden seguir las tormentas.</p>`
      : d.ventanas.length < 3 ? html`<p class="nota">Hacen falta los últimos 30 minutos de rayos para seguir las tormentas${app.ahorro ? '. Con el ahorro de datos se juntan de a poco' : '. Se están bajando'}.</p>`
      : !r.length ? html`<p class="nota">${sinNucleos(d.ventanas, lejos)}</p>`
      : html`${seContradicen(e, relevantes(n, 99)) ? html`<p class="falta">Los rayos más cercanos están más cerca que hace un rato, aunque ningún núcleo parezca venir para acá. Guiate por el estado de arriba.</p>` : nothing}
        ${listaNucleos(n, ahora)}
        <details><summary>Cuánto le acierta</summary><p class="nota">Se probó con los rayos reales de ${S.noches} tormentas de noviembre y diciembre de 2026, distintas de las que se usaron para ajustarlo, simulando pueblos cada 80 km. Dio un horario ${num(S.avisos)} veces: en el ${pct(S.llegaronEnLaHora)} hubo rayos a menos de 10 km dentro de la hora, y en el ${pct(S.dentroDelHorario)} llegaron en el horario dado, que en promedio abarca ${S.anchoMedioMin} minutos. La mayoría de las veces no alcanzó para seguir la tormenta: ahí los hubo el ${pct(S.sinEstimar)} de las veces. Cuando dijo que una venía pero sin horario, el ${pct(S.vienePeroSinHora)}. Y cuando dijo que se alejaban o que no venían derecho, igual los hubo el ${pct(S.seAlejaPeroLlego)} y el ${pct(S.pasaLejosPeroLlego)}.</p></details>`}
    ${d ? procedencia({ tipo: 'est', por: 'por esta página con los rayos de GOES-19', hora: d.fin, ahora }) : nothing}`;
}
