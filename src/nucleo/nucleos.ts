/**
 * Seguimiento de tormentas: agrupa la actividad eléctrica en núcleos y estima su movimiento.
 *
 * El movimiento sale de dos métodos independientes:
 *   1. correlación: cuánto hay que correr el campo de hace 10, 15 y 20 min para que calce con el actual;
 *   2. centroides: recta ajustada a las posiciones del mismo núcleo en imágenes sucesivas.
 * Solo si los dos coinciden el seguimiento se considera confiable y se da hora de llegada.
 */

export interface Celda {
  /** km al este y al norte de Bell Ville */
  e: number;
  n: number;
  peso: number;
}

export interface Cuadro {
  t: number;
  celdas: Celda[];
}

export interface Nucleo {
  celdas: Celda[];
  e: number;
  n: number;
  peso: number;
  /** Distancia de Bell Ville a la celda más cercana, km */
  cercaKm: number;
}

export interface Movimiento {
  /** km/h hacia el este y hacia el norte */
  ve: number;
  vn: number;
  kmh: number;
  /** Rumbo HACIA el que va, grados */
  hacia: number;
  /** Incertidumbre de la velocidad vectorial, km/h */
  sigma: number;
}

export type Llegada =
  | { tipo: 'encima' }
  | { tipo: 'llega'; desde: number; hasta: number; central: number }
  /** Va derecho hacia acá, pero más allá del horizonte: sin hora */
  | { tipo: 'viene' }
  /** No pasaría cerca. No se da la distancia: en la prueba no sirvió para anticipar nada */
  | { tipo: 'pasa-lejos' }
  | { tipo: 'se-aleja' }
  | { tipo: 'sin-estimar'; motivo: string };

export interface NucleoSeguido extends Nucleo {
  movimiento: Movimiento | null;
  confiable: boolean;
  llegada: Llegada;
}

/** Se considera que una tormenta "llega" cuando su borde está a esta distancia. */
export const RADIO_LLEGADA_KM = 10;
/** Más allá de esto no se da hora: las tormentas nacen y mueren antes. */
export const HORIZONTE_MIN = 60;

/** Núcleos más lejanos no se siguen. */
export const SEGUIR_HASTA_KM = 130;
/**
 * Márgenes que se suman a la hora estimada, en minutos. Son asimétricos porque la actividad suele llegar
 * antes de lo calculado: la tormenta, además de moverse, se expande. Se calibraron con las cinco noches de
 * ajuste de herramientas/retroprueba.ts; el acierto que muestra la página sale de otras ocho.
 */
const MARGEN_ANTES = 20;
const MARGEN_DESPUES = 13;
/** Con un margen más ancho que esto la hora no sirve y no se da. */
const ANCHO_MAX_MIN = 60;
/** Una celda del sensor mide acá unos 8,6 km de este a oeste y 10,7 de norte a sur: con 15 se tocan también las que están en diagonal */
const UNION_KM = 15;

export function agrupar(celdas: Celda[], unionKm = UNION_KM, minimo = 1): Nucleo[] {
  const caja = new Map<string, number[]>();
  const clave = (e: number, n: number) => `${Math.floor(e / unionKm)},${Math.floor(n / unionKm)}`;
  celdas.forEach((c, i) => {
    const k = clave(c.e, c.n);
    (caja.get(k) ?? caja.set(k, []).get(k)!).push(i);
  });
  const visto = new Uint8Array(celdas.length);
  const out: Nucleo[] = [];
  for (let i = 0; i < celdas.length; i++) {
    if (visto[i]) continue;
    visto[i] = 1;
    const pila = [i];
    const grupo: Celda[] = [];
    while (pila.length) {
      const c = celdas[pila.pop()!]!;
      grupo.push(c);
      const ce = Math.floor(c.e / unionKm);
      const cn = Math.floor(c.n / unionKm);
      for (let a = -1; a <= 1; a++)
        for (let b = -1; b <= 1; b++)
          for (const j of caja.get(`${ce + a},${cn + b}`) ?? []) {
            if (visto[j]) continue;
            const d = celdas[j]!;
            if (Math.hypot(d.e - c.e, d.n - c.n) <= unionKm) {
              visto[j] = 1;
              pila.push(j);
            }
          }
    }
    if (grupo.length >= minimo) out.push(resumir(grupo));
  }
  return out.sort((a, b) => a.cercaKm - b.cercaKm);
}

