/** Las últimas 2 horas para la animación del mapa. Se baja solo cuando la piden: son varios MB. */
import { pedirIR, type CampoIR } from '../fuentes/infrarrojo';
import { LARGO_VENTANA, historiaPorImagen, type Ventana } from '../fuentes/rayos';
import { porTandas } from '../fuentes/red';
import { MIN } from '../nucleo/tiempo';
import { COBERTURA_MINIMA } from '../nucleo/estado';

export const LARGO = 120 * MIN;
const CADA_IR = 10 * MIN;

/** Un instante de la animación */
export interface Cuadro {
  t: number;
  ir: CampoIR | null;
  /** Ventanas de rayos de los 30 min anteriores a `t`, de la más nueva a la más vieja */
  rayos: Ventana[];
  /** Falta la ventana de rayos de este instante */
  sinRayos: boolean;
}

export class Historia {
  estado: 'nada' | 'cargando' | 'lista' = 'nada';
  hechas = 0;
  total = 0;
  fin = 0;
  private ventanas: Ventana[] = [];
  /** Las que la página ya tenía al cargar. Copiadas: las del vivo siguen de largo y vaciarían los últimos cuadros */
  private vivas: Ventana[] = [];
  private campos: CampoIR[] = [];
  private faltanIR: number[] = [];

  /** @param vivo ventanas de los últimos 30 min que ya tiene la página */
  constructor(private readonly cambio: () => void, private readonly vivo: () => Ventana[]) {}

  async cargar(fin: number, ultimaIR: CampoIR | null, radioKm: number): Promise<void> {
    if (this.estado === 'cargando') return;
    this.estado = 'cargando';
    this.fin = fin;
    this.hechas = 0;
    const desde = fin - LARGO - 30 * MIN;
    // Lo que ya está bajado no se vuelve a pedir
    this.ventanas = this.ventanas.filter((v) => v.inicio >= desde && v.cobertura >= COBERTURA_MINIMA);
    this.campos = this.campos.filter((c) => c.t >= desde);
    if (ultimaIR && !this.campos.some((c) => c.t === ultimaIR.t)) this.campos.push(ultimaIR);
    // Con ahorro de datos el vivo tiene solo los últimos minutos: el resto también hay que bajarlo
    this.vivas = this.vivo().filter((q) => q.fin <= fin + MIN && q.fin > fin - 30 * MIN && q.cobertura > 0);
    let masVieja = fin;
    for (const q of this.vivas) if (Math.abs(q.fin - masVieja) < 2 * MIN) masVieja = q.inicio; else break;
    this.vivas = this.vivas.filter((q) => q.inicio >= masVieja);
    // Las imágenes de NOAA empiezan en minutos terminados en 1 o 6
    const inicios: number[] = [];
    for (let t = Math.floor((masVieja - MIN) / LARGO_VENTANA) * LARGO_VENTANA + MIN; t >= desde; t -= LARGO_VENTANA) {
      if (t + LARGO_VENTANA <= masVieja + 2 * MIN && !this.ventanas.some((v) => Math.abs(v.inicio - t) < MIN)) inicios.push(t);
    }
    const ultima = ultimaIR?.t ?? Math.floor((fin - 20 * MIN) / CADA_IR) * CADA_IR;
    const irs: number[] = [];
    for (let t = ultima; t >= fin - LARGO - CADA_IR; t -= CADA_IR) if (!this.campos.some((c) => c.t === t)) irs.push(t);
    this.total = inicios.length + irs.length;
    this.faltanIR = [];
    this.cambio();
    const una = () => { this.hechas++; this.cambio(); };
    await Promise.all([
      historiaPorImagen(inicios, (v) => { this.ventanas.push(v); una(); }),
      porTandas(irs, 2, async (t) => {
        try { this.campos.push(await pedirIR(t, radioKm)); } catch { this.faltanIR.push(t); }
        una();
      }),
    ]);
    this.campos.sort((a, b) => b.t - a.t);
    this.estado = 'lista';
    this.cambio();
  }

  /** Lo bajado para la animación más lo que ya está en vivo, sin superponer */
  private todas(): Ventana[] {
    const v = this.vivas, masVieja = Math.min(Infinity, ...v.map((q) => q.inicio));
    return [...v, ...this.ventanas.filter((q) => q.fin <= masVieja + 2 * MIN)].sort((a, b) => b.fin - a.fin);
  }

  get faltantes(): { ir: number[]; rayos: number[] } {
    return { ir: [...this.faltanIR].sort(), rayos: this.tiempos.filter((t) => this.cuadro(t).sinRayos) };
  }

  /** Cuadros cada 5 min, del más viejo al más nuevo */
  get tiempos(): number[] {
    const out: number[] = [];
    for (let t = this.fin - LARGO; t <= this.fin; t += LARGO_VENTANA) out.push(t);
    return out;
  }

  cuadro(t: number): Cuadro {
    const rayos = this.todas().filter((v) => v.fin <= t + 90_000 && v.fin > t - 30 * MIN + 90_000);
    const actual = rayos.find((v) => t - v.fin < 5 * MIN);
    // La imagen infrarroja más nueva que ya existía en ese momento, si no tiene más de 25 min
    const ir = this.campos.find((c) => c.t <= t && t - c.t <= 25 * MIN) ?? null;
    return { t, ir, rayos, sinRayos: !actual || actual.cobertura < COBERTURA_MINIMA };
  }
}
