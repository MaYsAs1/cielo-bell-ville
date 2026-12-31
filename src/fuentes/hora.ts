/** La hora del servidor de la página, para darse cuenta de si el teléfono la tiene mal. */
import { MIN, reloj } from '../nucleo/tiempo';
import { propia } from './red';

const CADA = 10 * MIN, LIMITE_MS = 2500;
/** En performance.now(): con el teléfono dormido se frena, pero al despertar la hora salta y se pregunta igual */
let proxima = -Infinity;
let enCurso: Promise<void> | null = null;

async function preguntar(): Promise<void> {
  try {
    // Cualquier respuesta trae la hora en el encabezado Date. HEAD: sin contenido, y el service worker no la toca.
    // El número del final es para que conteste el servidor y no una copia guardada en el camino
    const r = await fetch(`${propia('favicon.svg')}?${Date.now()}`, { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(LIMITE_MS) });
    const t = Date.parse(r.headers.get('date') ?? '');
    // Con una copia no se sabe si Date es la hora de ahora o la de cuando se guardó: depende del servicio
    if (t && !(Number(r.headers.get('age')) > 20)) reloj.fijar(t);
  } catch {
    // Sin servidor queda el otro testigo, el satélite
  }
}

/** Pregunta cada 10 min, y enseguida si la hora del teléfono saltó. Nunca falla ni tarda más de 2,5 s. */
export function verificarHora(): Promise<void> {
  reloj.ahora();
  if (enCurso) return enCurso;
  const c = performance.now();
  if (c < proxima && !((reloj.salto || reloj.retrocedio) && c > proxima - CADA + 20_000)) return Promise.resolve();
  proxima = c + CADA;
  return (enCurso = preguntar().finally(() => { enCurso = null; }));
}

/** Hora para anotarle a un pedido que acaba de llegar: espera a saber si el teléfono la tiene bien. */
export async function horaPedido(): Promise<number> {
  await verificarHora();
  return reloj.ahora();
}
