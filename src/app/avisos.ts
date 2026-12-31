/** Avisos de rayos cerca, con la página abierta. La decisión es pura (`decidir`); el resto habla con el navegador. */
import { RATO, distanciaTexto, type EstadoAhora, type Paso } from '../nucleo/estado';
import { LARGO_VENTANA } from '../fuentes/rayos';
import { propia } from '../fuentes/red';
import { MIN, las, lasHoras, reloj } from '../nucleo/tiempo';

/**
 * Media hora sin rayos a esa distancia, y el próximo cuenta como nuevo. De cada rayo se sabe el fin de su ventana, que puede
 * ser hasta 5 min después: medida así, una pausa de 30 min puede parecer de 25. Ante la duda, se avisa.
 */
const PAUSA_MS = 30 * MIN - LARGO_VENTANA;
/** El dato directo llega en segundos; la imagen de respaldo, hasta 30 min tarde */
const SIN_DATO_MS = 10 * MIN, SIN_DATO_IMAGEN_MS = 30 * MIN;
/** Recién abierta, o recién despierta, el dato es viejo solo porque todavía no hubo tiempo de traer otro */
const GRACIA_MS = 90_000, DORMIDA_MS = 3 * MIN;

export interface Memoria {
  /** Hora del último rayo conocido a menos de 30 km, y a menos de 10 */
  cerca: number | null;
  encima: number | null;
  sinDatoDesde: number | null;
  avisadoSinDato: boolean;
}
export const MEMORIA_VACIA: Readonly<Memoria> = { cerca: null, encima: null, sinDatoDesde: null, avisadoSinDato: false };

export interface Aviso { tipo: 'cerca' | 'encima' | 'sin-dato' | 'prueba'; titulo: string; texto: string;
  /** Hora del dato, en los de rayos, ms UTC */
  hora?: number }

/**
 * Dado lo que ya se avisó y el estado de ahora, si hay que avisar y qué. Nunca avisa que algo terminó.
 * @param recien la página se acaba de abrir o de despertar: que falte el dato todavía no es noticia
 */
export function decidir(m: Memoria, e: EstadoAhora, ahora: number, recien = false): { memoria: Memoria; avisos: Aviso[] } {
  // Lo que no se sabe empieza donde termina el último dato, no cuando la página se dio cuenta
  const limite = e.origen === 'imagen' ? SIN_DATO_IMAGEN_MS : SIN_DATO_MS;
  const atrasado = e.hora !== null && ahora - e.hora > limite;
  const sinDatoDesde = e.km === null ? Math.min(m.sinDatoDesde ?? ahora, e.hora ?? ahora) : atrasado ? e.hora : null;
  const falta = sinDatoDesde !== null && !m.avisadoSinDato && !recien && ahora - sinDatoDesde > limite;
  // Volvió el dato después de un corte avisado: lo último que se oyó fue "sin datos", así que lo que haya se avisa de nuevo
  const corte = m.avisadoSinDato && sinDatoDesde === null ? m.sinDatoDesde : null;
  const nuevo = (p: Paso | null, antes: number | null) => !!p && (antes === null || p.fin - antes >= PAUSA_MS || (corte !== null && p.fin > corte));

  const { cerca, encima } = e.pasos, avisos: Aviso[] = [];
  const cual = nuevo(encima, m.encima) ? 'encima' : nuevo(cerca, m.cerca) ? 'cerca' : null;
  if (cual) {
    const p = e.pasos[cual]!, t = e.hora ?? ahora;
    // El título habla de los últimos 10 minutos; de lo anterior hay que hablar en pasado
    const vigente = t - p.fin < RATO - MIN;
    avisos.push({
      tipo: cual, hora: t,
      titulo: vigente ? e.titulo : `Hubo rayos ${distanciaTexto(p.km)} cerca de ${las(p.fin)}`,
      texto: `${vigente ? e.consejo : 'Quedate bajo techo: puede haber más.'} Dato del satélite de ${lasHoras(t, ahora)}.`,
    });
  }
  if (falta) avisos.push({ tipo: 'sin-dato', titulo: 'Me quedé sin datos de rayos', texto: `Desde ${lasHoras(sinDatoDesde, ahora)} no se sabe si hay rayos cerca. Si oís truenos, quedate adentro.` });
  return {
    memoria: {
      cerca: cerca ? Math.max(m.cerca ?? 0, cerca.fin) : m.cerca, encima: encima ? Math.max(m.encima ?? 0, encima.fin) : m.encima,
      sinDatoDesde, avisadoSinDato: sinDatoDesde !== null && (m.avisadoSinDato || falta),
    },
    avisos,
  };
}

const leer = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const escribir = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* modo privado */ } };

