/** La máxima y la mínima de hoy ubicadas entre las de estas mismas fechas de 1996 a 2025. */
import { html, nothing, type TemplateResult } from 'lit-html';
import type { Extras } from '../app/extras';
import type { Lectura } from '../app/fuente';
import type { Clima } from '../fuentes/extras';
import type { Pronostico } from '../fuentes/openmeteo';
import { P_LLUVIA, P_TEMP, casillero, epoca, p50, pTemp, rareza, type NormalDia, type NormalTemp } from '../nucleo/normal';
import { HORA, claveDia, lasHoras, partesLocales } from '../nucleo/tiempo';
import { marco } from './extras';
import { con, falta, mayuscula, num, procedencia } from './piezas';

type Cual = 'max' | 'min';
const NOMBRE: Record<Cual, string> = { max: 'máxima', min: 'mínima' };

/** Título y explicación. La diferencia se redondea al final; los dos valores se ven con un decimal en el gráfico. */
export function frase(cual: Cual, v: number, n: NormalTemp, mes: number, dia: number, c: Pick<Clima, 'desde' | 'hasta'>): { titulo: string; detalle: string } {
  const dif = Math.round(v - p50(n));
  const titulo = `${mayuscula(NOMBRE[cual])} de ${con(v, '°C')}: ${dif === 0 ? 'lo habitual' : `${num(Math.abs(dif))} ${dif < 0 ? 'menos' : 'más'} que lo habitual`} para ${epoca(mes, dia)}`;
  const r = rareza(n, v), asi = `una ${NOMBRE[cual]} así de ${r.lado === 'bajo' ? 'baja' : 'alta'} o más`;
  const detalle = r.clase === 'habitual' ? `Está dentro de lo común: en estas fechas, la mitad de los días cae entre ${num(pTemp(n, 25))} y ${con(pTemp(n, 75), '°C')}.`
    : r.clase === 'raro' ? `En estas fechas, cerca de 1 de cada ${r.cada} días tiene ${asi}.`
      : r.clase === 'extremo' ? `Es muy poco común: en estas fechas, menos de 1 de cada ${r.cada} días tiene ${asi}.`
        : `Queda ${r.lado === 'bajo' ? 'por debajo' : 'por encima'} de todas las de estas fechas entre ${c.desde} y ${c.hasta}: la más ${r.lado === 'bajo' ? 'baja' : 'alta'} fue de ${con(r.lado === 'bajo' ? n.bajo : n.alto, '°C', 1)}, en ${r.lado === 'bajo' ? n.bajoAnio : n.altoAnio}.`;
  return { titulo, detalle };
}

export function fraseLluvia(n: NormalDia['lluvia']): string {
  const p = (q: (typeof P_LLUVIA)[number]) => n.p[P_LLUVIA.indexOf(q)]!;
  const de10 = Math.round(n.prob * 10);
  const cuanto = de10 >= 1 ? `cerca de ${de10} de cada 10 días` : 'menos de 1 de cada 10 días';
  return `En estas fechas llueve 1 mm o más ${cuanto}. Cuando llueve, la mitad de las veces pasa de ${con(p(50), 'mm')} y 1 de cada 10, de ${num(p(90))}. El récord en un día es de ${con(n.record, 'mm')}, en ${n.recordAnio}.`;
}

function banda(cual: Cual, v: number, n: NormalTemp, W: number): TemplateResult {
  const a = Math.min(n.bajo, v) - 0.6, b = Math.max(n.alto, v) + 0.6, m = 4;
  const x = (q: number) => m + ((q - a) / (b - a)) * (W - 2 * m);
  const y = 27, h = 22, med = p50(n);
  const [p10, p25, p75, p90] = [10, 25, 75, 90].map((q) => pTemp(n, q as 10)) as [number, number, number, number];
  const X = x(v), der = X > W - 60;
  // El rótulo del medio no se mete con los de las puntas, que están pegados a los récords
  const xm = Math.min(x(n.alto) - 114, Math.max(x(n.bajo) + 114, x(med)));
  return html`<svg class="horas banda" viewBox=${`0 0 ${W} 88`} width=${W} height="88" role="img"
      aria-label=${`${mayuscula(NOMBRE[cual])}s de estas fechas: récord más bajo ${num(n.bajo, 1)} en ${n.bajoAnio}, percentil 10 ${num(p10, 1)}, mediana ${num(med, 1)}, percentil 90 ${num(p90, 1)}, récord más alto ${num(n.alto, 1)} en ${n.altoAnio}. Hoy, ${num(v, 1)} grados.`}>
    <line x1=${x(n.bajo)} x2=${x(n.alto)} y1=${y + h / 2} y2=${y + h / 2} stroke="var(--tinta2)" stroke-width="2" stroke-dasharray="7 4" />
    <path d=${`M${x(n.bajo)} ${y + 3}v${h - 6}M${x(n.alto)} ${y + 3}v${h - 6}`} stroke="var(--tinta2)" stroke-width="2" />
    <rect x=${x(p10)} width=${x(p90) - x(p10)} y=${y} height=${h} fill="var(--hondo)" />
    <rect x=${x(p10)} width=${x(p90) - x(p10)} y=${y} height=${h} fill="var(--tinta)" opacity=".2" />
    <rect x=${x(p25)} width=${x(p75) - x(p25)} y=${y} height=${h} fill="var(--tinta)" opacity=".3" />
    <line x1=${x(med)} x2=${x(med)} y1=${y} y2=${y + h} stroke="var(--tinta)" stroke-width="2" />
    <path d=${`M${X} ${y + h + 2}V${y - 4}`} stroke="var(--hondo)" stroke-width="6" />
    <path d=${`M${X} ${y + h + 2}V${y - 4}`} stroke="var(--tinta)" stroke-width="2.5" />
    <path d=${`M${X - 6} ${y - 11}h12l-6 9z`} fill="var(--tinta)" />
    <text class="lee" x=${der ? X - 10 : X + 10} y=${y - 6} text-anchor=${der ? 'end' : 'start'}>hoy ${num(v, 1)}</text>
    <g class="pun"><text x=${x(n.bajo) - 1} y="66">${num(n.bajo, 1)}</text><text x=${x(n.bajo) - 1} y="82">récord ${n.bajoAnio}</text></g>
    <g text-anchor="middle"><text class="nom" x=${xm} y="66">${num(med, 1)}</text><text x=${xm} y="82">lo habitual</text></g>
    <g text-anchor="end"><text x=${x(n.alto) + 1} y="66">${num(n.alto, 1)}</text><text x=${x(n.alto) + 1} y="82">récord ${n.altoAnio}</text></g>
  </svg>`;
}

