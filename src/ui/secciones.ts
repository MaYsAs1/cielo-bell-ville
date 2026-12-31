/** Cómo se arma cada sección con sus partes. Las partes están en los demás archivos de esta carpeta. */
import { html, nothing, type TemplateResult } from 'lit-html';
import { live } from 'lit-html/directives/live.js';
import type { App } from '../app/app';
import type { Avisos } from '../app/avisos';
import { ruta, type IdRuta, type Ruta, type Rutas } from '../app/rutas';
import type { Trueno } from '../app/trueno';
import type { Corte } from '../nucleo/corte';
import type { EstadoAhora } from '../nucleo/estado';
import { diaCorto, fechaCorta, horaLocal } from '../nucleo/tiempo';
import { aeropuertos } from './aeropuertos';
import { seccionAvisos } from './avisos';
import { encabezado } from './cielo';
import { capas, explicacion } from './corte';
import { aire, ensamble, modelos, normal, sol } from './extras';
import { proximasHoras, sieteDias } from './horas';
import { indice } from './indice';
import { mayuscula } from './piezas';
import { seguimiento } from './seguimiento';
import { seccionTrueno } from './trueno';
import './secciones.css';

export interface Todo { app: App; rutas: Rutas; avisos: Avisos; trueno: Trueno; e: EstadoAhora; corte: Corte | null; ahora: number; ancho: (que: string) => number }

/** Una franja de cielo con el título: arriba el cielo, abajo el suelo, como en las otras páginas */
export function cabecera(rutas: Rutas, r: Ruta, ahora: number): TemplateResult {
  const padre = 'padre' in r ? ruta(r.padre) : null;
  return html`<header class="cabecera">
    ${padre ? html`<a class="subir" data-subir href=${rutas.href(padre.id)}><svg viewBox="0 0 12 20" aria-hidden="true"><path d="M10 2 2 10l8 8" fill="none" stroke="currentColor" stroke-width="2" /></svg>${padre.titulo}</a>` : nothing}
    <div><h1>${r.titulo}</h1><p>${mayuscula(diaCorto(ahora))} ${fechaCorta(ahora)}, ${horaLocal(ahora)}</p></div></header>`;
}

const lista = (rutas: Rutas, xs: [id: IdRuta, que: string][]) => html`<ul class="puertas">${xs.map(([id, que]) => html`<li><a href=${rutas.href(id)}><b>${ruta(id).titulo}</b><span>${que}</span>
  <svg viewBox="0 0 12 20" aria-hidden="true"><path d="m2 2 8 8-8 8" fill="none" stroke="currentColor" stroke-width="2" /></svg></a></li>`)}</ul>`;

export const pronostico = ({ app, rutas, e, ahora, ancho }: Todo) => html`${cabecera(rutas, ruta('pronostico'), ahora)}
  <div class="tierra"><div class="par">
    <section data-ancho="horas">${proximasHoras(app, ahora, ancho('horas'))}</section>
    <section>${sieteDias(app, e, ahora)}
      ${lista(rutas, [['modelos', 'GFS, ECMWF e ICON lado a lado: dónde coinciden y dónde no'], ['rango', 'Entre qué valores puede caer cada día, según 31 corridas'], ['normal', 'Si lo que viene es mucho o poco para esta época']])}</section>
  </div></div>`;

const TRAZOS = html`<section class="trazos"><h2>El trazo dice cuánto confiar</h2><ul>
  <li><i class="t-med"></i><span><b>Lleno, medido.</b> Lo vio un satélite o lo registró una estación.</span></li>
  <li><i class="t-mod"></i><span><b>Cortado, modelado.</b> Lo calculó una computadora; puede errarle.</span></li>
  <li><i class="t-est"></i><span><b>Rayado, estimado.</b> Es una deducción de esta página: tomalo como aproximado.</span></li></ul></section>`;

export const tormentas = ({ app, trueno, e, corte, ahora }: Todo) => html`<section id="cielo" aria-label="Rayos y corte vertical">
    ${encabezado(app, e, ahora)}${capas(app, corte, ahora)}</section>
  <div id="suelo" aria-hidden="true"><div id="metros"></div></div>
  <div class="tierra">
    ${e.nivel === 'bajo' ? nothing : html`<section class="sola">${seguimiento(app, e, ahora)}</section>`}
    <div class="par tres">
      <section>${seccionTrueno(trueno, ahora)}</section>
      <section>${indice(app, e, ahora)}</section>
      <section>${explicacion(app, corte, ahora)}</section>
    </div>
  </div>`;

export const RADAR_SMN = 'https://www.smn.gob.ar/radar';
const ALERTAS_SMN = 'https://www.smn.gob.ar/alertas';
export const oficial = html`<h2>Servicio Meteorológico Nacional</h2>
  <p class="bajada">Es el único que emite alertas oficiales. Esta página no las copia ni las reemplaza: el SMN no permite leerlas en forma automática.</p>
  <p class="botones"><a class="chico" href=${ALERTAS_SMN} target="_blank" rel="noopener">Alertas del SMN</a><a class="chico" href=${RADAR_SMN} target="_blank" rel="noopener">Radar oficial del SMN</a></p>`;

