/** Estado de la calculadora de trueno. La cuenta está en src/nucleo/trueno.ts; lo que se ve, en src/ui/trueno.ts. */
import { ESPERA_MS, MAX_SEGUNDOS_CREIBLE, medirTrueno, restanteEspera, velocidadSonido, type MedicionTrueno } from '../nucleo/trueno';
import { HORA, MIN, reloj } from '../nucleo/tiempo';

export interface Medicion extends MedicionTrueno {
  /** Cuándo se oyó, ms UTC */
  hora: number;
  /** Temperatura usada, °C; null = faltaba el dato y se usó 20 */
  tC: number | null;
}
export type Fase = 'esperando' | 'medido' | 'sin-trueno';

const CLAVE_ULTIMO = 'ultimo-trueno';
const CLAVE_MEDICIONES = 'truenos';
/** Cumplidos los 30 min, cuánto queda a la vista el cartel */
const CARTEL_MS = HORA;
/** Dos toques más seguidos que esto son un rebote del dedo, no un trueno */
const REBOTE_MS = 350;
const MAXIMO = 8;

// Con el almacenamiento bloqueado, ya nombrarlo da error: por eso se pasa una función
function leer(a: () => Storage, k: string): unknown {
  try { return JSON.parse(a().getItem(k) ?? 'null'); } catch { return null; }
}
function escribir(a: () => Storage, k: string, v: unknown): void {
  try { v === null ? a().removeItem(k) : a().setItem(k, JSON.stringify(v)); } catch { /* modo privado */ }
}

/** Un instante, en los dos relojes: el que no salta y el de la hora. */
export interface Instante { fijo: number; hora: number }

/** El fijo es más parejo, pero en algunos teléfonos se frena si se apaga la pantalla: si difieren, vale el de la hora. */
export function transcurrido(a: Instante, b: Instante): number {
  const fijo = b.fijo - a.fijo, hora = b.hora - a.hora;
  return hora - fijo > 1000 ? hora : fijo;
}

/**
 * El último trueno. La cuenta de 30 minutos no puede acortarse porque el teléfono corrija su hora: mientras la página
 * sigue abierta manda el cronómetro; después de recargar, la hora verdadera si se la conoce, o la del teléfono si no.
 */
interface Marca {
  /** reloj.instante() al oírlo; null si es de antes de recargar */
  cuenta: number | null;
  /** Hora del teléfono */
  pared: number;
  /** Hora confirmada por el servidor, o null */
  real: number | null;
  /** Lo que atrasaba el teléfono en ese momento, ms; null si no se sabía */
  atraso: number | null;
}

export class Trueno {
  fase: Fase | null = null;
  relampago: Instante | null = null;
  /** De la más nueva a la más vieja */
  mediciones: Medicion[] = [];
  /** Sobrevive a recargar la página */
  private marca: Marca | null = null;
  private readonly abierta = reloj.instante();
  /** Lo que lee el lector de pantalla. El cronómetro no pasa por acá. */
  anuncio = '';
  private tic: ReturnType<typeof setInterval> | undefined;
  private cumplido = false;

  /**
   * @param temperatura la del aire ahora, °C, o null si falta
   * @param pintar escribe los números que corren, sin volver a dibujar toda la página
   */
  constructor(private readonly cambio: () => void, readonly temperatura: () => number | null, private readonly pintar: (t: Trueno) => void = () => {}) {
    const u = leer(() => localStorage, CLAVE_ULTIMO) as Partial<Marca> | null;
    if (typeof u?.pared === 'number') this.marca = { cuenta: null, pared: u.pared, real: u.real ?? null, atraso: u.atraso ?? null };
    const m = leer(() => sessionStorage, CLAVE_MEDICIONES);
    if (Array.isArray(m)) this.mediciones = m as Medicion[];
    this.cumplido = this.restante() === 0;
    this.andar();
  }

  private pasaron(m: Marca): number {
    if (m.cuenta !== null) return reloj.pasaron(m.cuenta);
    if (m.real !== null && reloj.confirmado) return Math.max(0, reloj.ahora() - m.real);
    const d = Date.now() - m.pared;
    // Una marca del futuro, o hecha sin saber si el teléfono tenía bien la hora: se cuenta desde que se abrió la página
    if (d < 0 || (m.atraso === null && d < ESPERA_MS + CARTEL_MS)) return reloj.pasaron(this.abierta);
    // Atrasaba al marcarlo: hasta que conteste el servidor, puede que lo hayan corregido con la página cerrada
    return Math.max(0, d - Math.max(0, m.atraso ?? 0));
  }
  /** Milisegundos que faltan para los 30 min; 0 = ya pasaron; null = no hay cuenta. */
  restante(): number | null {
    const p = this.marca && this.pasaron(this.marca);
    return p === null || p > ESPERA_MS + CARTEL_MS ? null : restanteEspera(0, p);
  }
  /** Hora del último trueno, ms UTC */
  get ultimo(): number | null {
    return this.marca && Math.round(reloj.ahora() - this.pasaron(this.marca));
  }
  private marcar(m: Marca | null): void {
    this.marca = m;
    escribir(() => localStorage, CLAVE_ULTIMO, m && { pared: m.pared, real: m.real, atraso: m.atraso });
  }
  segundos(): number {
    return this.relampago ? Math.max(0, transcurrido(this.relampago, { fijo: performance.now(), hora: Date.now() }) / 1000) : 0;
  }
  get midiendo(): boolean {
    return this.fase === 'esperando';
  }

