/** El mapa: infrarrojo recoloreado, rayos por antigüedad y círculos de distancia, todo centrado en Bell Ville. */
import { html, nothing, type TemplateResult } from 'lit-html';
import type { App } from '../app/app';
import type { Cuadro } from '../app/historia';
import type { CampoIR } from '../fuentes/infrarrojo';
import { mercX, mercY } from '../fuentes/infrarrojo';
import type { Ventana } from '../fuentes/rayos';
import { propia } from '../fuentes/red';
import { COBERTURA_MINIMA, minutosVistos } from '../nucleo/estado';
import { BELL_VILLE, aAngulos, aLatLon, aPlano, dePlano, nombreRumbo } from '../nucleo/geo';
import type { NucleoSeguido } from '../nucleo/nucleos';
import { topeNube, type Nivel } from '../nucleo/perfil';
import { MIN, edadTexto, esViejo, horaConDia, horaLocal, las, lasHoras, reloj } from '../nucleo/tiempo';
import { css, lim, mix, rgb, type Colores, type OKLCH } from './color';
import { con, falta, mayuscula, procedencia } from './piezas';

export const ALCANCES = [30, 110, 250] as const;
type Linea = [number, number][];
interface Base { rios: Linea[]; lagos: Linea[]; provincias: Linea[]; paises: Linea[]; costa: Linea[]; rutas: Linea[] }
type Pueblo = [string, number, number, number, number];

/** Lo que se dibuja: el presente o un cuadro de la animación */
export interface Vista { t: number; ir: CampoIR | null; rayos: Ventana[]; sinRayos: boolean }

export class Mapa {
  alcance: (typeof ALCANCES)[number] = 110;
  /** null = ahora */
  cuadro: number | null = null;
  tocado: { e: number; n: number } | null = null;
  andando = false;
  private static fondo: Promise<[Base, Pueblo[]]> | null = null;
  private base: Base | null = null;
  private pueblos: Pueblo[] = [];
  private reloj = 0;
  private firma = '';
  private fondos = new Map<string, HTMLCanvasElement>();
  private planos = new Map<Linea, Linea>();

  /** @param id del canvas; @param tiempos los de la animación que maneja este mapa */
  constructor(private readonly app: App, private readonly id: string, private readonly tiempos: () => number[], private readonly alTerminar: 'ahora' | 'quedarse' = 'quedarse') {
    Mapa.fondo ??= Promise.all([fetch(propia('geo/base.json')).then((r) => r.json()), fetch(propia('geo/pueblos.json')).then((r) => r.json())]) as Promise<[Base, Pueblo[]]>;
    Mapa.fondo.then(([b, p]) => { this.base = b; this.pueblos = p; this.firma = ''; app.cambio(); })
      .catch(() => { Mapa.fondo = null; /* sin líneas de fondo el mapa igual sirve: tiene círculos, norte y escala */ });
  }

  vista(ahora: number): Vista {
    const h = this.app.historia;
    if (this.cuadro !== null && h.estado !== 'nada') {
      const c: Cuadro = h.cuadro(h.tiempos[this.cuadro] ?? h.fin);
      return c;
    }
    const d = this.app.rayos.v, u = d?.ventanas[0];
    return {
      t: d?.fin ?? ahora, ir: this.app.ir.v,
      rayos: d ? d.ventanas.filter((v) => d.fin - v.fin < 30 * MIN - 1000) : [],
      sinRayos: !u || u.cobertura < COBERTURA_MINIMA,
    };
  }

  parar(): void {
    clearTimeout(this.reloj);
    this.andando = false;
  }

  andar(): void {
    const n = this.tiempos().length;
    this.parar();
    this.andando = true;
    if (this.cuadro === null || this.cuadro >= n - 1) this.cuadro = 0;
    this.app.cambio();
    const paso = () => {
      if (!this.andando) return;
      this.cuadro = (this.cuadro ?? 0) + 1;
      if (this.cuadro >= n - 1) {
        this.cuadro = n - 1;
        this.andando = false;
        // Terminada, vuelve al presente: un cuadro viejo quieto se confunde con lo que pasa ahora
        if (this.alTerminar === 'ahora') this.reloj = window.setTimeout(() => { this.cuadro = null; this.app.cambio(); }, 1500);
      } else this.reloj = window.setTimeout(paso, 420);
      this.app.cambio();
    };
    this.reloj = window.setTimeout(paso, 420);
  }

