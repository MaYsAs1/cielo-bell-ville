/** Próximas 48 h en paneles alineados, y 7 días. Un eje por panel, nunca dos escalas juntas. */
import { html, nothing, svg, type TemplateResult } from 'lit-html';
import type { App } from '../app/app';
import { nombreTiempo, type Pronostico, type Serie } from '../fuentes/openmeteo';
import { alturaSol } from '../nucleo/astro';
import type { EstadoAhora } from '../nucleo/estado';
import { BELL_VILLE } from '../nucleo/geo';
import { HORA, MIN, claveDia, diaCorto, diaSemana, fechaCorta, horaLocal, lasHoras, partesLocales } from '../nucleo/tiempo';
import { CORRIDA_VIEJA } from '../fuentes/corridas';
import { alSenalar, falta, mayuscula, num, procedencia } from './piezas';

const HORAS = 48;

interface Panel {
  nombre: string;
  /** Para pantallas muy angostas */
  corto?: string;
  unidad: string;
  serie: Serie;
  dec: number;
  rango: (max: number, min: number) => [number, number];
  tipo: 'linea' | 'area' | 'barra';
  agua?: boolean;
}

const techo = (v: number, paso: number) => Math.ceil(v / paso) * paso;

export function paneles(p: Pronostico): Panel[] {
  return [
    { nombre: 'Temperatura', unidad: '°C', serie: p.h.temperature_2m, dec: 0, tipo: 'linea', rango: (M, m) => [Math.floor(m / 5) * 5, Math.max(techo(M, 5), Math.floor(m / 5) * 5 + 10)] },
    { nombre: 'Probabilidad de lluvia', unidad: '%', serie: p.h.precipitation_probability, dec: 0, tipo: 'area', agua: true, rango: () => [0, 100] },
    { nombre: 'Lluvia por hora', unidad: 'mm', serie: p.h.precipitation, dec: 1, tipo: 'barra', agua: true, rango: (M) => [0, Math.max(4, techo(M, 2))] },
    { nombre: 'Ráfagas', unidad: 'km/h', serie: p.h.wind_gusts_10m, dec: 0, tipo: 'linea', rango: (M) => [0, Math.max(60, techo(M, 20))] },
    { nombre: 'Energía para tormentas (CAPE)', corto: 'Energía (CAPE)', unidad: 'J/kg', serie: p.h.cape, dec: 0, tipo: 'area', rango: (M) => [0, Math.max(2000, techo(M, 1000))] },
  ];
}

/** Índices de las próximas 48 h dentro de la serie. Vacío si el pronóstico guardado ya no llega hasta acá. */
export function tramo(p: Pronostico, ahora: number): number[] {
  const desde = Math.floor(ahora / HORA) * HORA;
  return p.horas.flatMap((t, i) => (t >= desde && t < desde + HORAS * HORA ? [i] : []));
}

const ALTO = 54, CABEZA = 25, SEP = 11, PIE = 30;

