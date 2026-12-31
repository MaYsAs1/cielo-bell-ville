/** Rayos de un rato atrás, para mirar el mapa en el pasado. Se bajan solo cuando se mira esa hora: cada 5 minutos son unos 400 KB. */
import { LARGO_VENTANA, historiaPorImagen, type DatosRayos, type Ventana } from '../fuentes/rayos';
import { COBERTURA_MINIMA } from '../nucleo/estado';
import { LIMITE_VIEJO, MIN, edadTexto } from '../nucleo/tiempo';

/** Lo que se vio en los minutos que terminan en una hora dada */
export interface Rato {
  /** De la más nueva a la más vieja, solo las que llegaron */
  ventanas: Ventana[];
  inicio: number | null; fin: number | null;
  /** Qué falta. Con cualquier cosa que falte, no ver rayos no quiere decir que no haya habido. */
  falta: null | 'parte' | 'todo';
  motivo: string | null;
  cargando: boolean;
}
/** Las imágenes de NOAA empiezan en minutos terminados en 1 o en 6: nunca coinciden justo con la hora que se mira */
const JUEGO = 90_000;
/** Una imagen que no llegó no se vuelve a pedir enseguida */
const DESCANSO = MIN;

const armar = (ventanas: Ventana[], entero: boolean, motivo: string | null, cargando = false): Rato => ({
  ventanas, inicio: ventanas.at(-1)?.inicio ?? null, fin: ventanas[0]?.fin ?? null,
  falta: !ventanas.length ? 'todo' : entero ? null : 'parte', motivo, cargando,
});

/** Los rayos de ahora: los 30 minutos que terminan en el último dato. */
export function ratoVivo(d: DatosRayos | null, error: string | null, pidiendo: boolean, ahora: number): Rato {
  if (!d) return armar([], false, error, pidiendo && !error);
  if (ahora - d.fin > LIMITE_VIEJO) return armar([], false, `El último dato es de ${edadTexto(d.fin, ahora)}.`);
  const v = d.ventanas.filter((w) => w.cobertura > 0 && d.fin - w.inicio <= 30 * MIN + JUEGO);
  const entero = v.length >= 6 && v.every((w) => w.cobertura >= COBERTURA_MINIMA);
  return armar(v, entero, v.length ? null : error, pidiendo && !entero);
}

export class Historia {
  private bajadas = new Map<number, { v: Ventana; pedida: number }>();
  private enCamino = new Set<number>();

  /** @param vivo lo último que ya tiene la página, para no volver a bajarlo */
  constructor(private readonly cambio: () => void, private readonly vivo: () => DatosRayos | null, private readonly traer = historiaPorImagen) {}

  /** Las ventanas en vivo que sirven para esa hora, y los inicios de las imágenes que completan el resto */
  private partes(t: number, minutos: number): { vivas: Ventana[]; inicios: number[] } {
    const adentro = (fin: number) => fin <= t + JUEGO && fin > t - minutos * MIN + JUEGO;
    let vieja = Infinity;
    const todas = (this.vivo()?.ventanas ?? []).filter((w) => w.cobertura >= COBERTURA_MINIMA);
    // Solo las que están pegadas: después de un hueco, lo que sigue lo completan las imágenes
    for (const w of todas) if (vieja === Infinity || Math.abs(w.fin - vieja) < 2 * MIN) vieja = w.inicio; else break;
    const vivas = todas.filter((w) => w.inicio >= vieja && adentro(w.fin)), inicios: number[] = [];
    for (let s = Math.floor((t + JUEGO - LARGO_VENTANA - MIN) / LARGO_VENTANA) * LARGO_VENTANA + MIN; adentro(s + LARGO_VENTANA); s -= LARGO_VENTANA) if (s + LARGO_VENTANA <= vieja + 2 * MIN) inicios.push(s);
    return { vivas, inicios };
  }

  en(t: number, minutos = 30): Rato {
    const { vivas, inicios } = this.partes(t, minutos), viejas = inicios.map((s) => this.bajadas.get(s)?.v).filter((w) => w !== undefined);
    const v = [...vivas, ...viejas].filter((w) => w.cobertura > 0).sort((a, b) => b.fin - a.fin), cargando = inicios.some((s) => !this.bajadas.has(s));
    return armar(v, v.length === vivas.length + inicios.length, v.length || cargando ? null : 'NOAA no tiene publicada esa hora.', cargando);
  }

  async pedir(t: number, minutos = 30, ahora = Date.now()): Promise<void> {
    const faltan = this.partes(t, minutos).inicios.filter((s) => { const q = this.bajadas.get(s); return !this.enCamino.has(s) && (!q || (!q.v.cobertura && ahora - q.pedida > DESCANSO)); });
    if (!faltan.length) return;
    for (const s of faltan) this.enCamino.add(s);
    await this.traer(faltan, (v) => {
      // La hora real viene en la imagen; la que se pidió es la que sirve para encontrarla
      const s = faltan.find((x) => Math.abs(x - v.inicio) < MIN) ?? v.inicio;
      this.enCamino.delete(s);
      this.bajadas.set(s, { v, pedida: Date.now() });
      this.cambio();
    });
    for (const s of faltan) this.enCamino.delete(s);
    while (this.bajadas.size > 90) this.bajadas.delete(this.bajadas.keys().next().value!);
  }
}
