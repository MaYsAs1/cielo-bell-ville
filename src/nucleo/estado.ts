/** De los datos de rayos a una frase y un nivel de riesgo. Es la parte que alguien lee con miedo: no puede mentir. */
import type { DatosRayos, Ventana } from '../fuentes/rayos';
import { nombreRumbo } from './geo';
import { tendencia, type ResultadoTendencia } from './glm';
import { LIMITE_VIEJO, MIN, horaConDia, horaLocal } from './tiempo';

export type Nivel = 'sin-dato' | 'peligro' | 'alto' | 'atencion' | 'vigilancia' | 'bajo';

export interface EstadoAhora {
  titulo: string;
  nivel: Nivel;
  nombreNivel: string;
  consejo: string;
  detalle: string[];
  /** Hora del dato, ms UTC */
  hora: number | null;
  /** Distancia que cuenta para el riesgo y el índice. null = falta el dato; Infinity = dato bueno, sin rayos. */
  km: number | null;
  tendencia: ResultadoTendencia;
}

export const COBERTURA_MINIMA = 0.8;
const NOMBRE: Record<Nivel, string> = { 'sin-dato': 'Riesgo sin dato', peligro: 'Peligro', alto: 'Riesgo alto', atencion: 'Atención', vigilancia: 'Vigilancia', bajo: 'Riesgo bajo' };

/** Redondeo acorde al error de la medición (una celda mide unos 8 x 10 km). */
export function distanciaTexto(km: number): string {
  if (km < 10) return 'a menos de 10 km';
  return `a unos ${km < 60 ? Math.round(km / 5) * 5 : Math.round(km / 10) * 10} km`;
}

/** "norte" → "al norte"; todas llevan "al". */
export const alRumbo = (grados: number) => `al ${nombreRumbo(grados)}`;

const NADA: ResultadoTendencia = { tendencia: 'sin-datos', kmh: null, usadas: 0 };

export function serieDistancias(v: Ventana[]) {
  return v.filter((q) => q.cobertura >= COBERTURA_MINIMA).map((q) => ({ t: q.fin, km: q.cercano?.km ?? null }));
}

/** Cuántos de los 30 minutos que terminan en `fin` se vieron bien. La regla de seguridad necesita los 30. */
export function minutosVistos(v: Ventana[], fin: number): number {
  const ms = v.filter((q) => q.cobertura >= COBERTURA_MINIMA && q.inicio < fin && fin - q.inicio <= 30 * MIN + 90_000).reduce((s, q) => s + q.fin - q.inicio, 0);
  return Math.min(30, Math.round(ms / MIN));
}

