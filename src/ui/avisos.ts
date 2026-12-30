/** Interruptor de los avisos de rayos, con sus límites a la vista, y el cartel que aparece arriba cuando hay uno. */
import { html, nothing, type TemplateResult } from 'lit-html';
import { live } from 'lit-html/directives/live.js';
import type { Aviso, Avisos } from '../app/avisos';
import { RATO } from '../nucleo/estado';
import { lasHoras } from '../nucleo/tiempo';
import { juntar, minuscula } from './piezas';
import './avisos.css';

/** Va antes de <main>. La zona existe siempre, vacía: si no, los lectores de pantalla no anuncian lo que aparece. */
export function cartel(a: Avisos, ahora: number): TemplateResult {
  const v = a.visibles;
  // Queda hasta que lo cierren: pasado un rato, que no parezca lo de ahora. Sin contar los minutos, porque cada cambio se lee en voz alta
  const viejo = (q: Aviso) => q.hora !== undefined && ahora - q.hora > RATO;
  const cerrar = () => {
    a.cerrar();
    // El botón desaparece: sin esto, el teclado y el lector vuelven al principio de la página
    requestAnimationFrame(() => document.getElementById('estado')?.focus({ preventScroll: true }));
  };
  return html`<div class="cartel" role="alert">${v.length ? html`<div>
      <div class="txt">${v.map((q) => html`<p><b>${viejo(q) ? `Aviso de ${lasHoras(q.hora!, ahora)}: ${minuscula(juntar(q.titulo))}` : juntar(q.titulo)}</b> <span>${juntar(q.texto)}${viejo(q) ? ' Lo de ahora está abajo de este cartel.' : ''}</span></p>`)}</div>
      <button type="button" @click=${cerrar}>Entendido</button></div>` : nothing}</div>`;
}

const casilla = (texto: string, puesta: boolean, cambiar: (si: boolean) => void) => html`<label class="av-op">
  <input type="checkbox" .checked=${live(puesta)} @change=${(e: Event) => cambiar((e.target as HTMLInputElement).checked)} /><span>${texto}</span></label>`;

function permiso(a: Avisos): string | null {
  if (a.permiso === 'denied') return 'Este navegador tiene bloqueadas las notificaciones de la página. El aviso se va a ver y oír solo acá adentro. Se desbloquean en los permisos del sitio.';
  if (a.permiso === 'no-hay') return 'Este navegador no deja mandar notificaciones. El aviso se va a ver y oír solo acá adentro.';
  if (a.permiso === 'default') return 'Falta el permiso para mandar notificaciones. Sin él, el aviso se ve y se oye solo acá adentro.';
  return null;
}

export function seccionAvisos(a: Avisos): TemplateResult {
  const p = a.prendido ? permiso(a) : null;
  return html`<h2>Avisos</h2>
    <label class="av-op av-prin"><input type="checkbox" role="switch" .checked=${live(a.prendido)} @change=${(e: Event) => void a.prender((e.target as HTMLInputElement).checked)} />
      <span>Avisarme si hay rayos a menos de 30\u00a0km <small>Con la página abierta</small></span></label>
    <p class="nota"><b>No es una alerta oficial y puede no llegar.</b> Funciona solo mientras la página está abierta. Si el teléfono la suspende, con la pantalla apagada o al usar otra aplicación, no avisa. Además el dato del satélite llega con uno o dos minutos de atraso, y hasta 30 si está usando la imagen de respaldo.</p>
    ${a.prendido ? html`
      ${p ? html`<p class="falta">${p}</p>` : nothing}
      <div class="av-ops">
        ${casilla('Con sonido', a.sonido, (si) => a.opcion('sonido', si))}
        ${a.puedeVibrar ? casilla('Con vibración', a.vibracion, (si) => a.opcion('vibracion', si)) : nothing}
        ${a.puedePantalla ? casilla('Mantener la pantalla prendida (gasta batería)', a.pantalla, (si) => void a.dejarPantalla(si)) : nothing}
      </div>
      ${a.sonido && !a.sonidoListo ? html`<p class="nota">Para que pueda sonar, tocá la página una vez después de abrirla.</p>` : nothing}
      <button type="button" class="chico" @click=${() => a.probar()}>Probar el aviso</button>
      <p class="nota">Avisa cuando aparecen rayos a menos de 30\u00a0km, de nuevo si caen a menos de 10\u00a0km, otra vez si vuelven después de media hora, y si pasan más de 10\u00a0minutos sin datos nuevos (30 si está usando la imagen de respaldo). No avisa cuando se van.</p>` : nothing}`;
}