export const mas = ({ app, rutas, avisos, ahora }: Todo) => html`${cabecera(rutas, ruta('mas'), ahora)}
  <div class="tierra"><div class="par">
    <div>
      <section>${oficial}</section>
      <section>${seccionAvisos(avisos)}</section>
      <section><h2>Datos móviles</h2>
        <label class="av-op"><input type="checkbox" role="switch" .checked=${live(app.ahorro)} @change=${(x: Event) => app.ponerAhorro((x.target as HTMLInputElement).checked)} />
          <span>Ahorrar datos</span></label>
        <p class="nota">Abrir la página baja unos 6,5 MB, casi todo de rayos, y después unos 12 MB por hora mientras la mirás. El mapa suma 1 o 2 MB por cada capa que abras, y varios más si ponés la animación. Con el ahorro son unos 2 MB al abrir y 6 por hora, pero lee los rayos cada 5 minutos en vez de cada minuto, y le falta la media hora anterior. ${app.ahorro && app.vigilando() ? 'Ahora los avisos están prendidos, así que igual los lee cada minuto.' : ''}</p></section>
      <section><h2>También</h2>${lista(rutas, [['sol', 'Recorrido del sol, índice UV por hora y fase de la luna'], ['aire', 'Partículas, ozono y el índice de calidad']])}</section>
    </div>
    <section>${aeropuertos(app.metar, ahora)}</section>
  </div>
  ${TRAZOS}
  <section class="sola" id="fuentes"><h2>De dónde sale todo</h2>
    <ul class="fuentes">
      <li><b>Rayos:</b> <a href="https://www.star.nesdis.noaa.gov/goes/">NOAA</a>, sensor GLM del satélite GOES-19.</li>
      <li><b>Imágenes de satélite:</b> <a href="https://earthdata.nasa.gov/gibs">NASA GIBS</a>, parte de EOSDIS. Son del GOES-19 de NOAA, de IMERG (lluvia estimada), de OMPS (humo y polvo) y de VIIRS, vía <a href="https://www.earthdata.nasa.gov/data/tools/firms">FIRMS</a> (focos de calor).</li>
      <li><b>Radar:</b> <a href="https://www.rainviewer.com/">RainViewer</a> para el regional y <a href="https://www.windy.com/">Windy.com</a> para el de la Argentina. El oficial es <a href=${RADAR_SMN}>el del SMN</a>.</li>
      <li><b>Pronóstico y valores actuales:</b> <a href="https://open-meteo.com/">datos de Open-Meteo.com</a>, licencia <a href="https://creativecommons.org/licenses/by/4.0/deed.es">CC BY 4.0</a>, con modelos de NOAA (GFS), <a href="https://www.ecmwf.int/en/forecasts/datasets/open-data">ECMWF</a> (IFS) y DWD (ICON). Las capas de modelos del mapa son de ahí.</li>
      <li><b>Aire, UV y valores normales:</b> CAMS y ERA5, de Copernicus y ECMWF, vía Open-Meteo.</li>
      <li><b>Aeropuertos:</b> informes METAR, vía <a href="https://aviationweather.gov/">aviationweather.gov</a> (NOAA).</li>
      <li><b>Fondo del mapa:</b> <a href="https://www.ign.gob.ar/AreaServicios/Argenmap/Introduccion">Instituto Geográfico Nacional</a> de la República Argentina, Natural Earth (dominio público) y <a href="https://www.geonames.org/">GeoNames</a> (CC BY 4.0). Se dibuja con <a href="https://maplibre.org/">MapLibre</a> y con la <a href="https://github.com/open-meteo/weather-map-layer">librería de mapas de Open-Meteo</a>.</li>
    </ul>
    <p class="nota">No reemplaza las alertas oficiales del SMN. Que no se detecten rayos no significa que sea seguro salir.</p></section>
  </div>`;

/** Las páginas de adentro: una sola parte, con el camino para volver */
const suelta = (id: IdRuta, extra: string, que: (t: Todo) => TemplateResult) => (t: Todo) => html`${cabecera(t.rutas, ruta(id), t.ahora)}
  <div class="tierra"><section class="suelta" data-extra=${extra}>${que(t)}</section></div>`;
export const paginaModelos = suelta('modelos', 'modelos', ({ app, ahora }) => modelos(app.extras, ahora));
export const paginaRango = suelta('rango', 'ensamble', ({ app, ahora }) => ensamble(app.extras, ahora));
export const paginaNormal = suelta('normal', 'normal', ({ app, ahora }) => normal(app.extras, app.pronostico, ahora));
export const paginaSol = suelta('sol', 'sol', ({ app, ahora }) => sol(app.extras, app.pronostico, ahora));
export const paginaAire = suelta('aire', 'aire', ({ app, ahora }) => aire(app.extras, ahora));

export const perdida = (rutas: Rutas) => html`<div class="tierra perdida"><h1>Esa dirección no existe</h1>
  <p class="bajada">Puede que el enlace esté cortado o sea de una versión anterior de la página.</p><p class="mas-links"><a href=${rutas.href('ahora')}>Ir a Ahora</a></p></div>`;
