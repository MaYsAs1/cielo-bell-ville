/**
 * El corte vertical, a escala. Cada línea fina es una altura: su grosor sigue la humedad del modelo y su tono, la temperatura.
 * Donde hay nube las líneas van cortadas en diagonal, el mismo rayado que en toda la página quiere decir "estimado".
 */
import { html, nothing, type TemplateResult } from 'lit-html';
import type { App } from '../app/app';
import { topesOesteEste, enPerfil, type Corte } from '../nucleo/corte';
import { ELEVACION_M } from '../nucleo/geo';
import type { Tropopausa } from '../nucleo/perfil';
import { edadTexto, esViejo, las, lasHoras } from '../nucleo/tiempo';
import { css, lim, suave, type Colores } from './color';
import { con, falta, num, procedencia, valor, type Trozo } from './piezas';

const km1 = (m: number) => con(m / 1000, 'km', 1);
const EVEREST = 8.849;
const AVION = 11;

export function rangoTope(c: Corte): string | null {
  if (c.tope?.tipo !== 'nube') return null;
  const [x, y] = [Math.round(c.tope.zMin / 1000), Math.round(c.tope.zMax / 1000)];
  return x === y ? `cerca de ${con(x, 'km')}` : `${x} a ${con(y, 'km')}`;
}

const textoTropo = (t: Tropopausa) => (t.hasta === null || Math.round(t.hasta / 1000) === Math.round(t.z / 1000) ? `cerca de ${con(t.z / 1000, 'km')}` : `entre ${num(t.z / 1000)} y ${con(t.hasta / 1000, 'km')}`);

/** Altura que tiene que entrar en el dibujo, km */
export const techo = (c: Corte | null) => Math.max(12.2, c?.tropo ? c.tropo.z / 1000 : 0, c?.tope?.tipo === 'nube' ? c.tope.z / 1000 : 0);

interface Etiqueta { z: number; clase: string; que: Trozo }

function etiquetas(app: App, c: Corte | null, ahora: number): Etiqueta[] {
  if (!c || !c.perfil.length) {
    // Un corte vacío parecería un cielo limpio: hay que decir que falta el dato
    return [{ z: 6300, clase: 'izq duda', que: app.perfil.pidiendo && !app.perfil.v ? 'Buscando el perfil de la atmósfera…' : html`<b>Falta el perfil de la atmósfera:</b> no se puede dibujar si hay nube ni a qué altura` }];
  }
  const out: Etiqueta[] = [];
  const ir = app.ir.v, vieja = ir && esViejo(ir.t, ahora) ? ` La imagen es de ${edadTexto(ir.t, ahora)}.` : '';
  const rt = rangoTope(c);
  if (c.tope?.tipo === 'nube') out.push({ z: c.tope.z, clase: 'izq', que: html`Tope de la nube, ${valor('est', rt!)}` });
  if (c.tropo) out.push({ z: c.tropo.z, clase: 'izq', que: html`Tropopausa, <b>${textoTropo(c.tropo)}</b>` });
  if (c.tope?.tipo === 'nube' && c.tope.z > 6500) {
    out.push({ z: Math.max(6400, (c.cero ?? 4000) + 1900), clase: 'izq duda', que: html`<i class="t-est g"></i>Estimado a ${ir ? las(ir.t) : 'esta hora'}: el satélite no distingue núcleo de yunque${vieja ? `.${vieja}` : ''}` });
  } else if (c.tope?.tipo === 'sin-nube') {
    const bajas = app.pronostico.v?.actual.cloud_cover ?? 0;
    out.push({ z: 6300, clase: 'izq duda', que: html`Sin nube alta a ${ir ? las(ir.t) : 'esta hora'}${bajas >= 40 ? '. Puede haber nubes bajas, que así no se distinguen' : ''}${vieja ? html`.<b>${vieja}</b>` : ''}` });
  } else if (!c.tope) out.push({ z: 6300, clase: 'izq duda', que: html`<b>Falta la imagen infrarroja:</b> no se sabe si hay nube` });
  if (c.cero !== null) out.push({ z: c.cero, clase: 'izq', que: c.cero > 2500 ? html`Arriba de esta línea, hielo: <b>0\u00a0°C a ${km1(c.cero)}</b>` : html`<b>0\u00a0°C a ${km1(c.cero)}</b>` });
  if (c.base !== null) {
    const alta = c.base - ELEVACION_M;
    const v = valor('est', alta < 400 ? `a menos de ${con(500, 'm')}` : `cerca de ${km1(Math.round(c.base / 100) * 100)}`);
    out.push({ z: Math.max(c.base, 300), clase: 'izq', que: c.tope?.tipo === 'nube' ? html`Base de la nube, ${v}` : html`Si se forma una nube, base ${v}` });
  }
  return out;
}

