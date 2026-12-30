/** De los datos de rayos a una frase y un nivel de riesgo. Es la parte que alguien lee con miedo: no puede mentir. */
import type { DatosRayos, Origen, Ventana } from '../fuentes/rayos';
import { nombreRumbo } from './geo';
import { tendencia, type RayoCercano, type ResultadoTendencia } from './glm';
import { LIMITE_VIEJO, MIN, edadTexto, las, lasHoras } from './tiempo';

export type Nivel = 'sin-dato' | 'peligro' | 'alto' | 'atencion' | 'vigilancia' | 'bajo';

/** Un momento con rayos cerca: el fin de sus 5 minutos, ms UTC */
export interface Paso { km: number; fin: number }

export interface EstadoAhora {
  titulo: string;
  nivel: Nivel;
  nombreNivel: string;
  consejo: string;
  detalle: string[];
  /** Hora del dato, ms UTC */
  hora: number | null;
  /** Desde cuándo cuenta lo que dice el título, ms UTC */
  desde: number | null;
  origen: Origen | null;
  /** El rayo del que habla el título */
  cercano: RayoCercano | null;
  /** Distancia al más cercano de los últimos minutos; si no hubo, al de la última media hora. null = falta el dato; Infinity = dato bueno, sin rayos. */
  km: number | null;
  /** Al más cercano de los últimos 30 minutos: es la que cuenta para el riesgo y el índice */
  km30: number | null;
  /** La última vez que hubo rayos a menos de 30 y a menos de 10 km, si fue en los últimos 30 minutos */
  pasos: { cerca: Paso | null; encima: Paso | null };
  tendencia: ResultadoTendencia;
}

export const COBERTURA_MINIMA = 0.8;
/** El título mira 10 minutos: con pocos rayos, los de solo 5 hacen saltar la distancia de un momento al otro. */
export const RATO = 10 * MIN;
/** Hasta esta edad, "los últimos minutos" son de verdad los últimos */
const FRESCO = 3 * MIN;
/** Con un dato más atrasado que esto no se dice "riesgo bajo" */
const ATRASADO = 10 * MIN;
const NOMBRE: Record<Nivel, string> = { 'sin-dato': 'Riesgo sin dato', peligro: 'Peligro', alto: 'Riesgo alto', atencion: 'Atención', vigilancia: 'Vigilancia', bajo: 'Riesgo bajo' };
const ORDEN: Nivel[] = ['bajo', 'vigilancia', 'atencion', 'alto', 'peligro'];
const nivelDe = (km: number): Nivel => (km < 10 ? 'peligro' : km < 30 ? 'alto' : km < 60 ? 'atencion' : km < 150 ? 'vigilancia' : 'bajo');
const peorDe = (a: Nivel, b: Nivel) => (ORDEN.indexOf(a) >= ORDEN.indexOf(b) ? a : b);
/** Los rayos que ya pasaron suben el riesgo hasta "alto"; "peligro" es para los de ahora */
const nivelPasado = (km: number) => (nivelDe(km) === 'peligro' ? 'alto' : nivelDe(km));

/** Redondeo acorde al error de la medición (una celda mide unos 8 x 10 km). */
export function distanciaTexto(km: number): string {
  if (km < 10) return 'a menos de 10 km';
  return `a unos ${km < 60 ? Math.round(km / 5) * 5 : Math.round(km / 10) * 10} km`;
}

/** "norte" → "al norte"; todas llevan "al". */
export const alRumbo = (grados: number) => `al ${nombreRumbo(grados)}`;

const NADA: ResultadoTendencia = { tendencia: 'sin-datos', kmh: null, usadas: 0 };
export const CERCA_KM = 30;
export const ENCIMA_KM = 10;

export function serieDistancias(v: Ventana[]) {
  return v.filter((q) => q.cobertura >= COBERTURA_MINIMA).map((q) => ({ t: q.fin, km: q.cercano?.km ?? null }));
}

/**
 * Una ventana a medio llegar no sirve para calcular la tendencia, pero si ya trae un rayo más cerca que la última
 * completa, decir que se alejan sería mentir.
 */
function tendenciaSegura(v: Ventana[]): ResultadoTendencia {
  const t = tendencia(serieDistancias(v));
  if (t.tendencia !== 'aleja') return t;
  const i = v.findIndex((q) => q.cobertura >= COBERTURA_MINIMA && q.cercano), km = v[i]!.cercano!.km;
  return v.slice(0, i).some((q) => q.cobertura > 0 && q.cercano && q.cercano.km < km) ? { ...t, tendencia: 'estable' } : t;
}

/** Cuántos de los 30 minutos que terminan en `fin` se vieron bien. La regla de seguridad necesita los 30. */
export function minutosVistos(v: Ventana[], fin: number): number {
  const ms = v.filter((q) => q.cobertura >= COBERTURA_MINIMA && q.inicio < fin && fin - q.inicio <= 30 * MIN + 90_000).reduce((s, q) => s + q.fin - q.inicio, 0);
  return Math.min(30, Math.round(ms / MIN));
}

