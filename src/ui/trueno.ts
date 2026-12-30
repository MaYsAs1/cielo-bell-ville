/** Barra fija de abajo, panel para medir la distancia de un trueno y sección con las últimas mediciones. */
import { html, nothing, type TemplateResult } from 'lit-html';
import { Trueno, comparar, distancia, kmHasta, margen, type Fase, type Medicion } from '../app/trueno';
import { distanciaTexto, type EstadoAhora } from '../nucleo/estado';
import { horaLocal, lasHoras } from '../nucleo/tiempo';
import { ESPERA_MS, MAX_SEGUNDOS_CREIBLE, relojito, type MedicionTrueno } from '../nucleo/trueno';
import { juntar, num, procedencia, valor } from './piezas';
import './trueno.css';

/** Tope de las reglas de distancia: más lejos que esto casi no se oye */
const KM_REGLA = 24;
const alto = (km: number) => `${Math.min(100, (km / KM_REGLA) * 100).toFixed(2)}%`;
const quieto = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const CONSEJO: Record<MedicionTrueno['peligro'], [nivel: string, nombre: string, texto: string]> = {
  inmediato: ['peligro', 'Peligro', 'Cayó muy cerca. Si estás afuera, metete ya en una casa o en un auto cerrado. Adentro, lejos de ventanas, enchufes y cañerías.'],
  cerca: ['peligro', 'Peligro', 'El próximo puede caer donde estás. Quedate adentro, lejos de ventanas, enchufes y cañerías.'],
  lejos: ['alto', 'Riesgo alto', 'Si oís el trueno, un rayo te puede alcanzar. Quedate bajo techo.'],
};

const cronoTexto = (t: Trueno) => num(quieto() ? Math.floor(t.segundos()) : t.segundos(), quieto() ? 0 : 1);
const vanTexto = (t: Trueno) => `Si lo oís ahora, cayó a unos ${distancia(kmHasta(t.segundos(), t.temperatura()))}.`;
const gastado = (ms: number) => `${((1 - ms / ESPERA_MS) * 100).toFixed(2)}%`;

/** Los números que corren se escriben directo: no hace falta redibujar la página diez veces por segundo. */
function pintar(t: Trueno): void {
  const poner = (dato: string, f: (e: HTMLElement) => void) => document.querySelectorAll<HTMLElement>(`[data-tr=${dato}]`).forEach(f);
  if (t.midiendo) {
    poner('crono', (e) => { e.textContent = cronoTexto(t); });
    poner('van', (e) => { e.textContent = juntar(vanTexto(t)); });
    poner('sube', (e) => { e.style.height = alto(kmHasta(t.segundos(), t.temperatura())); });
  }
  const r = t.restante();
  if (r) {
    poner('cuenta', (e) => { e.textContent = relojito(r); });
    poner('gastado', (e) => { e.style.width = gastado(r); });
  }
}

export function crearTrueno(cambio: () => void, temperatura: () => number | null): Trueno {
  let fase: Fase | null = null;
  const t = new Trueno(() => {
    cambio();
    if (t.fase === fase) return;
    fase = t.fase;
    // Después de que la página se dibuje: al medir, al botón grande; con el resultado, al panel; al cerrar, de vuelta a la barra
    requestAnimationFrame(() => {
      document.getElementById('tr-panel')?.scrollTo(0, 0);
      const id = fase === 'esperando' ? 'tr-oi' : fase ? 'tr-panel' : document.activeElement === document.body ? 'tr-vi' : null;
      // El recuadro del foco, solo si se está usando el teclado
      if (id) document.getElementById(id)?.focus({ preventScroll: true, focusVisible: conTeclado } as FocusOptions);
    });
  }, temperatura, pintar);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && t.fase) t.cerrar(); });
  return t;
}

/** Último dedo o tecla que bajó o se levantó: el `click` que llega después es el mismo toque y no cuenta. */
let ultimoToque = -Infinity;
let conTeclado = false;
if (typeof window !== 'undefined') {
  for (const n of ['pointerdown', 'pointerup', 'keydown', 'keyup']) {
    window.addEventListener(n, () => { conTeclado = n.startsWith('key'); if (n !== 'keydown') ultimoToque = performance.now(); }, true);
  }
}

/** Los dedos apoyados en los botones. Uno que se corre bastante era para desplazar la página, no un toque. */
const apoyados = new Map<number, { x: number; y: number; hora: number; boton: EventTarget | null; accion: (fijo: number) => void }>();
const CORRIDO_PX = 32;
if (typeof window !== 'undefined') for (const n of ['pointerup', 'pointercancel']) window.addEventListener(n, (e) => apoyados.delete((e as PointerEvent).pointerId));
/** El momento del toque lo pone el navegador: aunque la página esté ocupada y lo atienda tarde, la hora es la real. */
const horaDe = (e: Event) => { const ahora = performance.now(); return e.timeStamp > 0 && e.timeStamp <= ahora && ahora - e.timeStamp < 60_000 ? e.timeStamp : ahora; };

