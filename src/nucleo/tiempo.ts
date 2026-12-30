/** Fechas: todo se guarda en milisegundos UTC y se muestra en hora de Córdoba. */

export const ZONA = 'America/Argentina/Cordoba';
export const MIN = 60_000;
export const HORA = 60 * MIN;
export const DIA = 24 * HORA;
/** A partir de esta antigüedad todo dato se marca como viejo. */
export const LIMITE_VIEJO = 30 * MIN;

/**
 * Reloj de la página. Si el del teléfono atrasa, un dato viejo parecería recién llegado; lo delata el satélite,
 * que no puede haber visto el futuro. Un reloj adelantado hace ver los datos más viejos: ese error es para el lado seguro.
 */
let desfase = 0;
export const reloj = {
  ahora: () => Date.now() + desfase,
  /** Cuánto atrasa el teléfono, ms; 0 si no se nota */
  get desfase() { return desfase; },
  /** @param dato hora del dato más nuevo que la fuente acaba de publicar */
  ajustar(dato: number): void {
    const d = dato - Date.now();
    desfase = d > 2 * MIN ? d + 15_000 : 0;
  },
};

const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('es-AR', { timeZone: ZONA, hour12: false, hourCycle: 'h23', ...o });
const F_HORA = fmt({ hour: '2-digit', minute: '2-digit' });
const F_DIA = fmt({ weekday: 'long' });
const F_DIA_CORTO = fmt({ weekday: 'short' });
const F_FECHA = fmt({ day: 'numeric', month: 'numeric' });
const F_PARTES = fmt({ year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });

export const horaLocal = (t: number) => F_HORA.format(t);
export const diaSemana = (t: number) => F_DIA.format(t);
export const diaCorto = (t: number) => F_DIA_CORTO.format(t).replace('.', '');
export const fechaCorta = (t: number) => F_FECHA.format(t);

export function partesLocales(t: number) {
  const p = Object.fromEntries(F_PARTES.formatToParts(t).map((q) => [q.type, q.value]));
  return { anio: +p.year!, mes: +p.month!, dia: +p.day!, hora: +p.hour!, minuto: +p.minute! };
}

/** "AAAA-MM-DD" en hora local. */
export function claveDia(t: number): string {
  const p = partesLocales(t);
  return `${p.anio}-${String(p.mes).padStart(2, '0')}-${String(p.dia).padStart(2, '0')}`;
}

/** Hora con el día cuando no es de hoy: "02:16", "ayer 23:50", "lun 28/12 10:00". */
export function horaConDia(t: number, ahora: number): string {
  const h = horaLocal(t);
  if (claveDia(t) === claveDia(ahora)) return h;
  if (claveDia(t) === claveDia(ahora - DIA)) return `ayer ${h}`;
  if (claveDia(t) === claveDia(ahora + DIA)) return `mañana ${h}`;
  return `${diaCorto(t)} ${fechaCorta(t)} ${h}`;
}

/** Para usar después de una preposición: "las 02:13", "la 01:13". */
export const las = (t: number) => `${partesLocales(t).hora === 1 ? 'la' : 'las'} ${horaLocal(t)}`;

/** Lo mismo con el día si no es hoy: "las 23:50 de ayer", "las 10:00 del lun 28/12". */
export function lasHoras(t: number, ahora: number): string {
  const k = claveDia(t);
  if (k === claveDia(ahora)) return las(t);
  if (k === claveDia(ahora - DIA)) return `${las(t)} de ayer`;
  if (k === claveDia(ahora + DIA)) return `${las(t)} de mañana`;
  return `${las(t)} del ${diaCorto(t)} ${fechaCorta(t)}`;
}

/** "recién", "hace 12 min", "hace 2 h 5 min", "hace 3 días". */
export function edadTexto(t: number, ahora: number): string {
  const m = Math.floor((ahora - t) / MIN);
  if (m < 1) return 'recién';
  if (m < 60) return `hace ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `hace ${h} h ${m % 60} min` : `hace ${h} h`;
  const d = Math.floor(h / 24);
  return d === 1 ? 'hace 1 día' : `hace ${d} días`;
}

export const esViejo = (t: number, ahora: number, limite = LIMITE_VIEJO) => ahora - t > limite;

/** Sello de NOAA AAAADDDHHMM (UTC, DDD = día del año). */
export function aSello(t: number): string {
  const d = new Date(t);
  const doy = Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 1)) / DIA) + 1;
  const dos = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${String(doy).padStart(3, '0')}${dos(d.getUTCHours())}${dos(d.getUTCMinutes())}`;
}

export function deSello(s: string): number {
  const m = /^(\d{4})(\d{3})(\d{2})(\d{2})$/.exec(s);
  if (!m) throw new Error(`Sello de NOAA inválido: ${s}`);
  return Date.UTC(+m[1]!, 0, 1) + (+m[2]! - 1) * DIA + +m[3]! * HORA + +m[4]! * MIN;
}

/** Sellos posibles hacia atrás desde `desde`: minutos ≡ `resto` (mod `cada`). */
export function sellosHaciaAtras(desde: number, cada: number, resto: number, cantidad: number): string[] {
  const paso = cada * MIN;
  const primero = Math.floor((desde - resto * MIN) / paso) * paso + resto * MIN;
  return Array.from({ length: cantidad }, (_, i) => aSello(primero - i * paso));
}