  async pedirHistoria(): Promise<void> {
    const d = this.app.rayos.v, ahora = reloj.ahora();
    const fresco = d && ahora - d.fin < 30 * MIN;
    this.cuadro = null;
    await this.app.historia.cargar(fresco ? d.fin : Math.floor(ahora / (5 * MIN)) * 5 * MIN, this.app.ir.v, 250);
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) this.andar();
    else { this.cuadro = 0; this.app.cambio(); }
  }

  async abrirRepeticion(): Promise<void> {
    await this.app.repeticion.cargar();
    if (this.app.repeticion.estado === 'lista') this.cuadro = 0;
    this.app.cambio();
  }

  /* ---------------- Dibujo ---------------- */

  private linea(l: Linea): Linea {
    let p = this.planos.get(l);
    if (!p) this.planos.set(l, (p = l.map(([lon, lat]) => { const q = aPlano({ lat, lon }); return [q.e, q.n]; })));
    return p;
  }

  dibujar(v: Vista, perfil: Nivel[], tSuelo: number | null, nucleos: NucleoSeguido[], col: Colores): void {
    const cv = document.getElementById(this.id) as HTMLCanvasElement | null;
    const W = cv?.clientWidth ?? 0;
    if (!cv || !W) return;
    const dpr = Math.min(3, devicePixelRatio || 1);
    const f = JSON.stringify([W, dpr, this.alcance, v.t, v.ir?.t, v.rayos.map((r) => [r.fin, r.celdas.length]), col.oscuro, this.tocado, nucleos.length, !!this.base, perfil.length]);
    if (f === this.firma && cv.dataset.listo) return;
    this.firma = f;
    cv.dataset.listo = '1';
    cv.width = cv.height = Math.round(W * dpr);
    const g = cv.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const al = this.alcance, e = W / 2 / al;
    const X = (x: number) => W / 2 + x * e, Y = (y: number) => W / 2 - y * e;
    const tierra: OKLCH = col.oscuro ? [0.17, 0.03, 250] : [0.9, 0.045, 110];
    const tinta = col.oscuro ? css([0.96, 0.01, 220]) : css([0.2, 0.05, 255]), halo = col.oscuro ? css([0.14, 0.03, 255]) : css([0.95, 0.03, 110]);
    g.fillStyle = css(tierra);
    g.fillRect(0, 0, W, W);
    if (v.ir) g.drawImage(this.fondo(v.ir, Math.round(W), perfil, tSuelo, col.oscuro), 0, 0, W, W);

    // Límites, ríos y rutas
    const trazos = (ls: Linea[] | undefined, color: string, ancho: number, raya: number[] = []) => {
      if (!ls) return;
      g.strokeStyle = color; g.lineWidth = ancho; g.setLineDash(raya); g.lineJoin = 'round';
      g.beginPath();
      for (const l of ls) {
        const p = this.linea(l);
        if (!p.some(([a, b]) => Math.abs(a) < al * 1.6 && Math.abs(b) < al * 1.6)) continue;
        p.forEach(([a, b], i) => (i ? g.lineTo(X(a), Y(b)) : g.moveTo(X(a), Y(b))));
      }
      g.stroke();
      g.setLineDash([]);
    };
    const tenue = (c: OKLCH, a: string) => css(c) + a;
    trazos(this.base?.rutas, tenue(col.oscuro ? [0.75, 0.03, 90] : [0.35, 0.04, 90], '55'), 1);
    trazos(this.base?.rios, tenue(col.oscuro ? [0.72, 0.09, 235] : [0.45, 0.11, 240], 'cc'), 1.3);
    trazos(this.base?.lagos, tenue(col.oscuro ? [0.72, 0.09, 235] : [0.45, 0.11, 240], 'cc'), 1.3);
    trazos(this.base?.provincias, tenue(col.oscuro ? [0.9, 0.01, 230] : [0.25, 0.04, 255], '99'), 1.2, [7, 4]);
    trazos([...(this.base?.paises ?? []), ...(this.base?.costa ?? [])], tinta, 1.4);

    // Rayos: primero los viejos. Cada marca es una celda del sensor, de unos 8 x 10 km
    const tam = Math.max(1, Math.min(9, 3.2 * e));
    const nuevas = masNuevas(v.rayos);
    for (const [a, b, c, r] of [[20, 31, col.tinta.rayo3, 0.75], [10, 20, col.tinta.rayo2, 0.9], [-5, 10, col.tinta.rayo, 1.1]] as const) {
      const cs = nuevas.filter((q) => (v.t - q.fin) / MIN >= a - 0.5 && (v.t - q.fin) / MIN < b - 0.5 && Math.abs(q.e) < al + 6 && Math.abs(q.n) < al + 6);
      if (al === 30) {
        g.fillStyle = css(c) + '4d';
        for (const q of cs) { g.beginPath(); g.ellipse(X(q.e), Y(q.n), 4 * e, 5 * e, 0, 0, 7); g.fill(); g.strokeStyle = halo; g.lineWidth = 4; g.stroke(); g.strokeStyle = css(c); g.lineWidth = 2; g.stroke(); }
        continue; // de cerca, la celda entera: un punto daría una precisión que no hay
      }
      g.fillStyle = css(c); g.strokeStyle = col.oscuro ? '#0a0f1acc' : '#ffffffcc'; g.lineWidth = 1;
      for (const q of cs) { g.beginPath(); g.arc(X(q.e), Y(q.n), Math.max(1.8, tam * r), 0, 7); g.fill(); if (tam > 2.4) g.stroke(); }
    }

    const cajas: [number, number, number, number][] = [];
    const rotulo = (t: string, x: number, y: number, al2: CanvasTextAlign, letra: string, forzar = false): boolean => {
      g.font = letra;
      const w = g.measureText(t).width, x1 = al2 === 'left' ? x : al2 === 'right' ? x - w : x - w / 2;
      const c: [number, number, number, number] = [x1 - 3, y - 9, x1 + w + 3, y + 9];
      if (!forzar && (c[0] < 2 || c[2] > W - 2 || c[1] < 2 || c[3] > W - 2 || cajas.some((q) => c[0] < q[2] && c[2] > q[0] && c[1] < q[3] && c[3] > q[1]))) return false;
      cajas.push(c);
      g.textAlign = al2; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = 4; g.strokeStyle = halo; g.strokeText(t, x, y);
      g.fillStyle = tinta; g.fillText(t, x, y);
      return true;
    };
    const fina = '560 13px Archivo, system-ui, sans-serif', gruesa = '660 14.5px Archivo, system-ui, sans-serif';

    // Círculos
    for (const r of [10, 50, 100]) {
      if (r * e > W * 0.72 || r * e < 8) continue;
      g.lineWidth = 3.5; g.strokeStyle = halo; g.globalAlpha = 0.5; g.beginPath(); g.arc(W / 2, W / 2, r * e, 0, 7); g.stroke();
      g.globalAlpha = 1; g.lineWidth = 1.4; g.strokeStyle = tinta; g.beginPath(); g.arc(W / 2, W / 2, r * e, 0, 7); g.stroke();
    }

    // Por dónde pasa el corte de arriba
    const kmCorte = parseFloat(document.documentElement.style.getPropertyValue('--km')) || 30, anchoCorte = document.getElementById('cielo')?.clientWidth ?? 390;
    const izq = (anchoCorte >= 900 ? 0.45 * anchoCorte - 60 : 0.55 * anchoCorte - 46) / kmCorte, dere = (anchoCorte >= 900 ? 0.55 : 0.45) * anchoCorte / kmCorte;
    g.strokeStyle = halo; g.lineWidth = 5; g.beginPath(); g.moveTo(X(-izq), W / 2); g.lineTo(X(dere), W / 2); g.stroke();
    g.strokeStyle = tinta; g.lineWidth = 2.2; g.beginPath(); g.moveTo(X(-izq), W / 2 - 5); g.lineTo(X(-izq), W / 2); g.lineTo(X(dere), W / 2); g.lineTo(X(dere), W / 2 - 5); g.stroke();

    // El nombre, arriba o abajo del centro: donde tape menos rayos
    g.font = gruesa;
    const mitad = g.measureText('Bell Ville').width / 2 + 5, alto = al === 30 ? 17 : al === 110 ? 12 : 13;
    const tapados = (y: number) => nuevas.filter((q) => Math.abs(X(q.e) - W / 2) < mitad + tam && Math.abs(Y(q.n) - y) < 10 + tam).length;
    const yNombre = [W / 2 - alto, W / 2 + alto + 3].reduce((a, b) => (tapados(b) < tapados(a) ? b : a));
    rotulo('Bell Ville', W / 2, yNombre, 'center', gruesa, true);
    for (const r of [10, 50, 100]) if (r * e <= W * 0.5 - 6 && r * e > 24) rotulo(`${r} km`, W / 2, Y(-r), 'center', '620 13px Archivo, system-ui, sans-serif', true);
    rotulo('N ↑', W - 10, 16, 'right', gruesa, true);

    // Escala
    const L = al === 30 ? 10 : al === 110 ? 50 : 100, xe = 12, ye = W - 13;
    for (const [c, w] of [[halo, 5], [tinta, 2]] as const) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(xe, ye - 6); g.lineTo(xe, ye); g.lineTo(xe + L * e, ye); g.lineTo(xe + L * e, ye - 6); g.stroke(); }
    rotulo(`${L} km`, xe + L * e + 8, ye - 3, 'left', fina, true);

    // Hacia dónde van los núcleos seguidos con confianza: la flecha es lo que avanzarían en 30 min
    for (const q of nucleos) {
      if (!q.confiable || !q.movimiento || Math.abs(q.e) > al || Math.abs(q.n) > al) continue;
      const x1 = X(q.e), y1 = Y(q.n), x2 = X(q.e + q.movimiento.ve / 2), y2 = Y(q.n + q.movimiento.vn / 2), a = Math.atan2(y2 - y1, x2 - x1);
      for (const [c, w] of [[halo, 6], [tinta, 2.6]] as const) {
        g.strokeStyle = c; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2);
        g.moveTo(x2 - 9 * Math.cos(a - 0.5), y2 - 9 * Math.sin(a - 0.5)); g.lineTo(x2, y2); g.lineTo(x2 - 9 * Math.cos(a + 0.5), y2 - 9 * Math.sin(a + 0.5)); g.stroke();
      }
      g.lineCap = 'butt';
    }

    // Localidades: de la más poblada a la más chica, las que entren sin pisarse
    const minimo = al === 30 ? 0 : al === 110 ? 6000 : 60000;
    for (const [n, la, lo, pob] of [...this.pueblos].sort((a, b) => b[3] - a[3])) {
      if (pob < minimo) continue;
      const q = aPlano({ lat: la, lon: lo }), x = X(q.e), y = Y(q.n);
      if (Math.abs(q.e) > al * 0.98 || Math.abs(q.n) > al * 0.98) continue;
      const cuadro: [number, number, number, number] = [x - 4, y - 4, x + 4, y + 4];
      if (cajas.some((q2) => cuadro[0] < q2[2] && cuadro[2] > q2[0] && cuadro[1] < q2[3] && cuadro[3] > q2[1])) continue;
      const puesto = rotulo(n, x + 8, y, 'left', fina) || rotulo(n, x - 8, y, 'right', fina) || rotulo(n, x, y + 15, 'center', fina) || rotulo(n, x, y - 14, 'center', fina);
      if (!puesto) continue;
      cajas.push(cuadro);
      g.fillStyle = halo; g.fillRect(x - 4, y - 4, 8, 8); g.fillStyle = tinta; g.fillRect(x - 2.5, y - 2.5, 5, 5);
    }

    // Ningún nombre puede tapar el rayo más cercano
    const cerca = nuevas.filter((q) => (v.t - q.fin) / MIN < 9.5).reduce<{ e: number; n: number } | null>((a, q) => (!a || Math.hypot(q.e, q.n) < Math.hypot(a.e, a.n) ? q : a), null);
    if (cerca && al !== 30 && Math.hypot(cerca.e, cerca.n) < al) {
      g.fillStyle = css(col.tinta.rayo); g.strokeStyle = halo; g.lineWidth = 1.5;
      g.beginPath(); g.arc(X(cerca.e), Y(cerca.n), Math.max(3, tam * 1.1), 0, 7); g.fill(); g.stroke();
    }

    if (this.tocado) {
      const x = X(this.tocado.e), y = Y(this.tocado.n);
      for (const [c, w] of [[halo, 5], [tinta, 2]] as const) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(W / 2, W / 2); g.lineTo(x, y); g.stroke(); g.beginPath(); g.arc(x, y, 7, 0, 7); g.stroke(); }
    }
  }

  /** Infrarrojo a escala del mapa, con las nubes altas corridas a su lugar real. */
  private fondo(ir: CampoIR, W: number, perfil: Nivel[], tSuelo: number | null, oscuro: boolean): HTMLCanvasElement {
    const k = [ir.t, W, this.alcance, oscuro, perfil.length, perfil[0]?.t].join();
    const ya = this.fondos.get(k);
    if (ya) return ya;
    const c = document.createElement('canvas');
    c.width = c.height = W;
    const g = c.getContext('2d')!, img = g.createImageData(W, W);
    // Altura según temperatura: con el perfil del modelo si está, o 6,5 °C por km si no
    const ref = tSuelo ?? perfil[0]?.t ?? 20;
    const alt = Array.from({ length: 141 }, (_, i) => {
      const t = i - 100;
      if (!perfil.length) return Math.min(13_500, Math.max(0, (ref - t) / 6.5) * 1000) * +(t < ref - 12);
      const q = topeNube(perfil, t, ref);
      return q.tipo === 'nube' ? q.z : 0;
    });
    const p0 = BELL_VILLE, a = aAngulos(p0.lat, p0.lon, -75, 10_000)!, q0 = aLatLon(a.x, a.y, -75)!;
    const dx = (mercX(q0.lon) - mercX(p0.lon)) / 10, dy = (mercY(q0.lat) - mercY(p0.lat)) / 10;
    const lut = Array.from({ length: 141 }, (_, i) => rgb(colorNube(i - 100, oscuro)));
    const leer = (x: number, y: number): number => {
      const u = x - ir.x0 - 0.5, v = y - ir.y0 - 0.5, i = Math.floor(u), j = Math.floor(v);
      if (i < 0 || j < 0 || i + 1 >= ir.w || j + 1 >= ir.h) return NaN;
      const s = u - i, r = v - j, o = j * ir.w + i;
      return (ir.temp[o]! * (1 - s) + ir.temp[o + 1]! * s) * (1 - r) + (ir.temp[o + ir.w]! * (1 - s) + ir.temp[o + ir.w + 1]! * s) * r;
    };
    // La posición en la imagen se calcula en una grilla gruesa y se interpola
    const paso = 16, m = Math.ceil(W / paso) + 1, gx = new Float64Array(m * m), gy = new Float64Array(m * m);
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
      const q = dePlano(((i * paso) / W * 2 - 1) * this.alcance, (1 - (j * paso) / W * 2) * this.alcance);
      gx[j * m + i] = mercX(q.lon); gy[j * m + i] = mercY(q.lat);
    }
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
      const i = (x / paso) | 0, j = (y / paso) | 0, s = x / paso - i, r = y / paso - j, o = j * m + i;
      const px = (gx[o]! * (1 - s) + gx[o + 1]! * s) * (1 - r) + (gx[o + m]! * (1 - s) + gx[o + m + 1]! * s) * r;
      const py = (gy[o]! * (1 - s) + gy[o + 1]! * s) * (1 - r) + (gy[o + m]! * (1 - s) + gy[o + m + 1]! * s) * r;
      let t = NaN;
      for (let h = 15; h >= 0; h--) {
        const v = leer(px + dx * h, py + dy * h);
        if (Number.isNaN(v)) continue;
        t = v;
        if (alt[Math.max(0, Math.min(140, Math.round(v) + 100))]! >= h * 1000 - 500) break;
      }
      const q = (y * W + x) * 4;
      if (Number.isNaN(t)) continue;
      const n = lut[Math.max(0, Math.min(140, Math.round(t) + 100))]!;
      img.data[q] = n[0]; img.data[q + 1] = n[1]; img.data[q + 2] = n[2]; img.data[q + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    if (this.fondos.size > 40) this.fondos.delete(this.fondos.keys().next().value!);
    this.fondos.set(k, c);
    return c;
  }
}

