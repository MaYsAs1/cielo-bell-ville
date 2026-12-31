import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const MIN = 60_000;
/** El servidor responde con esa hora y esa edad de la copia, en segundos */
async function preguntar(date: number, age?: string) {
  vi.resetModules();
  const pedidos: string[] = [];
  vi.stubGlobal('fetch', async (u: string) => { pedidos.push(u); return new Response(null, { headers: { date: new Date(date).toUTCString(), ...(age ? { age } : {}) } }); });
  const { verificarHora } = await import('../src/fuentes/hora');
  const { reloj } = await import('../src/nucleo/tiempo');
  await verificarHora();
  return { reloj, pedidos };
}
beforeEach(() => { vi.useFakeTimers({ now: Date.UTC(2026, 11, 30, 4), toFake: ['Date', 'performance'] }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('usa la hora del servidor para corregir la del teléfono', async () => {
  const { reloj } = await preguntar(Date.now() + 20 * MIN);
  expect(reloj.confirmado).toBe(true);
  expect(reloj.desfase).toBe(20 * MIN);
});
it('una copia guardada en el camino no sirve de reloj: algunos servicios le ponen la hora de ahora y otros la de cuando la guardaron', async () => {
  for (const date of [Date.now(), Date.now() - 9 * MIN]) {
    const { reloj } = await preguntar(date, '540');
    expect(reloj.confirmado).toBe(false);
    expect(reloj.desfase).toBe(0);
  }
});
it('cada pregunta lleva una dirección distinta, para que no conteste una copia', async () => {
  const { pedidos } = await preguntar(Date.now());
  expect(pedidos[0]).toMatch(/^\/favicon\.svg\?\d+$/);
});
