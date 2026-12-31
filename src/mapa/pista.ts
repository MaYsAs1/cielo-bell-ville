/** Algo del mapa que cambia con la hora. Baja lo nuevo sin mostrarlo y cambia recién cuando está, así nunca queda un hueco en el medio. */
import type * as ml from 'maplibre-gl';
import { olvidar, registro, type Registro } from './mosaicos';

export interface Cuadro { fuente: string; t: number; url: string; listo: boolean; registro: Registro }
export interface Hora { t: number; url: string }

let serie = 0;
export const DE_PISTA = 'cuadro-';

export class Pista {
  private cuadros = new Map<string, Cuadro & { capas: string[] }>();
  private aLaVista: string | null = null;
  private pedido: Hora | null = null;

  /**
   * `armar` agrega la fuente con ese nombre y sus capas, sin que se vean, y devuelve las capas.
   * `pintar` las muestra o las esconde: esconder es dejarlas transparentes, porque si no MapLibre no las baja.
   */
  constructor(private readonly mapa: ml.Map, private readonly armar: (fuente: string, url: string) => string[], private readonly pintar: (capas: string[], ver: boolean) => void,
    /** A lo que se pidió le faltan pedazos. Si devuelve verdadero, no se muestra: va a venir otra hora */
    private readonly alFaltar: (t: number) => boolean = () => false) {}

  /** Muestra eso apenas esté bajado. Mientras tanto sigue lo que estaba, y lo que ya no hace falta se corta. */
  mostrar(h: Hora, conservar: readonly string[] = []): void {
    this.pedido = h;
    for (const k of [...this.cuadros.keys()]) if (k !== h.url && k !== this.aLaVista && !conservar.includes(k)) this.sacar(k);
    this.preparar(h);
  }

  preparar({ t, url }: Hora): void {
    if (this.cuadros.has(url)) return;
    const fuente = `${DE_PISTA}${++serie}`;
    this.cuadros.set(url, { fuente, t, url, listo: false, registro: registro(fuente), capas: this.armar(fuente, url) });
  }

  private sacar(url: string): void {
    const q = this.cuadros.get(url);
    if (!q) return;
    for (const c of q.capas) this.mapa.removeLayer(c);
    this.mapa.removeSource(q.fuente); // corta lo que estuviera bajando
    olvidar(q.fuente);
    this.cuadros.delete(url);
  }

  cuadro(url: string): Cuadro | null { return this.cuadros.get(url) ?? null; }
  get visto(): Cuadro | null { return this.aLaVista === null ? null : this.cuadros.get(this.aLaVista) ?? null; }
  get esperando(): boolean { return this.pedido !== null && !this.cuadros.get(this.pedido.url)?.listo; }
  get hay(): boolean { return this.cuadros.size > 0; }

  /** Se fija qué terminó de bajar. Devuelve si cambió algo. */
  revisar(): boolean {
    let cambio = false;
    for (const q of this.cuadros.values()) if (!q.listo && this.mapa.getSource(q.fuente) && this.mapa.isSourceLoaded(q.fuente)) q.listo = cambio = true;
    const q = this.pedido && this.cuadros.get(this.pedido.url);
    if (q?.listo && !(q.registro.faltan && this.alFaltar(q.t)) && q.url !== this.aLaVista) {
      this.aLaVista = q.url;
      this.repintar();
      cambio = true;
    }
    return cambio;
  }

  repintar(): void { for (const [k, q] of this.cuadros) this.pintar(q.capas, k === this.aLaVista); }

  /** Vuelve a pedir lo que está a la vista, después de una falla */
  reintentar(): void {
    const h = this.pedido;
    if (!h) return;
    this.sacar(h.url);
    if (this.aLaVista === h.url) this.aLaVista = null;
    this.mostrar(h);
  }

  /** Deja solo lo que se ve y lo que se está esperando */
  soltar(): void { for (const k of [...this.cuadros.keys()]) if (k !== this.aLaVista && k !== this.pedido?.url) this.sacar(k); }
  vaciar(): void { for (const k of [...this.cuadros.keys()]) this.sacar(k); this.aLaVista = null; this.pedido = null; }
  /** El mapa ya no existe: solo queda olvidar las cuentas */
  olvidar(): void { for (const q of this.cuadros.values()) olvidar(q.fuente); this.cuadros.clear(); }
}
