/** La primera pantalla: cómo está el tiempo en este momento, qué viene en las próximas horas y, si hay tormenta cerca, eso primero. */
import { html, nothing, svg, type TemplateResult } from 'lit-html';
import type { App } from '../app/app';
import type { Rutas } from '../app/rutas';
import { nombreTiempo, type Pronostico } from '../fuentes/openmeteo';
import { alturaSol } from '../nucleo/astro';
import { franjaUV, nombreUV } from '../nucleo/escalas';
import type { EstadoAhora } from '../nucleo/estado';
import { BELL_VILLE, nombreRumbo } from '../nucleo/geo';
import { DIA, HORA, MIN, claveDia, diaCorto, diaSemana, edadTexto, fechaCorta, horaLocal, las, lasHoras, partesLocales, reloj } from '../nucleo/tiempo';
import { inicioDia, momento } from './extras';
import { uvEn } from './extras-cielo';
import { con, falta, juntar, mayuscula, num, procedencia, valor, type Trozo } from './piezas';
import './ahora.css';

/** Desde qué probabilidad vale la pena decir a qué hora puede llover */
const PUEDE_LLOVER = 40;

/** Índice de la hora que contiene a `t`, o -1 */
const horaDe = (p: Pronostico, t: number) => p.horas.findIndex((h) => h <= t && t < h + HORA);

/** Qué decir de la lluvia que viene, en pocas palabras. null si el pronóstico no llega hasta acá. */
export function lluviaQueViene(p: Pronostico, ahora: number): string | null {
  const i = horaDe(p, ahora);
  if (i < 0) return null;
  const prob = p.h.precipitation_probability.slice(i, i + 13);
  if (!prob.some((v) => typeof v === 'number')) return null;
  const k = prob.findIndex((v) => typeof v === 'number' && v >= PUEDE_LLOVER);
  const max = Math.max(...prob.map((v) => v ?? 0));
  if (k < 0) return `${max ? 'hasta ' : ''}${num(max)}\u00a0% de probabilidad en 12\u00a0h`;
  if (k === 0) return `${num(prob[0]!)}\u00a0% de probabilidad en esta hora`;
  return `${num(prob[k]!)}\u00a0% desde ${las(p.horas[i + k]!)}`;
}

/** Cuánto cambió la presión en las últimas 3 horas: bajando rápido, se viene un cambio de tiempo. */
export function cambioPresion(p: Pronostico, ahora: number): string | null {
  const i = horaDe(p, ahora), a = p.h.pressure_msl[i - 3], b = p.h.pressure_msl[i];
  if (i < 3 || typeof a !== 'number' || typeof b !== 'number') return null;
  const d = b - a;
  return Math.abs(d) < 0.5 ? 'estable en 3\u00a0h' : `${d > 0 ? 'subió' : 'bajó'} ${num(Math.abs(d), 1)}\u00a0hPa en 3\u00a0h`;
}

/* ---------------- El recorrido del sol sobre el horizonte ---------------- */

const ARRIBA = 92, ABAJO = 44;
function arcoSol(p: Pronostico | null, ahora: number, W: number): TemplateResult {
  const ini = inicioDia(ahora), H = ARRIBA + ABAJO, escala = W >= 700 ? 1.02 : 0.98;
  const x = (t: number) => ((t - ini) / DIA) * W, y = (g: number) => ARRIBA - g * escala;
  const puntos = Array.from({ length: 97 }, (_, k) => ini + k * 15 * MIN).map((t) => `${x(t).toFixed(1)},${y(alturaSol(t, BELL_VILLE)).toFixed(1)}`).join(' ');
  const i = p ? p.dias.findIndex((t) => claveDia(t + 12 * HORA) === claveDia(ahora)) : -1;
  const seg = (v: number | null | undefined) => (typeof v === 'number' && v > 0 ? v * 1000 : null);
  const sale = seg(p?.d.sunrise[i]), pone = seg(p?.d.sunset[i]);
  const alt = alturaSol(ahora, BELL_VILLE), dia = alt > -0.83, sx = Math.min(W - 9, Math.max(9, x(ahora)));
  // De noche el sol pasa por donde van las horas: el cartel se corre hacia el lado del día
  const xs = Math.max(sale === null ? 0 : x(sale), !dia && ahora < ini + DIA / 2 ? sx + 58 : 48);
  const xp = Math.min(pone === null ? 0 : x(pone), !dia && ahora > ini + DIA / 2 ? sx - 68 : W - 58);
  return html`<svg class="arco" viewBox=${`0 0 ${W} ${H}`} width=${W} height=${H} role="img"
      aria-label=${sale && pone ? `El sol sale a ${las(sale)} y se pone a ${las(pone)}` : 'Recorrido del sol'}>
    <rect y=${ARRIBA} width=${W} height=${ABAJO} fill="var(--suelo)" />
    <polyline points=${puntos} fill="none" stroke="currentColor" stroke-width="1.25" opacity=".62" />
    ${Array.from({ length: 23 }, (_, k) => k + 1).map((h) => svg`<path d=${`M${((W * h) / 24).toFixed(1)} ${ARRIBA}v${h % 6 ? 4 : 8}`} stroke="var(--tinta)" />`)}
    <path d=${`M0 ${ARRIBA}H${W}`} stroke="var(--tinta)" stroke-width="1.5" />
    ${sale !== null ? svg`<circle cx=${x(sale)} cy=${ARRIBA} r="3" fill="var(--tinta)" /><text x=${xs} y=${ARRIBA + 24} text-anchor="middle"><tspan class="q">sale</tspan> ${horaLocal(sale)}</text>` : nothing}
    ${pone !== null ? svg`<circle cx=${x(pone)} cy=${ARRIBA} r="3" fill="var(--tinta)" /><text x=${xp} y=${ARRIBA + 24} text-anchor="middle"><tspan class="q">se pone</tspan> ${horaLocal(pone)}</text>` : nothing}
    <circle cx=${sx} cy=${y(alt)} r=${dia ? 9 : 6.5} fill=${dia ? 'var(--c-tinta)' : 'var(--suelo)'} stroke=${dia ? 'none' : 'var(--tinta)'} stroke-width="2" />
  </svg>`;
}

