/** Calidad del aire; y recorrido del sol, índice UV y fase de la luna. */
import { html, nothing, svg, type TemplateResult } from 'lit-html';
import type { Extras } from '../app/extras';
import type { Lectura } from '../app/fuente';
import type { Pronostico } from '../fuentes/openmeteo';
import { alturaSol, luna } from '../nucleo/astro';
import { AQI, UV_CUIDADO, contornoLuna, franjaUV, nombreAQI, nombreUV, type FranjaUV } from '../nucleo/escalas';
import { BELL_VILLE } from '../nucleo/geo';
import { DIA, HORA, MIN, claveDia, diaSemana, fechaCorta, horaLocal } from '../nucleo/tiempo';
import { LIMITE_EXTRA, inicioDia, marco, momento, pedidoA, recorrer } from './extras';
import { con, falta, mayuscula, minuscula, num, procedencia } from './piezas';

const CAMS = 'por CAMS (Copernicus), modelo mundial con celdas de unos 45\u00a0km, vía Open-Meteo';

/* Aire */
const TOPE_AQI = 300;
export function aire(ex: Extras, ahora: number): TemplateResult {
  const f = ex.aire, d = f.v;
  if (!d) return marco(ahora, html`<div class="cab"><h2>Aire</h2></div>${falta('datos del aire', f)}`, !!f.error);
  const v = d.ahora.aqi;
  const prox = d.horas.flatMap((t, i) => (t > ahora && t <= ahora + DIA && typeof d.aqi[i] === 'number' ? [{ t, v: d.aqi[i]! }] : []));
  const peor = prox.length ? prox.reduce((a, b) => (b.v > a.v ? b : a)) : null;
  const q = (x: number) => (Math.min(x, TOPE_AQI) / TOPE_AQI) * 100;
  const partes: [string, string, number | null][] = [
    ['PM2,5', 'partículas finas, las del humo', d.ahora.pm25], ['PM10', 'partículas gruesas, las del polvo', d.ahora.pm10],
    ['Ozono', 'se forma con sol y calor', d.ahora.o3], ['Dióxido de nitrógeno', 'de motores y quemas', d.ahora.no2],
  ];
  return marco(ahora, html`<div class="cab"><h2>Aire: ${v === null ? 'sin dato' : minuscula(nombreAQI(v))}</h2>
      <p class="bajada">${v === null ? 'La fuente no mandó el índice de calidad del aire.' : html`Índice de calidad del aire ${num(v)}, en la escala de Estados Unidos: cuanto más alto, peor.`}
        ${peor ? html`Lo más alto de las próximas 24 horas es ${num(peor.v)}, ${minuscula(nombreAQI(peor.v))}.` : nothing}</p></div>
    ${v === null ? nothing : html`<div class="aqi" role="img" aria-label=${`Índice ${num(v)}: ${nombreAQI(v)}`}><i style=${`width:${q(v)}%`}></i>
      ${AQI.map((_, i) => { const a = i ? AQI[i - 1]!.hasta : 0; return a < TOPE_AQI ? html`<span style=${`left:${q(a)}%`}>${a}</span>` : html`<span class="fin" style="left:100%">${a}</span>`; })}</div>`}
    <dl class="gases">${partes.map(([n, que, x]) => html`<div><dt>${n}<small>${que}</small></dt><dd>${con(x, 'µg/m³', x !== null && x < 10 ? 1 : 0)}</dd></div>`)}</dl>
    <p class="nota">El índice promedia varias horas, así que se mueve más lento que los valores del momento. Con celdas de 45\u00a0km no ve una quema cercana ni el humo de tu cuadra.</p>
    ${pedidoA('mod', `${CAMS}: valores de las ${horaLocal(d.t)}`, f, ahora)}
    <details><summary>Ver las categorías del índice</summary><div class="corre"><table><thead><tr><th>Categoría</th><th>Índice</th></tr></thead>
      <tbody>${AQI.map((c, i) => html`<tr><td>${v !== null && nombreAQI(v) === c.nombre ? html`<b>${c.nombre}</b>` : c.nombre}</td><td>${i ? AQI[i - 1]!.hasta + 1 : 0}${c.hasta === Infinity ? ' o más' : ` a ${c.hasta}`}</td></tr>`)}</tbody></table></div>
      <p class="nota">Nombres y valores de <a href="https://espanol.airnow.gov/aqi/aqi-basics/" target="_blank" rel="noopener">AirNow, de la agencia ambiental de Estados Unidos (EPA)</a>.</p></details>`);
}

