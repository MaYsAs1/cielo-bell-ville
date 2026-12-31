import { html, nothing, type TemplateResult } from 'lit-html';
import type { App } from '../app/app';
import type { EstadoAhora } from '../nucleo/estado';
import { nombreRumbo } from '../nucleo/geo';
import { MIN, diaSemana, fechaCorta, horaLocal, reloj } from '../nucleo/tiempo';
import { con, juntar, minuscula, procedencia } from './piezas';

/** Rosa chica: hacia dónde está el rayo más cercano. El norte, arriba. */
const rosa = (grados: number) => html`<svg class="rosa" viewBox="-30 -30 60 60" role="img" aria-label=${`Hacia el ${nombreRumbo(grados)}`}>
  <circle r="21" fill="none" stroke="currentColor" stroke-width="1.5" />
  <path d="M0 -21v5M0 21v-5M21 0h-5M-21 0h5" stroke="currentColor" stroke-width="1.5" />
  <text y="-23.5" text-anchor="middle">N</text>
  <path transform=${`rotate(${Math.round(grados)})`} d="M0 -19L6 7L0 3L-6 7Z" fill="var(--rayo)" /></svg>`;

let ultimo: { nivel: string; texto: string } | null = null;
/** Para el lector de pantalla: habla cuando cambia el nivel de riesgo, no cada vez que la distancia se mueve un poco. */
function anuncio(e: EstadoAhora): string {
  if (ultimo?.nivel !== e.nivel) ultimo = { nivel: e.nivel, texto: `${e.nombreNivel}. ${e.titulo}. ${e.consejo}` };
  return ultimo.texto;
}

export function encabezado(app: App, e: EstadoAhora, ahora: number): TemplateResult {
  const d = app.rayos.v;
  const c = e.cercano;
  const conRosa = c && c.km >= 5;
  const buscando = !d && !app.rayos.error;
  // Sin actividad alcanza con un renglón
  const calma = e.nivel === 'bajo';
  return html`<header class="estado ${calma ? 'calma' : ''}" id="estado" tabindex="-1">
    <p class="tope"><strong>Tormentas</strong><span>${diaSemana(ahora)} ${fechaCorta(ahora)}, ${horaLocal(ahora)}</span></p>
    <p class="oculto" role="status">${buscando ? '' : anuncio(e)}</p>
    <div class="frase">
      <h1>${buscando ? 'Buscando rayos cerca…' : juntar(e.titulo)}</h1>${conRosa ? rosa(c.rumbo) : nothing}
    </div>
    ${buscando ? html`<p class="riesgo">Todavía no hay dato. Si oís truenos, quedate adentro.</p>` : html`
    <div class="fila"><p class="riesgo">${calma ? nothing : html`<span class="sello ${e.nivel}">${e.nombreNivel}</span>`}${juntar(e.consejo)}</p></div>
    ${e.detalle.map((t) => html`<p class="det">${juntar(t)}</p>`)}
    ${!d ? html`<button type="button" class="chico" ?disabled=${app.rayos.pidiendo} @click=${() => void app.rayos.pedir()}>${app.rayos.pidiendo ? 'Probando…' : 'Probar de nuevo'}</button>` : nothing}`}
    ${Math.abs(reloj.desfase) >= 1.5 * MIN ? html`<p class="det">El reloj del teléfono ${reloj.desfase > 0 ? 'atrasa' : 'adelanta'} unos ${con(Math.round(Math.abs(reloj.desfase) / MIN), 'minutos')}. Acá se usa la hora corregida.</p>` : nothing}
    ${d ? procedencia({
      tipo: 'med', hora: d.fin, ahora, lectura: app.rayos,
      ...(e.desde !== null ? { horaTexto: `de ${horaLocal(e.desde)} a ${horaLocal(d.fin)}` } : {}),
      por: d.origen === 'crudo' ? 'por el satélite GOES-19' : 'por el satélite GOES-19, en imagen',
    }) : nothing}
    ${d?.respaldo ? html`<p class="pro falla">Falló el dato directo: ${minuscula(d.respaldo)} Esto sale de la imagen de NOAA, que llega con más atraso.</p>` : nothing}
  </header>`;
}
