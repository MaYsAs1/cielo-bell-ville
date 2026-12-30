/** Avisos de rayos cerca, con la página abierta. La decisión es pura (`decidir`); el resto habla con el navegador. */
import { distanciaTexto, type EstadoAhora } from '../nucleo/estado';
import { MIN, lasHoras } from '../nucleo/tiempo';

export const CERCA_KM = 30;
export const ENCIMA_KM = 10;
/** Sin rayos cerca durante este tiempo, el próximo cuenta como nuevo */
const PAUSA_MS = 30 * MIN;
/** El dato directo llega en segundos; la imagen de respaldo, hasta 30 min tarde */
const SIN_DATO_MS = 10 * MIN, SIN_DATO_IMAGEN_MS = 30 * MIN;

export interface Memoria {
  /** Lo más grave que ya se avisó: 0 nada, 1 a menos de 30 km, 2 a menos de 10 km */
  avisado: 0 | 1 | 2;
  /** Hora del último dato con rayos a menos de 30 km */
  ultimoCerca: number | null;
  sinDatoDesde: number | null;
  avisadoSinDato: boolean;
}
export const MEMORIA_VACIA: Readonly<Memoria> = { avisado: 0, ultimoCerca: null, sinDatoDesde: null, avisadoSinDato: false };

export interface Aviso { tipo: 'cerca' | 'encima' | 'sin-dato' | 'prueba'; titulo: string; texto: string }

/** Dado lo que ya se avisó y el estado de ahora, si hay que avisar y qué. Nunca avisa que algo terminó. */
export function decidir(m: Memoria, e: EstadoAhora, ahora: number): { memoria: Memoria; aviso: Aviso | null } {
  // Lo que no se sabe empieza donde termina el último dato, no cuando la página se dio cuenta
  const limite = e.origen === 'imagen' ? SIN_DATO_IMAGEN_MS : SIN_DATO_MS;
  const atrasado = e.hora !== null && ahora - e.hora > limite;
  const sinDatoDesde = e.km === null ? Math.min(m.sinDatoDesde ?? ahora, e.hora ?? ahora) : atrasado ? e.hora : null;
  const avisar = sinDatoDesde !== null && !m.avisadoSinDato && ahora - sinDatoDesde > limite;
  const memoria: Memoria = { ...m, sinDatoDesde, avisadoSinDato: sinDatoDesde !== null && (m.avisadoSinDato || avisar) };
  const falta: Aviso | null = avisar
    ? { tipo: 'sin-dato', titulo: 'Me quedé sin datos de rayos', texto: `Desde ${lasHoras(sinDatoDesde, ahora)} no se sabe si hay rayos cerca. Si oís truenos, quedate adentro.` } : null;
  if (e.km === null || e.km >= CERCA_KM) return { memoria, aviso: falta };

  const t = e.hora ?? ahora;
  // Sin rayos en los últimos minutos pero sí hace un rato, `evaluar` informa los de hace un rato y el título empieza con "Sin rayos"
  const vigente = e.titulo.startsWith('Rayos');
  const pausa = m.ultimoCerca === null ? Infinity : t - m.ultimoCerca;
  // Los de hace un rato solo cuentan como nuevos si seguro no son los que ya se avisaron
  const nuevo = pausa > (vigente ? PAUSA_MS : 2 * PAUSA_MS);
  if (vigente || nuevo) memoria.ultimoCerca = t;
  const avisado = nuevo ? 0 : m.avisado;
  const nivel = e.km < ENCIMA_KM ? 2 : 1;
  memoria.avisado = Math.max(avisado, nivel) as 1 | 2;
  if (nivel <= avisado) return { memoria, aviso: falta };
  return {
    memoria,
    aviso: {
      tipo: nivel === 2 ? 'encima' : 'cerca',
      titulo: vigente ? e.titulo : `Hubo rayos ${distanciaTexto(e.km)} hace un rato`,
      texto: `${vigente ? e.consejo : 'Quedate bajo techo: puede haber más.'} Dato del satélite de ${lasHoras(t, ahora)}.`,
    },
  };
}

const leer = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const escribir = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* modo privado */ } };

export class Avisos {
  prendido = leer('avisos') === '1';
  sonido = leer('avisos-sonido') !== '0';
  vibracion = leer('avisos-vibracion') !== '0';
  /** El último, hasta que alguien lo cierra */
  visible: Aviso | null = null;
  pantalla = false;
  readonly puedeVibrar = typeof navigator !== 'undefined' && 'vibrate' in navigator;
  readonly puedePantalla = typeof navigator !== 'undefined' && 'wakeLock' in navigator;
  private memoria: Memoria = { ...MEMORIA_VACIA };
  private audio: AudioContext | null = null;
  private traba: WakeLockSentinel | null = null;

