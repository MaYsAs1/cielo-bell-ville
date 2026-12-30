/** Lo que comparten las secciones complementarias, y la puerta de entrada a todas. */
import { html, type TemplateResult } from 'lit-html';
import type { Lectura } from '../app/fuente';
import type { ModeloId } from '../fuentes/extras';
import { alturaSol } from '../nucleo/astro';
import { BELL_VILLE } from '../nucleo/geo';
import { DIA, HORA, MIN, claveDia, diaSemana, horaLocal, partesLocales } from '../nucleo/tiempo';
import { colores, css, type OKLCH } from './color';
import { procedencia, type Tipo } from './piezas';

export { modelos } from './extras-modelos';
export { ensamble } from './extras-ensamble';
export { normal } from './extras-normal';
export { aire, sol } from './extras-cielo';

export type TintaExtra = ModeloId | 'luna-luz' | 'luna-sombra';
/**
 * Un color por modelo, siempre el mismo. Lejos de los que ya significan algo en la página (rayo, riesgo, lluvia).
 * Medidos sobre los tres fondos de cada modo (suelo-b, hondo y la franja de noche), todos los pares:
 *   noche  daltonismo rojo-verde ΔE 16,1; visión normal ΔE 18,5; contraste de 3:1 o más
 *   día    daltonismo rojo-verde ΔE 17,1; visión normal ΔE 20,5; contraste de 3:1 o más
 * (OKLab × 100; hace falta 8 y 15). Con daltonismo azul-amarillo baja a 6,9: por eso además cada modelo tiene su trazo y su rótulo.
 */
export const TINTAS_EXTRA: Record<'noche' | 'dia', Record<TintaExtra, OKLCH>> = {
  noche: { gfs: [0.67, 0.17, 295], ecmwf: [0.7, 0.15, 122], icon: [0.58, 0.17, 352], 'luna-luz': [0.93, 0.02, 100], 'luna-sombra': [0.3, 0.015, 130] },
  dia: { gfs: [0.55, 0.19, 285], ecmwf: [0.55, 0.13, 125], icon: [0.44, 0.15, 345], 'luna-luz': [0.995, 0.01, 105], 'luna-sombra': [0.5, 0.03, 135] },
};
/** Los tres son modelados, así que ninguno va con trazo lleno */
export const TRAZO: Record<ModeloId, string> = { gfs: '11 3', ecmwf: '3 2.5', icon: '10 3 2 3' };

const estilo = Object.fromEntries((['noche', 'dia'] as const).map((k) => [k, Object.entries(TINTAS_EXTRA[k]).map(([n, c]) => `--${n}:${css(c)}`).join(';')])) as Record<'noche' | 'dia', string>;
/** Envuelve la sección con sus colores del momento. `lista` en false le reserva lugar para que nada salte cuando llegue el dato. */
export function marco(ahora: number, contenido: TemplateResult, lista = true): TemplateResult {
  const { oscuro } = colores(alturaSol(ahora, BELL_VILLE), 0);
  return html`<div class="ex ${lista ? '' : 'espera'}" style=${estilo[oscuro ? 'noche' : 'dia']}>${contenido}</div>`;
}

/** Estas fuentes se piden cada hora: recién después de hora y media sin renovarse se marcan como viejas. */
export const LIMITE_EXTRA = 90 * MIN;
export const pedidoA = (tipo: Tipo, por: string, f: Lectura<{ pedido: number }>, ahora: number) =>
  procedencia({ tipo, por, hora: f.v?.pedido ?? null, ahora, lectura: f, limite: LIMITE_EXTRA, horaTexto: f.v ? `pedido ${momento(f.v.pedido, ahora)}` : undefined });

const aLas = (t: number) => { const { hora, minuto } = partesLocales(t); return `a ${hora === 1 ? 'la' : 'las'} ${minuto ? horaLocal(t) : hora}`; };
/** "a las 03:45", "ayer a las 23:10": con minutos siempre */
export function momento(t: number, ahora: number): string {
  const h = `a ${partesLocales(t).hora === 1 ? 'la' : 'las'} ${horaLocal(t)}`;
  const d = relativo(t, ahora);
  return d === 'hoy' ? h : `${d} ${h}`;
}
function relativo(t: number, ahora: number): string {
  const c = claveDia(t);
  return c === claveDia(ahora) ? 'hoy' : c === claveDia(ahora + DIA) ? 'mañana' : c === claveDia(ahora - DIA) ? 'ayer' : `el ${diaSemana(t)}`;
}
/** "hoy a las 9", "mañana a la 1", "el viernes a las 15" */
export const cuando = (t: number, ahora: number) => (t <= ahora && ahora - t < HORA ? 'ahora' : `${relativo(t, ahora)} ${aLas(t)}`);
/** "hoy de 3 a 9", "mañana de 21 a 3" */
export const deA = (a: number, b: number, ahora: number) => `${relativo(a, ahora)} de ${partesLocales(a).hora} a ${partesLocales(b).hora}`;

/** Medianoche local del día de `t` */
export function inicioDia(t: number): number {
  const p = partesLocales(t);
  return Math.floor(t / MIN) * MIN - p.hora * HORA - p.minuto * MIN;
}

/** "GFS, ECMWF e ICON" */
export function enumerar(x: readonly string[]): string {
  if (x.length < 2) return x[0] ?? '';
  const u = x.at(-1)!;
  return `${x.slice(0, -1).join(', ')} ${/^h?i(?!e)/i.test(u) ? 'e' : 'y'} ${u}`;
}

/**
 * Eje horizontal que se recorre con el dedo, el mouse o el teclado. `n` posiciones, de 0 a n − 1.
 * `sel` se consulta en cada tecla: entre dos dibujos pueden llegar varias.
 */
export function recorrer(o: { W: number; x0: number; x1: number; n: number; sel: () => number; pagina: number; centrado?: boolean }, elegir: (k: number) => void) {
  const lim = (k: number) => Math.min(o.n - 1, Math.max(0, k));
  const punta = (e: PointerEvent) => {
    if (e.type === 'pointermove' && e.pointerType !== 'mouse') return;
    const c = (e.currentTarget as SVGElement).getBoundingClientRect();
    const f = (((e.clientX - c.left) * o.W) / c.width - o.x0) / (o.x1 - o.x0);
    const k = lim(o.centrado ? Math.floor(f * o.n) : Math.round(f * (o.n - 1)));
    if (k !== o.sel()) elegir(k);
  };
  const tecla = (e: KeyboardEvent) => {
    const d = ({ ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: o.pagina, PageDown: -o.pagina } as Record<string, number>)[e.key];
    const k = e.key === 'Home' ? 0 : e.key === 'End' ? o.n - 1 : d ? lim(o.sel() + d) : null;
    if (k === null) return;
    e.preventDefault();
    elegir(k);
  };
  return { punta, tecla };
}

export const techo = (v: number, paso: number) => Math.ceil(v / paso) * paso;
