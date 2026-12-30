/** GFS, ECMWF e ICON lado a lado, y cuánto coinciden. */
import { html, nothing, svg, type TemplateResult } from 'lit-html';
import type { Extras } from '../app/extras';
import { FICHA, MODELOS, type ModeloId, type Modelos } from '../fuentes/extras';
import { LLUVIA_TRAMO, TRAMO_H, acumulada, acuerdo, ventana, type Acuerdo, type Grado } from '../nucleo/acuerdo';
import { alturaSol } from '../nucleo/astro';
import { BELL_VILLE } from '../nucleo/geo';
import { HORA, MIN, diaCorto, diaSemana, horaLocal, partesLocales } from '../nucleo/tiempo';
import { TRAZO, cuando, deA, enumerar, marco, pedidoA, recorrer, techo } from './extras';
import { con, falta, juntar, mayuscula, num } from './piezas';

const GRADO: Record<Grado, string> = { 2: 'bastante', 1: 'a medias', 0: 'poco' };
const QUE = { temp: 'temperatura', lluvia: 'lluvia', rafaga: 'ráfagas' } as const;
const UNIDAD = { temp: '°C', lluvia: 'mm', rafaga: 'km/h' } as const;
const DEC = { temp: 1, lluvia: 1, rafaga: 0 } as const;
const nom = (m: ModeloId) => FICHA[m].nombre;

interface Panel { que: keyof typeof QUE; titulo: string; v: Record<ModeloId, (number | null)[]>; rango: (M: number, m: number) => [number, number] }

function paneles(d: Modelos, ix: number[]): Panel[] {
  const de = (f: (m: ModeloId) => (number | null)[]) => Object.fromEntries(MODELOS.map((m) => [m, f(m)])) as Panel['v'];
  return [
    { que: 'temp', titulo: 'Temperatura, °C', v: de((m) => ix.map((i) => d.m[m].temp[i] ?? null)), rango: (M, m) => { const a = Math.floor(m / 5) * 5; return [a, Math.max(techo(M, 5), a + 10)]; } },
    { que: 'lluvia', titulo: 'Lluvia acumulada, mm', v: de((m) => acumulada(d.m[m].lluvia, ix)), rango: (M) => [0, Math.max(5, techo(M, M > 40 ? 20 : 5))] },
    { que: 'rafaga', titulo: 'Ráfagas, km/h', v: de((m) => ix.map((i) => d.m[m].rafaga[i] ?? null)), rango: (M) => [0, Math.max(60, techo(M, 20))] },
  ];
}

const ALTO = 92, CABEZA = 45, SEP = 16, PIE = 26;

