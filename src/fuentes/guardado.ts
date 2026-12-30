/** Último dato bueno de cada fuente, para mostrarlo sin conexión (siempre marcado con su hora). */
const BASE = 'cielo-bell-ville';
let db: Promise<IDBDatabase> | null = null;

function abrir(): Promise<IDBDatabase> {
  db ??= new Promise((ok, mal) => {
    const r = indexedDB.open(BASE, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('datos');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => mal(r.error);
  });
  return db;
}

/** En algunos navegadores el almacenamiento no contesta nunca: sin límite, la página no pediría nada. */
const conLimite = <T>(p: Promise<T>): Promise<T> => new Promise((ok, mal) => {
  const t = setTimeout(() => mal(new Error('El almacenamiento no responde.')), 1500);
  p.then(ok, mal).finally(() => clearTimeout(t));
});

export interface Guardado<T> { v: T; guardado: number }

export async function guardar<T>(clave: string, v: T): Promise<void> {
  try {
    const d = await conLimite(abrir());
    await new Promise<void>((ok, mal) => {
      const t = d.transaction('datos', 'readwrite');
      t.objectStore('datos').put({ v, guardado: Date.now() } satisfies Guardado<T>, clave);
      t.oncomplete = () => ok();
      t.onerror = () => mal(t.error);
    });
  } catch {
    // Modo privado o sin espacio: la página funciona igual, solo que sin copia para usar sin conexión.
  }
}

export async function recuperar<T>(clave: string): Promise<Guardado<T> | null> {
  try {
    const d = await conLimite(abrir());
    return await conLimite(new Promise((ok, mal) => {
      const r = d.transaction('datos').objectStore('datos').get(clave);
      r.onsuccess = () => ok((r.result as Guardado<T> | undefined) ?? null);
      r.onerror = () => mal(r.error);
    }));
  } catch {
    return null;
  }
}