export function capas(app: App, c: Corte | null, ahora: number): TemplateResult {
  const alto = techo(c);
  return html`<canvas id="corte" role="img" aria-label=${describir(c)}></canvas>
    <div id="regla" aria-hidden="true">${Array.from({ length: 10 }, (_, i) => i * 2 + 2).map((z) => html`<span class="num" data-z=${z}>${z}</span>`)}<span class="num u" data-z="0.75">km</span></div>
    <div id="etiquetas">
      ${etiquetas(app, c, ahora).map((e) => html`<p class="et ${e.clase}" data-z=${e.z / 1000}>${e.que}</p>`)}
      <p class="et avion">Avión, ${con(AVION, 'km')}</p><p class="et everest">Everest, ${num(EVEREST, 2)}${'\u00a0'}km</p>
    </div>
    <div class="corte-alto" style=${`--techo:${alto}`}></div>`;
}

function describir(c: Corte | null): string {
  if (!c || !c.perfil.length) return 'Corte vertical sin datos: falta el perfil del modelo.';
  return `Corte vertical a escala. ${c.tope?.tipo === 'nube' ? `Nube estimada, con tope de ${rangoTope(c)}.` : c.tope ? 'Sin nube alta.' : 'Falta la imagen infrarroja.'} ${c.cero !== null ? `Cero grados a ${km1(c.cero)}.` : ''} ${c.tropo ? `Tropopausa ${textoTropo(c.tropo)}.` : ''} El Everest y un avión de línea como referencia.`;
}

export function explicacion(app: App, c: Corte | null, ahora: number): TemplateResult {
  const p = app.perfil.v, ir = app.ir.v;
  const i = app.horaPerfil(ahora);
  return html`<div><h2>Cómo leer el corte</h2>
    <p class="nota">Muestra ${c?.tope?.tipo === 'nube' ? 'la nube que hay' : 'el aire que hay'} sobre Bell Ville, con la misma escala a lo alto y a lo ancho; las alturas son sobre el nivel del mar. Cada línea fina es una altura: es más gruesa donde el modelo calcula más humedad y más clara donde hace más frío.</p>
    ${c?.tope?.tipo === 'nube' ? html`<p class="nota">El satélite mide la temperatura de lo más alto de la nube (${valor('med', con(c.tope.t, '°C'))}). El tope sale de buscar a qué altura el modelo tiene esa temperatura${c.tope.perfora ? ', y acá está más fría de lo que corresponde a la tropopausa: puede ser señal de una corriente ascendente fuerte' : ''}. Lo de abajo no se ve: el rayado muestra lo que se supone, y no distingue el núcleo de la tormenta, donde están la lluvia y los rayos más fuertes, del yunque, que es la nube alta que se desparrama alrededor.</p>` : nothing}
    ${c?.tropo ? html`<p class="nota">La tropopausa es el techo del tiempo: ahí el aire deja de enfriarse con la altura, y las tormentas se aplastan y se abren en yunque.</p>` : nothing}
    ${c?.perfil.length && !c.tropo ? html`<p class="nota">El modelo no muestra una tropopausa clara: puede estar arriba de los ${con(16, 'km')}.</p>` : nothing}
    <p class="nota">La base se estima con la temperatura y la humedad en el suelo; con lluvia puede dar más baja que la real. El Everest es un perfil esquemático, y el avión está ampliado: a esta escala sería el puntito que tiene al lado.</p>
    ${p && i >= 0 ? procedencia({ tipo: 'mod', por: '(perfil de altura) por GFS vía Open-Meteo', hora: p.pedido, ahora, lectura: app.perfil, horaTexto: `para ${lasHoras(p.horas[i]!, ahora)}` })
      : p ? html`<p class="falta">El perfil guardado ya no sirve para esta hora.</p>` : falta('perfil de altura', app.perfil)}
    ${ir ? procedencia({ tipo: 'med', por: '(infrarrojo) por GOES-19 vía NASA GIBS', hora: ir.t, ahora, lectura: app.ir }) : falta('imagen infrarroja', app.ir)}</div>`;
}

