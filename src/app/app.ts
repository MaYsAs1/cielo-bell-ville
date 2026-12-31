import { pedirIR, type CampoIR } from '../fuentes/infrarrojo';
import { indiceHora, pedirPerfil, pedirPronostico, type PerfilGFS, type Pronostico } from '../fuentes/openmeteo';
import { RayosCrudos, rayosPorImagen, type DatosRayos } from '../fuentes/rayos';
import { pedirCorridas, type Corridas } from '../fuentes/corridas';
import { pedirMetar, type InformeMetar } from '../fuentes/metar';
import { verificarHora } from '../fuentes/hora';
import { mensajeDe } from '../fuentes/red';
import { armarCorte, type Corte } from '../nucleo/corte';
import { COBERTURA_MINIMA, evaluar, type EstadoAhora } from '../nucleo/estado';
import { LIMITE_VIEJO, MIN, reloj } from '../nucleo/tiempo';
import { paraEstado, seguir, type NucleoSeguido } from '../nucleo/nucleos';
import { Extras } from './extras';
import { Fuente } from './fuente';
import { Historia } from './historia';

const guardado = (k: string) => {
  try { return localStorage.getItem(k); } catch { return null; }
};
export const recordar = (k: string, v: string) => {
  try { localStorage.setItem(k, v); } catch { /* modo privado */ }
};

/** Cada cuánto se pide lo último de cada fuente. Los rayos, cada minuto. */
export const CADA = 5 * MIN;

/** Hasta dónde llega el mapa más amplio, km */
export const RADIO_IR = 250;