/* ---------------- Los instrumentos ---------------- */

const lectura = (nombre: string, v: Trozo, detalle: Trozo) => html`<div><dt>${nombre}</dt><dd>${v}</dd>${detalle ? html`<dd class="det">${detalle}</dd>` : nothing}</div>`;
const flecha = (de: number) => svg`<path transform=${`rotate(${Math.round(de + 180)})`} d="M0 -9 5 5 0 2 -5 5Z" fill="currentColor" />`;

function uv(app: App, ahora: number): { v: Trozo; det: Trozo } {
  const f = app.extras.aire, d = f.v;
  if (!d) return f.error
    ? { v: 'sin dato', det: html`<button type="button" class="enlace" ?disabled=${f.pidiendo} @click=${() => void f.pedir()}>${f.pidiendo ? 'Probando…' : 'Probar de nuevo'}</button>` }
    : { v: '…', det: 'buscando' };
  const ini = inicioDia(ahora), u = uvEn(d.horas, d.uv, ahora), hoy = franjaUV(d.horas, d.uv, ini), man = franjaUV(d.horas, d.uv, ini + DIA);
  const det = hoy && ahora < hoy.cuandoMax ? `hoy hasta ${num(hoy.max)}, ${nombreUV(hoy.max)}` : man ? `mañana hasta ${num(man.max)}, ${nombreUV(man.max)}` : hoy ? `hoy llegó a ${num(hoy.max)}` : '';
  return u === null ? { v: 'sin dato', det } : { v: valor('mod', num(u)), det: html`${u >= 0.5 ? `${nombreUV(u)}; ` : ''}${det}` };
}

function instrumentos(app: App, ahora: number): TemplateResult {
  const p = app.pronostico.v!, { v: a, vigente } = app.actual(ahora)!;
  const rayos = uv(app, ahora);
  const mm = a.precipitation;
  return html`<dl class="lecturas ${vigente ? '' : 'pasado'}">
    ${lectura('Viento', html`${a.wind_direction_10m !== null && a.wind_speed_10m ? html`<svg class="fl" viewBox="-10 -10 20 20" aria-hidden="true">${flecha(a.wind_direction_10m)}</svg>` : nothing}${valor('mod', con(a.wind_speed_10m, 'km/h'))}`,
      `${a.wind_direction_10m === null ? '' : `del ${nombreRumbo(a.wind_direction_10m)}, `}ráfagas de ${con(a.wind_gusts_10m, 'km/h')}`)}
    ${lectura('Lluvia', valor('mod', mm === null ? 'sin dato' : mm > 0 ? con(mm, 'mm', 1) : '0\u00a0mm'), html`${mm ? 'en 15\u00a0minutos; ' : ''}${vigente ? lluviaQueViene(p, ahora) ?? '' : ''}`)}
    ${lectura('Humedad', valor('mod', con(a.relative_humidity_2m, '%')), a.dew_point_2m === null ? '' : `punto de rocío, ${con(a.dew_point_2m, '°C')}`)}
    ${lectura('Índice UV', rayos.v, rayos.det)}
    ${lectura('Presión', valor('mod', a.pressure_msl === null ? 'sin dato' : `${Math.round(a.pressure_msl)}\u00a0hPa`), vigente ? cambioPresion(p, ahora) ?? '' : '')}
    ${lectura('Nubes', valor('mod', con(a.cloud_cover, '%')), 'del cielo cubierto')}
  </dl>`;
}