function grafico(app: App, p: Pronostico, ix: number[], ancho: number): TemplateResult {
  const grande = ancho >= 560;
  const x0 = grande ? 52 : 44, W = ancho, der = 10;
  const n = ix.length;
  const x = (k: number) => x0 + ((W - x0 - der) * k) / (n - 1 || 1);
  const ps = paneles(p);
  const H = ps.length * (ALTO + CABEZA + SEP) + PIE;
  const sel = Math.min(app.horaElegida, n - 1);
  const base = H - PIE;
  const tiempo = (k: number) => p.horas[ix[k]!]!;

  // Tramos de noche, por la altura real del sol
  const noches: [number, number][] = [];
  for (let k = 0; k < n; k++) {
    if (alturaSol(tiempo(k) + 30 * MIN, BELL_VILLE) > -0.8) continue;
    const u = noches.at(-1);
    if (u && u[1] === k) u[1] = k + 1;
    else noches.push([k, k + 1]);
  }

  const elegir = alSenalar((e) => {
    const c = (e.currentTarget as SVGElement).getBoundingClientRect();
    const k = Math.round((((e.clientX - c.left) * (W / c.width) - x0) / (W - x0 - der)) * (n - 1));
    app.horaElegida = Math.min(n - 1, Math.max(0, k));
    app.cambio();
  });
  const tecla = (e: KeyboardEvent) => {
    const d = ({ ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 6, PageDown: -6 } as Record<string, number>)[e.key];
    if (e.key === 'Home') app.horaElegida = 0;
    else if (e.key === 'End') app.horaElegida = n - 1;
    else if (d) app.horaElegida = Math.min(n - 1, Math.max(0, Math.min(app.horaElegida, n - 1) + d));
    else return;
    e.preventDefault();
    app.cambio();
  };
  const leer = (q: Panel, k: number) => {
    const v = q.serie[ix[k]!];
    return v === null || v === undefined ? 'sin dato' : `${num(v, q.dec)} ${q.unidad}`;
  };

  return html`<svg class="horas" viewBox=${`0 0 ${W} ${H}`} width=${W} height=${H} tabindex="0" role="slider" aria-label="Hora del pronóstico"
      aria-valuemin="0" aria-valuemax=${n - 1} aria-valuenow=${sel}
      aria-valuetext=${`${diaSemana(tiempo(sel))} ${horaLocal(tiempo(sel))}: ${ps.map((q) => `${q.nombre} ${leer(q, sel)}`).join(', ')}`}
      @pointerdown=${elegir} @pointermove=${elegir} @pointerup=${elegir} @keydown=${tecla}>
    ${noches.map(([a, b]) => svg`<rect x=${Math.max(x0, x(a) - (a ? 0 : 0))} y="0" width=${Math.min(W - der, x(b)) - x(a)} height=${base} fill="var(--noche)" />`)}
    ${ix.map((_, k) => (k > 0 && partesLocales(tiempo(k)).hora === 0 ? svg`<line x1=${x(k)} x2=${x(k)} y1="0" y2=${base - SEP + 5} stroke="var(--tinta2)" stroke-dasharray="1 3" />` : nothing))}
    ${ps.map((q, i) => {
      const y1 = i * (ALTO + CABEZA + SEP) + CABEZA, y0 = y1 + ALTO;
      const vals = ix.map((j) => q.serie[j] ?? null);
      const buenos = vals.filter((v): v is number => v !== null);
      const [a, b] = buenos.length ? q.rango(Math.max(...buenos), Math.min(...buenos)) : [0, 1];
      const y = (v: number) => y0 - ((v - a) / (b - a)) * ALTO;
      const tinta = q.agua ? 'var(--lluvia)' : 'var(--tinta)';
      // Un hueco en los datos corta la línea: no se rellena
      const tramos: [number, number][][] = [];
      vals.forEach((v, k) => {
        if (v === null) return;
        if (k === 0 || vals[k - 1] === null) tramos.push([]);
        tramos.at(-1)!.push([x(k), y(v)]);
      });
      const pts = (t: [number, number][]) => t.map(([u, w]) => `${u.toFixed(1)},${w.toFixed(1)}`).join(' ');
      const v = vals[sel];
      return svg`
        <text class="nom" x=${x0} y=${y1 - 9}>${W < 330 && q.corto ? q.corto : q.nombre}</text>
        <text class="lee" x=${W - der} y=${y1 - 9} text-anchor="end">${leer(q, sel).replace(' ', '\u00a0')}</text>
        <line x1=${x0} x2=${W - der} y1=${y0} y2=${y0} stroke="var(--tinta2)" />
        <line x1=${x0} x2=${W - der} y1=${y1} y2=${y1} stroke="var(--linea)" />
        <text class="ej" x=${x0 - 7} y=${y1 + 5} text-anchor="end">${num(b)}</text>
        <text class="ej" x=${x0 - 7} y=${y0 + 3} text-anchor="end">${num(a)}</text>
        ${!buenos.length ? svg`<text class="ej" x=${x0 + 8} y=${y0 - ALTO / 2 + 4}>La fuente no mandó este dato.</text>` : nothing}
        ${q.tipo === 'barra'
          ? vals.map((w, k) => (w !== null && w >= 0.05 ? svg`<rect x=${x(k) - Math.max(1.5, (x(1) - x(0)) / 2 - 1)} width=${Math.max(3, x(1) - x(0) - 2)} y=${Math.min(y(w), y0 - 1.5)} height=${Math.max(1.5, y0 - y(w))} fill=${tinta} />` : nothing))
          : tramos.map((t) => svg`${q.tipo === 'area' ? svg`<polygon points=${`${t[0]![0]},${y0} ${pts(t)} ${t.at(-1)![0]},${y0}`} fill=${tinta} opacity=".16" />` : nothing}
            <polyline points=${pts(t)} fill="none" stroke=${tinta} stroke-width="2" stroke-dasharray="8 3" stroke-linejoin="round" />`)}
        ${v !== null && v !== undefined && q.tipo !== 'barra' ? svg`<circle cx=${x(sel)} cy=${y(v)} r="4.5" fill=${tinta} stroke="var(--hondo)" stroke-width="2" />` : nothing}`;
    })}
    ${ix.map((_, k) => {
      const h = partesLocales(tiempo(k)).hora;
      return h % 6 === 0 ? svg`<line x1=${x(k)} x2=${x(k)} y1=${base - SEP} y2=${base - SEP + 5} stroke="var(--tinta2)" />` : nothing;
    })}
    ${ix.map((_, k) => {
      const h = partesLocales(tiempo(k)).hora;
      if (h % 6) return nothing;
      const lejos = Math.min(x(k) - x0, W - der - x(k));
      if (lejos < 10) return nothing;
      return svg`<text class="ej" x=${x(k)} y=${base + 6} text-anchor="middle">${h === 0 ? mayuscula(diaCorto(tiempo(k))) : h}</text>`;
    })}
    <line x1=${x(sel)} x2=${x(sel)} y1="0" y2=${base - SEP} stroke="var(--tinta)" stroke-width="1.5" />
  </svg>`;
}