  /** @param fijo instante del toque, en el reloj de performance.now() */
  vi(fijo: number): void {
    this.relampago = { fijo, hora: Date.now() - (performance.now() - fijo) };
    this.fase = 'esperando';
    this.avisar('Cronómetro en marcha. Tocá «Oí el trueno» apenas lo escuches.');
  }

  /** Sin relámpago marcado, solo vuelve a empezar la cuenta de 30 minutos. */
  oi(fijo: number): void {
    const demora = performance.now() - fijo, hora = Date.now() - demora;
    if (this.fase === 'esperando' && this.relampago) {
      const ms = transcurrido(this.relampago, { fijo, hora });
      if (ms < REBOTE_MS) return;
      const tC = this.temperatura();
      const m = medirTrueno(0, ms, tC ?? undefined);
      if (!m?.creible) return this.agotar();
      this.fase = 'medido';
      this.mediciones = [{ ...m, hora: reloj.ahora() - demora, tC }, ...this.mediciones].slice(0, MAXIMO);
      escribir(() => sessionStorage, CLAVE_MEDICIONES, this.mediciones);
    } else {
      this.fase = null;
    }
    this.relampago = null;
    this.marcar({ cuenta: reloj.instante(demora), pared: Math.round(hora), real: reloj.confirmado ? Math.round(reloj.ahora() - demora) : null, atraso: reloj.atraso });
    this.cumplido = false;
    // Con medición, el foco va al resultado y el lector lee eso
    this.avisar(this.fase ? '' : 'Trueno anotado. Empezó la cuenta de 30 minutos.');
  }

  /** Cierra el panel. Si se estaba midiendo, descarta la medición. */
  cerrar(): void {
    const midiendo = this.midiendo;
    this.fase = null;
    this.relampago = null;
    this.avisar(midiendo ? 'Medición cancelada.' : '');
  }

  /** Está pegado a «Oí otro trueno»: se borra recién con un segundo toque, dentro de 4 segundos. */
  porBorrar = false;
  pedirBorrar(): void {
    if (this.porBorrar) return this.borrarCuenta();
    this.porBorrar = true;
    setTimeout(() => { this.porBorrar = false; this.cambio(); }, 4000);
    this.cambio();
  }

  borrarCuenta(): void {
    this.porBorrar = false;
    this.marcar(null);
    this.avisar('Cuenta de 30 minutos borrada.');
  }

  private agotar(): void {
    this.fase = 'sin-trueno';
    this.relampago = null;
    this.avisar('');
  }

  private avisar(texto: string): void {
    this.anuncio = texto;
    this.andar();
    this.cambio();
  }

  /** Un reloj rápido mientras se mide, uno por segundo durante la cuenta, ninguno el resto del tiempo. */
  private andar(): void {
    clearInterval(this.tic);
    const cada = this.midiendo ? 100 : this.restante() ? 1000 : 0;
    this.tic = cada ? setInterval(() => this.latido(), cada) : undefined;
  }

  /** Llamar cada tanto: al saberse la hora verdadera, una cuenta que parecía cumplida puede seguir. */
  revisar(): void {
    if (this.restante()) { if (this.cumplido) { this.cumplido = false; this.avisar(''); } }
    else if (!this.midiendo && !this.cumplido && this.restante() === 0) this.latido();
  }

  latido(): void {
    if (this.midiendo && this.segundos() > MAX_SEGUNDOS_CREIBLE) return this.agotar();
    // Marcado antes de saber la hora verdadera: se anota ahora, por si recargan
    if (this.marca && this.marca.cuenta !== null && this.marca.real === null && reloj.confirmado) this.marcar({ ...this.marca, pared: Math.round(Date.now() - this.pasaron(this.marca)), real: this.ultimo, atraso: reloj.atraso });
    if (!this.cumplido && this.restante() === 0) {
      this.cumplido = true;
      return this.avisar('Pasaron 30 minutos desde el último trueno que marcaste. Mirá también los rayos de arriba.');
    }
    this.pintar(this);
  }
}

/** "2,5 km" o "300 m": sin más detalle del que da un dedo en la pantalla. */
export function distancia(km: number): string {
  if (km < 0.95) return `${Math.max(1, Math.round(km * 10)) * 100} m`;
  return `${km.toFixed(km < 9.95 ? 1 : 0).replace('.', ',')} km`;
}
export function margen(m: MedicionTrueno): string {
  const a = m.km - m.errorKm, b = m.km + m.errorKm;
  return a < 0.1 ? `a menos de ${distancia(b)}` : `entre ${distancia(a)} y ${distancia(b)}`;
}
export const kmHasta = (segundos: number, tC: number | null) => (segundos * velocidadSonido(tC ?? undefined)) / 1000;

/** Compara la última medición con las de la media hora anterior. Con tan pocos datos, solo da una pista. */
export function comparar(mediciones: Medicion[]): string | null {
  const [u, ...resto] = mediciones;
  if (!u) return null;
  const antes = resto.filter((m) => u.hora - m.hora < 30 * MIN).slice(0, 3);
  if (!antes.length) return null;
  const km = antes.reduce((s, m) => s + m.km, 0) / antes.length;
  const previos = antes.length > 1 ? 'los anteriores' : 'el anterior';
  const pista = 'Cada rayo cae en un lugar distinto, así que tomalo solo como una pista.';
  if (Math.abs(u.km - km) < Math.max(1, km * 0.2)) return `El último cayó más o menos a la misma distancia que ${previos}. ${pista}`;
  return u.km < km
    ? `El último cayó más cerca que ${previos}: puede que la tormenta se esté acercando. ${pista}`
    : `El último cayó más lejos que ${previos}: puede que se esté alejando, pero el próximo puede caer cerca igual. ${pista}`;
}
