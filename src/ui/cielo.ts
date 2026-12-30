import { html, nothing, type TemplateResult } from 'lit-html';
import type { App } from '../app/app';
import type { EstadoAhora } from '../nucleo/estado';
import { siglaRumbo, nombreRumbo } from '../nucleo/geo';
import { diaSemana, fechaCorta, horaLocal } from '../nucleo/tiempo';
import { nombreTiempo } from '../fuentes/openmeteo';
import { con, falta, juntar, num, procedencia, valor } from './piezas';

/** Rosa chica: hacia dónde está el rayo más cercano. El norte, arriba. */
const rosa = (grados: number) => html`<svg class="rosa" viewBox="-30 -30 60 60" role="img" aria-label=${`Hacia el ${nombreRumbo(grados)}`}>
  <circle r="21" fill="none" stroke="currentColor" stroke-width="1.5" />
  <path d="M0 -21v5M0 21v-5M21 0h-5M-21 0h5" stroke="currentColor" stroke-width="1.5" />
  <text y="-23.5" text-anchor="middle">N</text>
  <path transform=${`rotate(${Math.round(grados)})`} d="M0 -19L6 7L0 3L-6 7Z" fill="var(--rayo)" /></svg>`;

export function encabezado(app: App, e: EstadoAhora, ahora: number): TemplateResult {
  const d = app.rayos.v;
  const c = d?.ventanas[0]?.cercano ?? null;
  const conRosa = c && e.nivel !== 'sin-dato' && c.km >= 5;
  const buscando = !d && !app.rayos.error;
  return html`<header class="estado" id="estado">
    <p class="tope"><strong>Cielo Bell Ville</strong><span>${diaSemana(ahora)} ${fechaCorta(ahora)}, ${horaLocal(ahora)}</span></p>
    <div class="frase" aria-live="polite">
      <h1>${buscando ? 'Buscando rayos cerca…' : juntar(e.titulo)}</h1>${conRosa ? rosa(c.rumbo) : nothing}
    </div>
    ${buscando ? html`<p class="riesgo">Todavía no hay dato. Si oís truenos, quedate adentro.</p>` : html`
    <div class="fila"><p class="riesgo"><span class="sello ${e.nivel}">${e.nombreNivel}</span>${juntar(e.consejo)}</p></div>
    ${e.detalle.map((t) => html`<p class="det">${juntar(t)}</p>`)}`}
    ${d ? procedencia({
      tipo: 'med', hora: d.fin, ahora, lectura: app.rayos,
      por: d.origen === 'crudo' ? 'por el satélite GOES-19' : 'por el satélite GOES-19, en imagen',
    }) : nothing}
    ${d?.respaldo ? html`<p class="pro falla">El dato directo falló, así que esto sale de la imagen de NOAA, que llega con más atraso.</p>` : nothing}
  </header>`;
}

export function superficie(app: App, ahora: number): TemplateResult {
  const p = app.pronostico.v;
  if (!p) return falta('valores actuales', app.pronostico);
  const a = p.actual;
  const viento = a.wind_direction_10m === null ? 'Viento' : `Viento del ${nombreRumbo(a.wind_direction_10m)}`;
  return html`<div class="ahora">
    <p class="temp">${valor('mod', a.temperature_2m === null ? '—' : num(a.temperature_2m, 1))}<small>°C</small></p>
    <p class="dato">${viento}<br />${valor('mod', con(a.wind_speed_10m, 'km/h'))}</p>
    <p class="dato">Ráfagas<br />${valor('mod', con(a.wind_gusts_10m, 'km/h'))}</p>
    <p class="dato">Humedad<br />${valor('mod', con(a.relative_humidity_2m, '%'))}</p>
    <p class="dato">Presión<br />${valor('mod', a.pressure_msl === null ? 'sin dato' : `${Math.round(a.pressure_msl)}\u00a0hPa`)}</p>
    <p class="tiempo">${nombreTiempo(a.weather_code)}, sensación de ${con(a.apparent_temperature, '°C')}</p>
    ${procedencia({ tipo: 'mod', por: 'por Open-Meteo para Bell Ville', hora: a.t, ahora, lectura: app.pronostico })}
  </div>`;
}

export const sigla = siglaRumbo;