/** De noche, más clara cuanto más fría; de día, más oscura. */
export function colorNube(t: number, oscuro: boolean): OKLCH {
  const k = lim((5 - t) / 80);
  return oscuro ? mix([0.17, 0.03, 250], [0.58, 0.02, 245], k ** 1.25) : mix([0.9, 0.045, 110], [0.74, 0.05, 250], k ** 1.1);
}

/** Cada celda del sensor una sola vez, con la hora de su actividad más nueva. Dos marcas a menos de 4 km son la misma celda. */
const memo = new WeakMap<Ventana, { n: number; v: { e: number; n: number; fin: number }[] }>();
export function masNuevas(rayos: Ventana[]): { e: number; n: number; fin: number }[] {
  if (!rayos[0]) return [];
  const total = rayos.reduce((s, w) => s + w.celdas.length, 0), ya = memo.get(rayos[0]);
  if (ya?.n === total) return ya.v;
  const casillas = new Map<number, { e: number; n: number; fin: number }[]>(), out: { e: number; n: number; fin: number }[] = [];
  const clave = (i: number, j: number) => (i + 500) * 1000 + j + 500;
  for (const w of [...rayos].sort((a, b) => b.fin - a.fin)) for (const c of w.celdas) {
    const i = Math.floor(c.e / 4), j = Math.floor(c.n / 4);
    let repetida = false;
    for (let a = -1; a <= 1 && !repetida; a++) for (let b = -1; b <= 1 && !repetida; b++) repetida = !!casillas.get(clave(i + a, j + b))?.some((q) => Math.hypot(q.e - c.e, q.n - c.n) < 4);
    if (repetida) continue;
    const q = { e: c.e, n: c.n, fin: w.fin };
    out.push(q);
    const k = clave(i, j), l = casillas.get(k);
    if (l) l.push(q); else casillas.set(k, [q]);
  }
  memo.set(rayos[0], { n: total, v: out });
  return out;
}