function resumir(celdas: Celda[]): Nucleo {
  let peso = 0, e = 0, n = 0, cerca = Infinity;
  for (const c of celdas) {
    peso += c.peso;
    e += c.e * c.peso;
    n += c.n * c.peso;
    cerca = Math.min(cerca, Math.hypot(c.e, c.n));
  }
  return { celdas, e: e / peso, n: n / peso, peso, cercaKm: cerca };
}

/* ---- Correlación ---- */

const PASO = 4;
const MEDIO = 70; // celdas a cada lado: ±280 km
const LADO = 2 * MEDIO + 1;

function rejilla(celdas: Celda[]): Float32Array {
  const g = new Float32Array(LADO * LADO);
  for (const c of celdas) {
    const i = Math.round(c.e / PASO) + MEDIO;
    const j = Math.round(c.n / PASO) + MEDIO;
    // Raíz: que una celda muy activa no domine toda la correlación
    if (i > 0 && j > 0 && i < LADO - 1 && j < LADO - 1) g[j * LADO + i]! += Math.sqrt(c.peso);
  }
  const s = new Float32Array(g.length);
  for (let j = 1; j < LADO - 1; j++)
    for (let i = 1; i < LADO - 1; i++) {
      let v = 0;
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) v += g[(j + b) * LADO + i + a]! * (a && b ? 1 : a || b ? 2 : 4);
      s[j * LADO + i] = v / 16;
    }
  return s;
}

/** Desplazamiento (km) que lleva `antes` a `ahora` dentro de la ventana del núcleo. */
function correr(ahora: Float32Array, antes: Float32Array, nuc: Nucleo, maxKm: number): { e: number; n: number; r: number } | null {
  let i0 = LADO, i1 = 0, j0 = LADO, j1 = 0;
  for (const c of nuc.celdas) {
    const i = Math.round(c.e / PASO) + MEDIO;
    const j = Math.round(c.n / PASO) + MEDIO;
    i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j);
  }
  const m = 3;
  i0 = Math.max(0, i0 - m); j0 = Math.max(0, j0 - m); i1 = Math.min(LADO - 1, i1 + m); j1 = Math.min(LADO - 1, j1 + m);
  const D = Math.ceil(maxKm / PASO);
  const ancho = 2 * D + 1;
  const R = new Float32Array(ancho * ancho).fill(-1);
  let mejor = -1, mi = 0, mj = 0;
  for (let dj = -D; dj <= D; dj++)
    for (let di = -D; di <= D; di++) {
      if (Math.hypot(di, dj) * PASO > maxKm) continue;
      let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0, k = 0;
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const ii = i - di, jj = j - dj;
          const a = ahora[j * LADO + i]!;
          const b = ii >= 0 && jj >= 0 && ii < LADO && jj < LADO ? antes[jj * LADO + ii]! : 0;
          sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b; k++;
        }
      const va = saa - (sa * sa) / k;
      const vb = sbb - (sb * sb) / k;
      if (va <= 0 || vb <= 0) continue;
      const r = (sab - (sa * sb) / k) / Math.sqrt(va * vb);
      R[(dj + D) * ancho + di + D] = r;
      if (r > mejor) { mejor = r; mi = di; mj = dj; }
    }
  if (mejor < 0) return null;
  // Un máximo pegado al borde de búsqueda no es un máximo
  if (Math.hypot(mi, mj) * PASO > maxKm - PASO) return null;
  const v = (a: number, b: number) => R[(b + D) * ancho + a + D]!;
  const fino = (m1: number, c: number, p1: number) => {
    const q = m1 - 2 * c + p1;
    return q < 0 && m1 > -1 && p1 > -1 ? Math.max(-0.5, Math.min(0.5, (0.5 * (m1 - p1)) / q)) : 0;
  };
  return {
    e: (mi + fino(v(mi - 1, mj), mejor, v(mi + 1, mj))) * PASO,
    n: (mj + fino(v(mi, mj - 1), mejor, v(mi, mj + 1))) * PASO,
    r: mejor,
  };
}

const VEL_MAX = 110; // km/h
const SIGMA_MIN = 8;
/** km/h de diferencia entre métodos a partir de la cual el seguimiento es dudoso. */
const DESACUERDO_MAX = 18;
const mov = (ve: number, vn: number, sigma: number): Movimiento => ({
  ve, vn, kmh: Math.hypot(ve, vn), hacia: ((Math.atan2(ve, vn) * 180) / Math.PI + 360) % 360, sigma,
});

/* ---- Centroides ---- */

