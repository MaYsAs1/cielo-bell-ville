/** Pedidos con límite de tiempo y errores que se pueden mostrar tal cual. */

/** Dirección de algo de esta misma página, que puede vivir en una subcarpeta: en GitHub Pages es /nombre-del-repositorio/ */
export const propia = (ruta: string) => import.meta.env.BASE_URL + ruta;

export class ErrorFuente extends Error {
  constructor(mensaje: string, readonly reintentarEn?: number) {
    super(mensaje);
  }
}

/** `limiteMs`: cuánto se espera sin que llegue nada. En total, hasta cuatro veces eso. */
export async function pedir(url: string, o: RequestInit & { limiteMs?: number } = {}): Promise<Response> {
  const { limiteMs = 20_000, ...resto } = o;
  const c = new AbortController();
  const cortar = () => c.abort();
  let t = setTimeout(cortar, limiteMs);
  const total = setTimeout(cortar, limiteMs * 4);
  try {
    const r = await fetch(url, { ...resto, signal: c.signal });
    if (r.ok) {
      // El cuerpo se lee acá para que también tenga límite: un servidor puede mandar los encabezados y callarse
      const partes: Uint8Array<ArrayBuffer>[] = [];
      const lector = r.body?.getReader();
      while (lector) {
        const { done, value } = await lector.read();
        if (done) break;
        partes.push(value);
        clearTimeout(t);
        t = setTimeout(cortar, limiteMs);
      }
      return new Response(r.body ? new Blob(partes) : null, { status: r.status, headers: r.headers });
    }
    if (r.status === 429) throw new ErrorFuente('Se alcanzó el límite de consultas de la fuente.', Number(r.headers.get('retry-after')) * 1000 || undefined);
    if (r.status === 404) throw new ErrorFuente('La fuente no tiene ese dato publicado.');
    // /api/ explica en castellano qué pasó con la fuente
    const propio = url.startsWith(propia('api/')) ? ((await r.json().catch(() => null)) as { error?: string } | null)?.error : undefined;
    throw new ErrorFuente(propio ?? `La fuente respondió con error ${r.status}.`);
  } catch (e) {
    if (e instanceof ErrorFuente) throw e;
    if (c.signal.aborted) throw new ErrorFuente('La fuente tardó demasiado en responder.');
    throw new ErrorFuente(typeof navigator !== 'undefined' && navigator.onLine === false ? 'No hay conexión a internet.' : 'No se pudo llegar a la fuente.');
  } finally {
    clearTimeout(t);
    clearTimeout(total);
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
