import { html, nothing, type TemplateResult } from 'lit-html';
import type { App } from '../app/app';
import type { EstadoAhora } from '../nucleo/estado';
import type { Serie } from '../fuentes/openmeteo';
import { NIVELES_INDICE, calcularIndice, type EntradaIndice, type Factor, type Indice } from '../nucleo/indice';
import { HORA, horaLocal } from '../nucleo/tiempo';
import { con, falta, minuscula, num, procedencia } from './piezas';

/** El peor valor entre la hora actual y las 3 siguientes. null si no hay ninguno. */
function peor(horas: number[], s: Serie, ahora: number, cual: 'max' | 'min'): number | null {
  const v = horas.flatMap((t, i) => (t > ahora - HORA && t <= ahora + 3 * HORA && typeof s[i] === 'number' ? [s[i]!] : []));
  return v.length ? Math[cual](...v) : null;
}

export function indiceDe(app: App, e: EstadoAhora, ahora: number): Indice {
  const p = app.pronostico.v;
  const nada = { cape: null, indiceLevantamiento: null, inhibicion: null, rafaga: null, probLluvia: null };
  const m = p ? {
    cape: peor(p.horas, p.h.cape, ahora, 'max'),
    indiceLevantamiento: peor(p.horas, p.h.lifted_index, ahora, 'min'),
    inhibicion: peor(p.horas, p.h.convective_inhibition.map((v) => (v === null ? null : Math.abs(v))), ahora, 'min'),
    rafaga: peor(p.horas, p.h.wind_gusts_10m, ahora, 'max'),
    probLluvia: peor(p.horas, p.h.precipitation_probability, ahora, 'max'),
  } : nada;
  return calcularIndice({ ...m, rayoKm: e.km } satisfies EntradaIndice);
}

function valorDe(f: Factor): string {
  if (f.valor === null) return 'sin dato';
  if (f.id === 'rayoKm') return f.valor === Infinity ? 'ninguno detectado' : f.valor < 10 ? 'a menos de 10\u00a0km' : `a unos ${con(f.valor, 'km')}`;
  const u = { cape: 'J/kg', indiceLevantamiento: '°C', inhibicion: 'J/kg', rafaga: 'km/h', probLluvia: '%' }[f.id];
  return con(f.valor, u, f.id === 'indiceLevantamiento' ? 1 : 0);
}

export function indice(app: App, e: EstadoAhora, ahora: number): TemplateResult {
  const i = indiceDe(app, e, ahora);
  if (i.total === null || (!app.pronostico.v && app.pronostico.error)) return html`<div class="cab"><h2>Índice de tormenta</h2></div>${falta('datos para calcularlo', app.pronostico)}`;
  const faltan = i.factores.filter((f) => f.aporte === null);
  // Los puntos se muestran redondeados de modo que sumen el total
  const pts = repartir(i);
  return html`<div class="cab"><h2>Índice de tormenta: ${i.total} de ${i.sobre}${i.completo ? html`, ${minuscula(i.nivel!.nombre)}` : nothing}</h2>
      <p class="bajada">Cuánto se juntan ahora y en las próximas 3 horas las condiciones para una tormenta fuerte. Es un cálculo de esta página, no una alerta.</p></div>
    ${faltan.length ? html`<p class="falta"><b>Está incompleto.</b> Falta: ${faltan.map((f) => minuscula(f.nombre)).join('; ')}. Por eso no llega a 100 y no lleva nivel.</p>` : nothing}
    <div class="escala" role="img" aria-label=${`${i.total} puntos sobre ${i.sobre}`}><i style=${`width:${i.total}%`}></i>
      ${NIVELES_INDICE.map((n) => html`<span style=${`left:${n.desde}%`}>${n.desde}<small>${n.nombre}</small></span>`)}</div>
    <ol class="factores">${i.factores.map((f, k) => html`<li>
      <p><b>${f.nombre}</b><span>${valorDe(f)}</span></p>
      <div class="barra-f"><i class="max" style=${`width:${f.maximo * 4}%`}></i>${f.aporte ? html`<i class="ap ${f.id === 'rayoKm' ? 'med' : ''}" style=${`width:${f.aporte * 4}%`}></i>` : nothing}</div>
      <p class="pt"><span><b>${f.aporte === null ? '—' : pts[k]}</b> de ${f.maximo}</span></p>
      <p class="regla">Suma de ${f.regla}</p></li>`)}</ol>
    <p class="nota"><b>La cuenta:</b> ${i.factores.filter((f) => f.aporte !== null).map((f) => pts[i.factores.indexOf(f)]).join(' + ')} = ${i.total}. Cada factor suma en proporción entre los dos valores que figuran debajo de su nombre, y toma el peor valor de las próximas 3 horas.</p>
    ${procedencia({ tipo: 'est', por: 'con datos de Open-Meteo y GOES-19', hora: Math.min(app.pronostico.hora ?? ahora, e.hora ?? ahora), ahora, lectura: app.pronostico, horaTexto: `a las ${horaLocal(ahora)}` })}`;
}

/** Redondeo por mayor resto: la suma de los puntos que se ven da el total que se ve. */
export function repartir(i: Indice): number[] {
  const v = i.factores.map((f) => f.aporte ?? 0);
  const r = v.map(Math.floor);
  let resto = (i.total ?? 0) - r.reduce((a, b) => a + b, 0);
  for (const k of v.map((x, j) => [x - Math.floor(x), j] as const).sort((a, b) => b[0] - a[0]).map(([, j]) => j)) if (resto-- > 0) r[k]!++;
  return r;
}
export const puntos = (x: number) => num(x);
