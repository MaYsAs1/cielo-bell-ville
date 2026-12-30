import { html, render } from 'lit-html';
import { live } from 'lit-html/directives/live.js';
import { App } from './app/app';
import { Avisos } from './app/avisos';
import { registrarPWA } from './app/pwa';
import { alturaSol } from './nucleo/astro';
import { BELL_VILLE } from './nucleo/geo';
import { reloj } from './nucleo/tiempo';
import { aeropuertos } from './ui/aeropuertos';
import { cartel, seccionAvisos } from './ui/avisos';
import { encabezado, superficie } from './ui/cielo';
import { aplicar, colores, type Colores } from './ui/color';
import { capas, dibujarCorte, explicacion } from './ui/corte';
import { proximasHoras, sieteDias } from './ui/horas';
import { aire, ensamble, modelos, normal, sol } from './ui/extras';
import { indice } from './ui/indice';
import { Mapa, seccionMapa } from './ui/mapa';
import { seccionRepeticion, seccionValidacion } from './ui/repeticion';
import { seguimiento } from './ui/seguimiento';
import { barra, crearTrueno, seccionTrueno } from './ui/trueno';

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

const mapa = new Mapa(app, 'mapa', () => app.historia.tiempos, 'ahora');
const mapaRep = new Mapa(app, 'mapa-rep', () => app.repeticion.tiempos);

const SECCIONES = [
  ['planta', 'Mapa'], ['seguimiento', 'Hacia dónde van'], ['horas', '48 horas'], ['dias', '7 días'], ['indice', 'Índice de tormenta'],
  ['trueno', 'Medir un trueno'], ['avisos', 'Avisos'],
  ['modelos', 'Comparar modelos'], ['ensamble', 'Rango probable'], ['aeropuertos', 'Aeropuertos'], ['normal', 'Lo normal'], ['sol', 'Sol y luna'], ['aire', 'Aire y UV'],
  ['repeticion', 'La tormenta del 30/12'], ['validacion', 'Dónde falla'], ['leer', 'Cómo leer el corte'], ['fuentes', 'Fuentes'],
] as const;

let col: Colores;
let anchoHoras = 0;

