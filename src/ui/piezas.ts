import { html, nothing, type TemplateResult } from 'lit-html';
import type { Lectura } from '../app/fuente';
import { LIMITE_VIEJO, edadTexto, esViejo, horaConDia } from '../nucleo/tiempo';

export type Tipo = 'med' | 'mod' | 'est';
export const NOMBRE_TIPO: Record<Tipo, string> = { med: 'Medido', mod: 'Modelado', est: 'Estimado' };
export type Trozo = TemplateResult | string | typeof nothing;

const F = new Map<number, Intl.NumberFormat>();
/** Número con coma decimal y punto de miles. Menos con el signo tipográfico. */
export function num(x: number, d = 0): string {
  let f = F.get(d);
  if (!f) F.set(d, (f = new Intl.NumberFormat('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: 'always' as never })));
  const s = f.format(x);
  return /^-[0.,]*$/.test(s) ? s.slice(1) : s.replace('-', '−');
}
/** Número con unidad, que no se separan al cortar el renglón. null → "sin dato". */
export const con = (x: number | null | undefined, unidad: string, d = 0) => (x === null || x === undefined || Number.isNaN(x) ? 'sin dato' : `${num(x, d)}\u00a0${unidad}`);
/** Pega números con sus unidades en un texto ya armado. */
export const juntar = (s: string) => s.replace(/(\d) (°C|km\/h|km|hPa|m\/s|J\/kg|mm|%|minutos|min|m)(?![a-záéíóú])/g, '$1\u00a0$2');

/** Valor con el trazo que dice de dónde sale. */
export const valor = (tipo: Tipo, texto: string) => html`<span class="v ${tipo}">${texto}</span>`;

export interface Procedencia {
  tipo: Tipo;
  /** Se lee después del tipo: "por Open-Meteo" */
  por: string;
  hora: number | null;
  ahora: number;
  lectura?: Pick<Lectura<unknown>, 'error' | 'copia'>;
  limite?: number;
  /** Se muestra en lugar de la hora si necesita explicación */
  horaTexto?: string;
  /** La cuenta se hizo en este momento: decir hace cuánto no agrega nada */
  alMomento?: boolean;
}

/** Fuente, hora y tipo de cada dato. Avisa si es viejo y si la última actualización falló. */
export function procedencia(o: Procedencia): TemplateResult {
  const viejo = o.hora !== null && esViejo(o.hora, o.ahora, o.limite ?? LIMITE_VIEJO);
  return html`<p class="pro"><i class="t-${o.tipo}"></i><b>${NOMBRE_TIPO[o.tipo]}</b> ${o.por}${o.hora === null ? ', sin hora' : html`, ${o.horaTexto ?? horaConDia(o.hora, o.ahora)}${viejo || o.alMomento ? '' : `, ${edadTexto(o.hora, o.ahora)}`}`}
    ${viejo ? html`<strong class="viejo">Dato de ${edadTexto(o.hora!, o.ahora)}</strong>` : nothing}
    ${o.lectura?.error ? html`<span class="falla">No se pudo actualizar: ${minuscula(o.lectura.error)}</span>` : nothing}</p>`;
}

let toque: { id: number; x: number; y: number } | null = null;
/** Dedos en la pantalla: con dos se está ampliando la página, no eligiendo un punto */
const dedos = new Set<number>();
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') dedos.add(e.pointerId); if (dedos.size > 1) toque = null; }, true);
  for (const n of ['pointerup', 'pointercancel']) window.addEventListener(n, (e) => dedos.delete((e as PointerEvent).pointerId));
}
/**
 * Elegir un punto de un gráfico. Con el mouse, al pasar por encima; con el dedo, al levantarlo sin haber desplazado
 * la página, o arrastrando de costado. Va en pointerdown, pointermove y pointerup.
 */
export const alSenalar = (elegir: (e: PointerEvent) => void) => (e: PointerEvent) => {
  if (e.pointerType === 'mouse') return e.type === 'pointerup' ? undefined : elegir(e);
  if (dedos.size > 1) return;
  if (e.type === 'pointerdown') { toque = { id: e.pointerId, x: e.clientX, y: e.clientY }; return; }
  if (toque?.id !== e.pointerId) return;
  const dx = Math.abs(e.clientX - toque.x), dy = Math.abs(e.clientY - toque.y);
  if (e.type === 'pointermove' ? dx > 10 && dx > dy : Math.hypot(dx, dy) < 10) elegir(e);
  if (e.type === 'pointerup') toque = null;
};

/** Para seguir una frase. Las siglas (NOAA, SMN) quedan como están */
export const minuscula = (s: string) => (/^\p{Lu}{2}/u.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));
export const mayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Cuando no hay nada para mostrar: dice qué falta y por qué. */
export function falta(que: string, f: Lectura<unknown> & { pedir: () => Promise<void> }): TemplateResult {
  if (!f.error) return html`<p class="falta" role="status">Buscando ${que}…</p>`;
  return html`<div class="falta" role="status"><p><b>No hay ${que}.</b> ${f.error}</p>
    <button type="button" class="chico" ?disabled=${f.pidiendo} @click=${() => void f.pedir()}>${f.pidiendo ? 'Probando…' : 'Probar de nuevo'}</button></div>`;
}
