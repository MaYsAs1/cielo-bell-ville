/** Repetición de la tormenta del 30/12 y validación de la detección. */
import { html, nothing, svg, type TemplateResult } from 'lit-html';
import type { App } from '../app/app';
import { DESDE, HASTA, type Punto, type Repeticion } from '../app/repeticion';
import { MIN, horaLocal, las } from '../nucleo/tiempo';
import type { Mapa } from './mapa';
import { ALCANCES } from './mapa';
import V from '../datos/validacion.json';
import { alSenalar, con, juntar, num } from './piezas';
import { listaNucleos } from './seguimiento';

const FIN = HASTA + 5 * MIN;

/** Distancia al rayo más cercano: lo que dio la imagen y lo que dice el dato crudo, en el mismo eje. */
function grafico(r: Repeticion, W: number, t: number, elegir: (i: number) => void): TemplateResult {
  const x0 = 44, der = 10, y1 = 12, y0 = 150, H = 178, max = 80;
  const x = (q: number) => x0 + ((W - x0 - der) * (q - DESDE)) / (FIN - DESDE);
  const y = (km: number) => y0 - (Math.min(max, km) / max) * (y0 - y1);
  const linea = (k: 'km' | 'realKm') => r.serie.filter((s) => s[k] !== null).map((s) => `${x(s.t).toFixed(1)},${y(s[k]!).toFixed(1)}`).join(' ');
  const s = r.serie.find((q) => q.t === t);
  const tocar = alSenalar((e) => {
    // Con el mouse, solo arrastrando: pasar por encima no cambia la hora
    if (e.type === 'pointermove' && e.pointerType === 'mouse' && !e.buttons) return;
    const c = (e.currentTarget as SVGElement).getBoundingClientRect(), q = DESDE + ((((e.clientX - c.left) * W) / c.width - x0) / (W - x0 - der)) * (FIN - DESDE);
    let m = 0;
    r.serie.forEach((p, i) => { if (Math.abs(p.t - q) < Math.abs(r.serie[m]!.t - q)) m = i; });
    elegir(m);
  });
  return html`<svg class="horas" viewBox=${`0 0 ${W} ${H}`} width=${W} height=${H} role="img" aria-label="Distancia al rayo más cercano entre las 00:00 y las 03:00, según la imagen y según el dato crudo. La tabla de abajo tiene los valores." @pointerdown=${tocar} @pointermove=${tocar} @pointerup=${tocar}>
    ${[0, 10, 30, 50, 80].map((k) => svg`<line x1=${x0} x2=${W - der} y1=${y(k)} y2=${y(k)} stroke=${k ? 'var(--linea)' : 'var(--tinta2)'} /><text class="ej" x=${x0 - 7} y=${y(k) + 4} text-anchor="end">${k}</text>`)}
    ${[0, 1, 2, 3].map((h) => svg`<text class="ej" x=${x(DESDE + h * 60 * MIN)} y=${H - 10} text-anchor=${h ? 'middle' : 'start'}>${horaLocal(DESDE + h * 60 * MIN)}</text>`)}
    <polyline points=${linea('realKm')} fill="none" stroke="var(--tinta)" stroke-width="2" stroke-linejoin="round" />
    <polyline points=${linea('km')} fill="none" stroke="var(--rayo)" stroke-width="2" stroke-dasharray="2 4" stroke-linecap="round" stroke-linejoin="round" />
    ${s ? svg`<line x1=${x(t)} x2=${x(t)} y1=${y1} y2=${y0} stroke="var(--tinta)" stroke-width="1.5" />
      ${s.realKm !== null ? svg`<circle cx=${x(t)} cy=${y(s.realKm)} r="4.5" fill="var(--tinta)" stroke="var(--hondo)" stroke-width="2" />` : nothing}
      ${s.km !== null ? svg`<circle cx=${x(t)} cy=${y(s.km)} r="4" fill="var(--rayo)" stroke="var(--hondo)" stroke-width="2" />` : nothing}` : nothing}
  </svg>`;
}