/** Cuántas celdas del sensor tuvieron rayos, por distancia */
function contar(rayos: Ventana[]): [number, number, number] {
  const n: [number, number, number] = [0, 0, 0];
  for (const c of masNuevas(rayos)) {
    const d = Math.hypot(c.e, c.n);
    if (d <= 100) n[d <= 10 ? 0 : d <= 50 ? 1 : 2]++;
  }
  return n;
}

export function seccionMapa(app: App, m: Mapa, v: Vista, ahora: number, col: Colores): TemplateResult {
  const h = app.historia, vivo = m.cuadro === null;
  const [a, b, c] = contar(v.rayos);
  const vistos = minutosVistos(v.rayos, v.t);
  // Con horas y no "los últimos 30 minutos": el dato puede tener un rato, o ser la copia de ayer
  const buenas = v.rayos.filter((q) => q.cobertura >= COBERTURA_MINIMA), desde = Math.min(v.t, ...buenas.map((q) => q.inicio));
  const viejo = vivo && !!vistos && esViejo(v.t, ahora);
  const lapso = `entre ${las(desde)} y ${lasHoras(v.t, ahora)}`;
  const sinVer = Math.round((v.t - desde) / MIN) - vistos;
  // Un mapa liso parecería un cielo limpio: lo que falta se dice encima
  const cargando = vivo && (app.rayos.pidiendo || app.ir.pidiendo) && !app.rayos.error && !app.ir.error;
  const buscando = [v.sinRayos ? 'rayos' : '', v.ir ? '' : 'nubes'].filter(Boolean).join(' y ');
  const avisosMapa = cargando ? (buscando ? [`Buscando ${buscando}…`] : [])
    : [viejo ? `Rayos de ${lasHoras(v.t, ahora)}: dato viejo.` : v.sinRayos ? 'Falta el dato de rayos.' : '', v.ir ? '' : 'Falta la imagen de nubes.'].filter(Boolean);
  const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const f = h.faltantes, T = h.tiempos;
  const tocar = (ev: PointerEvent) => {
    const r = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    m.tocado = { e: (((ev.clientX - r.left) / r.width) * 2 - 1) * m.alcance, n: (1 - ((ev.clientY - r.top) / r.height) * 2) * m.alcance };
    app.cambio();
  };
  const mover = (ev: KeyboardEvent) => {
    const paso = m.alcance / 15, q = ({ ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, [number, number]>)[ev.key];
    if (!q) return;
    ev.preventDefault();
    const lim2 = (x: number) => Math.max(-m.alcance, Math.min(m.alcance, x));
    m.tocado = { e: lim2((m.tocado?.e ?? 0) + q[0] * paso), n: lim2((m.tocado?.n ?? 0) + q[1] * paso) };
    app.cambio();
  };
  const ir = (i: number) => { m.parar(); m.cuadro = Math.max(0, Math.min(T.length - 1, i)); app.cambio(); };
  const p = m.tocado, d = p && Math.hypot(p.e, p.n);
  return html`<div class="cab"><h2>Visto desde arriba</h2>
      <p class="bajada">${!vistos ? (vivo && !app.rayos.v && !app.rayos.error ? 'Buscando rayos…' : 'No hay dato de rayos para mostrar en el mapa.')
        : a + b + c === 0 ? (v.sinRayos ? 'El dato de rayos está incompleto.' : `${mayuscula(lapso)} no se detectaron rayos a menos de ${con(100, 'km')}.`)
        : html`Zonas con rayos ${lapso}: <b>${a}</b> a menos de 10 km, <b>${b}</b> entre 10 y 50, <b>${c}</b> entre 50 y 100. Cada zona es una celda del sensor, de unos 8 por 10 km.`}${vistos && sinVer >= 5 ? ` De ese rato faltan ver ${sinVer} minutos.` : ''}${viejo ? html` <b>No se sabe qué pasa ahora.</b>` : ''}</p></div>
    <div class="escalas" role="group" aria-label="Alcance del mapa">${ALCANCES.map((k) => html`<button type="button" aria-pressed=${k === m.alcance} @click=${() => { m.alcance = k; m.tocado = null; app.cambio(); }}>${con(k, 'km')}</button>`)}</div>
    <div class="mapa"><canvas id="mapa" role="img" aria-label=${`Mapa de ${m.alcance} km alrededor de Bell Ville a ${las(v.t)}. ${a + b + c} zonas con rayos a menos de 100 km. Con las flechas se mide la distancia a un punto.`} tabindex="0" @click=${tocar} @keydown=${mover}></canvas>
      ${vivo ? nothing : html`<p class="cuando"><b>${horaLocal(v.t)}</b> ${edadTexto(v.t, ahora)}</p>`}
      ${avisosMapa.length ? html`<p class=${cargando ? 'hueco busca' : 'hueco'} role="status">${avisosMapa.join(' ')}</p>` : nothing}</div>
    <p class="punto" aria-live="polite">${p ? html`Ese punto está a <b>${con(d, 'km')}</b> ${d! < 1 ? '' : `al ${nombreRumbo((Math.atan2(p.e, p.n) * 180) / Math.PI)}`}.` : 'Tocá el mapa para medir una distancia.'}</p>
    <div class="tiempo-mapa">${h.estado === 'lista' ? html`
        ${quieto ? html`<button type="button" class="chico" aria-label="Cinco minutos antes" @click=${() => ir((m.cuadro ?? T.length - 1) - 1)}>−5 min</button>`
          : html`<button type="button" class="chico" @click=${() => (m.andando ? (m.parar(), app.cambio()) : m.andar())}>${m.andando ? 'Pausa' : 'Ver'}</button>`}
        <input type="range" min="0" max=${T.length - 1} .value=${String(m.cuadro ?? T.length - 1)} aria-label="Hora del mapa" aria-valuetext=${horaLocal(v.t)} @input=${(x: Event) => ir(+(x.target as HTMLInputElement).value)} />
        ${quieto ? html`<button type="button" class="chico" aria-label="Cinco minutos después" @click=${() => ir((m.cuadro ?? 0) + 1)}>+5 min</button>` : nothing}
        <button type="button" class="chico" ?disabled=${vivo} @click=${() => { m.parar(); m.cuadro = null; app.cambio(); }}>Ahora</button>`
      : h.estado === 'cargando' ? html`<p role="status">Bajando las últimas 2 horas: ${h.hechas} de ${h.total}</p><progress max=${h.total} value=${h.hechas}></progress>`
      : html`<button type="button" class="chico" @click=${() => void m.pedirHistoria()}>Ver las últimas 2 horas</button><span class="nota">Baja unos 8 MB.</span>`}</div>
    ${h.estado === 'lista' && (f.ir.length || f.rayos.length) ? html`<p class="falta">Estas imágenes no llegaron, o todavía no están publicadas: ${[...f.rayos.map((t) => `rayos ${horaLocal(t)}`), ...f.ir.map((t) => `infrarrojo ${horaLocal(t)}`)].join(', ')}.</p>` : nothing}
    ${h.estado === 'lista' && ahora - h.fin > 10 * MIN ? html`<p class="nota">La animación termina a ${lasHoras(h.fin, ahora)}. <button type="button" class="enlace" @click=${() => void m.pedirHistoria()}>Traer lo nuevo</button></p>` : nothing}
    <ul class="edades"><li><i style="width:12px;height:12px;background:var(--rayo)"></i>Rayos de ${horaLocal(v.t - 10 * MIN)} a ${horaLocal(v.t)}</li><li><i style="width:10px;height:10px;background:var(--rayo2)"></i>${horaLocal(v.t - 20 * MIN)} a ${horaLocal(v.t - 10 * MIN)}</li><li><i style="width:8px;height:8px;background:var(--rayo3)"></i>${horaLocal(v.t - 30 * MIN)} a ${horaLocal(v.t - 20 * MIN)}</li></ul>
    <div class="nubes" aria-hidden="true"><i style=${`background:linear-gradient(90deg,${[5, -15, -35, -55, -75].map((t) => css(colorNube(t, col.oscuro))).join()})`}></i><span>sin nube alta</span><span>−35 °C</span><span>−75 °C, muy alta</span></div>
    ${app.rayos.v && vivo ? procedencia({ tipo: 'med', por: '(rayos) por GOES-19', hora: v.t, ahora, lectura: app.rayos }) : vivo ? falta('dato de rayos', app.rayos)
      : html`<p class="pro"><i class="t-med"></i><b>Medido</b> (rayos) por GOES-19, ${horaConDia(v.t, ahora)}, ${edadTexto(v.t, ahora)}. Las imágenes de la animación son más chicas y pueden no mostrar algún rayo suelto.</p>`}
    ${v.ir ? (vivo ? procedencia({ tipo: 'med', por: '(infrarrojo) por GOES-19 vía NASA GIBS', hora: v.ir.t, ahora, lectura: app.ir })
      : html`<p class="pro"><i class="t-med"></i><b>Medido</b> (infrarrojo) por GOES-19 vía NASA GIBS, ${horaConDia(v.ir.t, ahora)}, ${edadTexto(v.ir.t, ahora)}.</p>`) : vivo ? falta('imagen infrarroja', app.ir) : html`<p class="falta">No hay infrarrojo para esta hora.</p>`}
    <p class="nota">${vivo && app.nucleos(ahora).some((q) => q.confiable) ? 'Las flechas muestran cuánto avanzaría cada tormenta en 30 minutos. ' : ''}La raya que cruza Bell Ville marca por dónde pasa el corte de arriba. Las nubes altas están corregidas por la mirada oblicua del satélite. No hay radar en este mapa: el servicio abierto que se probó (RainViewer) no cubre esta zona.</p>`;
}
