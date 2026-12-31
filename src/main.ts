import { html, render, type TemplateResult } from 'lit-html';
import { keyed } from 'lit-html/directives/keyed.js';
import { App } from './app/app';
import { Avisos } from './app/avisos';
import { registrarPWA } from './app/pwa';
import { Rutas, type IdRuta } from './app/rutas';
import { alturaSol } from './nucleo/astro';
import { BELL_VILLE } from './nucleo/geo';
import { diaSemana, fechaCorta, horaLocal, reloj } from './nucleo/tiempo';
import { ahora as paginaAhora } from './ui/ahora';
import { cartel } from './ui/avisos';
import { aplicar, colores } from './ui/color';
import { dibujarCorte } from './ui/corte';
import { Mapa, seccionMapa } from './ui/mapa';
import { menu } from './ui/menu';
import { cabecera, mas, paginaAire, paginaModelos, paginaNormal, paginaRango, paginaSol, perdida, pronostico, tormentas, type Todo } from './ui/secciones';
import { crearTrueno, pie } from './ui/trueno';

const raiz = document.getElementById('app')!;
raiz.textContent = '';

let pendiente = 0;
const app = new App(() => {
  // Acá y no en pintar(): requestAnimationFrame no corre con la página en segundo plano
  const ahora = reloj.ahora();
  avisos.revisar(app.estado(ahora), ahora);
  trueno.revisar();
  pendiente ||= requestAnimationFrame(pintar);
});

const trueno = crearTrueno(() => app.cambio(), () => app.suelo(reloj.ahora()).t);
const avisos = new Avisos(() => app.cambio(), () => void app.rayos.pedir());
app.vigilando = () => avisos.prendido;

const mapa = new Mapa(app, 'mapa', () => app.historia.tiempos);
const rutas = new Rutas(() => {
  // El contenido ya está: se dibuja en el momento, así al volver la página aparece a la altura en que se la dejó
  pintar();
  rutas.restaurar();
  document.getElementById('pagina')?.focus({ preventScroll: true });
});

/** Ancho útil de las partes marcadas con data-ancho: los gráficos se dibujan a medida */
const anchos = new Map<string, number>();
const medidas = new WeakSet<Element>();
const mide = new ResizeObserver((es) => {
  let cambio = false;
  for (const { target, contentRect } of es) {
    const k = (target as HTMLElement).dataset.ancho!, w = Math.floor(contentRect.width);
    if (w && anchos.get(k) !== w) { anchos.set(k, w); cambio = true; }
  }
  if (cambio) app.cambio();
});

const VISTAS: Record<Exclude<IdRuta, 'ahora'>, (t: Todo) => TemplateResult> = {
  mapa: ({ ahora }) => html`${cabecera(rutas, rutas.actual!, ahora)}<div class="tierra"><section id="planta">${seccionMapa(app, mapa, mapa.vista(ahora), ahora, colores(alturaSol(ahora, BELL_VILLE), 0))}</section></div>`,
  pronostico, tormentas, mas, modelos: paginaModelos, rango: paginaRango, normal: paginaNormal, sol: paginaSol, aire: paginaAire,
};

function pintar(): void {
  cancelAnimationFrame(pendiente);
  pendiente = 0;
  const ahora = reloj.ahora(), r = rutas.actual, id = r?.id ?? 'perdida';
  const e = app.estado(ahora);
  const corte = app.corte(ahora);
  const nube = corte?.tope?.tipo === 'nube' ? 1 : (app.actual(ahora)?.v.cloud_cover ?? 0) / 100;
  const col = colores(alturaSol(ahora, BELL_VILLE), nube);
  aplicar(col);
  document.title = r ? (r.id === 'ahora' ? 'Cielo Bell Ville' : `${r.titulo} · Cielo Bell Ville`) : 'No existe · Cielo Bell Ville';
  const ancho = (q: string) => anchos.get(q) ?? 0;
  const contenido = !r ? perdida(rutas)
    : r.id === 'ahora' ? paginaAhora(app, rutas, e, ahora, ancho('arco'), ancho('tira'))
    : VISTAS[r.id]({ app, rutas, avisos, trueno, e, corte, ahora, ancho });
  render(html`${cartel(avisos, ahora)}
    ${menu(rutas, e.cercano !== null && e.cercano.km < 60, `${diaSemana(ahora)} ${fechaCorta(ahora)}, ${horaLocal(ahora)}`)}
    <main id="pagina" tabindex="-1" class=${`v-${id}`}>${keyed(id, contenido)}</main>
    ${pie(trueno, e, ahora, id === 'tormentas', rutas.href('tormentas'))}`, raiz);

  app.extras.observar(raiz);
  for (const el of raiz.querySelectorAll('[data-ancho]')) if (!medidas.has(el)) { medidas.add(el); mide.observe(el); }
  // El panel del trueno flota sobre la página: lo que se recorre con el teclado tiene que quedar arriba de él
  document.documentElement.style.setProperty('--panel', `${trueno.fase ? document.getElementById('tr-panel')?.offsetHeight ?? 0 : 0}px`);
  const tSuelo = app.suelo(ahora).t ?? corte?.perfil[0]?.t ?? null;
  if (id === 'tormentas') dibujarCorte(app, corte, tSuelo, col);
  if (id === 'mapa') mapa.dibujar(mapa.vista(ahora), corte?.perfil ?? [], tSuelo, mapa.cuadro === null ? app.nucleos(ahora) : [], col);
}

pintar();
rutas.restaurar();
app.empezar();
// Cuánto ocupan las barras de abajo y el cartel de arriba: el panel del trueno y los saltos los esquivan
const medir = new ResizeObserver(() => {
  const alto = (q: string) => document.querySelector<HTMLElement>(q)?.offsetHeight ?? 0;
  const abajo = getComputedStyle(document.querySelector('.menu')!).bottom === '0px' ? alto('.menu') : 0;
  for (const [k, v] of [['--menu', abajo], ['--pie', alto('.pie') + abajo], ['--cartel', alto('.cartel')]] as const) document.documentElement.style.setProperty(k, `${v}px`);
  app.cambio();
});
for (const q of document.querySelectorAll('.menu, .pie, .cartel')) medir.observe(q);
window.addEventListener('resize', app.cambio);
void document.fonts.ready.then(app.cambio);
setInterval(() => { app.latido(); app.cambio(); }, 15_000);
registrarPWA(() => trueno.midiendo || avisos.prendido);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { app.volver(); app.cambio(); } });
window.addEventListener('online', () => { for (const f of app.fuentes) if (f.error) void f.pedir(); });
// Se tocó un aviso de rayos: a Tormentas
try { navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data === 'tormentas') rutas.ir('tormentas'); }); } catch { /* marco aislado */ }
