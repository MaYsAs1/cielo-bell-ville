import { pedirPronostico, type Pronostico } from '../fuentes/openmeteo';
import { RayosCrudos, rayosPorImagen, type DatosRayos } from '../fuentes/rayos';
import { mensajeDe } from '../fuentes/red';
import { evaluar, type EstadoAhora } from '../nucleo/estado';
import { MIN } from '../nucleo/tiempo';
import { Fuente } from './fuente';

const guardado = (k: string) => {
  try { return localStorage.getItem(k); } catch { return null; }
};
export const recordar = (k: string, v: string) => {
  try { localStorage.setItem(k, v); } catch { /* modo privado */ }
};

export class App {
  private readonly crudos = new RayosCrudos();
  readonly pronostico: Fuente<Pronostico>;
  readonly rayos: Fuente<DatosRayos>;
  /** Hora elegida en el gráfico de 48 h, como desplazamiento desde la actual */
  horaElegida = 0;
  ahorro = (guardado('ahorro') ?? ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData ? '1' : '0')) === '1';

  constructor(readonly cambio: () => void) {
    this.pronostico = new Fuente<Pronostico>({
      clave: 'pronostico', cada: 15 * MIN, hora: (p) => p.pedido,
      pedir: async (listo) => listo(await pedirPronostico()),
    }, cambio);
    this.rayos = new Fuente<DatosRayos>({
      clave: 'rayos', cada: MIN, hora: (d) => d.fin,
      pedir: async (avance) => {
        const minutos = this.ahorro ? 5 : 30;
        try {
          await this.crudos.actualizar(minutos, avance);
        } catch (e) {
          await rayosPorImagen(minutos, mensajeDe(e), avance);
        }
      },
    }, cambio);
  }

  get fuentes(): Fuente<never>[] {
    return [this.rayos, this.pronostico] as unknown as Fuente<never>[];
  }

  estado(ahora: number): EstadoAhora {
    return evaluar(this.rayos.v, ahora, this.rayos.error ?? undefined);
  }

  empezar(): void {
    for (const f of this.fuentes) void f.empezar();
  }

  latido(): void {
    for (const f of this.fuentes) f.latido();
  }
}
