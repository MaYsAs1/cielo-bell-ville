/** La hora del servidor de la página, para darse cuenta de si el teléfono la tiene mal. */
import { MIN, reloj } from '../nucleo/tiempo';

const CADA = 10 * MIN, LIMITE_MS = 2500;
let proxima = -Infinity;
let enCurso: Promise<void> | null = null;

async function preguntar(): Promise<void> {
  try {
    // Cualquier respuesta trae la hora en el encabezado Date. HEAD: sin contenido, y el service worker no la toca
    const r = await fetch('/favicon.svg', { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(LIMITE_MS) });
    const t = Date.parse(r.headers.get('date') ?? '');
    if (t) reloj.fijar(t + (Number(r.headers.get('age')) || 0) * 1000);
  } catch {
    // Sin servidor queda el otro testigo, el satélite
  }
}

/** Pregunta cada 10 min, y enseguida si la hora del teléfono saltó. Nunca falla ni tarda más de 2,5 s. */
export function verificarHora(): Promise<void> {
  reloj.ahora();
  if (enCurso) return enCurso;
  if (reloj.continuo() < proxima && !(reloj.salto && reloj.continuo() > proxima - CADA + 20_000)) return Promise.resolve();
  proxima = reloj.continuo() + CADA;
  return (enCurso = preguntar().finally(() => { enCurso = null; }));
}