/**
 * @param seg lo que dice el seguimiento, para no contradecirlo hacia el lado de menos peligro: si un núcleo viene, el título
 *   no dice "alejándose" aunque el rayo más cercano se aleje; si uno está encima (cuenta el borde de su celda), es peligro.
 */
export function evaluar(d: DatosRayos | null, ahora: number, motivo?: string, seg: { viene: boolean; encima: boolean } = { viene: false, encima: false }): EstadoAhora {
  const base = { hora: d?.fin ?? null, desde: null, origen: d?.origen ?? null, cercano: null, tendencia: NADA, km30: null, pasos: { cerca: null, encima: null } };
  const nada = (titulo: string, consejo: string, detalle: string[]): EstadoAhora =>
    ({ ...base, titulo, nivel: 'sin-dato', nombreNivel: NOMBRE['sin-dato'], consejo, detalle, km: null });

  const u = d?.ventanas[0];
  if (!d || !u) {
    return { ...nada('No hay dato de rayos', 'No se sabe si hay rayos cerca. Si oís truenos, quedate adentro.', motivo ? [motivo] : []), hora: null };
  }
  const edad = ahora - d.fin;
  if (edad < -FRESCO) {
    return nada('No se sabe de cuándo es el dato de rayos', 'La hora del teléfono no coincide con la del satélite. Si oís truenos, quedate adentro.', ['Fijate que el teléfono tenga bien la fecha y la hora.']);
  }

  const buenas = d.ventanas.filter((v) => v.cobertura > 0);
  const recientes = buenas.filter((v) => d.fin - v.inicio <= RATO + 30_000);
  const cercano = recientes.reduce<RayoCercano | null>((m, v) => (v.cercano && (!m || v.cercano.km < m.km) ? v.cercano : m), null);
  const lugar = (c: RayoCercano) => `${distanciaTexto(c.km)}${c.km >= 10 ? ` ${alRumbo(c.rumbo)}` : ''}`;
  const desde = recientes.at(-1)?.inicio ?? u.inicio;

  const completa = u.cobertura >= COBERTURA_MINIMA;
  // El más cercano de los últimos 30 min: la regla de seguridad cuenta desde ahí
  const media = buenas.filter((v) => d.fin - v.inicio <= 30 * MIN + 30_000);
  const ultima = (sirve: (km: number) => boolean): Paso | null => {
    const v = media.find((q) => q.cercano && sirve(q.cercano.km));
    return v ? { km: v.cercano!.km, fin: v.fin } : null;
  };
  let peor: { c: RayoCercano; fin: number } | null = null;
  for (const v of media) if (v.cercano && (!peor || v.cercano.km < peor.c.km)) peor = { c: v.cercano, fin: v.fin };
  // La hora que se dice es la de la última vez que los hubo a esa distancia, no la del más cercano de todos
  if (peor) {
    const texto = distanciaTexto(peor.c.km);
    peor.fin = ultima((km) => distanciaTexto(km) === texto)!.fin;
  }
  const visto = { ...base, km30: peor?.c.km ?? Infinity, pasos: { cerca: ultima((km) => km < CERCA_KM), encima: ultima((km) => km < ENCIMA_KM) } };
  if (edad > LIMITE_VIEJO) {
    return nada(
      `El dato de rayos es viejo, de ${lasHoras(d.fin, ahora)}`,
      'No se sabe qué pasa ahora. Si oís truenos, quedate adentro.',
      [cercano ? `En ese momento había rayos ${lugar(cercano)}.` : peor ? `En ese momento no se detectaban, pero hasta ${las(peor.fin)} hubo rayos ${distanciaTexto(peor.c.km)}.`
        : completa ? 'En ese momento no se detectaban rayos, pero pudo cambiar.' : 'Además, estaba incompleto.'],
    );
  }

  const vistos = minutosVistos(d.ventanas, d.fin), falta = 30 - vistos;
  const hueco = falta >= 5 ? `Falta ver ${falta === 30 ? 'los últimos 30 minutos' : `${falta} de los últimos 30 minutos`}: pudo haber rayos más cerca.` : null;
  const atraso = edad > 5 * MIN ? `Es lo que se veía a ${las(d.fin)}, ${edadTexto(d.fin, ahora)}: en ese rato pudo cambiar.` : null;
  const parcial = !completa ? 'Llegó solo una parte del dato: puede haber rayos más cerca que no estén contados.'
    : media.some((v) => v.cobertura < 1) ? 'Falta leer una parte chica del dato: pudo haber algún rayo más.' : null;
  const notas = (...x: (string | null | false)[]) => x.filter((q): q is string => !!q);

  if (!cercano) {
    if (!completa && !(peor && peor.c.km < 60)) {
      return nada('Dato de rayos incompleto', 'Llegó solo una parte: no se puede asegurar que no haya rayos cerca.',
        notas(peor && `El más cercano en 30 minutos fue ${distanciaTexto(peor.c.km)}, cerca de ${las(peor.fin)}.`, atraso));
    }
    // Cuánto hace, sin huecos, que no se ve ninguno
    let limpias = 0;
    while (limpias < d.ventanas.length && d.ventanas[limpias]!.cobertura >= COBERTURA_MINIMA && !d.ventanas[limpias]!.cercano) limpias++;
    const inicio = d.ventanas[Math.max(0, limpias - 1)]!.inicio, minutos = Math.round((d.fin - inicio) / MIN);
    const lapso = edad <= FRESCO ? `en los últimos ${minutos} minutos` : `entre ${las(inicio)} y ${las(d.fin)}`;
    if (peor) {
      const nivel = peorDe(nivelPasado(peor.c.km), 'vigilancia');
      return {
        ...visto, desde: inicio, nivel, nombreNivel: NOMBRE[nivel], km: peor.c.km,
        titulo: completa ? `Sin rayos ${lapso}` : `Hubo rayos ${lugar(peor.c)}`,
        consejo: `Hubo rayos ${distanciaTexto(peor.c.km)} hasta ${las(peor.fin)}. Esperá 30 minutos desde el último trueno.`,
        detalle: notas(parcial, hueco, atraso),
      };
    }
    if (hueco || edad > ATRASADO) {
      return {
        ...visto, desde: inicio, km: Infinity, titulo: `Sin rayos detectados ${lapso}`, nivel: 'vigilancia', nombreNivel: 'Falta confirmar',
        consejo: 'Que no se detecten no significa que sea seguro salir.', detalle: notas(parcial, hueco, atraso),
      };
    }
    return {
      ...visto, desde: inicio, km: Infinity, titulo: `Sin rayos detectados a menos de ${d.radioKm} km`, nivel: 'bajo', nombreNivel: NOMBRE.bajo,
      consejo: 'Que no se detecten no significa que sea seguro salir.', detalle: notas(parcial, atraso),
    };
  }

  const km = cercano.km;
  const medida = tendenciaSegura(d.ventanas), contradice = (seg.viene || seg.encima) && medida.tendencia === 'aleja';
  const t: ResultadoTendencia = contradice ? { ...medida, tendencia: 'estable' } : medida;
  const cola = km < 10 ? '' : t.tendencia === 'acerca' ? ', acercándose' : t.tendencia === 'aleja' ? ', alejándose' : '';
  const titulo = km < 5 ? 'Rayos sobre Bell Ville' : km < 10 ? 'Rayos a menos de 10 km' : `Rayos ${lugar(cercano)}${cola}`;

  const propio = seg.encima ? 'peligro' : nivelDe(km);
  const medido = peor ? peorDe(propio, nivelPasado(peor.c.km)) : propio;
  // Rayos lejos, pero falta ver una parte o el dato tiene un rato: eso no alcanza para decir "riesgo bajo"
  const sinConfirmar = medido === 'bajo' && (!!hueco || edad > ATRASADO);
  const nivel = sinConfirmar ? 'vigilancia' : medido;
  const consejo: Record<Exclude<Nivel, 'sin-dato'>, string> = {
    peligro: 'Quedate adentro, lejos de ventanas, enchufes y cañerías.',
    alto: 'Quedate bajo techo: a esta distancia un rayo ya puede alcanzarte.',
    atencion: 'Tené cerca un lugar cerrado donde meterte.',
    vigilancia: sinConfirmar ? 'Hay tormentas lejos. Que estén lejos no significa que sea seguro salir.' : 'Hay tormenta en la zona. Mirá cada tanto cómo evoluciona.',
    bajo: 'Hay tormentas lejos. Que estén lejos no significa que sea seguro salir.',
  };
  // Si el riesgo sale de un rayo de hace un rato, hay que decirlo: si no, el nivel no se entiende con la distancia del título
  const porPasado = medido !== propio && peor;
  // Con el historial a medias el nivel es un piso: puede subir cuando llegue lo que falta
  const provisorio = hueco && !sinConfirmar && ORDEN.indexOf(nivel) < 3;
  return {
    ...visto, desde, cercano, km, titulo, nivel, tendencia: t, nombreNivel: sinConfirmar ? 'Falta confirmar' : provisorio ? `${NOMBRE[nivel]}, por ahora` : NOMBRE[nivel],
    consejo: porPasado ? `Hubo rayos ${distanciaTexto(peor!.c.km)} cerca de ${las(peor!.fin)}. ${nivel === 'alto' ? 'Quedate bajo techo.' : consejo[nivel as 'atencion']}` : consejo[nivel as Exclude<Nivel, 'sin-dato'>],
    detalle: notas(
      !porPasado && peor && peor.c.km < km - 8 && `El más cercano en 30 minutos fue ${distanciaTexto(peor.c.km)}, cerca de ${las(peor.fin)}.`,
      contradice && `El rayo más cercano está más lejos que antes, pero hay un núcleo ${seg.encima ? 'muy cerca' : 'que viene hacia acá'}.`,
      t.tendencia === 'aleja' && 'Que se aleje no quiere decir que ya puedas salir: pueden formarse otros núcleos.',
      (provisorio || sinConfirmar) && hueco, parcial, atraso),
  };
}