/**
 * Vale el momento en que baja el dedo o la tecla: esperar al `click` agrega cerca de 100 ms. El dedo se confirma
 * al levantarlo. El `click` suelto (sin dedo ni tecla) es el que mandan los lectores de pantalla.
 */
const alTocar = (accion: (fijo: number) => void) => (e: Event) => {
  const ahora = performance.now();
  if (e.type === 'click') {
    if (ahora - ultimoToque < 600) return;
  } else if (e instanceof KeyboardEvent) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    if (e.repeat) return;
    ultimoToque = ahora;
  } else {
    const p = e as PointerEvent;
    if (p.type === 'pointerdown') {
      if (p.button > 0) return;
      apoyados.set(p.pointerId, { x: p.clientX, y: p.clientY, hora: horaDe(p), boton: p.currentTarget, accion });
      // Si no, al levantar el dedo el foco vuelve al botón de abajo
      e.preventDefault();
      return;
    }
    const a = apoyados.get(p.pointerId);
    apoyados.delete(p.pointerId);
    if (p.type !== 'pointerup' || !a || Math.hypot(p.clientX - a.x, p.clientY - a.y) > CORRIDO_PX) return;
    // Con dos pulgares, el primero puede seguir apoyado en «Vi un relámpago»: ese toque va antes
    for (const [id, b] of apoyados) if (b.hora < a.hora && b.boton !== a.boton) { apoyados.delete(id); b.accion(b.hora); }
    return accion(a.hora);
  }
  accion(horaDe(e));
};

function segunSatelite(e: EstadoAhora): string {
  if (e.km === null) return ' Ahora no hay dato de rayos del satélite.';
  if (e.cercano && e.km < 30) return ` El satélite detectó rayos ${distanciaTexto(e.km)} hace poco.`;
  return e.km30 !== null && e.km30 < 30 ? ` El satélite detectó rayos ${distanciaTexto(e.km30)} en la última media hora.` : '';
}

const medidoPorVos = (hora: number, ahora: number) => procedencia({ tipo: 'med', por: 'por vos', hora, ahora });

function midiendo(t: Trueno): TemplateResult {
  const oi = alTocar((s) => t.oi(s));
  return html`<div class="tr-cab"><h2 id="tr-titulo">Contando desde el relámpago</h2>
      <button type="button" class="chico" @click=${() => t.cerrar()}>Cancelar</button></div>
    <div class="tr-crono" aria-hidden="true"><p><b data-tr="crono" .textContent=${cronoTexto(t)}></b> s</p>
      <p data-tr="van" .textContent=${juntar(vanTexto(t))}></p></div>
    <button type="button" id="tr-oi" class="tr-grande" @pointerdown=${oi} @pointerup=${oi} @pointercancel=${oi} @keydown=${oi} @click=${oi}>Oí el trueno</button>
    <p class="nota">Si en ${MAX_SEGUNDOS_CREIBLE} segundos no marcás nada, se corta solo.</p>`;
}

function medido(t: Trueno, m: Medicion, e: EstadoAhora, ahora: number): TemplateResult {
  const [nivel, nombre, texto] = CONSEJO[m.peligro];
  return html`<div class="tr-cab"><h2 id="tr-titulo" class="tr-km">A unos ${valor('med', juntar(distancia(m.km)))}</h2>
      <button type="button" class="chico" @click=${() => t.cerrar()}>Cerrar</button></div>
    <p class="tr-margen">Con el margen del dedo, ${juntar(margen(m))}. Pasaron ${num(m.segundos, 1)}\u00a0segundos.</p>
    <p class="tr-consejo"><span class="sello ${nivel}">${nombre}</span>${texto}${juntar(segunSatelite(e))}</p>
    <p class="tr-consejo">Esperá 30 minutos desde el último trueno. Si oís otro, marcalo abajo y la cuenta empieza de nuevo.</p>
    ${medidoPorVos(m.hora, ahora)}
    <p class="nota">${m.tC === null ? 'Cuenta hecha con el aire a 20\u00a0°C, porque falta la temperatura actual.' : `Cuenta hecha con el aire a ${num(m.tC)}\u00a0°C.`}</p>`;
}

const sinTrueno = (t: Trueno) => html`<div class="tr-cab"><h2 id="tr-titulo">Pasaron ${MAX_SEGUNDOS_CREIBLE}\u00a0segundos sin trueno</h2>
    <button type="button" class="chico" @click=${() => t.cerrar()}>Cerrar</button></div>
  <p class="tr-consejo">Corté la medición: a más de unos 20\u00a0km el trueno casi nunca se oye, y el viento o el ruido lo pueden tapar antes.</p>
  <p class="tr-consejo"><b>No oírlo no quiere decir que no haya peligro.</b> Si viste el relámpago, la tormenta puede venir para acá.</p>`;