/* ---------------- Las próximas horas ---------------- */

const ALTO_T = 58, ALTO_LL = 34;
export function columnas(p: Pronostico, ahora: number, W: number): number[] {
  const desde = Math.floor(ahora / HORA) * HORA, n = Math.min(24, Math.max(6, Math.floor(W / 29.5)));
  return p.horas.flatMap((t, i) => (t >= desde && t < desde + n * HORA ? [i] : []));
}

function proximas(p: Pronostico, ahora: number, W: number): TemplateResult {
  const ix = columnas(p, ahora, W);
  if (ix.length < 6) return html`<p class="falta">El pronóstico guardado ya no llega hasta esta hora. Hace falta conexión para traer uno nuevo.</p>`;
  const c = W / ix.length, X = (k: number) => c * (k + 0.5);
  const T = ix.map((i) => p.h.temperature_2m[i] ?? null), buenas = T.filter((v): v is number => v !== null);
  const M = Math.max(...buenas), m = Math.min(...buenas), y1 = 62, y0 = y1 + ALTO_T;
  const yT = (v: number) => y0 - ((v - m) / Math.max(6, M - m)) * (ALTO_T - 14);
  const yR = y0 + 34, yL = yR + 14 + ALTO_LL, yV = yL + 58, H = yV + 26;
  const tramos: string[][] = [];
  T.forEach((v, k) => { if (v === null) return; if (!k || T[k - 1] === null) tramos.push([]); tramos.at(-1)!.push(`${X(k).toFixed(1)},${yT(v).toFixed(1)}`); });
  const t = (k: number) => p.horas[ix[k]!]!;
  const resumen = ix.filter((_, k) => k % 3 === 0).map((i) => `${horaLocal(p.horas[i]!)}: ${con(p.h.temperature_2m[i], '°C')}, lluvia ${con(p.h.precipitation_probability[i], '%')}, viento ${con(p.h.wind_speed_10m[i], 'km/h')}`).join('. ');
  return html`<svg class="tira" viewBox=${`0 0 ${W} ${H}`} width=${W} height=${H} role="img" aria-label=${resumen}>
    ${ix.map((_, k) => (alturaSol(t(k) + 30 * MIN, BELL_VILLE) < -0.8 ? svg`<rect x=${c * k} width=${c + 0.5} y="24" height=${H - 24} fill="var(--noche)" />` : nothing))}
    ${ix.map((_, k) => { const h = partesLocales(t(k)).hora; return svg`<text class=${k ? 'h' : 'h ya'} x=${X(k)} y="15" text-anchor="middle">${h === 0 && k ? mayuscula(diaCorto(t(k))) : h}</text>`; })}
    <text class="n" x="4" y="43">Temperatura, °C</text>
    ${tramos.map((q) => svg`<polyline points=${q.join(' ')} fill="none" stroke="var(--tinta)" stroke-width="2" stroke-dasharray="8 3" stroke-linejoin="round" />`)}
    ${T.map((v, k) => (v === null ? nothing : svg`<text class="v" x=${X(k)} y=${yT(v) - 8} text-anchor="middle">${num(v)}</text>`))}
    <text class="n" x="4" y=${yR - 6}>Probabilidad de lluvia, %</text>
    <path d=${`M0 ${yL}H${W}`} stroke="var(--tinta2)" />
    ${ix.map((i, k) => { const v = p.h.precipitation_probability[i]; if (typeof v !== 'number') return svg`<text class="s" x=${X(k)} y=${yL - 5} text-anchor="middle">–</text>`;
      const h = (v / 100) * (ALTO_LL - 6); return svg`${v >= 1 ? svg`<rect x=${X(k) - c / 2 + 2} width=${c - 4} y=${yL - Math.max(2, h)} height=${Math.max(2, h)} fill="var(--lluvia)" />` : nothing}
      ${v >= 5 ? svg`<text class="s" x=${X(k)} y=${yL - Math.max(2, h) - 4} text-anchor="middle">${num(v)}</text>` : nothing}`; })}
    <text class="n" x="4" y=${yL + 24}>Viento, km/h</text>
    ${ix.map((i, k) => { const v = p.h.wind_speed_10m[i], d = p.h.wind_direction_10m[i];
      return svg`${typeof d === 'number' ? svg`<g transform=${`translate(${X(k).toFixed(1)} ${yV - 14}) scale(.72)`} color="var(--tinta2)">${flecha(d)}</g>` : nothing}<text class="v" x=${X(k)} y=${yV + 12} text-anchor="middle">${typeof v === 'number' ? num(v) : '–'}</text>`; })}
  </svg>`;
}