export function normal(ex: Extras, pronostico: Lectura<Pronostico>, ahora: number, ancho = ex.ancho('normal')): TemplateResult {
  const f = ex.clima, c = f.v, p = pronostico.v;
  const cab = html`<div class="cab"><h2>Hoy frente a lo normal</h2></div>`;
  if (!c) return marco(ahora, html`${cab}${falta('datos de lo normal', f)}`, !!f.error);
  const { mes, dia } = partesLocales(ahora);
  const n = c.dias[casillero(mes, dia)]!;
  const i = p ? p.dias.findIndex((t) => claveDia(t + 12 * HORA) === claveDia(ahora)) : -1;
  const hoy = { max: p?.d.temperature_2m_max[i], min: p?.d.temperature_2m_min[i] };
  const mm = p?.d.precipitation_sum[i];
  return marco(ahora, html`${cab}
    ${(['max', 'min'] as const).map((k) => {
      const v = hoy[k];
      if (typeof v !== 'number') return html`<p class="falta">No hay ${NOMBRE[k]} prevista para hoy.${p ? '' : ` ${pronostico.error ?? 'Todavía no llegó el pronóstico.'}`} Lo habitual para ${epoca(mes, dia)} es ${con(p50(n[k]), '°C')}.</p>`;
      const t = frase(k, v, n[k], mes, dia, c);
      return html`<div class="norma"><h3>${t.titulo}</h3><p>${t.detalle}</p>${ancho ? banda(k, v, n[k], ancho) : nothing}</div>`;
    })}
    <div class="norma"><h3>Lluvia: ${typeof mm === 'number' ? (mm >= 0.1 ? `${con(mm, 'mm', mm < 10 ? 1 : 0)} previstos para hoy` : 'nada previsto para hoy') : 'sin pronóstico para hoy'}</h3><p>${fraseLluvia(n.lluvia)}</p></div>
    <p class="nota">Compara con todos los días de ${c.desde} a ${c.hasta} que caen a una semana o menos de esta fecha: unos 450. La franja del centro junta la mitad de los días; con las de los costados, 8 de cada 10.</p>
    <p class="nota"><b>Tomalo como aproximado.</b> Lo normal sale de ERA5, un modelo que reconstruye el pasado con observaciones y promedia celdas de unos 25\u00a0km. Lo de hoy lo pronostica otro modelo, más fino: solo por eso puede haber 1 o 2\u00a0°C de diferencia.</p>
    ${procedencia({ tipo: 'mod', por: 'por ERA5 (Copernicus y ECMWF), vía Open-Meteo', hora: ahora, ahora, horaTexto: `días de ${c.desde} a ${c.hasta}` })}
    ${p ? procedencia({ tipo: 'mod', por: 'por Open-Meteo, lo de hoy', hora: p.pedido, ahora, lectura: pronostico, horaTexto: `pedido a ${lasHoras(p.pedido, ahora)}` }) : nothing}
    <details><summary>Ver los números de estas fechas</summary><div class="corre"><table>
      <thead><tr><th></th><th>Máxima, °C</th><th>Mínima, °C</th></tr></thead>
      <tbody><tr><td>Récord más bajo</td>${[n.max, n.min].map((q) => html`<td>${num(q.bajo, 1)} (${q.bajoAnio})</td>`)}</tr>
        ${P_TEMP.map((q, k) => html`<tr><td>${q === 50 ? 'Mediana' : `Percentil ${q}`}</td>${[n.max, n.min].map((r) => html`<td>${num(r.p[k]!, 1)}</td>`)}</tr>`)}
        <tr><td>Promedio</td>${[n.max, n.min].map((q) => html`<td>${num(q.media, 1)}</td>`)}</tr>
        <tr><td>Récord más alto</td>${[n.max, n.min].map((q) => html`<td>${num(q.alto, 1)} (${q.altoAnio})</td>`)}</tr></tbody>
    </table><table>
      <thead><tr><th>Lluvia</th><th></th></tr></thead>
      <tbody><tr><td>Días con 1 mm o más</td><td>${num(n.lluvia.prob * 100)} %</td></tr>
        ${P_LLUVIA.map((q, k) => html`<tr><td>${q === 50 ? 'Mediana' : `Percentil ${q}`} de esos días</td><td>${num(n.lluvia.p[k]!, 1)} mm</td></tr>`)}
        <tr><td>Récord en un día</td><td>${num(n.lluvia.record, 1)} mm (${n.lluvia.recordAnio})</td></tr></tbody>
    </table></div></details>`);
}