  /** @param alPrender pide el dato ya: con ahorro de datos el último puede tener varios minutos */
  constructor(private readonly cambio: () => void, private readonly alPrender: () => void = () => {}) {
    try {
      // Que recargar la página no repita el aviso
      const g = JSON.parse(leer('avisos-memoria') ?? 'null') as Partial<Memoria> | null;
      if (g) this.memoria = { ...MEMORIA_VACIA, avisado: g.avisado ?? 0, ultimoCerca: g.ultimoCerca ?? null };
    } catch { /* se empieza de cero */ }
    // El navegador no deja sonar hasta que alguien toca la página
    if (this.prendido) document.addEventListener('pointerup', () => this.despertarAudio(), { once: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && this.pantalla) void this.trabar(); });
  }

  /** 'no-hay' en navegadores sin notificaciones, como Safari de iPhone si la página no está instalada. */
  get permiso(): NotificationPermission | 'no-hay' {
    return 'Notification' in window ? Notification.permission : 'no-hay';
  }
  get sonidoListo(): boolean {
    return this.audio?.state === 'running';
  }

  /** Se llama desde un toque: recién ahí se piden permisos. */
  async prender(si: boolean): Promise<void> {
    this.prendido = si;
    escribir('avisos', si ? '1' : '0');
    if (si) {
      this.memoria = { ...MEMORIA_VACIA };
      this.despertarAudio();
      this.alPrender();
      this.cambio();
      if (this.permiso === 'default') await Notification.requestPermission().catch(() => {});
    } else {
      this.visible = null;
      this.pantalla = false;
      void this.trabar();
    }
    this.cambio();
  }

  opcion(cual: 'sonido' | 'vibracion', si: boolean): void {
    this[cual] = si;
    escribir(`avisos-${cual}`, si ? '1' : '0');
    if (si) this.despertarAudio();
    this.cambio();
  }

  /** Llamar con cada dato nuevo y cada tanto, también en segundo plano (no desde requestAnimationFrame). */
  revisar(e: EstadoAhora, ahora: number): void {
    if (!this.prendido) return;
    const antes = JSON.stringify(this.memoria);
    const { memoria, aviso } = decidir(this.memoria, e, ahora);
    this.memoria = memoria;
    const despues = JSON.stringify(memoria);
    if (despues !== antes) escribir('avisos-memoria', despues);
    if (aviso) this.dar(aviso);
    // Si volvieron los datos, decir que faltan sería mentira
    else if (this.visible?.tipo === 'sin-dato' && memoria.sinDatoDesde === null) this.cerrar();
  }

  probar(): void {
    this.dar({ tipo: 'prueba', titulo: 'Esto es una prueba', texto: 'Así se ve y se oye un aviso de rayos cerca.' });
  }

  cerrar(): void {
    this.visible = null;
    this.cambio();
  }

  private dar(a: Aviso): void {
    this.visible = a;
    if (this.sonido) this.sonar();
    if (this.vibracion && this.puedeVibrar) navigator.vibrate([250, 120, 250]);
    void this.notificar(a);
    this.cambio();
  }

  private async notificar(a: Aviso): Promise<void> {
    if (this.permiso !== 'granted') return;
    // `renotify`: que el segundo aviso también suene, aunque reemplace al primero
    const o = { body: `${a.texto} No es una alerta oficial.`, tag: `rayos-${a.tipo}`, renotify: true, icon: '/iconos/icono-192.png', lang: 'es-AR' };
    try {
      // En Chrome para Android solo anda a través del service worker
      const reg = await navigator.serviceWorker?.getRegistration();
      if (reg?.active) await reg.showNotification(a.titulo, o);
      else new Notification(a.titulo, o).onclick = () => window.focus();
    } catch (e) {
      console.warn('No se pudo mostrar la notificación:', e);
    }
  }

  private despertarAudio(): void {
    if (!this.sonido || typeof AudioContext === 'undefined') return;
    this.audio ??= new AudioContext();
    void this.audio.resume().then(() => this.cambio()).catch(() => {});
  }

  /** Dos notas cortas. */
  private sonar(): void {
    const c = this.audio;
    if (!c) return;
    void c.resume().then(() => {
      [880, 660].forEach((hz, i) => {
        const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + i * 0.28;
        o.frequency.value = hz;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.4, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
        o.connect(g).connect(c.destination);
        o.start(t);
        o.stop(t + 0.25);
      });
    }).catch(() => {});
  }

  async dejarPantalla(si: boolean): Promise<void> {
    this.pantalla = si;
    await this.trabar();
    this.cambio();
  }

  /** El navegador suelta la traba al cambiar de aplicación: se vuelve a pedir al volver. */
  private async trabar(): Promise<void> {
    try {
      if (!this.pantalla) {
        await this.traba?.release();
        this.traba = null;
      } else if (!this.traba || this.traba.released) {
        this.traba = await navigator.wakeLock.request('screen');
      }
    } catch {
      this.pantalla = false; // Batería baja o sin permiso: que la casilla no mienta
      this.cambio();
    }
  }
}
