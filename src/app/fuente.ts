/** Una fuente de datos: pide sola, reintenta con espera creciente, guarda la última copia y recuerda el error. */
import { guardar, recuperar } from '../fuentes/guardado';
import { ErrorFuente, mensajeDe } from '../fuentes/red';
import { MIN } from '../nucleo/tiempo';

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
  private proximo = 0;
  private activa = false;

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
    if (!this.activa || this.pidiendo || Date.now() < this.proximo) return;
    if (document.hidden && !this.o.siempre?.()) return;
    void this.pedir();
  }

  async pedir(): Promise<void> {
    if (this.pidiendo) return;
    this.pidiendo = true;
    this.cambio();
    try {
      await this.o.pedir((v) => {
        this.v = v;
        this.hora = this.o.hora(v);
        this.copia = false;
        this.error = null;
        this.cambio();
      });
      this.fallas = 0;
      this.proximo = Date.now() + this.o.cada;
      if (this.v !== null) void guardar(this.o.clave, this.v);
    } catch (e) {
      this.error = mensajeDe(e);
      this.fallas++;
      const espera = Math.min(this.o.cada * 2, MIN * 2 ** (this.fallas - 1));
      this.proximo = Date.now() + Math.max(espera, (e instanceof ErrorFuente && e.reintentarEn) || 0);
      if (!(e instanceof ErrorFuente)) console.error(this.o.clave, e);
    } finally {
      this.pidiendo = false;
      this.cambio();
    }
  }
}