export function evaluar(d: DatosRayos | null, ahora: number, motivo?: string): EstadoAhora {
  const nada = (titulo: string, consejo: string, detalle: string[], hora: number | null): EstadoAhora =>
    ({ titulo, nivel: 'sin-dato', nombreNivel: NOMBRE['sin-dato'], consejo, detalle, hora, km: null, tendencia: NADA });

  const u = d?.ventanas[0];
  if (!d || !u) {
    return nada('No hay dato de rayos', 'No se sabe si hay rayos cerca. Si oís truenos, quedate adentro.', motivo ? [motivo] : [], null);
  }
  if (ahora - d.fin > LIMITE_VIEJO) {
    const c = u.cercano;
    return nada(
      `El dato de rayos es viejo, de las ${horaConDia(d.fin, ahora)}`,
      'No se sabe qué pasa ahora. Si oís truenos, quedate adentro.',
      [c ? `En ese momento había rayos ${distanciaTexto(c.km)}${c.km >= 10 ? ` ${alRumbo(c.rumbo)}` : ''}.` : u.cobertura >= COBERTURA_MINIMA ? 'En ese momento no se detectaban rayos, pero pudo cambiar.' : 'Además, estaba incompleto.', ...(motivo ? [motivo] : [])],
      d.fin,
    );
  }

  const completa = u.cobertura >= COBERTURA_MINIMA;
  const c = u.cercano;
  const buenas = d.ventanas.filter((v) => v.cobertura > 0);
  // El más cercano de los últimos 30 min: la regla de seguridad cuenta desde ahí
  let peor: { km: number; fin: number } | null = null;
  for (const v of buenas) if (v.cercano && d.fin - v.inicio <= 30 * MIN && (!peor || v.cercano.km < peor.km)) peor = { km: v.cercano.km, fin: v.fin };
  const detalle: string[] = [];
  const vistos = minutosVistos(d.ventanas, d.fin), falta = 30 - vistos;
  const hueco = falta >= 5 ? `Falta ver ${falta === 30 ? 'los últimos 30 minutos' : `${falta} de los últimos 30 minutos`}: pudo haber rayos más cerca.` : null;

  if (!c) {
    if (!completa) return { ...nada('Dato de rayos incompleto', 'Llegó solo una parte: no se puede asegurar que no haya rayos cerca.', [], d.fin) };
    const reciente = peor && peor.km < 30 ? peor : null;
    if (!reciente && hueco) {
      return {
        titulo: `Sin rayos detectados en los últimos ${Math.max(5, vistos)} minutos`, nivel: 'vigilancia', nombreNivel: 'Falta confirmar',
        consejo: 'Que no se detecten no significa que sea seguro salir.', detalle: [hueco], hora: d.fin, km: Infinity, tendencia: NADA,
      };
    }
    return {
      titulo: reciente ? `Sin rayos en los últimos 5 minutos` : `Sin rayos detectados a menos de ${d.radioKm} km`,
      nivel: reciente ? 'alto' : 'bajo',
      nombreNivel: NOMBRE[reciente ? 'alto' : 'bajo'],
      consejo: reciente ? `Hubo rayos ${distanciaTexto(reciente.km)} hasta las ${horaLocal(reciente.fin)}. Esperá 30 minutos desde el último trueno.` : 'Que no se detecten no significa que sea seguro salir.',
      detalle, hora: d.fin, km: reciente ? reciente.km : Infinity, tendencia: NADA,
    };
  }

  const serie = serieDistancias(d.ventanas);
  const t = tendencia(serie);
  const cola = c.km < 10 ? '' : t.tendencia === 'acerca' ? ', acercándose' : t.tendencia === 'aleja' ? ', alejándose' : '';
  const titulo = c.km < 5 ? 'Rayos sobre Bell Ville' : c.km < 10 ? 'Rayos a menos de 10 km' : `Rayos ${distanciaTexto(c.km)} ${alRumbo(c.rumbo)}${cola}`;

  // Para el riesgo manda el más cercano entre ahora y los últimos 30 min, con un tope de "alto" para los que ya pasaron
  const km = c.km;
  let nivel: Nivel = km < 10 ? 'peligro' : km < 30 ? 'alto' : km < 60 ? 'atencion' : km < 150 ? 'vigilancia' : 'bajo';
  const orden: Nivel[] = ['bajo', 'vigilancia', 'atencion', 'alto', 'peligro'];
  if (peor && peor.km < 30 && orden.indexOf(nivel) < 3) nivel = 'alto';
  const consejo: Record<Exclude<Nivel, 'sin-dato'>, string> = {
    peligro: 'Quedate adentro, lejos de ventanas, enchufes y cañerías.',
    alto: 'Quedate bajo techo: a esta distancia un rayo ya puede alcanzarte.',
    atencion: 'Tené cerca un lugar cerrado donde meterte.',
    vigilancia: 'Hay tormenta en la zona. Mirá cada tanto cómo evoluciona.',
    bajo: 'Hay tormentas lejos. Que estén lejos no significa que sea seguro salir.',
  };
  if (peor && peor.km < km - 8 && peor.fin !== u.fin) detalle.push(`El más cercano en 30 minutos fue ${distanciaTexto(peor.km)}, cerca de las ${horaLocal(peor.fin)}.`);
  if (t.tendencia === 'aleja') detalle.push('Que se aleje no quiere decir que ya puedas salir: pueden formarse otros núcleos.');
  // Con el historial a medias el nivel es un piso: puede subir cuando llegue lo que falta
  const provisorio = hueco && orden.indexOf(nivel) < 3;
  if (provisorio) detalle.push(hueco);
  if (!completa) detalle.push('Llegó solo una parte del dato: puede haber rayos más cerca que no estén contados.');
  return { titulo, nivel, nombreNivel: provisorio ? `${NOMBRE[nivel]}, por ahora` : NOMBRE[nivel], consejo: consejo[nivel as Exclude<Nivel, 'sin-dato'>], detalle, hora: d.fin, km, tendencia: t };
}
