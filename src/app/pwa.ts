/** Registra el service worker (solo en la versión publicada) y pasa a la versión nueva sin interrumpir a nadie. */
import { propia } from '../fuentes/red';
import { HORA } from '../nucleo/tiempo';

/** @param ocupado true mientras recargar haría perder algo: una medición en marcha, o los avisos, que sin un toque nuevo quedan sin sonido */
export function registrarPWA(ocupado: () => boolean = () => false): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  // Dentro de un marco aislado, solo nombrarlo ya da error
  let sw: ServiceWorkerContainer;
  try { sw = navigator.serviceWorker; } catch { return; }
  let nuevo: ServiceWorker | null = null;
  // Si otra pestaña ya activó la versión nueva, a esta solo le falta recargar
  let recargar = false;
  let habia = sw.controller !== null;

  /** El cambio se hace con la página en segundo plano: nadie ve la recarga. */
  const intentar = () => {
    if (!document.hidden || ocupado()) return;
    if (recargar) location.reload();
    else nuevo?.postMessage('activar');
  };
  sw.addEventListener('controllerchange', () => {
    // La primera vez no hay versión vieja que reemplazar
    if (habia) { recargar = true; intentar(); }
    habia = true;
  });

  void sw.register(propia('sw.js')).then((reg) => {
    const seguir = (w: ServiceWorker | null) => {
      if (!w || !sw.controller) return;
      const listo = () => { if (w.state === 'installed') { nuevo = w; intentar(); } };
      w.addEventListener('statechange', listo);
      listo();
    };
    seguir(reg.waiting);
    seguir(reg.installing);
    reg.addEventListener('updatefound', () => seguir(reg.installing));

    // La página puede quedar abierta días: busca versiones nuevas cada hora y al volver a mirarla
    let ultima = Date.now();
    const buscar = () => {
      if (Date.now() - ultima < HORA) return;
      ultima = Date.now();
      void reg.update().catch(() => {});
    };
    setInterval(buscar, HORA / 4);
    document.addEventListener('visibilitychange', () => (document.hidden ? intentar() : buscar()));
  }).catch((e: unknown) => console.warn('La página no va a abrir sin conexión:', e));
}