function grafico(ex: Extras, d: Modelos, ix: number[], W: number): TemplateResult {
  const x0 = 32, x1 = W - 58, n = ix.length;
  const x = (k: number) => x0 + ((x1 - x0) * k) / (n - 1);
  const t = (k: number) => d.horas[ix[k]!]!;
  const ps = paneles(d, ix);
  const base = ps.length * (CABEZA + ALTO + SEP) - SEP, H = base + PIE;
  const sel = Math.min(ex.horaModelos, n - 1);
  const { punta, tecla } = recorrer({ W, x0, x1, n, sel: () => Math.min(ex.horaModelos, n - 1), pagina: 6 }, (k) => { ex.horaModelos = k; ex.cambio(); });

  const noches: [number, number][] = [];
  for (let k = 0; k < n - 1; k++) {
    if (alturaSol(t(k) + 30 * MIN, BELL_VILLE) > -0.83) continue;
    const u = noches.at(-1);
    if (u && u[1] === k) u[1] = k + 1;
    else noches.push([k, k + 1]);
  }
  const texto = (p: Panel, m: ModeloId, k: number) => { const v = p.v[m][k]; return v === null || v === undefined ? 's/d' : num(v, DEC[p.que]); };
  // En pantallas angostas las tres lecturas entran justas: guía más corta y lugar según el largo de cada nombre
  const angosto = W < 330, guia = angosto ? 16 : 24;
  const col = angosto ? [0, 0.295 * W, 0.68 * W] : [0, 1, 2].map((i) => i * Math.min(150, W / 3));

  return html`<svg class="horas ${angosto ? 'angosto' : ''}" viewBox=${`0 0 ${W} ${H}`} width=${W} height=${H} tabindex="0" role="slider" aria-label="Hora para comparar los modelos"
      aria-valuemin="0" aria-valuemax=${n - 1} aria-valuenow=${sel}
      aria-valuetext=${`${diaSemana(t(sel))} ${horaLocal(t(sel))}. ${ps.map((p) => `${p.titulo}: ${MODELOS.map((m) => `${nom(m)} ${texto(p, m, sel)}`).join(', ')}`).join('. ')}`}
      @pointerdown=${punta} @pointermove=${punta} @pointerup=${punta} @keydown=${tecla}>
    ${ps.map((p, q) => {
      const cab = q * (CABEZA + ALTO + SEP), y1 = cab + CABEZA, y0 = y1 + ALTO;
      const todos = MODELOS.flatMap((m) => p.v[m].filter((v): v is number => v !== null));
      const [a, b] = todos.length ? p.rango(Math.max(...todos), Math.min(...todos)) : [0, 1];
      const y = (v: number) => y0 - ((v - a) / (b - a)) * ALTO;
      // Rótulos en la punta de cada línea, separados y con una guía si hubo que correrlos
      const puntas = MODELOS.flatMap((m) => {
        const k = p.v[m].findLastIndex((v) => v !== null);
        return k < 0 ? [] : [{ m, k, y: y(p.v[m][k]!), r: y(p.v[m][k]!) }];
      }).sort((g, h) => g.y - h.y);
      puntas.forEach((g, i) => { g.r = Math.max(g.r, y1 + 4, i ? puntas[i - 1]!.r + 14 : 0); });
      for (let i = puntas.length - 1; i >= 0; i--) puntas[i]!.r = Math.min(puntas[i]!.r, i === puntas.length - 1 ? y0 : puntas[i + 1]!.r - 14);
      return svg`
        <text class="nom" x="0" y=${cab + 15}>${p.titulo}</text>
        ${MODELOS.map((m, i) => svg`<line x1=${col[i]!} x2=${col[i]! + guia} y1=${cab + 29} y2=${cab + 29} stroke=${`var(--${m})`} stroke-width="2.5" stroke-dasharray=${angosto && m === 'gfs' ? '6.5 3' : TRAZO[m]} />
          <text x=${col[i]! + guia + 4} y=${cab + 34}>${nom(m)} <tspan class="lee">${texto(p, m, sel)}</tspan></text>`)}
        ${noches.map(([g, h]) => svg`<rect x=${x(g)} width=${x(h) - x(g)} y=${y1} height=${ALTO} fill="var(--noche)" />`)}
        <line x1=${x0} x2=${x1} y1=${y1} y2=${y1} stroke="var(--linea)" />
        <line x1=${x0} x2=${x1} y1=${(y0 + y1) / 2} y2=${(y0 + y1) / 2} stroke="var(--linea)" />
        <line x1=${x0} x2=${x1} y1=${y0} y2=${y0} stroke="var(--tinta2)" />
        ${[b, (a + b) / 2, a].map((v) => svg`<text class="ej" x=${x0 - 6} y=${y(v) + 4} text-anchor="end">${num(v, Number.isInteger(v) ? 0 : 1)}</text>`)}
        ${MODELOS.map((m) => {
          const tramos: string[][] = [];
          p.v[m].forEach((v, k) => {
            if (v === null) return;
            if (!k || p.v[m][k - 1] === null) tramos.push([]);
            tramos.at(-1)!.push(`${x(k).toFixed(1)},${y(v).toFixed(1)}`);
          });
          return tramos.map((r) => svg`<polyline points=${r.join(' ')} fill="none" stroke=${`var(--${m})`} stroke-width="2" stroke-dasharray=${TRAZO[m]} stroke-linejoin="round" />`);
        })}
        ${puntas.map((g) => svg`<line x1=${x(g.k) + 1} y1=${g.y} x2=${x1 + 7} y2=${g.r} stroke="var(--tinta2)" stroke-width=".75" />
          <text class="ej rot" x=${x1 + 9} y=${g.r + 4}>${nom(g.m)}</text>`)}
        ${todos.length ? nothing : svg`<text class="ej" x=${x0 + 8} y=${y0 - ALTO / 4}>La fuente no mandó este dato.</text>`}
        <line x1=${x(sel)} x2=${x(sel)} y1=${y1} y2=${y0} stroke="var(--tinta)" stroke-width="1.25" />
        ${MODELOS.map((m) => { const v = p.v[m][sel]; return v === null || v === undefined ? nothing : svg`<circle cx=${x(sel)} cy=${y(v)} r="4.5" fill=${`var(--${m})`} stroke="var(--hondo)" stroke-width="2" />`; })}`;
    })}
    ${ix.map((_, k) => {
      const h = partesLocales(t(k)).hora;
      if (h % 6) return nothing;
      const lejos = Math.min(x(k) - x0, x1 - x(k));
      return svg`<line x1=${x(k)} x2=${x(k)} y1=${base} y2=${base + 5} stroke="var(--tinta2)" />
        ${lejos < 8 || (h && x(6) - x(0) < 26 && h !== 12) ? nothing : svg`<text class="ej" x=${x(k)} y=${base + 19} text-anchor="middle">${h ? h : mayuscula(diaCorto(t(k)))}</text>`}`;
    })}
  </svg>`;
}

