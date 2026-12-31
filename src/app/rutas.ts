/**
 * Las direcciones de la página. Cada sección tiene la suya, de verdad: al armar la versión final, herramientas/cascara.ts
 * deja un index.html en cada una, así abren bien desde un enlace también en GitHub Pages, que no sabe de rutas.
 */
export const RUTAS = [
  { id: 'ahora', camino: '', titulo: 'Ahora', menu: 'ahora' },
  { id: 'mapa', camino: 'mapa/', titulo: 'Mapa', menu: 'mapa' },
  { id: 'radar', camino: 'mapa/radar/', titulo: 'Radar Argentina', menu: 'mapa', padre: 'mapa' },
  { id: 'pronostico', camino: 'pronostico/', titulo: 'Pronóstico', menu: 'pronostico' },
  { id: 'modelos', camino: 'pronostico/modelos/', titulo: 'Comparar modelos', menu: 'pronostico', padre: 'pronostico' },
  { id: 'rango', camino: 'pronostico/rango/', titulo: 'Rango probable', menu: 'pronostico', padre: 'pronostico' },
  { id: 'normal', camino: 'pronostico/normal/', titulo: 'Lo normal para la fecha', menu: 'pronostico', padre: 'pronostico' },
  { id: 'tormentas', camino: 'tormentas/', titulo: 'Tormentas', menu: 'tormentas' },
  { id: 'mas', camino: 'mas/', titulo: 'Más', menu: 'mas' },
  { id: 'sol', camino: 'mas/sol/', titulo: 'Sol, UV y luna', menu: 'mas', padre: 'mas' },
  { id: 'aire', camino: 'mas/aire/', titulo: 'Aire', menu: 'mas', padre: 'mas' },
] as const satisfies readonly { id: string; camino: string; titulo: string; menu: string; padre?: string }[];

export type Ruta = (typeof RUTAS)[number];
export type IdRuta = Ruta['id'];
export type IdMenu = Ruta['menu'];
export const MENU: readonly IdMenu[] = ['ahora', 'mapa', 'pronostico', 'tormentas', 'mas'];

const porId = new Map<string, Ruta>(RUTAS.map((r) => [r.id, r]));
export const ruta = (id: IdRuta): Ruta => porId.get(id)!;

/** De la dirección del navegador a la sección. null: esa dirección no existe. */
export function leerRuta(pathname: string, base: string): Ruta | null {
  if (!`${pathname}/`.startsWith(base)) return null;
  const camino = pathname.slice(base.length).replace(/index\.html$/, '').replace(/([^/])$/, '$1/');
  return RUTAS.find((r) => r.camino === camino) ?? null;
}

interface EstadoHistoria { k?: number; de?: string }

/** Cambia de sección sin recargar. El botón de volver del teléfono anda porque cada paso queda en el historial del navegador. */
export class Rutas {
  actual: Ruta | null;
  private k: number;
  /** Hasta dónde se había bajado en cada paso del historial */
  private readonly alturas = new Map<number, number>();
  private readonly base = import.meta.env.BASE_URL;

  /** @param cambio se llama con la sección ya cambiada; tiene que dibujar en el momento */
  constructor(private readonly cambio: () => void) {
    this.actual = leerRuta(location.pathname, this.base);
    const e = (history.state ?? {}) as EstadoHistoria;
    this.k = e.k ?? Date.now();
    if (e.k === undefined) history.replaceState({ k: this.k } satisfies EstadoHistoria, '');
    history.scrollRestoration = 'manual';
    const y = Number(leer(`y${this.k}`));
    if (y) this.alturas.set(this.k, y);
    window.addEventListener('scroll', () => this.alturas.set(this.k, scrollY), { passive: true });
    window.addEventListener('pagehide', () => { try { sessionStorage.setItem(`y${this.k}`, String(Math.round(scrollY))); } catch { /* modo privado */ } });
    window.addEventListener('popstate', (ev) => this.llegar(((ev.state ?? {}) as EstadoHistoria).k ?? 0));
    document.addEventListener('click', (ev) => this.alTocar(ev));
  }

  href(id: IdRuta, consulta = ''): string {
    return this.base + ruta(id).camino + consulta;
  }

  ir(id: IdRuta, consulta = ''): void {
    this.empujar(this.href(id, consulta));
  }

  /** A la sección de arriba. Si se vino de ahí, es lo mismo que volver, y queda en el mismo lugar. */
  subir(id: IdRuta): void {
    if ((history.state as EstadoHistoria | null)?.de === this.href(id)) history.back();
    else this.ir(id);
  }

  /** Cambia lo que va después del «?» sin agregar pasos al historial */
  consulta(q: string): void {
    if (location.search !== q) history.replaceState(history.state, '', location.pathname + q);
  }

  /** Vuelve a donde se había dejado. Se llama con la página ya dibujada. */
  restaurar(): void {
    scrollTo(0, this.alturas.get(this.k) ?? 0);
  }

  private empujar(url: string): void {
    const de = location.pathname;
    this.alturas.set(this.k, scrollY);
    const k = Date.now();
    history.pushState({ k, de } satisfies EstadoHistoria, '', url);
    this.llegar(k);
  }

  private llegar(k: number): void {
    this.k = k;
    this.actual = leerRuta(location.pathname, this.base);
    this.cambio();
  }

  private alTocar(ev: MouseEvent): void {
    if (ev.defaultPrevented || ev.button || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
    const a = (ev.target as Element | null)?.closest?.('a');
    if (!a || a.target || a.hasAttribute('download') || a.origin !== location.origin) return;
    const r = leerRuta(a.pathname, this.base);
    if (!r || (a.hash && a.pathname === location.pathname)) return;
    ev.preventDefault();
    if (a.dataset.subir !== undefined) return this.subir(r.id);
    // Tocar la sección en la que ya se está: arriba de todo
    if (r === this.actual && !a.search) return scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    this.empujar(a.pathname + a.search);
  }
}

function leer(k: string): string | null {
  try { return sessionStorage.getItem(k); } catch { return null; }
}