function pintar(): void {
  pendiente = 0;
  const ahora = reloj.ahora();
  const e = app.estado(ahora);
  const corte = app.corte(ahora);
  const nube = corte?.tope?.tipo === 'nube' ? 1 : (app.pronostico.v?.actual.cloud_cover ?? 0) / 100;
  col = colores(alturaSol(ahora, BELL_VILLE), nube);
  aplicar(col);
  const vista = mapa.vista(ahora);
  render(html`${cartel(avisos, ahora)}<main>
    <section id="cielo" aria-label="Estado ahora">
      ${encabezado(app, e, ahora)}
      ${capas(app, corte, ahora)}
    </section>
    <section id="suelo" aria-label="Valores actuales en la superficie"><div id="metros" aria-hidden="true"></div>${superficie(app, ahora)}</section>
    <section class="trazos"><h2>El trazo dice cuánto confiar</h2><ul>
      <li><i class="t-med"></i><span><b>Lleno, medido.</b> Lo vio un satélite o lo registró una estación.</span></li>
      <li><i class="t-mod"></i><span><b>Cortado, modelado.</b> Lo calculó una computadora; puede errarle.</span></li>
      <li><i class="t-est"></i><span><b>Rayado, estimado.</b> Es una deducción de esta página: tomalo como aproximado.</span></li></ul></section>
    <nav aria-label="Secciones">${SECCIONES.map(([id, n]) => html`<a href=${`#${id}`}>${n}</a>`)}</nav>
    <div id="abajo">
      <div class="par">
        <section id="planta">${seccionMapa(app, mapa, vista, ahora, col)}</section>
        <div>
          <section id="seguimiento">${seguimiento(app, e, ahora)}</section>
          <section id="horas">${proximasHoras(app, ahora, anchoHoras)}</section>
        </div>
      </div>
      <div class="par">
        <section id="dias">${sieteDias(app, e, ahora)}</section>
        <section id="indice">${indice(app, e, ahora)}</section>
      </div>
      <div class="par">
        <section id="trueno">${seccionTrueno(trueno, ahora)}</section>
        <section id="avisos">${seccionAvisos(avisos)}</section>
      </div>
      <div class="par">
        <section id="modelos" data-extra="modelos">${modelos(app.extras, ahora)}</section>
        <section id="ensamble" data-extra="ensamble">${ensamble(app.extras, ahora)}</section>
      </div>
      <div class="par">
        <div>
          <section id="aeropuertos">${aeropuertos(app.metar, ahora)}</section>
          <section id="normal" data-extra="normal">${normal(app.extras, app.pronostico, ahora)}</section>
        </div>
        <div>
          <section id="sol" data-extra="sol">${sol(app.extras, app.pronostico, ahora)}</section>
          <section id="aire" data-extra="aire">${aire(app.extras, ahora)}</section>
        </div>
      </div>
      <div class="par">
        <div>
          <section id="repeticion">${seccionRepeticion(app, mapaRep, anchoHoras)}</section>
          <section id="leer">${explicacion(app, corte, ahora)}</section>
        </div>
        <section id="validacion">${seccionValidacion()}</section>
      </div>
      <footer id="fuentes">
        <h2>Datos móviles</h2>
        <label class="av-op"><input type="checkbox" role="switch" .checked=${live(app.ahorro)} @change=${(x: Event) => app.ponerAhorro((x.target as HTMLInputElement).checked)} />
          <span>Ahorrar datos</span></label>
        <p>Abrir la página baja unos 6,5 MB, casi todo de rayos, y después unos 12 MB por hora mientras la mirás. Con el ahorro son unos 2 MB al abrir y 6 por hora, pero lee los rayos cada 10 minutos en vez de cada minuto, y le falta la media hora anterior. ${app.ahorro && app.vigilando() ? 'Ahora los avisos están prendidos, así que igual los lee cada minuto.' : ''}</p>
        <h2>De dónde sale todo</h2>
        <ul>
          <li><b>Rayos e imágenes de satélite:</b> <a href="https://www.star.nesdis.noaa.gov/goes/">NOAA</a>, GOES-19 (sensores GLM y ABI). El infrarrojo del mapa llega por <a href="https://earthdata.nasa.gov/gibs">NASA GIBS</a>, parte de EOSDIS.</li>
          <li><b>Pronóstico y valores actuales:</b> <a href="https://open-meteo.com/">datos de Open-Meteo.com</a>, licencia <a href="https://creativecommons.org/licenses/by/4.0/deed.es">CC BY 4.0</a>, con modelos de NOAA (GFS), ECMWF y DWD (ICON).</li>
          <li><b>Aire, UV y valores normales:</b> CAMS y ERA5, de Copernicus y ECMWF, vía Open-Meteo.</li>
          <li><b>Aeropuertos:</b> informes METAR, vía <a href="https://aviationweather.gov/">aviationweather.gov</a> (NOAA).</li>
          <li><b>Mapa:</b> Natural Earth (dominio público) y <a href="https://www.geonames.org/">GeoNames</a> (CC BY 4.0).</li>
          <li><b>Radar:</b> no hay. El servicio abierto que se probó (RainViewer) no cubre Bell Ville.</li>
        </ul>
        <p>No reemplaza las alertas oficiales del SMN. Que no se detecten rayos no significa que sea seguro salir.</p>
      </footer>
    </div>
  </main>
  ${barra(trueno, e, ahora)}`, raiz);
  app.extras.observar(raiz);
  // El panel del trueno flota sobre la página: lo que se recorre con el teclado tiene que quedar arriba de él
  document.documentElement.style.setProperty('--panel', `${trueno.fase ? document.getElementById('tr-panel')?.offsetHeight ?? 0 : 0}px`);
  const tSuelo = app.suelo(ahora).t ?? corte?.perfil[0]?.t ?? null;
  dibujarCorte(app, corte, tSuelo, col);
  mapa.dibujar(vista, corte?.perfil ?? [], tSuelo, mapa.cuadro === null ? app.nucleos(ahora) : [], col);
  if (app.repeticion.estado === 'lista') {
    const t = app.repeticion.tiempos[mapaRep.cuadro ?? 0]!;
    mapaRep.dibujar(app.repeticion.cuadro(t), [], 25, app.repeticion.lectura(t).nucleos, col);
  }
  const h = document.getElementById('horas')!;
  if (!anchoHoras) {
    new ResizeObserver(() => {
      const c = getComputedStyle(h);
      const w = Math.floor(h.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight));
      if (w !== anchoHoras) { anchoHoras = w; app.cambio(); }
    }).observe(h);
  }
}

pintar();
app.empezar();
// Cuánto ocupan la barra de abajo y el cartel de arriba: el panel del trueno y los saltos del menú los esquivan
const medir = new ResizeObserver(() => {
  for (const [que, v] of [['.pie', '--pie'], ['.cartel', '--cartel']] as const) document.documentElement.style.setProperty(v, `${document.querySelector<HTMLElement>(que)?.offsetHeight ?? 0}px`);
});
for (const q of document.querySelectorAll('.pie, .cartel')) medir.observe(q);
window.addEventListener('resize', app.cambio);
void document.fonts.ready.then(app.cambio);
setInterval(() => { app.latido(); app.cambio(); }, 15_000);
registrarPWA(() => trueno.midiendo || avisos.prendido);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { app.latido(); app.cambio(); } });
window.addEventListener('online', () => { for (const f of app.fuentes) if (f.error) void f.pedir(); });