/* ---------------- La página ---------------- */

/** Con rayos a menos de 60 km, o si no se sabe, va arriba de todo; si no, es un renglón más. */
const urgente = (e: EstadoAhora) => e.nivel === 'peligro' || e.nivel === 'alto' || e.nivel === 'atencion';

export function ahora(app: App, rutas: Rutas, e: EstadoAhora, t: number, ancho: number, anchoHoras: number): TemplateResult {
  const p = app.pronostico.v, act = app.actual(t), d = app.rayos.v;
  const buscando = !d && !app.rayos.error;
  const i = p ? horaDe(p, t) : -1, previsto = p && i >= 0 ? p.h.temperature_2m[i] ?? null : null;
  const aTormentas = html`<a class="ir" href=${rutas.href('tormentas')}>Ver tormentas</a>`;
  return html`<section class="cielo-ahora" aria-label="El tiempo ahora">
      <p class="tope"><strong>Bell Ville</strong><span>${diaSemana(t)} ${fechaCorta(t)}, ${horaLocal(t)}</span></p>
      ${!buscando && urgente(e) ? html`<div class="urgente"><p><span class="sello ${e.nivel}">${e.nombreNivel}</span><b>${juntar(e.titulo)}.</b> ${juntar(e.consejo)}</p>${aTormentas}</div>` : nothing}
      ${act?.vigente ? html`<h1><span>${nombreTiempo(act.v.weather_code)}</span></h1>
        <p class="grande">${valor('mod', act.v.temperature_2m === null ? '—' : num(act.v.temperature_2m, 1))}<small>°C</small><span>sensación<br /><b>${con(act.v.apparent_temperature, '°C')}</b></span></p>`
        : act ? html`<h1><span>No hay valores de ahora</span></h1>
          <p class="sin">Los últimos que llegaron son de ${lasHoras(act.v.t, t)}, ${edadTexto(act.v.t, t)}. ${previsto !== null ? `Para esta hora se habían pronosticado ${con(previsto, '°C')}.` : ''}</p>`
        : html`<h1><span>${app.pronostico.error ? 'No hay datos del tiempo' : 'Buscando el tiempo de ahora…'}</span></h1>`}
      <div class="arco-m" data-ancho="arco">${ancho ? arcoSol(p, t, ancho) : nothing}</div>
    </section>
    <section class="suelo-ahora" data-extra="aire" aria-label="Valores actuales">
      ${act ? html`${act.vigente ? nothing : html`<h2 class="de-antes">Lo último que llegó, de ${lasHoras(act.v.t, t)}</h2>`}${instrumentos(app, t)}` : falta('valores actuales', app.pronostico)}
      ${buscando || !urgente(e) ? html`<div class="renglon">
        <p>${buscando ? html`<b>Rayos:</b> buscando si hay cerca…` : html`<span class="sello ${e.nivel}">${e.nombreNivel}</span><b>${juntar(e.titulo)}.</b> ${juntar(e.consejo)}`}</p>${aTormentas}</div>` : nothing}
      ${act ? procedencia({ tipo: 'mod', por: 'por Open-Meteo para Bell Ville', hora: act.v.t, ahora: t, lectura: app.pronostico }) : nothing}
      ${app.extras.aire.v ? procedencia({ tipo: 'mod', por: 'el índice UV, por CAMS (Copernicus)', hora: app.extras.aire.v.pedido, ahora: t, lectura: app.extras.aire, horaTexto: `pedido ${momento(app.extras.aire.v.pedido, t)}` }) : nothing}
      ${d ? procedencia({ tipo: 'med', por: d.origen === 'crudo' ? 'los rayos, por el satélite GOES-19' : 'los rayos, por el satélite GOES-19, en imagen', hora: d.fin, ahora: t, lectura: app.rayos }) : nothing}
      ${Math.abs(reloj.desfase) >= 1.5 * MIN ? html`<p class="nota">El reloj del teléfono ${reloj.desfase > 0 ? 'atrasa' : 'adelanta'} unos ${con(Math.round(Math.abs(reloj.desfase) / MIN), 'minutos')}. Acá se usa la hora corregida.</p>` : nothing}
    </section>
    <section class="tierra" aria-label="Próximas horas"><h2>Próximas horas</h2>
      <div data-ancho="tira">${p ? (anchoHoras ? proximas(p, t, anchoHoras) : nothing) : falta('pronóstico', app.pronostico)}</div>
      <p class="mas-links"><a href=${rutas.href('pronostico')}>48 horas y 7 días</a></p>
      ${p ? procedencia({ tipo: 'mod', por: 'por Open-Meteo', hora: p.pedido, ahora: t, lectura: app.pronostico, horaTexto: `pedido a ${lasHoras(p.pedido, t)}` }) : nothing}
    </section>`;
}