export function seccionRepeticion(app: App, m: Mapa, ancho: number): TemplateResult {
  const r = app.repeticion, T = r.tiempos;
  const cab = html`<div class="cab"><h2>La tormenta del 30 de diciembre</h2>
    <p class="bajada">De 00:00 a 03:00, cada 5 minutos: el mapa, y lo que esta página habría dicho en ese momento con el dato recién llegado.</p></div>`;
  if (r.estado !== 'lista') return html`${cab}<p class="tiempo-mapa"><button type="button" class="chico" ?disabled=${r.estado === 'cargando'} @click=${() => void m.abrirRepeticion()}>${r.estado === 'cargando' ? 'Abriendo…' : 'Abrir la repetición'}</button><span class="nota">Baja ${con(0.6, 'MB', 1)}.</span></p>
    ${r.error ? html`<p class="falta"><b>No se pudo abrir.</b> ${r.error}</p>` : nothing}`;
  const i = m.cuadro ?? 0, t = T[i]!, l = r.lectura(t), v = r.cuadro(t);
  const ir = (k: number) => { m.parar(); m.cuadro = Math.max(0, Math.min(T.length - 1, k)); app.cambio(); };
  const s = r.serie[i]!;
  return html`${cab}
    <div class="escalas" role="group" aria-label="Alcance del mapa de la repetición">${ALCANCES.map((k) => html`<button type="button" aria-pressed=${k === m.alcance} @click=${() => { m.alcance = k; app.cambio(); }}>${con(k, 'km')}</button>`)}</div>
    <div class="mapa"><canvas id="mapa-rep" role="img" aria-label=${`Mapa de la tormenta a ${las(t)}`}></canvas><p class="cuando"><b>${horaLocal(t)}</b> 30/12/2026</p></div>
    <div class="tiempo-mapa">
      <button type="button" class="chico" @click=${() => (m.andando ? (m.parar(), app.cambio()) : m.andar())}>${m.andando ? 'Pausa' : 'Ver'}</button>
      <input type="range" min="0" max=${T.length - 1} .value=${String(i)} aria-label="Hora de la repetición" aria-valuetext=${horaLocal(t)} @input=${(x: Event) => ir(+(x.target as HTMLInputElement).value)} /></div>
    <div class="habria"><p class="nota">A ${las(t)} habría dicho:</p><p class="dicho">${juntar(l.estado.titulo)}</p>
      <p><span class="sello ${l.estado.nivel}">${l.estado.nombreNivel}</span>${juntar(l.estado.consejo)}</p>
      ${l.estado.detalle.map((q) => html`<p class="nota">${juntar(q)}</p>`)}</div>
    ${l.nucleos.length ? listaNucleos(l.nucleos.filter((q) => q.llegada.tipo !== 'encima'), t) : nothing}
    <h3 class="sub">Rayo más cercano, km</h3>
    <p class="claves"><span><i class="cl real"></i>Dato crudo: <b>${s.realKm === null ? 'ninguno' : con(s.realKm, 'km')}</b></span><span><i class="cl img"></i>Detectado en la imagen: <b>${s.km === null ? 'ninguno' : con(s.km, 'km')}</b></span></p>
    ${ancho ? grafico(r, ancho, t, ir) : nothing}
    <p class="pro"><i class="t-med"></i><b>Medido</b> por GOES-19, 30/12/2026, ${horaLocal(t)}. ${v.ir ? `Infrarrojo de ${las(v.ir.t)}, vía NASA GIBS.` : 'Falta el infrarrojo de esta hora.'}${r.faltaIR ? ` Faltan ${r.faltaIR} imágenes infrarrojas.` : ''}</p>
    <details><summary>Ver los valores en una tabla</summary><div class="corre"><table><thead><tr><th>Hora</th><th>Imagen, km</th><th>Crudo, km</th><th>Diferencia</th></tr></thead>
      <tbody>${r.serie.map((q) => html`<tr><td>${horaLocal(q.t)}</td><td>${kms(q.km)}</td><td>${kms(q.realKm)}</td><td>${dif(q)}</td></tr>`)}</tbody></table></div></details>`;
}
const kms = (k: number | null) => (k === null ? 'ninguno' : num(k));
const dif = (q: Punto) => (q.km === null || q.realKm === null ? '—' : num(Math.round(q.km) - q.realKm));

const LA_TORMENTA = 43;

export function seccionValidacion(): TemplateResult {
  const d = V.errorDistanciaKm;
  return html`<div class="cab"><h2>Dónde falla la detección de rayos</h2>
      <p class="bajada">Se corrió la detección sobre ${V.imagenes} imágenes, ${LA_TORMENTA} de ellas de esta tormenta y ${V.imagenes - LA_TORMENTA} de otros momentos, y se comparó con las posiciones crudas del sensor.</p></div>
    <ul class="fallas">
      <li><h3>Distancia: se equivoca unos ${con(d.mediana, 'km', 1)}, y en esta prueba no más de ${con(d.maximo, 'km', 1)}</h3><p>Cada celda del sensor mide unos 8 por 10 km, así que no puede ser más fina. En promedio la da ${con(-d.sesgo, 'km', 1)} más cerca de lo que está.</p></li>
      <li><h3>Dirección: en ${V.cambiaRumbo} de ${V.conRayos} imágenes con rayos cambió de palabra</h3><p>En ${V.cambiaRumboCerca} de esas la tormenta estaba a 12 km o menos, donde un corrimiento chico cambia el rumbo. En las demás eran rumbos vecinos o dos núcleos a distancia parecida. Por eso a menos de 10 km la página no dice dirección.</p></li>
      <li><h3>Atraso: es la falla que más importa</h3><p>La imagen se publica entre 10 y 30 minutos tarde, y en 30 minutos una tormenta puede avanzar 20 km o más. Por eso para “ahora” la página lee el dato crudo, que llega en segundos, y deja la imagen de respaldo.</p></li>
      <li><h3>Rayos sueltos: se pierden en las imágenes chicas</h3><p>Las de la animación del mapa son de la mitad de tamaño. En una prueba dieron el rayo más cercano a 61 km cuando estaba a 20. Nunca se usan para calcular la distancia.</p></li>
      <li><h3>Falsas alarmas: ${V.deEllasConFalsaAlarma || 'ninguna'} en las ${V.imagenesSinRayosReales} imágenes sin rayos</h3><p>Las luces naranjas de las ciudades y los límites blancos no se confundieron con rayos, ni de día ni de noche. Son pocas imágenes: no alcanza para decir que nunca va a pasar.</p></li>
      <li><h3>Lo que esta prueba no puede ver</h3><p>La comparación es contra el mismo sensor. Si el satélite no ve un rayo, acá tampoco aparece: a GLM se le pide detectar más del 70 % de los destellos, no todos (<a href="https://www.star.nesdis.noaa.gov/goesr/documents/ATBDs/Baseline/ATBD_GOES-R_GLM_v3.0_Jul2012.pdf" target="_blank" rel="noopener">NOAA</a>).</p></li>
    </ul>`;
}