function porCentroides(actual: Nucleo, historia: { t: number; nucleos: Nucleo[] }[], guia: { ve: number; vn: number }): Movimiento | null {
  const pts = [{ t: 0, e: actual.e, n: actual.n }];
  let ref = actual;
  const t0 = historia[0]!.t;
  for (const h of historia.slice(1)) {
    const dt = (h.t - t0) / 3_600_000;
    const pasoH = (h.t - (t0 + pts.at(-1)!.t * 3_600_000)) / 3_600_000;
    const pe = pts.at(-1)!.e + guia.ve * pasoH;
    const pn = pts.at(-1)!.n + guia.vn * pasoH;
    let mejor: Nucleo | null = null, md = 18;
    for (const c of h.nucleos) {
      const d = Math.hypot(c.e - pe, c.n - pn);
      // Una fusión o separación cambia el tamaño de golpe y mueve el centroide sin que nada se mueva
      const razon = c.celdas.length / ref.celdas.length;
      if (d < md && razon > 0.5 && razon < 2) { md = d; mejor = c; }
    }
    if (!mejor) break;
    pts.push({ t: dt, e: mejor.e, n: mejor.n });
    ref = mejor;
  }
  if (pts.length < 4) return null;
  const k = pts.length;
  const mt = pts.reduce((s, p) => s + p.t, 0) / k;
  const me = pts.reduce((s, p) => s + p.e, 0) / k;
  const mn = pts.reduce((s, p) => s + p.n, 0) / k;
  const stt = pts.reduce((s, p) => s + (p.t - mt) ** 2, 0);
  const ve = pts.reduce((s, p) => s + (p.t - mt) * (p.e - me), 0) / stt;
  const vn = pts.reduce((s, p) => s + (p.t - mt) * (p.n - mn), 0) / stt;
  const res = Math.sqrt(pts.reduce((s, p) => s + (p.e - me - ve * (p.t - mt)) ** 2 + (p.n - mn - vn * (p.t - mt)) ** 2, 0) / Math.max(1, 2 * k - 4));
  return mov(ve, vn, res / Math.sqrt(stt));
}

/* ---- Llegada ---- */

/** Minutos hasta que el borde llegue, sin tope. null = con ese movimiento no llega. */
function minutosHasta(nuc: Nucleo, ve: number, vn: number): number | null {
  let primero: number | null = null;
  const v2 = ve * ve + vn * vn;
  for (const c of nuc.celdas) {
    const b = c.e * ve + c.n * vn;
    const c0 = c.e * c.e + c.n * c.n;
    const disc = b * b - v2 * (c0 - RADIO_LLEGADA_KM ** 2);
    if (disc < 0 || v2 === 0) continue;
    const t = (-b - Math.sqrt(disc)) / v2;
    if (t >= 0 && (primero === null || t * 60 < primero)) primero = t * 60;
  }
  return primero;
}

export function estimarLlegada(nuc: Nucleo, m: Movimiento | null, confiable: boolean, t: number): Llegada {
  if (nuc.cercaKm <= RADIO_LLEGADA_KM) return { tipo: 'encima' };
  if (!m || !confiable) return { tipo: 'sin-estimar', motivo: 'El seguimiento de este núcleo es dudoso.' };
  // Se prueba la velocidad central y ocho variantes dentro del margen de error
  const pruebas = [minutosHasta(nuc, m.ve, m.vn)];
  for (let a = 0; a < 8; a++) {
    const r = (a * Math.PI) / 4;
    pruebas.push(minutosHasta(nuc, m.ve + m.sigma * Math.cos(r), m.vn + m.sigma * Math.sin(r)));
  }
  const algunaVez = pruebas.filter((p) => p !== null), llegan = algunaVez.filter((p) => p <= HORIZONTE_MIN);
  const central = pruebas[0]!;
  if (central !== null && central <= HORIZONTE_MIN && llegan.length >= 7) {
    const desde = Math.max(0, Math.min(...llegan) - MARGEN_ANTES);
    const hasta = Math.max(...llegan) + MARGEN_DESPUES;
    if (hasta - desde > ANCHO_MAX_MIN) return { tipo: 'sin-estimar', motivo: 'Podría llegar, pero el margen de error es demasiado grande para dar una hora.' };
    return { tipo: 'llega', desde: t + desde * 60_000, hasta: t + hasta * 60_000, central: t + central * 60_000 };
  }
  if (central !== null && central > HORIZONTE_MIN && algunaVez.length >= 7) return { tipo: 'viene' };
  if (algunaVez.length) return { tipo: 'sin-estimar', motivo: 'Podría pasar cerca, pero no se puede asegurar que llegue.' };
  const acerca = nuc.celdas.reduce((s, c) => s + (c.e * m.ve + c.n * m.vn) * c.peso, 0) < 0;
  return { tipo: acerca ? 'pasa-lejos' : 'se-aleja' };
}

