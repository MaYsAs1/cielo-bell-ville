/** El menú: barra fija abajo en el celular, columna al costado en la compu. Lleva siempre el aviso del SMN. */
import { html, nothing, svg, type TemplateResult } from 'lit-html';
import { MENU, ruta, type IdMenu, type Rutas } from '../app/rutas';
import './menu.css';

/** Dibujos de 24 x 24, con el mismo trazo que la regla del corte */
const DIBUJO: Record<IdMenu, TemplateResult> = {
  ahora: svg`<path d="M2 17.5h20M6.2 17.5a5.8 5.8 0 0 1 11.6 0M12 8V4.5M5 10.6 2.8 8.4M19 10.6l2.2-2.2M5 21h14" />`,
  mapa: svg`<circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4.2" /><path d="M12 1.5v5M12 17.5v5M1.5 12h5M17.5 12h5" />`,
  pronostico: svg`<path d="M3 3v18h18" /><path d="m6.5 15 4-5.5 3.6 3.2L20 5" />`,
  tormentas: svg`<path d="M13.8 2.5 5.5 13.6h5.6L9.4 21.5l8.9-11.8h-5.8z" />`,
  mas: svg`<path d="M3 6.5h18M3 12h18M3 17.5h11" />`,
};

const enlaceSMN = html`<a href="https://www.smn.gob.ar/alertas" target="_blank" rel="noopener">smn.gob.ar</a>`;

export function menu(rutas: Rutas, rayosCerca: boolean, cuando: string): TemplateResult {
  return html`<nav class="menu" aria-label="Secciones">
    <p class="marca"><b>Cielo Bell Ville</b><span>${cuando}</span></p>
    <ul>${MENU.map((id) => {
      const aca = rutas.actual?.menu === id;
      return html`<li><a href=${rutas.href(id)} aria-current=${aca ? (rutas.actual!.id === id ? 'page' : 'true') : nothing}>
        <svg viewBox="0 0 24 24" aria-hidden="true">${DIBUJO[id]}</svg><span>${ruta(id).titulo}</span>
        ${id === 'tormentas' && rayosCerca ? html`<i class="hay"><span class="oculto">, hay rayos cerca</span></i>` : nothing}</a></li>`;
    })}</ul>
    <p class="smn">No reemplaza las alertas oficiales del SMN. ${enlaceSMN}</p>
  </nav>`;
}