/** "GFS da 47 km/h e ICON, 15 km/h" */
const contra = (p: { alto: ModeloId; bajo: ModeloId; vAlto: number; vBajo: number }, que: keyof typeof QUE) =>
  `${nom(p.alto)} da ${con(p.vAlto, UNIDAD[que], DEC[que])} ${enumerar(['', nom(p.bajo)]).trim()}, ${num(p.vBajo, DEC[que])}`;

const tramo = (desde: number, ahora: number) => deA(desde, desde + TRAMO_H * HORA, ahora);

/** Qué le falta a cada modelo y cómo se resolvió, para decirlo en vez de rellenar */
export function ausentes(a: Acuerdo<ModeloId>): string[] {
  return (['temp', 'lluvia', 'rafaga'] as const).flatMap((q) => {
    const f = a.faltan[q], sin = f.filter((x) => x.todo).map((x) => nom(x.modelo)), parte = f.filter((x) => !x.todo).map((x) => nom(x.modelo));
    const r = [
      ...(sin.length ? [`${enumerar(sin)} no ${sin.length > 1 ? 'traen' : 'trae'} ${QUE[q]}.`] : []),
      ...(parte.length ? [`A ${enumerar(parte)} le${parte.length > 1 ? 's' : ''} faltan horas de ${QUE[q]}.`] : []),
    ];
    if (!r.length) return [];
    const usados = a[q]?.modelos ?? [];
    return [[...r, usados.length < 2 ? 'No quedan dos modelos para comparar.' : usados.length < MODELOS.length ? `Se comparan solo ${enumerar(usados.map(nom))}.` : 'Ahí se comparan los otros.'].join(' ')];
  });
}

export function lineas(a: Acuerdo<ModeloId>, ahora: number): { que: string; grado: Grado | null; texto: string }[] {
  const { temp: T, lluvia: L, rafaga: R } = a;
  const tot = L ? MODELOS.filter((m) => L.total[m] !== null).map((m) => `${nom(m)} ${num(L.total[m]!, 1)}`).join('; ') : '';
  const picos = R ? MODELOS.filter((m) => R.picos[m]).map((m) => `${nom(m)} ${num(R.picos[m]!.v)}`).join('; ') : '';
  return [
    { que: 'Temperatura', grado: T?.grado ?? null, texto: T ? `Se separan ${con(T.promedio, '°C', 1)} en promedio y ${num(T.mayor.dif, 1)} como mucho, ${cuando(T.mayor.cuando, ahora)}: ${contra(T.mayor, 'temp')}.` : 'Sin datos suficientes para comparar.' },
    { que: 'Lluvia', grado: L?.grado ?? null, texto: L ? `${L.iguales === L.de ? (L.todosSecos ? `Ninguno da ${LLUVIA_TRAMO} mm o más en ningún tramo de 6 horas.` : `Coinciden en cuándo llueve y cuándo no en los ${L.de} tramos de 6 horas.`) : `Coinciden en si llueve o no en ${L.iguales} de ${L.de} tramos de 6 horas.`}${tot ? ` En total, en mm: ${tot}.` : ''}` : 'Sin datos suficientes para comparar.' },
    { que: 'Ráfagas', grado: R?.grado ?? null, texto: R ? `Donde más se separan es ${tramo(R.mayor.cuando, ahora)}: ${contra(R.mayor, 'rafaga')}.${picos ? ` Pico de todo el período, en km/h: ${picos}.` : ''}` : 'Sin datos suficientes para comparar.' },
  ];
}