interface Correlacion { ve: number; vn: number; disp: number; r: number; k: number }

function porCorrelacion(cuadros: Cuadro[], campos: Float32Array[], nuc: Nucleo): Correlacion | null {
  const vs: { ve: number; vn: number; r: number }[] = [];
  for (let k = 1; k < cuadros.length; k++) {
    const dtH = (cuadros[0]!.t - cuadros[k]!.t) / 3_600_000;
    if (dtH < 9 / 60 || dtH > 21 / 60) continue;
    const d = correr(campos[0]!, campos[k]!, nuc, VEL_MAX * dtH);
    if (d && d.r > 0.4) vs.push({ ve: d.e / dtH, vn: d.n / dtH, r: d.r });
  }
  if (vs.length < 2) return null;
  const sr = vs.reduce((s, v) => s + v.r, 0);
  const ve = vs.reduce((s, v) => s + v.ve * v.r, 0) / sr;
  const vn = vs.reduce((s, v) => s + v.vn * v.r, 0) / sr;
  return { ve, vn, r: sr / vs.length, k: vs.length, disp: Math.sqrt(vs.reduce((s, v) => s + (v.ve - ve) ** 2 + (v.vn - vn) ** 2, 0) / vs.length) };
}

/** Radio de la zona cuyo movimiento conjunto se mide. */
const ZONA_KM = 150;

/** `cuadros` del más nuevo al más viejo. */
export function seguir(cuadros: Cuadro[]): NucleoSeguido[] {
  const actual = cuadros[0];
  if (!actual) return [];
  const lejos = SEGUIR_HASTA_KM + 100;
  const cs = cuadros.map((c) => ({ t: c.t, celdas: c.celdas.filter((q) => Math.hypot(q.e, q.n) < lejos) }));
  const historia = cs.map((c) => ({ t: c.t, nucleos: agrupar(c.celdas) }));
  const campos = cs.map((c) => rejilla(c.celdas));
  const zona = cs[0]!.celdas.filter((c) => Math.hypot(c.e, c.n) < ZONA_KM);
  const regional = zona.length >= 3 ? porCorrelacion(cs, campos, resumir(zona)) : null;
  return historia[0]!.nucleos.map((nuc) => {
    const base = { ...nuc, movimiento: null, confiable: false };
    // Lejos no hace falta: no llegaría dentro del horizonte
    if (nuc.cercaKm > SEGUIR_HASTA_KM) return { ...base, llegada: { tipo: 'sin-estimar', motivo: 'Está demasiado lejos para estimar si llega.' } };
    const propio = porCorrelacion(cs, campos, nuc);
    const guia = propio ?? regional;
    const cen = guia && porCentroides(nuc, historia, guia);
    // Se juntan los métodos disponibles; la incertidumbre es lo que se contradicen entre sí
    const metodos = [propio && { ...propio, w: propio.r }, regional && { ...regional, w: regional.r }, cen && { ve: cen.ve, vn: cen.vn, w: 0.4 }].filter((m) => !!m);
    let movimiento: Movimiento | null = null;
    let confiable = false;
    if (metodos.length >= 2) {
      const sw = metodos.reduce((s, m) => s + m.w, 0);
      const ve = metodos.reduce((s, m) => s + m.ve * m.w, 0) / sw;
      const vn = metodos.reduce((s, m) => s + m.vn * m.w, 0) / sw;
      const desacuerdo = Math.max(...metodos.map((m) => Math.hypot(m.ve - ve, m.vn - vn)));
      movimiento = mov(ve, vn, Math.max(SIGMA_MIN, desacuerdo));
      confiable = desacuerdo < DESACUERDO_MAX && (propio?.disp ?? 0) < 20 && (regional?.disp ?? 0) < 20 && movimiento.kmh > 8;
    }
    return { ...base, movimiento, confiable, llegada: estimarLlegada(nuc, movimiento, confiable, actual.t) };
  });
}

/** Lo que del seguimiento le importa al estado de arriba */
export const paraEstado = (n: NucleoSeguido[]) => ({
  viene: n.some((q) => q.llegada.tipo === 'llega' || q.llegada.tipo === 'viene'),
  encima: n.some((q) => q.llegada.tipo === 'encima'),
});
