/** Pedidos con límite de tiempo y errores que se pueden mostrar tal cual. */

export class ErrorFuente extends Error {
  constructor(mensaje: string, readonly reintentarEn?: number) {
    super(mensaje);
  }
}

export async function pedir(url: string, o: RequestInit & { limiteMs?: number } = {}): Promise<Response> {
  const { limiteMs = 20_000, ...resto } = o;
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), limiteMs);
  try {
    const r = await fetch(url, { ...resto, signal: c.signal });
    if (r.ok) return r;
    if (r.status === 429) throw new ErrorFuente('Se alcanzó el límite de consultas de la fuente.', Number(r.headers.get('retry-after')) * 1000 || undefined);
    if (r.status === 404) throw new ErrorFuente('La fuente no tiene ese dato publicado.');
    // /api/ explica en castellano qué pasó con la fuente
    const propio = url.startsWith('/api/') ? ((await r.json().catch(() => null)) as { error?: string } | null)?.error : undefined;
    throw new ErrorFuente(propio ?? `La fuente respondió con error ${r.status}.`);
  } catch (e) {
    if (e instanceof ErrorFuente) throw e;
    if (c.signal.aborted) throw new ErrorFuente('La fuente tardó demasiado en responder.');
    throw new ErrorFuente(typeof navigator !== 'undefined' && navigator.onLine === false ? 'No hay conexión a internet.' : 'No se pudo llegar a la fuente.');
  } finally {
    clearTimeout(t);
  }
}

export async function pedirJSON<T>(url: string, o?: RequestInit & { limiteMs?: number }): Promise<T> {
  const r = await pedir(url, o);
  try {
    return (await r.json()) as T;
  } catch {
    throw new ErrorFuente('La fuente devolvió algo que no se pudo leer.');
  }
}

export const mensajeDe = (e: unknown) => (e instanceof Error && e.message ? e.message : 'Error desconocido.');

/** Corre tareas de a `n` por vez, en orden. */
export async function porTandas<T>(cosas: readonly T[], n: number, f: (x: T) => Promise<void>): Promise<void> {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, cosas.length) }, async () => {
    while (i < cosas.length) await f(cosas[i++]!);
  }));
}