/* Sol, UV y luna */
const PASO = 15 * MIN, PASOS = 97;
/** Índice UV interpolado entre horas; null si falta alguna de las dos. */
function uvEn(horas: readonly number[], uv: readonly (number | null)[], t: number): number | null {
  const i = horas.findIndex((h) => h <= t && t < h + HORA);
  const a = uv[i], b = uv[i + 1];
  if (typeof a !== 'number') return null;
  if (t === horas[i]) return a;
  return typeof b === 'number' && horas[i + 1] === horas[i]! + HORA ? a + ((b - a) * (t - horas[i]!)) / HORA : null;
}

function graficoSol(ex: Extras, ini: number, sale: number | null, pone: number | null, fr: FranjaUV | null, ahora: number, W: number): TemplateResult {
  const x0 = 34, x1 = W - 8;
  const x = (t: number) => x0 + ((x1 - x0) * (t - ini)) / DIA;
  const d = ex.aire.v;
  const t = ex.momentoSol ?? ahora;
  const A1 = 28, ALTO_S = 112, A0 = A1 + ALTO_S, tope = 90, piso = -45;
  const yS = (g: number) => A0 - ((g - piso) / (tope - piso)) * ALTO_S;
  const U1 = A0 + 42, ALTO_U = 88, U0 = U1 + ALTO_U, H = U0 + 24;
  const topeUV = Math.max(12, Math.ceil((fr?.max ?? 0) / 2) * 2);
  const yU = (v: number) => U0 - (v / topeUV) * ALTO_U;
  const arco = Array.from({ length: PASOS }, (_, k) => `${x(ini + k * PASO).toFixed(1)},${yS(alturaSol(ini + k * PASO, BELL_VILLE)).toFixed(1)}`).join(' ');
  const alt = alturaSol(t, BELL_VILLE);
  // El índice del día entero, más la medianoche siguiente para cerrar la línea
  const pts = d ? d.horas.flatMap((h, i) => (h >= ini && h <= ini + DIA ? [{ t: h, v: d.uv[i] ?? null }] : [])) : [];
  const tramos: { t: number; v: number }[][] = [];
  pts.forEach((p, i) => { if (p.v === null) return; if (!i || pts[i - 1]!.v === null) tramos.push([]); tramos.at(-1)!.push(p as { t: number; v: number }); });
  const linea = (q: { t: number; v: number }[]) => q.map((p) => `${x(p.t).toFixed(1)},${yU(p.v).toFixed(1)}`).join(' ');
  const u = d ? uvEn(d.horas, d.uv, t) : null;
  const sel = () => Math.min(PASOS - 1, Math.max(0, Math.round(((ex.momentoSol ?? ahora) - ini) / PASO)));
  const { punta, tecla } = recorrer({ W, x0, x1, n: PASOS, sel, pagina: 4 }, (k) => { ex.momentoSol = ini + k * PASO; ex.cambio(); });
  const noche = (a: number, b: number, y: number, h: number) => (b > a ? svg`<rect x=${a} width=${b - a} y=${y} height=${h} fill="var(--noche)" />` : nothing);
  return html`<svg class="horas" viewBox=${`0 0 ${W} ${H}`} width=${W} height=${H} tabindex="0" role="slider" aria-label="Hora del día para el sol y el índice UV"
      aria-valuemin="0" aria-valuemax=${PASOS - 1} aria-valuenow=${sel()} aria-valuetext=${`${horaLocal(t)}: ${leerSol(alt, u)}`}
      @pointerdown=${punta} @pointermove=${punta} @keydown=${tecla}>
    ${[[A1, ALTO_S], [U1, ALTO_U]].map(([y, h]) => svg`${sale !== null ? noche(x0, x(sale), y!, h!) : nothing}${pone !== null ? noche(x(pone), x1, y!, h!) : nothing}`)}
    <text class="nom" x="0" y="15">Altura del sol, grados</text>
    <text class="nom" x="0" y=${U1 - 13}>Índice UV</text>
    <line x1=${x0} x2=${x1} y1=${yS(90)} y2=${yS(90)} stroke="var(--linea)" /><line x1=${x0} x2=${x1} y1=${yS(0)} y2=${yS(0)} stroke="var(--tinta2)" />
    <text class="ej" x=${x0 - 6} y=${yS(90) + 5} text-anchor="end">90</text><text class="ej" x=${x0 - 6} y=${yS(45) + 4} text-anchor="end">45</text><text class="ej" x=${x0 - 6} y=${yS(0) + 4} text-anchor="end">0</text>
    <polyline points=${arco} fill="none" stroke="var(--tinta2)" stroke-width="1.25" />
    ${sale !== null ? svg`<text x=${x(sale) + 5} y=${yS(0) + 16}>${horaLocal(sale)}</text>` : nothing}
    ${pone !== null ? svg`<text x=${x(pone) - 5} y=${yS(0) + 16} text-anchor="end">${horaLocal(pone)}</text>` : nothing}
    ${fr?.desde != null && fr.hasta !== null ? svg`<rect x=${x(fr.desde)} width=${x(fr.hasta) - x(fr.desde)} y=${U1} height=${ALTO_U} fill="var(--riesgo)" opacity=".2" />
      <path d=${`M${x(fr.desde)} ${U1 + 6}v-6H${x(fr.hasta)}v6`} fill="none" stroke="var(--riesgo)" stroke-width="2" />` : nothing}
    <line x1=${x0} x2=${x1} y1=${U1} y2=${U1} stroke="var(--linea)" /><line x1=${x0} x2=${x1} y1=${U0} y2=${U0} stroke="var(--tinta2)" />
    <line x1=${x0} x2=${x1} y1=${yU(UV_CUIDADO)} y2=${yU(UV_CUIDADO)} stroke="var(--tinta2)" stroke-dasharray="1 3" />
    ${[0, UV_CUIDADO, topeUV].map((v) => svg`<text class="ej" x=${x0 - 6} y=${yU(v) + 4} text-anchor="end">${v}</text>`)}
    ${tramos.map((q) => svg`<polyline points=${linea(q)} fill="none" stroke="var(--tinta)" stroke-width="2" stroke-dasharray="8 3" stroke-linejoin="round" />`)}
    ${tramos.length ? nothing : svg`<text class="ej" x=${x0 + 8} y=${U0 - ALTO_U / 2}>${d ? 'La fuente no mandó el índice de hoy.' : 'Sin datos del índice UV.'}</text>`}
    ${[0, 6, 12, 18, 24].map((h) => svg`<line x1=${x(ini + h * HORA)} x2=${x(ini + h * HORA)} y1=${U0} y2=${U0 + 5} stroke="var(--tinta2)" /><text class="ej" x=${x(ini + h * HORA)} y=${U0 + 19} text-anchor=${h === 24 ? 'end' : 'middle'}>${h}</text>`)}
    <line x1=${x(t)} x2=${x(t)} y1=${A1} y2=${alt > -0.83 ? yS(0) : A0} stroke="var(--tinta)" stroke-width="1" />${tramos.length ? svg`<line x1=${x(t)} x2=${x(t)} y1=${U1} y2=${U0} stroke="var(--tinta)" stroke-width="1" />` : nothing}
    <circle cx=${x(t)} cy=${yS(alt)} r="7" fill=${alt > -0.83 ? 'var(--tinta)' : 'var(--hondo)'} stroke=${alt > -0.83 ? 'var(--hondo)' : 'var(--tinta)'} stroke-width="2" />
    ${u !== null ? svg`<circle cx=${x(t)} cy=${yU(u)} r="4.5" fill="var(--tinta)" stroke="var(--hondo)" stroke-width="2" />` : nothing}
  </svg>`;
}

