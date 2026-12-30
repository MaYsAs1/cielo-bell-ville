/** Lo que se puede decir, con cuidado, sobre hacia dónde va cada tormenta. */
import { html, nothing, type TemplateResult } from 'lit-html';
import type { App } from '../app/app';
import type { EstadoAhora } from '../nucleo/estado';
import { nombreRumbo } from '../nucleo/geo';
import { SEGUIR_HASTA_KM, type NucleoSeguido } from '../nucleo/nucleos';
import S from '../datos/seguimiento.json';
import { MIN, las } from '../nucleo/tiempo';
import { con, mayuscula, num, minuscula, procedencia, valor, type Trozo } from './piezas';

const ORDEN = { encima: 0, llega: 1, viene: 2, 'sin-estimar': 3, 'pasa-lejos': 4, 'se-aleja': 5 } as const;
const pct = (x: number) => `${Math.round(x * 100)}\u00a0%`;
const a5 = (t: number, arriba: boolean) => (arriba ? Math.ceil : Math.floor)(t / (5 * MIN)) * 5 * MIN;

export function relevantes(n: NucleoSeguido[], maximo = 3): NucleoSeguido[] {
  return n.filter((q) => q.cercaKm <= SEGUIR_HASTA_KM).sort((a, b) => ORDEN[a.llegada.tipo] - ORDEN[b.llegada.tipo] || a.cercaKm - b.cercaKm).slice(0, maximo);
}

export function describirNucleo(q: NucleoSeguido): { titulo: string; mueve: Trozo; llega: Trozo } {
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
      : l.tipo === 'llega' ? html`Si sigue igual, llegaría entre ${valor('est', las(a5(l.desde, false)))} y ${valor('est', las(a5(l.hasta, true)))}.`
      : l.tipo === 'viene' ? 'Viene hacia acá. Al borde le falta más de una hora, así que no doy un horario, pero puede haber rayos cerca antes.'
      : l.tipo === 'pasa-lejos' ? 'No viene derecho hacia acá, pero puede cambiar de rumbo o pueden formarse otros núcleos: no lo tomes como seguro.'
      : l.tipo === 'se-aleja' ? 'Por ahora se mueve en otra dirección. Eso no quiere decir que ya puedas salir.'
      : l.motivo.includes('dudoso') ? 'No se puede seguir bien su movimiento, así que no hay hora de llegada.' : `Sin hora de llegada. ${l.motivo}`,
  };
}

const dudoso = (q: NucleoSeguido) => q.llegada.tipo === 'sin-estimar' && q.llegada.motivo.includes('dudoso');
const unir = (v: string[]) => (v.length < 2 ? v.join('') : `${v.slice(0, -1).join(', ')} y ${v.at(-1)}`);

/** Los que no se pueden seguir van juntos en un solo renglón: repetir la misma duda no agrega nada. */
export function listaNucleos(n: NucleoSeguido[]): TemplateResult {
  const cerca = relevantes(n, 99), claros = cerca.filter((q) => !dudoso(q)).slice(0, 3), dudas = cerca.filter(dudoso).slice(0, 4);
  const lugares = [...new Set(dudas.map((q) => minuscula(describirNucleo(q).titulo.replace(', con el borde', ''))))];
  return html`<ul class="nucleos">${claros.map((q) => {
      const d = describirNucleo(q);
      return html`<li class=${q.llegada.tipo}><h3>${d.titulo}</h3><p>${d.mueve} ${d.llega}</p></li>`;
    })}
    ${dudas.length ? html`<li><h3>${claros.length ? (lugares.length > 1 ? 'Otros sin seguimiento claro' : 'Otro sin seguimiento claro') : 'Sin seguimiento claro'}</h3>
      <p>${mayuscula(unir(lugares))}. No se puede seguir bien su movimiento, así que no hay hora de llegada.</p></li>` : nothing}</ul>`;
}

export function seguimiento(app: App, e: EstadoAhora, ahora: number): TemplateResult {
  const n = app.nucleos(ahora), r = relevantes(n), d = app.rayos.v;
  const lejos = n.length - n.filter((q) => q.cercaKm <= SEGUIR_HASTA_KM).length;
  return html`<div class="cab"><h2>Hacia dónde van las tormentas</h2></div>
    ${e.nivel === 'sin-dato' || !d ? html`<p class="falta">Sin un dato de rayos bueno y reciente no se pueden seguir las tormentas.</p>`
      : d.ventanas.length < 3 ? html`<p class="nota">Hacen falta los últimos 30 minutos de rayos para seguir las tormentas${app.ahorro ? '. Con el ahorro de datos se juntan de a poco' : '. Se están bajando'}.</p>`
      : !r.length ? html`<p class="nota">No hay núcleos con rayos a menos de ${con(SEGUIR_HASTA_KM, 'km')}${lejos ? `, aunque sí más lejos (${lejos})` : ''}. Una tormenta también puede formarse acá mismo, sin venir de ningún lado.</p>`
      : html`${listaNucleos(n)}
        <details><summary>Cuánto le acierta</summary><p class="nota">Se probó con la tormenta del 30/12/2026, simulando pueblos cada 25 km. Dio un horario ${num(S.avisos)} veces: en el ${pct(S.llegaronEnLaHora)} hubo rayos a menos de 10 km dentro de la hora, y en el ${pct(S.dentroDelHorario)} llegaron en el horario dado, que en promedio abarca ${S.anchoMedioMin} minutos. Cuando dijo que una venía pero sin horario, hubo rayos cerca dentro de la hora el ${pct(S.vienePeroSinHora)} de las veces. Y cuando dijo que se alejaban o que no venían derecho, igual los hubo el ${pct(S.seAlejaPeroLlego)} y el ${pct(S.pasaLejosPeroLlego)}. Es una sola noche: en otras puede andar peor.</p></details>`}
    ${d ? procedencia({ tipo: 'est', por: 'por esta página con los rayos de GOES-19', hora: d.fin, ahora }) : nothing}`;
}
