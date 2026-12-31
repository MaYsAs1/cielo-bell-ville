/** Repetición de la tormenta del 30/12/2026, de 00:00 a 03:00 hora local, con los datos guardados en la página. */
import type { CampoIR } from '../fuentes/infrarrojo';
import { LARGO_VENTANA, type DatosRayos, type Ventana } from '../fuentes/rayos';
import { mensajeDe, pedir, pedirJSON, propia } from '../fuentes/red';
import { evaluar, type EstadoAhora } from '../nucleo/estado';
import { dePlano } from '../nucleo/geo';
import { RADIO_DETECCION_KM } from '../nucleo/glm';
import { paraEstado, seguir, type NucleoSeguido } from '../nucleo/nucleos';
import { MIN } from '../nucleo/tiempo';

interface Archivo {
  ir: { x0: number; y0: number; w: number; h: number; horas: number[] };
  cuadros: { t: number; km: number | null; rumbo: number | null; realKm: number | null; celdas: string }[];
}
export interface Punto { t: number; km: number | null; realKm: number | null }

export const DESDE = Date.UTC(2026, 11, 30, 3, 0);
export const HASTA = Date.UTC(2026, 11, 30, 6, 0);

export class Repeticion {
  estado: 'nada' | 'cargando' | 'lista' = 'nada';
  error: string | null = null;
  serie: Punto[] = [];
  faltaIR = 0;
  private ventanas: Ventana[] = [];
  private campos: CampoIR[] = [];

  constructor(private readonly cambio: () => void) {}

  async cargar(): Promise<void> {
    if (this.estado !== 'nada') return;
    this.estado = 'cargando';
    this.error = null;
    this.cambio();
    try {
      const a = await pedirJSON<Archivo>(propia('repeticion/datos.json'));
      // El nombre de la imagen es el inicio de sus 5 minutos
      this.ventanas = a.cuadros.map((c) => {
        const b = Uint8Array.from(atob(c.celdas), (q) => q.charCodeAt(0)), v = new Int16Array(b.buffer);
        const celdas = Array.from({ length: v.length / 2 }, (_, i) => ({ e: v[i * 2]! / 10, n: v[i * 2 + 1]! / 10, peso: 1 }));
        const r = ((c.rumbo ?? 0) * Math.PI) / 180;
        return { inicio: c.t, fin: c.t + LARGO_VENTANA, celdas, cobertura: 1, cercano: c.km === null || c.rumbo === null ? null : { km: c.km, rumbo: c.rumbo, punto: dePlano(c.km * Math.sin(r), c.km * Math.cos(r)) } };
      }).sort((x, y) => y.fin - x.fin);
      this.serie = a.cuadros.map((c) => ({ t: c.t + LARGO_VENTANA, km: c.km, realKm: c.realKm })).filter((c) => c.t >= DESDE && c.t <= HASTA + LARGO_VENTANA);
      const campos = await Promise.all(a.ir.horas.map((t) => campo(a.ir, t).catch(() => null)));
      this.campos = campos.filter((c) => c !== null).sort((x, y) => y.t - x.t);
      this.faltaIR = campos.length - this.campos.length;
      this.estado = 'lista';
    } catch (e) {
      this.error = mensajeDe(e);
      this.estado = 'nada';
    }
    this.cambio();
  }

  get tiempos(): number[] {
    return this.serie.map((s) => s.t);
  }

  cuadro(t: number) {
    const rayos = this.ventanas.filter((v) => v.fin <= t && v.fin > t - 30 * MIN);
    return { t, ir: this.campos.find((c) => c.t <= t) ?? null, rayos, sinRayos: rayos[0]?.fin !== t };
  }

  private memo: { t: number; v: { estado: EstadoAhora; nucleos: NucleoSeguido[] } } | null = null;

  /** Lo que la página habría dicho en ese momento con el dato recién llegado. */
  lectura(t: number): { estado: EstadoAhora; nucleos: NucleoSeguido[] } {
    if (this.memo?.t === t) return this.memo.v;
    const ventanas = this.cuadro(t).rayos;
    const d: DatosRayos = { origen: 'imagen', fin: t, ventanas, radioKm: RADIO_DETECCION_KM };
    const nucleos = seguir(ventanas.map((q) => ({ t: q.fin, celdas: q.celdas })));
    const v = { estado: evaluar(ventanas.length ? d : null, t, undefined, paraEstado(nucleos)), nucleos };
    this.memo = { t, v };
    return v;
  }
}

async function campo(g: Archivo['ir'], t: number): Promise<CampoIR> {
  const r = await pedir(propia(`repeticion/ir_${new Date(t).toISOString().slice(11, 16).replace(':', '')}.png`));
  const bmp = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = new OffscreenCanvas(g.w, g.h).getContext('2d', { willReadFrequently: true })!;
  c.drawImage(bmp, 0, 0);
  bmp.close();
  const px = c.getImageData(0, 0, g.w, g.h).data;
  return { t, x0: g.x0, y0: g.y0, w: g.w, h: g.h, temp: Float32Array.from({ length: g.w * g.h }, (_, i) => (px[i * 4]! ? px[i * 4]! / 2 - 100 : NaN)) };
}