export class App {
  private readonly crudos = new RayosCrudos();
  readonly pronostico: Fuente<Pronostico>;
  readonly rayos: Fuente<DatosRayos>;
  readonly perfil: Fuente<PerfilGFS>;
  readonly ir: Fuente<CampoIR>;
  readonly metar: Fuente<InformeMetar>;
  readonly corridas: Fuente<Corridas>;
  readonly historia: Historia;
  readonly extras: Extras;
  /** Hora elegida en el gráfico de 48 h, como desplazamiento desde la actual */
  horaElegida = 0;
  ahorro = (guardado('ahorro') ?? ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData ? '1' : '0')) === '1';

  /** true mientras los avisos están prendidos: los rayos se piden cada minuto y también en segundo plano */
  vigilando: () => boolean = () => false;

  constructor(readonly cambio: () => void) {
    const app = this;
    this.extras = new Extras(cambio);
    this.historia = new Historia(cambio, () => this.rayos.v?.ventanas ?? []);
    this.pronostico = new Fuente<Pronostico>({
      clave: 'pronostico-2', cada: CADA, hora: (p) => p.pedido,
      pedir: async (listo) => listo(await pedirPronostico()),
    }, cambio);
    this.rayos = new Fuente<DatosRayos>({
      clave: 'rayos', hora: (d) => d.fin,
      get cada() { return app.ahorro && !app.vigilando() ? CADA : MIN; },
      siempre: () => app.vigilando(), avanza: true,
      pedir: async (avance) => {
        const minutos = this.ahorro ? 5 : 30;
        await verificarHora();
        try {
          await this.crudos.actualizar(minutos, avance);
        } catch (e) {
          // La imagen llega 10 a 30 min tarde: con un dato directo reciente solo podría empeorar lo que se sabe
          const hay = this.rayos.v;
          if (hay?.origen === 'crudo' && reloj.ahora() - hay.fin < 10 * MIN) throw e;
          try {
            await rayosPorImagen(minutos, mensajeDe(e), avance);
          } catch (e2) {
            throw hay ? e : e2;
          }
        }
      },
    }, cambio);
    this.perfil = new Fuente<PerfilGFS>({
      clave: 'perfil', cada: CADA, hora: (p) => p.pedido,
      pedir: async (listo) => listo(await pedirPerfil()),
    }, cambio);
    this.ir = new Fuente<CampoIR>({
      clave: 'ir', cada: CADA, hora: (c) => c.t, avanza: true,
      pedir: async (listo) => listo(await pedirIR(null, RADIO_IR, this.ir.v)),
    }, cambio);
    this.metar = new Fuente<InformeMetar>({
      clave: 'metar', cada: CADA, hora: (m) => m.pedido,
      pedir: async (listo) => listo(await pedirMetar()),
    }, cambio);
    this.corridas = new Fuente<Corridas>({
      clave: 'corridas', cada: CADA, hora: (c) => c.pedido,
      pedir: async (listo) => listo(await pedirCorridas()),
    }, cambio);
  }

  /** Ahorro de datos: los rayos se leen cada 5 min y no se baja la media hora anterior */
  ponerAhorro(si: boolean): void {
    this.ahorro = si;
    recordar('ahorro', si ? '1' : '0');
    if (!si) void this.rayos.pedir();
    this.cambio();
  }

  get fuentes(): Fuente<never>[] {
    return [this.rayos, this.pronostico, this.perfil, this.ir, this.metar, this.corridas] as unknown as Fuente<never>[];
  }

  estado(ahora: number): EstadoAhora {
    return evaluar(this.rayos.v, ahora, this.rayos.error ?? undefined, paraEstado(this.nucleos(ahora)));
  }

  /** El perfil corresponde a la hora de la imagen infrarroja, o a la actual si no hay imagen. -1 si no hay uno que sirva. */
  horaPerfil(ahora: number): number {
    const p = this.perfil.v, ir = this.ir.v;
    return p ? indiceHora(p.horas, ir && ahora - ir.t < 2 * 60 * MIN ? ir.t : ahora) : -1;
  }

  /** Los valores actuales, y si de verdad son de ahora. Pasada media hora se muestran como lo que son: los últimos que llegaron. */
  actual(ahora: number): { v: Pronostico['actual']; vigente: boolean } | null {
    const v = this.pronostico.v?.actual;
    return v ? { v, vigente: Math.abs(ahora - v.t) <= LIMITE_VIEJO } : null;
  }

  /** Temperatura y rocío en el suelo, modelados, si el pronóstico es de ahora. */
  suelo(ahora: number): { t: number | null; rocio: number | null } {
    const a = this.pronostico.v?.actual;
    return a && Math.abs(ahora - a.t) < 60 * MIN ? { t: a.temperature_2m, rocio: a.dew_point_2m } : { t: null, rocio: null };
  }

  private memo: { k: unknown[]; v: Corte | null } = { k: [], v: null };

  corte(ahora: number): Corte | null {
    const i = this.horaPerfil(ahora), p = this.perfil.v, s = this.suelo(ahora);
    // Una imagen de más de una hora no sirve para decir qué nube hay ahora
    const ir = this.ir.v && ahora - this.ir.v.t < 60 * MIN ? this.ir.v : null;
    const k = [p, i, s.t, s.rocio, ir];
    if (k.some((x, j) => x !== this.memo.k[j]) || !this.memo.k.length) {
      this.memo = { k, v: p && i >= 0 ? armarCorte(p.niveles[i]!, s.t, s.rocio, ir, p.elevacion) : null };
    }
    return this.memo.v;
  }

  private memoN: { d: DatosRayos | null; v: NucleoSeguido[] } = { d: null, v: [] };

  /** Núcleos de tormenta seguidos en los últimos 30 min. Vacío si el dato es viejo o está incompleto. */
  nucleos(ahora: number): NucleoSeguido[] {
    const d = this.rayos.v;
    if (!d || ahora - d.fin > LIMITE_VIEJO) return [];
    if (this.memoN.d !== d) this.memoN = { d, v: seguir(d.ventanas.filter((v) => v.cobertura >= COBERTURA_MINIMA).map((v) => ({ t: v.fin, celdas: v.celdas }))) };
    return this.memoN.v;
  }

  empezar(): void {
    for (const f of this.fuentes) void f.empezar();
    void this.extras.empezar();
  }

  latido(): void {
    void verificarHora().then(this.cambio);
    for (const f of this.fuentes) f.latido();
    this.extras.latido();
  }

  /** Al volver a la página: lo último de todo, sin esperar a que toque. */
  volver(): void {
    void verificarHora().then(this.cambio);
    for (const f of this.fuentes) f.refrescar();
    this.extras.refrescar();
  }
}