export function modelos(ex: Extras, ahora: number, ancho = ex.ancho('modelos')): TemplateResult {
  const f = ex.modelos, d = f.v;
  if (!d) return marco(ahora, html`<div class="cab"><h2>Tres modelos, lado a lado</h2></div>${falta('comparación de modelos', f)}`, !!f.error);
  const a = acuerdo(d.horas, d.m, ahora), ix = ventana(d.horas, ahora);
  if (!a) return marco(ahora, html`<div class="cab"><h2>Tres modelos, lado a lado</h2></div>
    <p class="falta">La comparación guardada ya no llega hasta ahora. Hace falta conexión para traer una nueva.</p>${pedidoA('mod', 'por Open-Meteo', f, ahora)}`);
  const sel = Math.min(ex.horaModelos, ix.length - 1), t = d.horas[ix[sel]!]!;
  const ps = paneles(d, ix);
  return marco(ahora, html`<div class="cab"><h2>Tres modelos: ${a.grado === null ? 'no se pueden comparar' : `coinciden ${GRADO[a.grado]}`}</h2>
      <p class="bajada">GFS, ECMWF e ICON calculan por separado las próximas ${a.horas} horas. Que den parecido no garantiza que acierten: parten de observaciones en común y pueden equivocarse juntos.</p></div>
    <ul class="acuerdos">${lineas(a, ahora).map((l) => html`<li><p><b>${l.que}</b><span>${l.grado === null ? 'sin comparar' : `coinciden ${GRADO[l.grado]}`}</span></p><p>${juntar(l.texto)}</p></li>`)}</ul>
    ${a.peor ? html`<p class="peor"><b>La mayor discrepancia es de ${QUE[a.peor.que]}, ${a.peor.que === 'temp' ? cuando(a.peor.cuando, ahora) : tramo(a.peor.cuando, ahora)}</b>${a.peor.que === 'lluvia' ? `: ${contra(a.peor, 'lluvia')}` : ''}.</p>` : nothing}
    ${ausentes(a).map((x) => html`<p class="falta">${x}</p>`)}
    <p class="elegida">${sel === 0 ? 'Ahora' : mayuscula(diaSemana(t))}, ${horaLocal(t)}</p>
    ${ancho ? grafico(ex, d, ix, ancho) : nothing}
    <p class="nota">Tocá una hora para leer los tres valores. La lluvia se va sumando desde ahora.</p>
    ${pedidoA('mod', 'por NOAA (GFS), el centro europeo (ECMWF) y DWD (ICON), vía Open-Meteo', f, ahora)}
    <details><summary>Cómo se mide cuánto coinciden</summary><ul class="reglas">
      <li><b>Temperatura:</b> la mayor diferencia a una misma hora. Hasta 3 °C es bastante, hasta 6 es a medias, más es poco.</li>
      <li><b>Lluvia:</b> en cada tramo de 6 horas, un modelo da lluvia si junta ${LLUVIA_TRAMO} mm o más. Si todos dicen lo mismo en 7 de cada 8 tramos es bastante; en 5 de cada 8, a medias; en menos, poco.</li>
      <li><b>Ráfagas:</b> en cada tramo de 6 horas se compara el pico de cada modelo, y vale la mayor diferencia. Hasta 15 km/h es bastante, hasta 30 es a medias, más es poco.</li>
      <li>El título toma el peor de los tres. Son límites elegidos para esta página, no una norma.</li></ul></details>
    ${a.lluvia ? html`<details><summary>Ver la lluvia por tramos de 6 horas</summary><div class="corre"><table>
      <thead><tr><th>Tramo, en mm</th>${MODELOS.map((m) => html`<th>${nom(m)}</th>`)}<th>Coinciden</th></tr></thead>
      <tbody>${a.lluvia.tramos.map((r) => html`<tr><td>${mayuscula(deA(r.desde, r.hasta, ahora))}</td>${MODELOS.map((m) => html`<td>${r.mm[m] === null ? 's/d' : num(r.mm[m]!, 1)}</td>`)}<td>${r.coinciden === null ? 's/d' : r.coinciden ? 'sí' : 'no'}</td></tr>`)}</tbody>
    </table></div></details>` : nothing}
    <details><summary>Ver todas las horas en una tabla</summary><div class="corre"><table>
      <thead><tr><th rowspan="2">Hora</th>${ps.map((p) => html`<th colspan="3" class="gr">${p.titulo}</th>`)}</tr>
        <tr>${ps.map(() => MODELOS.map((m) => html`<th>${nom(m)}</th>`))}</tr></thead>
      <tbody>${ix.map((i, k) => html`<tr><td>${diaCorto(d.horas[i]!)} ${horaLocal(d.horas[i]!)}</td>${ps.map((p) => MODELOS.map((m) => { const v = p.v[m][k]; return html`<td>${v === null || v === undefined ? 's/d' : num(v, DEC[p.que])}</td>`; }))}</tr>`)}</tbody>
    </table></div></details>`);
}