/** Open-Meteo responde con la hora del pedido; lo que importa es cuándo arrancó el modelo. */
export function corridas(app: App, ahora: number): TemplateResult {
  const c = app.corridas.v?.lista;
  if (!c) return html`<p class="pro">${app.corridas.error ? 'No se pudo saber de qué hora son los modelos.' : ''}</p>`;
  const viejas = c.filter((q) => ahora - q.inicio > CORRIDA_VIEJA);
  return html`<p class="pro">Última corrida de cada modelo: ${c.map((q, i) => html`${i ? ' y ' : ''}<b>${q.nombre}</b> con datos de ${lasHoras(q.inicio, ahora)}, publicada a ${lasHoras(q.publicada, ahora)}`)}.
    ${viejas.length ? html`<strong class="viejo">${viejas.map((q) => q.nombre).join(' y ')} sin actualizar</strong>` : nothing}</p>`;
}

export function proximasHoras(app: App, ahora: number, ancho: number): TemplateResult {
  const p = app.pronostico.v;
  const cab = html`<h2>Próximas 48 horas</h2>`;
  if (!p) return html`<div class="cab">${cab}</div><div class=${app.pronostico.error ? '' : 'reserva alta'}>${falta('pronóstico', app.pronostico)}</div>`;
  const ix = tramo(p, ahora);
  if (ix.length < 6) return html`<div class="cab">${cab}</div><p class="falta">El pronóstico guardado es del ${diaSemana(p.pedido)} ${fechaCorta(p.pedido)} y ya no llega hasta hoy. Hace falta conexión para traer uno nuevo.</p>`;
  const t = p.horas[ix[Math.min(app.horaElegida, ix.length - 1)]!]!;
  return html`<div class="cab"><h2>Próximas 48 horas</h2>
      <p class="elegida">${app.horaElegida === 0 ? 'Ahora' : mayuscula(diaSemana(t))}, ${horaLocal(t)} <span>${nombreTiempo(p.h.weather_code[ix[Math.min(app.horaElegida, ix.length - 1)]!])}</span></p></div>
    ${ancho ? grafico(app, p, ix, ancho) : nothing}
    <p class="nota">Tocá una hora para leer sus valores. Las franjas marcan la noche. El CAPE es la energía que tiene el aire para armar tormentas: más de 1.000 es moderada y más de 2.500, mucha.</p>
    ${procedencia({ tipo: 'mod', por: 'por Open-Meteo', hora: p.pedido, ahora, lectura: app.pronostico, horaTexto: `pedido a ${lasHoras(p.pedido, ahora)}` })}
    ${corridas(app, ahora)}
    <details><summary>Ver las 48 horas en una tabla</summary><div class="corre"><table>
      <thead><tr><th>Hora</th><th>°C</th><th>Prob. %</th><th>mm</th><th>Ráf. km/h</th><th>CAPE</th></tr></thead>
      <tbody>${ix.map((i) => html`<tr><td>${diaCorto(p.horas[i]!)} ${horaLocal(p.horas[i]!)}</td>${paneles(p).map((q) => html`<td>${q.serie[i] === null || q.serie[i] === undefined ? 's/d' : num(q.serie[i]!, q.dec)}</td>`)}</tr>`)}</tbody>
    </table></div></details>`;
}

