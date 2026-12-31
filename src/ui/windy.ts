/**
 * Radar de la Argentina, en el marco gratuito de Windy y con su marca. Va en su propia dirección porque es una página ajena:
 * si algún día esta usara COOP/COEP, los encabezados no pueden ir acá, porque el marco dejaría de abrir.
 */
import { html, nothing } from 'lit-html';
import { keyed } from 'lit-html/directives/keyed.js';
import { Espera } from '../app/fuente';
import { ruta } from '../app/rutas';
import { RADAR_SMN, cabecera, type Todo } from './secciones';

export const MARCO = 'https://embed.windy.com/embed.html?type=map&location=coordinates&zoom=7&overlay=radar&product=radar&lat=-32.63&lon=-62.69';
let estado: 'nada' | 'probando' | 'bien' | 'mal' = 'nada', vez = 0;
const vence = new Espera();

/** De un marco ajeno no se puede saber si abrió: se prueba antes si Windy contesta */
async function probar(cambio: () => void): Promise<void> {
  estado = 'probando';
  vence.poner(5 * 60_000);
  const esta = ++vez;
  const anda = await fetch(MARCO, { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(12_000) }).then(() => true, () => false);
  if (esta !== vez) return;
  estado = anda ? 'bien' : 'mal';
  cambio();
}
/** Al volver a la página después de un rato, se abre de nuevo para que traiga lo último */
export function volverWindy(): void { if (vence.cumplida) cerrarWindy(); }

/** Al salir: la próxima vez se abre de nuevo, con lo último */
export function cerrarWindy(): void { if (estado !== 'nada') { estado = 'nada'; vez++; } }

export function paginaRadar({ app, rutas, ahora }: Todo) {
  if (estado === 'nada') void probar(app.cambio);
  return html`${cabecera(rutas, ruta('radar'), ahora)}
    <div class="windy">${estado === 'bien' ? keyed(vez, html`<iframe src=${MARCO} title="Radar de la Argentina, por Windy.com" allowfullscreen></iframe>`)
      : html`<p>${estado === 'mal' ? html`Windy no responde: no se puede ver el radar acá. <button type="button" class="chico" @click=${() => { void probar(app.cambio); app.cambio(); }}>Probar de nuevo</button>` : 'Abriendo Windy…'}</p>`}</div>
    <div class="windy-pie">${estado === 'bien' ? html`<p>Radar por <a href="https://www.windy.com/" target="_blank" rel="noopener">Windy.com</a>, que muestra la hora sobre el mapa. De noche puede haber manchas que no son lluvia, sino ecos del suelo: si no se mueven y el <a href=${rutas.href('mapa', '?capa=infrarrojo')}>infrarrojo</a> no tiene nubes ahí, desconfiá.</p>` : nothing}
      <a class="chico" href=${RADAR_SMN} target="_blank" rel="noopener">Radar oficial del SMN</a></div>`;
}
