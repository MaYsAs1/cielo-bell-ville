/** Una fuente de datos: pide sola, reintenta con espera creciente, guarda la última copia y recuerda el error. */
import { guardar, recuperar } from '../fuentes/guardado';
import { ErrorFuente, mensajeDe } from '../fuentes/red';
import { MIN } from '../nucleo/tiempo';

/**
 * Cuándo toca volver a pedir. Mira dos relojes: el que no salta se frena con el teléfono dormido,
 * y el de la hora puede corregirse para atrás y dejar la espera en el futuro.
 */
export class Espera {
  private fijo = 0;
  private hora = 0;
  poner(ms: number): void {
    this.fijo = performance.now() + ms;
    this.hora = Date.now() + ms;
  }
  get cumplida(): boolean {
    return performance.now() >= this.fijo || Date.now() >= this.hora;
  }
}

/** Entre un pedido y el siguiente, como mínimo */
const DESCANSO = 30_000;

export interface Lectura<T> {
  v: T | null;
  /** Hora del dato (no del pedido), ms UTC */
  hora: number | null;
  error: string | null;
  pidiendo: boolean;
  /** true si es la copia guardada en el teléfono y todavía no llegó nada nuevo */
  copia: boolean;
}

export interface Opciones<T> {
  clave: string;
  /** Cada cuánto se vuelve a pedir, ms */
  cada: number;
  hora: (v: T) => number;
  /** Puede llamar a `avance` varias veces: por ejemplo, primero lo urgente y después la historia. */
  pedir: (avance: (v: T) => void) => Promise<void>;
  /** Si es true no se pide sola: hay que llamar a `pedir()`. */
  aMano?: boolean;
  /** Si es true, un dato más viejo que el que ya hay no lo reemplaza: se informa como falla */
  avanza?: boolean;
  /** Se pide aunque la página esté en segundo plano */
  siempre?: () => boolean;
}

export class Fuente<T> implements Lectura<T> {
  v: T | null = null;
  hora: number | null = null;
  error: string | null = null;
  pidiendo = false;
  copia = false;
  private fallas = 0;
  private readonly espera = new Espera();
  private activa = false;
  /** Cuándo se pidió por última vez, para no repetir el pedido si se entra y se sale de la página */
  private readonly descanso = new Espera();

  constructor(private readonly o: Opciones<T>, private readonly cambio: () => void) {}

  async empezar(): Promise<void> {
    const g = await recuperar<T>(this.o.clave);
    if (g && this.v === null) {
      try {
        this.hora = this.o.hora(g.v);
        this.v = g.v;
        this.copia = true;
      } catch {
        // Copia de una versión vieja de la página: se ignora
      }
    }
    this.activa = !this.o.aMano;
    this.cambio();
    this.latido();
  }

  /** Se llama seguido; pide solo cuando toca. */
  latido(): void {
    if (!this.activa || this.pidiendo || !this.espera.cumplida) return;
    if (document.hidden && !this.o.siempre?.()) return;
    void this.pedir();
  }

  /** Pide ya, aunque no toque: es lo que pasa al volver a la página. No insiste si recién se pidió o si la fuente dijo que esperemos. */
  refrescar(): void {
    if (this.activa && !this.pidiendo && this.descanso.cumplida) void this.pedir();
  }

  async pedir(): Promise<void> {
    if (this.pidiendo) return;
    this.pidiendo = true;
    this.descanso.poner(DESCANSO);
    this.cambio();
    try {
      await this.o.pedir((v) => {
        const hora = this.o.hora(v);
        if (this.o.avanza && this.hora !== null && hora < this.hora) throw new ErrorFuente('Lo que llegó es más viejo que lo que ya había.');
        this.v = v;
        this.hora = hora;
        this.copia = false;
        this.error = null;
        this.cambio();
      });
      this.fallas = 0;
      this.espera.poner(this.o.cada);
      if (this.v !== null) void guardar(this.o.clave, this.v);
    } catch (e) {
      this.error = mensajeDe(e);
      this.fallas++;
      const espera = Math.min(this.o.cada, MIN * 2 ** (this.fallas - 1)), pidio = (e instanceof ErrorFuente && e.reintentarEn) || 0;
      this.espera.poner(Math.max(espera, pidio));
      if (pidio) this.descanso.poner(pidio);
      if (!(e instanceof ErrorFuente)) console.error(this.o.clave, e);
    } finally {
      this.pidiendo = false;
      this.cambio();
    }
  }
}
