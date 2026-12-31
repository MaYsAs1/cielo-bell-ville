/**
 * Fuentes de las secciones complementarias. No piden nada hasta que su sección está por entrar en pantalla,
 * y después se renuevan solo mientras la sección sigue cerca.
 */
import { pedirAire, pedirClima, pedirEnsamble, pedirModelos, type Aire, type Clima, type Ensamble, type Modelos } from '../fuentes/extras';
import { ErrorFuente } from '../fuentes/red';
import { HORA, MIN, reloj } from '../nucleo/tiempo';
import { Espera, Fuente } from './fuente';

export type SeccionExtra = 'modelos' | 'ensamble' | 'normal' | 'aire' | 'sol';

/** A qué distancia de la pantalla empieza a pedir */
const ANTICIPO = '500px 0px';

/** Como las demás, pero solo mientras se están mirando */
const RENUEVA = 5 * MIN;

interface Turno { f: Fuente<unknown>; cada: number; fallas: number; espera: Espera }

export class Extras {
  readonly modelos: Fuente<Modelos>;
  readonly ensamble: Fuente<Ensamble>;
  readonly aire: Fuente<Aire>;
  readonly clima: Fuente<Clima>;

  /** Lo que se está leyendo en cada gráfico */
  horaModelos = 0;
  diaEnsamble = 0;
  /** null: ahora */
  momentoSol: number | null = null;

  private readonly turnos = new Map<Fuente<unknown>, Turno>();
  private readonly cerca = new Set<SeccionExtra>();
  private readonly anchos = new Map<SeccionExtra, number>();
  private readonly vistas = new WeakSet<Element>();
  private readonly usa: Record<SeccionExtra, Fuente<unknown>[]>;
  private lista = false;
  private mira: IntersectionObserver | null = null;
  private mide: ResizeObserver | null = null;

  constructor(readonly cambio: () => void) {
    this.modelos = this.crear('extras-modelos-1', RENUEVA, (d) => d.pedido, pedirModelos);
    this.ensamble = this.crear('extras-ensamble-1', RENUEVA, (d) => d.pedido, pedirEnsamble);
    this.aire = this.crear('extras-aire-1', RENUEVA, (d) => d.pedido, pedirAire);
    // No cambia: alcanza con leerlo una vez por visita
    this.clima = this.crear('extras-clima-1', Infinity, () => 0, pedirClima);
    this.usa = {
      modelos: [this.modelos], ensamble: [this.ensamble], normal: [this.clima], aire: [this.aire], sol: [this.aire],
    } as unknown as Record<SeccionExtra, Fuente<unknown>[]>;
  }

  private crear<T>(clave: string, cada: number, hora: (v: T) => number, traer: () => Promise<T>): Fuente<T> {
    const turno = { cada, fallas: 0, espera: new Espera() } as Turno;
    const f = new Fuente<T>({
      clave, cada, hora, aMano: true,
      pedir: async (listo) => {
        try {
          listo(await traer());
          turno.fallas = 0;
          turno.espera.poner(cada);
        } catch (e) {
          // Espera creciente: 1, 2, 4… minutos, o lo que pida la fuente si avisa
          const espera = Math.min(cada, MIN * 2 ** turno.fallas++, HORA);
          turno.espera.poner(Math.max(espera, (e instanceof ErrorFuente && e.reintentarEn) || 0));
          throw e;
        }
      },
    }, this.cambio);
    turno.f = f as unknown as Fuente<unknown>;
    this.turnos.set(turno.f, turno);
    return f;
  }

  get fuentes(): Fuente<unknown>[] {
    return [...this.turnos.keys()];
  }

  /** Recupera las copias guardadas. Todavía no pide nada. */
  async empezar(): Promise<void> {
    await Promise.all(this.fuentes.map((f) => f.empezar()));
    for (const t of this.turnos.values()) {
      // Una copia reciente vale: no se vuelve a pedir hasta que venza
      if (t.f.copia && t.f.hora !== null && t.cada !== Infinity) t.espera.poner(Math.min(t.cada, t.f.hora + t.cada - reloj.ahora()));
    }
    window.addEventListener('online', () => {
      for (const t of this.turnos.values()) if (t.f.error) t.espera.poner(0);
      this.latido();
    });
    this.lista = true;
    this.latido();
  }

  /** Se llama seguido; pide solo lo que está cerca de la pantalla y ya venció. */
  latido(): void {
    if (!this.lista || document.hidden) return;
    for (const s of this.cerca) for (const f of this.usa[s]) {
      const t = this.turnos.get(f)!;
      if (!f.pidiendo && t.espera.cumplida) void f.pedir();
    }
  }

  /** Al volver a la página: lo que se está mirando se pide de nuevo. */
  refrescar(): void {
    for (const s of this.cerca) for (const f of this.usa[s]) {
      const t = this.turnos.get(f)!;
      if (t.cada !== Infinity && !t.fallas) t.espera.poner(0);
    }
    this.latido();
  }

  /** Se llama después de cada dibujo: empieza a seguir las secciones marcadas con data-extra que todavía no seguía. */
  observar(raiz: ParentNode): void {
    for (const el of raiz.querySelectorAll<HTMLElement>('[data-extra]')) {
      if (this.vistas.has(el)) continue;
      this.vistas.add(el);
      const s = el.dataset.extra as SeccionExtra;
      this.mide ??= new ResizeObserver((e) => { for (const x of e) this.medir(x.target as HTMLElement); });
      this.mide.observe(el);
      if (typeof IntersectionObserver === 'undefined') { this.cerca.add(s); this.latido(); continue; }
      this.mira ??= new IntersectionObserver((e) => {
        for (const x of e) {
          const q = (x.target as HTMLElement).dataset.extra as SeccionExtra;
          if (x.isIntersecting) this.cerca.add(q);
          else this.cerca.delete(q);
        }
        this.latido();
      }, { rootMargin: ANTICIPO });
      this.mira.observe(el);
    }
  }

  private medir(el: HTMLElement): void {
    const c = getComputedStyle(el);
    const w = Math.floor(el.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight));
    const s = el.dataset.extra as SeccionExtra;
    if (w > 0 && w !== this.anchos.get(s)) { this.anchos.set(s, w); this.cambio(); }
  }

  /** Ancho útil de la sección en píxeles; 0 hasta que se mide. */
  ancho(s: SeccionExtra): number {
    return this.anchos.get(s) ?? 0;
  }
}