export class Avisos {
  prendido = leer('avisos') === '1';
  sonido = leer('avisos-sonido') !== '0';
  vibracion = leer('avisos-vibracion') !== '0';
  /** El último de rayos queda hasta que alguien lo cierra: nada lo tapa ni lo borra */
  private deRayos: Aviso | null = null;
  /** Que faltan datos se dice al lado, y se va solo cuando vuelven */
  private deFalta: Aviso | null = null;
  pantalla = false;
  readonly puedeVibrar = typeof navigator !== 'undefined' && 'vibrate' in navigator;
  readonly puedePantalla = typeof navigator !== 'undefined' && 'wakeLock' in navigator;
  private memoria: Memoria = { ...MEMORIA_VACIA };
  /** Instantes de `reloj`; null = la próxima revisión es la primera */
  private ultimaRevision: number | null = null;
  private desperto = 0;
  private sueltas = new Map<string, Notification>();
  private audio: AudioContext | null = null;
  private traba: WakeLockSentinel | null = null;

  /** @param alPrender pide el dato ya: con ahorro de datos el último puede tener varios minutos */
  constructor(private readonly cambio: () => void, private readonly alPrender: () => void = () => {}) {
    try {
      // Que recargar la página no repita el aviso
      const g = JSON.parse(leer('avisos-memoria') ?? 'null') as Partial<Memoria> | null;
      if (g) this.memoria = { ...MEMORIA_VACIA, cerca: g.cerca ?? null, encima: g.encima ?? null };
    } catch { /* se empieza de cero */ }
    // El navegador no deja sonar hasta que alguien toca la página
    if (this.prendido) document.addEventListener('pointerup', () => this.despertarAudio(), { once: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && this.pantalla) void this.trabar(); });
  }

  get visibles(): Aviso[] {
    return [this.deRayos, this.deFalta].filter((a) => a !== null);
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
      this.ultimaRevision = null;
      this.despertarAudio();
      this.alPrender();
      this.cambio();
      if (this.permiso === 'default') await Notification.requestPermission().catch(() => {});
    } else {
      this.cerrar();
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
    const c = reloj.instante();
    if (this.ultimaRevision === null || reloj.pasaron(this.ultimaRevision, true) > DORMIDA_MS) this.desperto = c;
    this.ultimaRevision = c;
    const antes = JSON.stringify(this.memoria);
    const { memoria, avisos } = decidir(this.memoria, e, ahora, reloj.pasaron(this.desperto) < GRACIA_MS);
    this.memoria = memoria;
    const despues = JSON.stringify(memoria);
    if (despues !== antes) escribir('avisos-memoria', despues);
    // Si volvieron los datos, decir que faltan sería mentira
    if (this.deFalta && memoria.sinDatoDesde === null) {
      this.deFalta = null;
      void this.quitar('rayos-falta');
      this.cambio();
    }
    if (avisos.length) this.dar(avisos);
  }

  probar(): void {
    this.dar([{ tipo: 'prueba', titulo: 'Esto es una prueba', texto: 'Así se ve y se oye un aviso de rayos cerca.' }]);
  }

  cerrar(): void {
    this.deRayos = this.deFalta = null;
    for (const t of ['rayos', 'rayos-falta', 'rayos-prueba']) void this.quitar(t);
    this.cambio();
  }

  private dar(avisos: Aviso[]): void {
    for (const a of avisos) {
      if (a.tipo === 'sin-dato') this.deFalta = a;
      // La prueba no puede tapar un aviso de verdad
      else if (a.tipo !== 'prueba' || !this.deRayos) this.deRayos = a;
      void this.notificar(a);
    }
    if (this.sonido) this.sonar();
    if (this.vibracion && this.puedeVibrar) navigator.vibrate([250, 120, 250]);
    this.cambio();
  }

  private async notificar(a: Aviso): Promise<void> {
    if (this.permiso !== 'granted') return;
    // `renotify`: que el segundo aviso también suene, aunque reemplace al primero
    const tag = a.tipo === 'sin-dato' ? 'rayos-falta' : a.tipo === 'prueba' ? 'rayos-prueba' : 'rayos';
    const o = { body: `${a.texto} No es una alerta oficial.`, tag, renotify: true, icon: propia('iconos/icono-192.png'), lang: 'es-AR' };
    try {
      // En Chrome para Android solo anda a través del service worker
      const reg = await navigator.serviceWorker?.getRegistration();
      if (reg?.active) await reg.showNotification(a.titulo, o);
      else {
        const n = new Notification(a.titulo, o);
        n.onclick = () => window.focus();
        this.sueltas.set(tag, n);
      }
    } catch (e) {
      console.warn('No se pudo mostrar la notificación:', e);
    }
  }

  /** Saca la notificación del teléfono */
  private async quitar(tag: string): Promise<void> {
    this.sueltas.get(tag)?.close();
    this.sueltas.delete(tag);
    if (this.permiso !== 'granted') return;
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      for (const n of (await reg?.getNotifications({ tag })) ?? []) n.close();
    } catch { /* queda hasta que la saquen a mano */ }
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