function leerSol(alt: number, u: number | null): string {
  const dia = alt > -0.83;
  return `sol ${dia ? `a ${num(Math.max(0, alt))}°` : 'bajo el horizonte'}, UV ${u === null ? 'sin dato' : `${num(u)}${dia ? `, ${nombreUV(u)}` : ''}`}`;
}

export function fraseUV(hoy: FranjaUV | null, manana: FranjaUV | null, ahora: number): string {
  if (!hoy) return 'No hay índice UV para hoy.';
  const tramo = (f: FranjaUV) => `de ${horaLocal(f.desde!)} a ${horaLocal(f.hasta!)}`;
  const pico = (f: FranjaUV) => `con un máximo de ${num(f.max)} (${nombreUV(f.max)}) cerca de las ${horaLocal(f.cuandoMax)}`;
  if (hoy.desde === null) return `Hoy el índice UV no llega a ${UV_CUIDADO}: el máximo es ${num(hoy.max)}.`;
  if (ahora < hoy.hasta!) return `Hoy cuidate del sol ${tramo(hoy)}: el índice UV llega a ${UV_CUIDADO} o más, ${pico(hoy)}.`;
  return `Por hoy ya pasó la franja de cuidado.${manana?.desde != null ? ` Mañana, ${tramo(manana)}, ${pico(manana)}.` : ''}`;
}

const duracion = (ms: number) => { const m = Math.round(ms / MIN); return `${Math.floor(m / 60)}\u00a0h ${m % 60}\u00a0min`; };