/** Lo que falta de hoy, hora por hora: la lluvia o las ráfagas que ya pasaron no son pronóstico. null si no alcanzan los datos. */
export function restoDeHoy(p: Pronostico, ahora: number): { codigo: number | null; prob: number | null; mm: number | null; rafaga: number | null } | null {
  const hoy = claveDia(ahora), ix = p.horas.flatMap((t, i) => (t + HORA > ahora && claveDia(t) === hoy ? [i] : []));
  if (!ix.length) return null;
  const de = (k: 'weather_code' | 'precipitation_probability' | 'precipitation' | 'wind_gusts_10m') => ix.map((i) => p.h[k][i]).filter((v): v is number => typeof v === 'number');
  const max = (xs: number[]) => (xs.length ? Math.max(...xs) : null), mm = de('precipitation');
  return { codigo: max(de('weather_code')), prob: max(de('precipitation_probability')), mm: mm.length ? mm.reduce((a, b) => a + b, 0) : null, rafaga: max(de('wind_gusts_10m')) };
}

export function sieteDias(app: App, e: EstadoAhora, ahora: number): TemplateResult {
  const p = app.pronostico.v;
  if (!p) return html`<div class="cab"><h2>Siete días</h2></div><div class=${app.pronostico.error ? '' : 'reserva'}>${falta('pronóstico diario', app.pronostico)}</div>`;
  const hoy = claveDia(ahora);
  const dias = p.dias.map((t, i) => ({ t: t + 12 * HORA, i })).filter((d) => claveDia(d.t) >= hoy);
  const min = p.d.temperature_2m_min, max = p.d.temperature_2m_max;
  const todos = [...min, ...max].filter((v): v is number => v !== null);
  const a = Math.floor(Math.min(...todos) / 5) * 5 - 3, b = Math.ceil(Math.max(...todos) / 5) * 5 + 3;
  const q = (v: number) => ((v - a) / (b - a)) * 100;
  return html`<div class="cab"><h2>Siete días</h2></div>
    <ul class="dias"><li class="tit" aria-hidden="true"><span>Día</span><span>Mín. y máx., °C</span><span>Lluvia</span><span>Ráfagas, km/h</span></li>
    ${dias.map(({ t, i }) => {
      const resto = claveDia(t) === hoy ? restoDeHoy(p, ahora) : null;
      const m = min[i], M = max[i], mm = resto ? resto.mm : p.d.precipitation_sum[i], pr = resto ? resto.prob : p.d.precipitation_probability_max[i], r = resto ? resto.rafaga : p.d.wind_gusts_10m_max[i];
      return html`<li><span class="d"><b>${claveDia(t) === hoy ? 'Hoy' : mayuscula(diaSemana(t))}</b><small>${nombreTiempo(resto ? resto.codigo : p.d.weather_code[i])}</small></span>
        ${typeof m === 'number' && typeof M === 'number'
          ? html`<span class="cota" aria-label=${`mínima ${num(m)}, máxima ${num(M)} grados`}><i style=${`left:${q(m)}%;right:${100 - q(M)}%`}></i><span class="mi" style=${`right:${100 - q(m)}%`}>${num(m)}</span><span class="ma" style=${`left:${q(M)}%`}>${num(M)}</span></span>`
          : html`<span class="cota">sin dato</span>`}
        <span class="n">${typeof pr === 'number' ? `${num(pr)}\u00a0%` : 's/d'}<small>${typeof mm === 'number' ? (mm >= 0.1 ? `${num(mm, mm < 10 ? 1 : 0)}\u00a0mm` : '0\u00a0mm') : 's/d'}</small></span>
        <span class="n">${typeof r === 'number' ? num(r) : 's/d'}</span></li>`;
    })}</ul>
    ${e.km30 !== null && e.km30 < 60 ? html`<p class="nota"><b>${e.cercano && e.cercano.km < 60 ? 'Ahora hay rayos medidos cerca' : 'Hubo rayos medidos cerca en la última media hora'}.</b> Lo de hoy es un cálculo y puede no mostrar esta tormenta, o quedarse corto con la lluvia: vale más lo que se ve arriba.</p>` : nothing}
    <p class="nota">En la fila de hoy, el cielo, la lluvia y las ráfagas son de acá a la medianoche; la mínima y la máxima, del día entero. Después del cuarto día tomalo como tendencia.</p>
    ${procedencia({ tipo: 'mod', por: 'por Open-Meteo', hora: p.pedido, ahora, lectura: app.pronostico, horaTexto: `pedido a ${lasHoras(p.pedido, ahora)}` })}`;
}