/* ---------------- Dibujo ---------------- */

// Perfil esquemático del Everest: km desde la cumbre, km de altura
const EV: [number, number][] = [[-9, 4.3], [-7.5, 4.7], [-6, 5.05], [-4.6, 5.35], [-3.7, 5.9], [-3.1, 6.85], [-2.5, 7.2], [-1.8, 7.35], [-1.2, 7.9], [-0.6, 8.35], [-0.25, 8.68], [0, 8.85], [0.2, 8.7], [0.45, 8.42], [0.8, 8.22], [1.1, 7.7], [1.5, 7], [2.1, 6.3], [2.8, 5.85], [3.6, 5.5], [5, 5.15], [7, 4.8], [9, 4.3]];
const evH = (x: number) => {
  for (let i = 1; i < EV.length; i++) if (x >= EV[0]![0] && x <= EV[i]![0]) {
    const [a, b] = EV[i - 1]!, [c, d] = EV[i]!;
    return b + ((d - b) * (x - a)) / (c - a);
  }
  return 0;
};

let firma = '';

/** Acomoda la escala a la pantalla y dibuja. Barato si no cambió nada. */
export function dibujarCorte(app: App, c: Corte | null, tSuelo: number | null, col: Colores): void {
  const cielo = document.getElementById('cielo')!;
  const cv = document.getElementById('corte') as HTMLCanvasElement;
  const cab = document.getElementById('estado')!, suelo = document.getElementById('suelo')!;
  const barras = parseFloat(document.documentElement.style.getPropertyValue('--pie')) || 0;
  const pantalla = document.getElementById('svh')!.offsetHeight;
  const W = cielo.clientWidth, ancho = W >= 900;
  const alto = techo(c);
  const etis = [...document.querySelectorAll<HTMLElement>('#etiquetas .izq')];
  // Las etiquetas del tope y de la tropopausa necesitan aire por encima de su línea
  const aire = c?.perfil.length ? (c.tope?.tipo === 'nube' ? 58 : 32) : 12;
  const libreAlto = pantalla - barras - suelo.offsetHeight - cab.offsetHeight - aire;
  const km = Math.round(lim(libreAlto / alto, ancho ? 22 : 18.5, 46) * 10) / 10;
  document.documentElement.style.setProperty('--km', `${km}px`);
  document.querySelector<HTMLElement>('.corte-alto')!.style.height = `${Math.round(km * alto + aire)}px`;
  let H = cielo.clientHeight;
  const Y = (z: number) => H - z * km;

  // Regla y etiquetas
  const tapa = cab.offsetHeight;
  for (const e of document.querySelectorAll<HTMLElement>('#regla .num')) {
    const z = +e.dataset.z!;
    e.style.bottom = `${z * km}px`;
    e.hidden = z * km > H - 12;
  }
  // De abajo hacia arriba; si dos se pisan, la de arriba sube
  const acomodar = () => {
    let piso = H;
    for (const e of etis.toReversed()) {
      const abajo = Math.min(Y(+e.dataset.z!) - 4, piso - 1), arriba = abajo - e.offsetHeight;
      e.style.top = `${arriba}px`;
      piso = arriba - 3;
    }
    return piso;
  };
  // Con la letra agrandada pueden no entrar: se agrega cielo por encima
  const faltan = tapa + 5 - acomodar();
  if (faltan > 0) {
    document.querySelector<HTMLElement>('.corte-alto')!.style.height = `${Math.round(km * alto + aire + faltan)}px`;
    H = cielo.clientHeight;
    acomodar();
  }
  for (const e of document.querySelectorAll<HTMLElement>('#regla .num')) e.hidden = +e.dataset.z! * km > H - 12;
  const regla = ancho ? 60 : 46;
  const x0 = Math.round(W * (ancho ? 0.45 : 0.55)), X = (x: number) => x0 + x * km;
  const evX = ancho ? X(9) : W - 82;
  const everest = document.querySelector<HTMLElement>('.everest')!, avion = document.querySelector<HTMLElement>('.avion')!;
  everest.style.left = `${Math.min(evX - everest.offsetWidth / 2, W - everest.offsetWidth - 8)}px`;
  everest.style.top = `${Y(EVEREST) - everest.offsetHeight - 5}px`;
  const avX = ancho ? X(-1.5) : W - avion.offsetWidth - 36;
  avion.style.left = `${avX + 24}px`;
  avion.style.top = `${Y(AVION) - avion.offsetHeight / 2}px`;
  // Las referencias ceden el lugar si pisan un dato (letra grande, pantalla angosta)
  const pisa = (a: DOMRect, b: DOMRect) => a.left < b.right && a.right > b.left && a.top < b.bottom - 2 && a.bottom - 2 > b.top;
  const datos = etis.map((e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); });
  const rAvion = avion.getBoundingClientRect(), conAvion = !datos.some((d) => pisa(new DOMRect(rAvion.left - 44, rAvion.top, rAvion.width + 44, rAvion.height), d));
  avion.style.visibility = conAvion ? '' : 'hidden';
  const rEverest = everest.getBoundingClientRect();
  everest.style.visibility = datos.some((d) => pisa(rEverest, d)) || (conAvion && pisa(rEverest, rAvion)) ? 'hidden' : '';

  const dpr = Math.min(3, devicePixelRatio || 1);
  const f = JSON.stringify([W, H, km, dpr, col.css['c-tinta'], css(col.cielo(5)), c?.perfil[0], c?.tropo, c?.cero, c?.base, c?.tope, app.ir.v?.t, etis.map((e) => e.style.top), tapa, conAvion, everest.style.visibility]);
  if (f === firma && cv.width) return;
  firma = f;

  cv.width = Math.round(W * dpr);
  cv.height = Math.round(H * dpr);
  const g = cv.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const tinta = col.css['c-tinta'];

  // Zonas de texto: las líneas se afinan alrededor
  const caja = cv.getBoundingClientRect();
  const zonas = [...document.querySelectorAll<HTMLElement>('#etiquetas .et')].flatMap((e) => {
    if (e.style.visibility === 'hidden') return [];
    const r = document.createRange();
    r.selectNodeContents(e);
    return [...r.getClientRects()].map((q) => [q.left - caja.left - 4, q.top - caja.top + 1, q.right - caja.left + 4, q.bottom - caja.top] as const);
  });
  zonas.push([0, 0, W, tapa + 2]);
  if (conAvion) zonas.push([avX - 44, Y(AVION) - 5, avX, Y(AVION) + 5]);
  const libre = (x: number, y: number) => {
    let m = 1;
    for (const r of zonas) {
      const dx = Math.max(r[0] - x, x - r[2], 0), dy = Math.max(r[1] - y, y - r[3], 0);
      if (dx < 22 && dy < 6) m = Math.min(m, Math.max(dx / 22, dy / 6) ** 1.6);
    }
    return m;
  };

  const perfil = c?.perfil ?? [];
  const nube = c?.tope?.tipo === 'nube' ? c.tope : null;
  const campo = app.ir.v;
  const topes = campo && c && c.tope && tSuelo !== null ? topesOesteEste(campo, perfil, tSuelo, (regla - x0) / km - 1, (W - x0) / km + 2, 1) : [];
  const topeEn = (x: number): number => {
    if (!topes.length) return 0;
    const u = x - topes[0]!.x, i = Math.max(0, Math.min(topes.length - 2, Math.floor(u)));
    const a = topes[i]!.z, b = topes[i + 1]!.z;
    if (a === null || b === null) return 0;
    // Entre una muestra con nube alta y otra sin nube no se dibuja una rampa: se corta en la mitad
    if ((a === 0) !== (b === 0)) return u - i < 0.5 ? a : b;
    return a + (b - a) * lim(u - i);
  };
  const base = c?.base ?? 1000;
  const paso = ancho ? 3.6 : 3.1, dx = 3;
  const tonos = new Map<number, string>();
  const tono = (t: number) => {
    const k = Math.round(t);
    if (!tonos.has(k)) tonos.set(k, css(col.oscuro ? [0.5 + 0.445 * lim((22 - t) / 84), 0.014, 245] : [0.995, 0.004, 230]));
    return tonos.get(k)!;
  };
  if (perfil.length) for (let j = 1; j * paso < H; j++) {
    const y = H - j * paso, z = (j * paso) / km, zm = z * 1000;
    const hr = enPerfil(perfil, zm, 'hr') ?? 50, t = enPerfil(perfil, zm, 't')!;
    const hum = lim((hr - 30) / 65);
    g.strokeStyle = tono(t);
    for (let px = regla; px < W; px += dx) {
      const x = (px - x0) / km, tz = topeEn(x);
      let w: number;
      if (tz > 0 && zm > base && zm <= tz) {
        // Rayado diagonal, salvo en la piel de arriba, que es lo que el satélite ve
        const fase = (((px + j * 4.6) % 26) + 26) % 26;
        const piel = suave(1300, 300, tz - zm);
        w = 0.2 + 0.62 * hum * suave(base, base + 500, zm);
        if (fase < 7) w *= 0.14 + 0.86 * piel;
        else w *= 0.86 + 0.14 * piel;
      } else w = (0.05 + 0.26 * lim(hr / 90) ** 1.4) * (1 - suave(11.5, 14.5, z)) * (tz > 0 && zm > tz ? 0.4 : 1);
      if (z > 4.75 && z < evH((px - evX) / km)) w *= col.oscuro ? 1 - 0.75 * suave(4.9, 5.9, z) : 1 - 0.6 * suave(4.9, 5.9, z);
      w *= libre(px + dx / 2, y);
      const lw = Math.min(0.86, w) * paso;
      if (lw < 0.07) continue;
      g.lineWidth = lw;
      g.beginPath();
      g.moveTo(px - 0.3, y);
      g.lineTo(px + dx + 0.3, y);
      g.stroke();
    }
  }

  // Everest
  const grad = g.createLinearGradient(0, Y(EVEREST), 0, Y(4.75));
  grad.addColorStop(0, tinta); grad.addColorStop(0.42, tinta); grad.addColorStop(0.85, tinta + '00');
  g.save();
  g.beginPath(); g.rect(regla, tapa, W, H); g.clip();
  g.strokeStyle = grad; g.lineWidth = 1.5; g.lineJoin = 'round';
  g.beginPath();
  let abierto = false;
  for (let i = 0; i <= 360; i++) {
    const x = -9 + i * 0.05, a = evX + x * km, b = Y(evH(x));
    if (libre(a, b) > 0.5) { if (abierto) g.lineTo(a, b); else g.moveTo(a, b); abierto = true; } else abierto = false;
  }
  if (everest.style.visibility !== 'hidden') g.stroke();
  g.restore();

  // Avión: ampliado, y al lado su tamaño real (unos 75 m)
  const cy = Y(AVION);
  if (conAvion) {
  g.fillStyle = css(col.cielo(AVION)); g.strokeStyle = tinta; g.lineWidth = 1.25;
  g.beginPath(); g.arc(avX, cy, 16, 0, 7); g.fill(); g.stroke();
  g.fillStyle = tinta;
  g.save(); g.translate(avX - 12, cy + 1); g.scale(0.95, 0.95);
  g.beginPath(); g.moveTo(0, -1); g.lineTo(-0.2, -7); g.lineTo(2.4, -7); g.lineTo(6, -2.2); g.lineTo(20, -2.2); g.quadraticCurveTo(25, -1.8, 25.4, 0.4); g.quadraticCurveTo(24, 2, 20, 2); g.lineTo(5, 2); g.quadraticCurveTo(1.4, 1.6, 0, -1); g.fill();
  g.beginPath(); g.moveTo(15, 0.6); g.lineTo(9.4, 0.6); g.lineTo(6.4, 6); g.lineTo(8.6, 6); g.closePath(); g.fill();
  g.restore();
  g.beginPath(); g.moveTo(avX - 16, cy); g.lineTo(avX - 25, cy); g.stroke();
  g.fillRect(avX - 30, cy - 0.9, Math.max(1.8, 0.075 * km), 1.8);
  }

  // Niveles modelados, en trazo cortado
  const nivel = (m: number) => {
    g.strokeStyle = tinta; g.lineWidth = 1.75; g.setLineDash([9, 5]);
    // Se corta donde hay texto: con la letra grande, una etiqueta corrida puede caer sobre la línea
    const y = Y(m / 1000), cruza = zonas.filter((z) => z[1] + 3 < y && z[3] - 3 > y && z[2] - z[0] < W - 1).sort((a, b) => a[0] - b[0]);
    let x = regla - 8;
    g.beginPath();
    for (const z of [...cruza, [W, 0, W, 0] as const]) { if (z[0] > x) { g.moveTo(x, y); g.lineTo(z[0], y); } x = Math.max(x, z[2]); }
    g.stroke();
    g.setLineDash([]);
  };
  if (c?.tropo) nivel(c.tropo.z);
  if (c?.tropo?.hasta && c.tropo.hasta / 1000 < alto) nivel(c.tropo.hasta);
  if (c?.cero) nivel(c.cero);

  // Regla
  g.strokeStyle = tinta; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(regla, 0); g.lineTo(regla, H); g.stroke();
  g.lineWidth = 1.25; g.beginPath();
  for (let k = 1; k <= 60; k++) { const l = k % 4 === 0 ? 13 : k % 2 === 0 ? 9 : 5; g.moveTo(regla, Y(k / 2)); g.lineTo(regla - l, Y(k / 2)); }
  g.stroke();

  // Rangos estimados: barra rayada sobre la regla
  const rango = (a: number, b: number) => {
    const x = regla, w = ancho ? 12 : 8, ya = Y(a / 1000), yb = Y(b / 1000);
    g.save(); g.beginPath(); g.rect(x, yb, w, ya - yb); g.fillStyle = css(col.cielo(a / 1000)); g.fill(); g.clip();
    g.strokeStyle = tinta; g.lineWidth = 1.3; g.beginPath();
    for (let y = yb - w; y < ya + w; y += 4) { g.moveTo(x, y + w * 0.6); g.lineTo(x + w, y); }
    g.stroke(); g.restore();
    g.strokeStyle = tinta; g.lineWidth = 1.5; g.beginPath();
    g.moveTo(x, yb); g.lineTo(x + w + 4, yb); g.moveTo(x, ya); g.lineTo(x + w + 4, ya); g.stroke();
  };
  if (nube) rango(nube.zMin, nube.zMax);
  if (c && c.base !== null) rango(Math.max(ELEVACION_M, c.base - 300), c.base + 300);

  // Bell Ville
  g.fillStyle = tinta; g.beginPath(); g.moveTo(x0, H - 1); g.lineTo(x0 - 5.5, H - 11); g.lineTo(x0 + 5.5, H - 11); g.fill();

  // Regla horizontal, a la misma escala
  const metros = document.getElementById('metros');
  if (metros) {
    const letra = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;
    const pk = [2, 3, 4, 5].find((k) => k * km >= 82 * letra) ?? 5;
    const marcas = (ancho ? [-15, -10, -5, 5, 10, 15, 20, 25] : [-pk, pk]).filter((k) => X(k) > regla + 40 * letra && X(k) < W - 42 * letra && Math.abs(k) * km > 74 * letra);
    metros.innerHTML = `<span class="aca" style="left:${x0}px">Bell Ville</span>` + marcas.map((k) => `<span style="left:${X(k)}px">${Math.abs(k)}\u00a0km ${k < 0 ? 'al oeste' : 'al este'}</span>`).join('')
      + Array.from({ length: 81 }, (_, i) => i - 40).filter((k) => X(k) > regla && X(k) < W).map((k) => `<i style="left:${X(k) - 0.5}px;height:${k % 5 ? 4 : 7}px"></i>`).join('');
  }
}