export function sol(ex: Extras, pronostico: Lectura<Pronostico>, ahora: number, ancho = ex.ancho('sol')): TemplateResult {
  const f = ex.aire, d = f.v, p = pronostico.v, ini = inicioDia(ahora);
  // Lo elegido vale para el día en que se tocó
  if (ex.momentoSol !== null && (ex.momentoSol < ini || ex.momentoSol > ini + DIA)) ex.momentoSol = null;
  const i = p ? p.dias.findIndex((t) => claveDia(t + 12 * HORA) === claveDia(ahora)) : -1;
  const seg = (v: number | null | undefined) => (typeof v === 'number' && v > 0 ? v * 1000 : null);
  const sale = seg(p?.d.sunrise[i]), pone = seg(p?.d.sunset[i]);
  const fr = d ? franjaUV(d.horas, d.uv, ini) : null, frM = d ? franjaUV(d.horas, d.uv, ini + DIA) : null;
  const t = ex.momentoSol ?? ahora;
  const alAhora = () => { ex.momentoSol = null; ex.cambio(); };
  const l = luna(ahora);
  const pron = (x: number) => `${diaSemana(x)} ${fechaCorta(x)}`;
  const orden = [['llena', l.proximaLlena], ['nueva', l.proximaNueva]].sort((a, b) => (a[1] as number) - (b[1] as number)) as [string, number][];
  return marco(ahora, html`<div class="cab"><h2>Sol, UV y luna</h2>
      <p class="bajada">${sale !== null && pone !== null ? `El sol sale a las ${horaLocal(sale)} y se pone a las ${horaLocal(pone)}: ${duracion(pone - sale)} de luz.` : `Falta la hora de salida y puesta del sol, que viene con el pronóstico. ${pronostico.error ?? ''}`}</p></div>
    ${d ? html`<p class="cuidado ${fr?.desde != null && ahora < fr.hasta! ? 'on' : ''}">${fraseUV(fr, frM, ahora)}</p>` : falta('índice UV', f)}
    <p class="elegida">${ex.momentoSol === null ? 'Ahora, ' : ''}${horaLocal(t)} <span>${leerSol(alturaSol(t, BELL_VILLE), d ? uvEn(d.horas, d.uv, t) : null)}</span></p>
    <div class="recorrido" @pointerleave=${(e: PointerEvent) => { if (e.pointerType === 'mouse' && ex.momentoSol !== null) alAhora(); }}>${ancho ? graficoSol(ex, ini, sale, pone, fr, ahora, ancho) : nothing}
      ${ex.momentoSol === null ? nothing : html`<button type="button" @click=${alAhora}>Volver a ahora</button>`}</div>
    <p class="nota">La línea de puntos marca el 3: desde ahí la OMS recomienda protegerse. Sirve la sombra, la ropa y el sombrero, y el protector en lo que quede al sol.</p>
    ${d ? pedidoA('mod', `${CAMS}: índice UV`, f, ahora) : nothing}
    ${p ? procedencia({ tipo: 'mod', por: 'por Open-Meteo: salida y puesta', hora: p.pedido, ahora, lectura: pronostico, horaTexto: `pedido ${momento(p.pedido, ahora)}`, limite: LIMITE_EXTRA }) : nothing}
    <div class="luna"><svg viewBox="-34 -34 68 68" width="76" height="76" role="img" aria-label=${`${l.nombre}, ${num(l.iluminada * 100)} % iluminada, vista desde el hemisferio sur`}>
        <circle r="32" fill="var(--luna-sombra)" /><path d=${contornoLuna(l.iluminada, l.creciente, 32)} fill="var(--luna-luz)" /><circle r="32" fill="none" stroke="var(--tinta2)" stroke-width="1" /></svg>
      <div><h3>${l.nombre}, ${num(l.iluminada * 100)} % iluminada</h3>
        <p>${mayuscula(orden.map(([n, x]) => `${n}, el ${pron(x)}`).join('; '))}.</p></div></div>
    ${procedencia({ tipo: 'est', por: 'por esta página: luna y altura del sol', hora: ahora, ahora, horaTexto: `para las ${horaLocal(ahora)}` })}
    ${d ? html`<details><summary>Ver el índice UV por hora</summary><div class="corre"><table><thead><tr><th>Hora</th><th>Hoy</th><th>Mañana</th></tr></thead>
      <tbody>${Array.from({ length: 24 }, (_, h) => { const v = [0, DIA].map((e) => { const k = d.horas.indexOf(ini + e + h * HORA); return k < 0 ? null : (d.uv[k] ?? null); }); return h < 6 || h > 20 ? nothing : html`<tr><td>${horaLocal(ini + h * HORA)}</td>${v.map((u) => html`<td>${u === null ? 's/d' : `${num(u, 1)} ${nombreUV(u)}`}</td>`)}</tr>`; })}</tbody></table></div></details>` : nothing}`);
}
