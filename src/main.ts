import { html, render } from 'lit-html';
import { App } from './app/app';
import { alturaSol } from './nucleo/astro';
import { BELL_VILLE } from './nucleo/geo';
import { encabezado, superficie } from './ui/cielo';
import { aplicar, colores, type Colores } from './ui/color';
import { capas, dibujarCorte, explicacion } from './ui/corte';
import { proximasHoras, sieteDias } from './ui/horas';
import { indice } from './ui/indice';
import { Mapa, seccionMapa } from './ui/mapa';
import { seccionRepeticion, seccionValidacion } from './ui/repeticion';
import { seguimiento } from './ui/seguimiento';

const raiz = document.getElementById('app')!;
raiz.textContent = '';

let pendiente = 0;
const app = new App(() => {
  pendiente ||= requestAnimationFrame(pintar);
});

const mapa = new Mapa(app, 'mapa', () => app.historia.tiempos);
const mapaRep = new Mapa(app, 'mapa-rep', () => app.repeticion.tiempos);

let col: Colores;
let anchoHoras = 0;

function pintar(): void {
  pendiente = 0;
  const ahora = Date.now();
  const e = app.estado(ahora);
  const corte = app.corte(ahora);
  const nube = corte?.tope?.tipo === 'nube' ? 1 : (app.pronostico.v?.actual.cloud_cover ?? 0) / 100;
  col = colores(alturaSol(ahora, BELL_VILLE), nube);
  aplicar(col);
  const vista = mapa.vista(ahora);
  render(html`<main>
    <section id="cielo" aria-label="Estado ahora">
      ${encabezado(app, e, ahora)}
      ${capas(app, corte)}
    </section>
    <section id="suelo" aria-label="Valores actuales en la superficie"><div id="metros" aria-hidden="true"></div>${superficie(app, ahora)}</section>
    <div id="abajo">
      <section class="trazos"><h2>El trazo dice cuánto confiar</h2><ul>
        <li><i class="t-med"></i><span><b>Lleno, medido.</b> Lo vio un satélite o lo registró una estación.</span></li>
        <li><i class="t-mod"></i><span><b>Cortado, modelado.</b> Lo calculó una computadora; puede errarle.</span></li>
        <li><i class="t-est"></i><span><b>Rayado, estimado.</b> Es una deducción de esta página: tomalo como aproximado.</span></li></ul></section>
      <section id="leer">${explicacion(app, corte, ahora)}</section>
      <section id="planta">${seccionMapa(app, mapa, vista, ahora, col)}</section>
      <section id="seguimiento">${seguimiento(app, e, ahora)}</section>
      <section id="horas">${proximasHoras(app, ahora, anchoHoras)}</section>
      <section id="dias">${sieteDias(app, ahora)}</section>
      <section id="indice">${indice(app, e, ahora)}</section>
      <section id="repeticion">${seccionRepeticion(app, mapaRep, anchoHoras)}</section>
      <section id="validacion">${seccionValidacion()}</section>
      <footer id="fuentes">
        <p>Pronóstico y valores actuales: <a href="https://open-meteo.com/">datos de Open-Meteo.com</a>, licencia CC BY 4.0. Rayos: NOAA, satélite GOES-19.</p>
      </footer>
    </div>
  </main>
  <div class="barra"><p>No reemplaza las alertas oficiales del SMN. <a href="https://www.smn.gob.ar/alertas" target="_blank" rel="noopener">Ver smn.gob.ar</a></p></div>`, raiz);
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
window.addEventListener('resize', app.cambio);
void document.fonts.ready.then(app.cambio);
setInterval(() => { app.latido(); app.cambio(); }, 15_000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { app.latido(); app.cambio(); } });
window.addEventListener('online', () => { for (const f of app.fuentes) if (f.error) void f.pedir(); });
