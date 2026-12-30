/** Lo que informan los tres aeropuertos con dato público más cercanos, en lenguaje común. */
import { html, nothing, type TemplateResult } from 'lit-html';
import type { Fuente } from '../app/fuente';
import { ESTACIONES, type InformeMetar } from '../fuentes/metar';
import type { Metar } from '../nucleo/metar';
import { HORA, horaConDia } from '../nucleo/tiempo';
import { con, falta, juntar, mayuscula, procedencia, valor } from './piezas';
import './aeropuertos.css';

const SIN_INFORME = 3 * HORA;
const POR_CERCANIA = [...ESTACIONES].sort((a, b) => a.km - b.km);

/** Tormenta encima, cerca o solo la nube a la vista: no es lo mismo y no se dice igual. */
export function tormenta(m: Metar): { sello: string; texto: string } | null {
  const t = m.fenomenos.filter((f) => /^tormenta(?! de )/.test(f));
  if (t.some((f) => !f.includes('en los alrededores'))) return { sello: 'alto', texto: 'Tormenta en el aeropuerto' };
  if (t.length) return { sello: 'atencion', texto: 'Tormenta cerca del aeropuerto' };
  return m.tormenta ? { sello: 'atencion', texto: 'Nubes de tormenta a la vista' } : null;
}

/** El informe en una o varias oraciones. */
export function enPalabras(m: Metar): string {
  return [
    m.fenomenos.join(', '),
    m.viento === 'calma' ? 'viento en calma' : m.viento && `viento ${m.viento}`,
    m.visibilidad && `visibilidad de ${m.visibilidad}`,
    m.nubes.join(', '),
    m.presion !== null && `presión de ${m.presion} hPa`,
  ].filter((s): s is string => !!s).map((s) => `${mayuscula(s)}.`).join(' ');
}

function estacion(s: (typeof ESTACIONES)[number], f: Fuente<InformeMetar>, ahora: number): TemplateResult {
  const m = f.v!.por[s.id] ?? null;
  const cab = html`<div class="ap-cab"><h3>${s.nombre}<small>${`${s.km}\u00a0km al ${s.dir}`}</small></h3>
    ${m ? html`<p class="ap-temp">${valor('med', con(m.temperatura, '°C'))}</p>` : nothing}</div>`;
  const deNoche = s.id === 'SAOC' ? ' De noche ese aeropuerto no suele informar.' : '';
  if (!m) return html`<li>${cab}<p class="ap-no"><b>No informó en las últimas 3 horas.</b>${deNoche}</p></li>`;
  const t = tormenta(m);
  return html`<li>${cab}
    ${ahora - m.hora > SIN_INFORME ? html`<p class="ap-no"><b>No hay informe de las últimas 3 horas.</b>${deNoche} Este es el último que llegó.</p>` : nothing}
    ${t ? html`<p class="ap-tormenta"><span class="sello ${t.sello}">${t.texto}</span> a las ${horaConDia(m.hora, ahora)}</p>` : nothing}
    <p>${juntar(enPalabras(m))}</p>
    ${m.sinTraducir.length ? html`<p class="ap-crudo">Sin traducir: ${m.sinTraducir.join(' ')}</p>` : nothing}
    <p class="ap-crudo"><span class="oculto">Informe original: </span><code>${m.crudo}</code></p>
    ${procedencia({ tipo: 'med', por: 'en el aeropuerto', hora: m.hora, ahora })}</li>`;
}

export function aeropuertos(f: Fuente<InformeMetar>, ahora: number): TemplateResult {
  const cab = html`<h2>En los aeropuertos</h2>
    <p class="bajada">Son las estaciones más cercanas que publican sus informes en el servicio de aviación de Estados Unidos. Ninguna está en Bell Ville: sirven para ver qué pasa alrededor.</p>`;
  if (!f.v) return html`${cab}${falta('informes de los aeropuertos', f)}`;
  return html`${cab}
    ${f.error ? html`<div class="falta" role="status"><p><b>No se pudo actualizar.</b> ${f.error} Lo que sigue es lo último que llegó.</p>
      <button type="button" class="chico" ?disabled=${f.pidiendo} @click=${() => void f.pedir()}>${f.pidiendo ? 'Probando…' : 'Probar de nuevo'}</button></div>` : nothing}
    <ul class="ap">${POR_CERCANIA.map((s) => estacion(s, f, ahora))}</ul>`;
}