function panel(t: Trueno, e: EstadoAhora, ahora: number): TemplateResult {
  const m = t.mediciones[0];
  const km = t.fase === 'medido' && m ? m.km : t.midiendo ? kmHasta(t.segundos(), t.temperatura()) : 0;
  return html`<section id="tr-panel" class="tr-panel" role="dialog" aria-labelledby="tr-titulo" tabindex="-1">
    <div class="tr-regla" aria-hidden="true">${[0, 5, 10, 15, 20].map((k) => html`<span style=${`bottom:${alto(k)}`}>${k}</span>`)}<span class="tr-u">km</span>
      <i data-tr="sube" style=${`height:${alto(km)}`}></i></div>
    <div class="tr-cuerpo">${t.fase === 'medido' && m ? medido(t, m, e, ahora) : t.midiendo ? midiendo(t) : sinTrueno(t)}</div>
  </section>`;
}

/** Si el botón que tenía el foco desapareció, el foco va al de al lado y no al principio de la página */
const alBoton = () => requestAnimationFrame(() => { if (document.activeElement === document.body) document.getElementById('tr-vi')?.focus({ preventScroll: true }); });

function tira(t: Trueno, ms: number, e: EstadoAhora): TemplateResult {
  if (ms === 0) return html`<div class="tr-tira lista">
    <p><b>Pasaron 30 minutos desde el último trueno que marcaste.</b> Con eso solo no alcanza para salir: mirá también <a href="#estado">los rayos de arriba</a>.${juntar(segunSatelite(e))}</p>
    <button type="button" @click=${() => { t.borrarCuenta(); alBoton(); }}>Cerrar</button></div>`;
  return html`<div class="tr-tira"><i class="tr-pasa" aria-hidden="true"><i data-tr="gastado" style=${`width:${gastado(ms)}`}></i></i>
    <p role="timer"><b data-tr="cuenta" .textContent=${relojito(ms)}></b> <i aria-hidden="true">Faltan</i> <span>para cumplir 30\u00a0minutos sin truenos</span></p>
    <button type="button" aria-label=${t.porBorrar ? 'Confirmar: borrar la cuenta de 30 minutos' : 'Borrar la cuenta de 30 minutos'} @click=${() => { t.pedirBorrar(); alBoton(); }}>${t.porBorrar ? '¿Seguro?' : 'Borrar'}</button></div>`;
}

/** Barra fija: el aviso del SMN, los dos botones de trueno y, si corre, la cuenta de 30 minutos. */
export function barra(t: Trueno, e: EstadoAhora, ahora: number): TemplateResult {
  const vi = alTocar((s) => t.vi(s)), oi = alTocar((s) => t.oi(s));
  const ms = t.restante();
  return html`<div class="pie">
    <p class="oculto" role="status">${t.anuncio}</p>
    ${t.fase ? panel(t, e, ahora) : nothing}
    ${ms !== null ? tira(t, ms, e) : nothing}
    <div class="barra">
      <p>No reemplaza las alertas oficiales del SMN. <a href="https://www.smn.gob.ar/alertas" target="_blank" rel="noopener">smn.gob.ar</a></p>
      <button type="button" id="tr-vi" class="vi" @pointerdown=${vi} @pointerup=${vi} @pointercancel=${vi} @keydown=${vi} @click=${vi}>${t.midiendo ? 'Vi otro relámpago' : 'Vi un relámpago'}</button>
      <button type="button" @pointerdown=${oi} @pointerup=${oi} @pointercancel=${oi} @keydown=${oi} @click=${oi}>${t.midiendo ? 'Oí el trueno' : ms ? 'Oí otro trueno' : 'Oí un trueno'}</button>
    </div>
  </div>`;
}

export function seccionTrueno(t: Trueno, ahora: number): TemplateResult {
  const ms = t.restante();
  const pista = comparar(t.mediciones);
  return html`<h2>¿A qué distancia cayó?</h2>
    <p class="bajada">Tocá «Vi un relámpago» apenas lo veas y «Oí el trueno» cuando lo escuches: los botones están siempre abajo. Cada 3\u00a0segundos son cerca de 1\u00a0km.</p>
    ${ms === null ? nothing : html`<p class="tr-estado">${ms
      ? html`Último trueno marcado a ${lasHoras(t.ultimo!, ahora)}. Faltan <b data-tr="cuenta" .textContent=${relojito(ms)}></b> para cumplir 30 minutos.`
      : html`Pasaron 30 minutos desde el último trueno que marcaste, a ${lasHoras(t.ultimo!, ahora)}.`}</p>`}
    ${t.mediciones.length ? html`<ul class="tr-lista">
      <li class="tit" aria-hidden="true"><span>Hora</span><span class="tr-pista">${[0, 5, 10, 15, 20].map((k) => html`<small style=${`left:${alto(k)}`}>${k === 20 ? '20\u00a0km' : k}</small>`)}</span><span>Segundos</span><span>Distancia</span></li>
      ${t.mediciones.map((m) => html`<li><span>${horaLocal(m.hora)}</span>
        <span class="tr-pista" aria-hidden="true"><i style=${`width:${alto(m.km)}`}></i></span>
        <span>${num(m.segundos, 1)}\u00a0s</span><b>${juntar(distancia(m.km))}</b></li>`)}</ul>
      ${pista ? html`<p class="nota">${pista}</p>` : nothing}
      ${medidoPorVos(t.mediciones[0]!.hora, ahora)}` : html`<p class="nota">Todavía no mediste ninguno desde que abriste la página.</p>`}`;
}
