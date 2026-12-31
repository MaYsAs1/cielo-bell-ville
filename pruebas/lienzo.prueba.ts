import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CAPAS, FONDOS, GRUPOS, SOBRE, capaDe, tiempoDe, type CapaGibs } from '../src/mapa/catalogo';
import { INICIAL, escribirConsulta, leerConsulta } from '../src/mapa/estado';
import { leerHoras, pedirHoras, urlFocos, urlGibs } from '../src/mapa/gibs';
import { enBarra } from '../src/mapa/leyenda';
import { lugarDe, marcasDe } from '../src/mapa/linea';
import { horasDe, leerCorrida, masCercana, piezaModelo, rgba, urlModelo } from '../src/mapa/modelos';
import { aclarar } from '../src/mapa/fondo';
import { hayAlgo, manchasDe, olvidar, pieza, protocolo, registro, tieneQueEstar } from '../src/mapa/mosaicos';
import { pasadaDe } from '../src/mapa/pasada';
import { HORA, MIN } from '../src/nucleo/tiempo';

describe('la dirección del mapa se puede compartir', () => {
  it('ida y vuelta', () => {
    const e = { ...INICIAL, capa: 'infrarrojo', sobre: new Set(['circulos'] as const), fondo: 'claro' as const, lat: -31.5, lon: -64.25, z: 8.5 };
    expect(escribirConsulta(e)).toBe('?capa=infrarrojo&con=circulos&fondo=claro&lat=-31.5&lon=-64.25&z=8.5');
    expect(leerConsulta(escribirConsulta(e))).toEqual(e);
    const nada = { ...INICIAL, capa: null, sobre: new Set<never>(), lat: -32.626, lon: -62.689 };
    expect(leerConsulta(escribirConsulta(nada))).toEqual(nada);
  });
  it('lo que falta o está mal queda como estaba, y sin nada del mapa no dice nada', () => {
    expect(leerConsulta('')).toBeNull();
    expect(leerConsulta('?otra=1')).toBeNull();
    expect(leerConsulta('?capa=inventada&lat=900&lon=x&z=99&fondo=rosa&con=nada')).toEqual({ ...INICIAL, sobre: new Set() });
    expect(leerConsulta('?lat=-30')).toEqual(INICIAL); // media coordenada no sirve
    expect(leerConsulta('?z=')).toEqual(INICIAL);
  });
  it('arranca en Bell Ville', () => expect([INICIAL.lat, INICIAL.lon]).toEqual([-32.6259, -62.6887]));
});

describe('el catálogo', () => {
  it('nombres únicos, con crédito, leyenda y explicación', () => {
    const ids = CAPAS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of CAPAS) {
      expect(c.credito.length, c.id).toBeGreaterThan(0);
      expect(c.que.length, c.id).toBeGreaterThan(30);
      expect(tiempoDe(c.id)).toMatch(/observado|pronosticado/);
      if (c.leyenda.tipo === 'escala') {
        expect(c.leyenda.unidad, c.id).toBeTruthy();
        const vs = c.leyenda.escala.map(([v]) => v);
        expect(vs, c.id).toEqual([...vs].sort((a, b) => a - b));
        for (const m of c.leyenda.marcas) { expect(enBarra(c.leyenda, m), `${c.id} ${m}`).toBeGreaterThanOrEqual(0); expect(m).toBeLessThanOrEqual(vs.at(-1)! * 1.05); }
      }
    }
    expect(FONDOS.map((f) => f.capa)).toEqual(['argenmap_oscuro', 'capabaseargenmap']);
    expect(SOBRE.length).toBeGreaterThan(2);
    expect(GRUPOS.find((g) => g.id === 'satelite')?.tiempo).toBe('observado');
  });
  it('la lluvia por satélite avisa que llega tarde', () => {
    const c = capaDe('lluvia-satelite')!;
    expect(`${c.corto} ${c.que}`).toMatch(/horas de demora/);
    expect(c.corto).toMatch(/no es lo que llueve ahora/);
  });
});

describe('horas de la NASA', () => {
  const xml = (d: string) => `<Domains><DimensionDomain><Domain>${d}</Domain></DimensionDomain></Domains>`;
  const T = (s: string) => Date.parse(`2030-01-02T${s}:00Z`);
  it('los huecos quedan como huecos', () => {
    const hs = leerHoras(xml('2030-01-02T00:00:00Z/2030-01-02T00:20:00Z/PT10M,2030-01-02T00:50:00Z/2030-01-02T00:50:00Z/PT10M'));
    expect(hs).toEqual(['00:00', '00:10', '00:20', '00:50'].map(T));
    expect(leerHoras(xml('2030-01-01/2030-01-03/P1D'))).toHaveLength(3);
    expect(leerHoras(xml(''))).toEqual([]);
    expect(() => leerHoras('<html>mantenimiento</html>')).toThrow(/no dijo qué horas/);
  });
  it('las direcciones llevan la hora exacta', () => {
    const c = capaDe('color') as CapaGibs, d = capaDe('humo') as CapaGibs;
    expect(urlGibs(c, T('00:20'))).toBe('https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/GOES-East_ABI_GeoColor/default/2030-01-02T00:20:00Z/GoogleMapsCompatible_Level7/{z}/{y}/{x}.png');
    expect(urlGibs(d, T('00:00'))).toContain('/default/2030-01-02/GoogleMapsCompatible_Level6/');
    expect(urlFocos(T('00:00'))).toContain('BBOX={bbox-epsg-3857}');
  });
  it('sin imágenes nuevas lo dice, en vez de mostrar cualquier cosa', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(xml(''))));
    await expect(pedirHoras(capaDe('color') as CapaGibs, T('01:00'))).rejects.toThrow(/no publicó imágenes/);
    vi.unstubAllGlobals();
  });
});

describe('modelos', () => {
  const T0 = Date.UTC(2030, 0, 2, 18);
  const json = (n = 40) => ({ reference_time: '2030-01-02T18:00:00Z', variables: ['temperature_2m', 'precipitation', 'wind_u_component_10m', 'wind_v_component_10m'],
    valid_times: Array.from({ length: n }, (_, i) => new Date(T0 + (i < 10 ? i : 9 + (i - 9) * 3) * HORA).toISOString().slice(0, 16) + 'Z') });
  const c = leerCorrida('ecmwf_ifs', json());
  it('lee qué hay publicado, y no inventa si viene mal', () => {
    expect(c.salida).toBe(T0);
    expect(c.horas).toHaveLength(40);
    for (const x of [null, {}, { ...json(), valid_times: [] }, { ...json(), reference_time: 'ayer' }]) expect(() => leerCorrida('ecmwf_ifs', x)).toThrow(/no se pudo leer/);
  });
  it('empieza en la hora que corre y no muestra horas pasadas', () => {
    const ahora = T0 + 7.4 * HORA, hs = horasDe(c, 'temperature_2m', ahora);
    expect(hs[0]).toBe(T0 + 7 * HORA);
    expect(hs.at(-1)! - ahora).toBeLessThanOrEqual(120 * HORA);
    expect(masCercana(hs, ahora)).toBe(T0 + 7 * HORA);
  });
  it('si falta la variable o la corrida quedó vieja, lo dice', () => {
    expect(() => horasDe(c, 'cape', T0)).toThrow(/no publicó este dato/);
    expect(horasDe(c, 'wind_speed_10m', T0).length).toBeGreaterThan(5);
    expect(() => horasDe(c, 'temperature_2m', T0 + 400 * HORA)).toThrow(/dejó de actualizarse/);
    expect(masCercana(c.horas, T0 + 400 * HORA)).toBeNull();
  });
  it('arma la dirección de la hora exacta, con la duración del paso en la lluvia', () => {
    expect(urlModelo(c, 'temperature_2m', T0 + 7 * HORA)).toBe('https://openmeteo.s3.amazonaws.com/data_spatial/ecmwf_ifs/2030/01/02/1800Z/2030-01-03T0100.om?variable=temperature_2m');
    expect(urlModelo(c, 'precipitation', T0 + 7 * HORA)).toMatch(/&delta_time_hours=1$/);
    expect(urlModelo(c, 'precipitation', T0 + 15 * HORA)).toMatch(/&delta_time_hours=3$/);
    expect(piezaModelo('k', 'https://x/a.om?variable=b')).toBe('modelo://k/https://x/a.om?variable=b/{z}/{x}/{y}');
  });
  it('los colores de la leyenda son los que se pintan', () => {
    expect(rgba('#ff8000')).toEqual([255, 128, 0, 1]);
    expect(rgba('#ff800000')[3]).toBe(0);
    for (const m of CAPAS) if (m.clase === 'modelo') for (const [, k] of m.leyenda.escala) expect(k, m.id).toMatch(/^#[0-9a-f]{6}([0-9a-f]{2})?$/);
    // Ninguna variable pinta dos capas: comparten escala en la librería
    const vs = CAPAS.flatMap((m) => (m.clase === 'modelo' ? [m.variable] : []));
    expect(new Set(vs).size).toBe(vs.length);
  });
  it('la animación de un pronóstico avanza de a tres horas desde donde está', () => {
    const v = Array.from({ length: 50 }, (_, i) => T0 + i * HORA);
    expect(pasadaDe(v, v[2]!).map((t) => (t - T0) / HORA)).toEqual([2, 5, 8, 11, 14, 17, 20, 23, 26, 29]);
    expect(pasadaDe(v, v.at(-1)!)).toHaveLength(10);
    expect(pasadaDe(v, null)[0]).toBe(v[0]);
    expect(pasadaDe(v, null).at(-1)).toBe(v.at(-1));
  });
});

describe('fondo oscuro', () => {
  it('el negro pasa al color del mapa vacío, y lo que se lee se aclara sin dar vuelta nada', () => {
    const d = new Uint8ClampedArray([0, 0, 0, 255, 40, 40, 40, 255, 120, 120, 120, 255, 255, 255, 255, 255]);
    aclarar(d);
    expect([...d.slice(0, 4)]).toEqual([0x10, 0x16, 0x1c, 255]);
    expect(d[4]).toBeGreaterThan(80);
    expect(d[8]).toBeGreaterThan(d[4]!);
    expect(d[12]).toBe(255);
  });
});

describe('línea de tiempo', () => {
  const a = Date.UTC(2030, 0, 2, 12), pasado = Array.from({ length: 13 }, (_, i) => a + i * 10 * MIN), ahora = a + 170 * MIN;
  it('lo observado termina antes de ahora, y lo que sigue no se puede elegir', () => {
    const l = lugarDe({ tiempo: 'observado', horas: pasado, ahora });
    expect(l.pct(a)).toBe(0);
    expect(l.pct(pasado.at(-1)!)).toBeLessThan(l.pct(ahora));
    expect(l.hora(l.pct(ahora))).toBe(pasado.at(-1));
    expect(l.hora(l.pct(pasado[4]!))).toBe(pasado[4]);
    expect(l.hora(99)).toBeNull();
  });
  it('en lo pronosticado, el pasado no se puede elegir', () => {
    const hs = Array.from({ length: 49 }, (_, i) => a + (2 + i) * HORA);
    const l = lugarDe({ tiempo: 'pronosticado', horas: hs, ahora });
    expect(l.hora(2)).toBeNull();
    expect(l.hora(100)).toBe(hs.at(-1));
    expect(l.pct(hs.at(-1)!)).toBeCloseTo(100);
  });
  it('las marcas no se amontonan', () => {
    expect(marcasDe(pasado).length).toBeLessThanOrEqual(7);
    expect(marcasDe([a, a + 120 * HORA]).length).toBeLessThanOrEqual(7);
  });
});

describe('cada imagen del mapa', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('createImageBitmap', async () => 'transparente');
    vi.stubGlobal('ImageData', class {});
    olvidar('x');
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  const url = pieza('x', 'https://ejemplo.org/1/2/3.png');
  const pedirla = async (r: () => Promise<Response>, c = new AbortController(), dir = url) => {
    const f = vi.fn(r);
    vi.stubGlobal('fetch', f);
    const p = protocolo({ url: dir }, c).then((v) => ({ v }), (e: Error) => ({ e }));
    await vi.advanceTimersByTimeAsync(5000);
    return { f, r: (await p) as { v?: { data: unknown }; e?: Error } };
  };
  it('anota la hora real que manda la fuente', async () => {
    const { f, r } = await pedirla(async () => new Response(new Uint8Array(3), { headers: { 'content-type': 'image/png', 'layer-time-actual': '2030-01-02T00:20:00Z' } }));
    expect(f).toHaveBeenCalledWith('https://ejemplo.org/1/2/3.png', expect.anything());
    expect((r.v!.data as ArrayBuffer).byteLength).toBe(3);
    expect(registro('x')).toMatchObject({ bien: 1, mal: 0, real: Date.UTC(2030, 0, 2, 0, 20) });
  });
  it('donde no hay imagen queda transparente y no cuenta como falla', async () => {
    const { r } = await pedirla(async () => new Response('', { status: 404 }));
    expect(r.v!.data).toBe('transparente');
    expect(registro('x')).toMatchObject({ bien: 0, vacias: 1, mal: 0 });
  });
  const goes = pieza('x', 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/GOES-East_ABI_Air_Mass/default/2030-01-02T00:20:00Z/GoogleMapsCompatible_Level6/6/38/20.png');
  it('si el satélite tendría que tener ese pedazo, insiste: según el servidor está o no está', async () => {
    let n = 0;
    const { f } = await pedirla(async () => (++n < 5 ? new Response('', { status: 404 }) : new Response(new Uint8Array(3), { headers: { 'content-type': 'image/png' } })), undefined, goes);
    expect(f).toHaveBeenCalledTimes(5);
    expect(registro('x')).toMatchObject({ bien: 1, faltan: 0, vacias: 0 });
  });
  it('si no aparece, queda anotado que falta: no es lo mismo que no haya nada', async () => {
    const { f, r } = await pedirla(async () => new Response('', { status: 404 }), undefined, goes);
    expect(f).toHaveBeenCalledTimes(6);
    expect(r.v!.data).toBe('transparente');
    expect(registro('x')).toMatchObject({ bien: 0, faltan: 1, vacias: 0, mal: 0 });
    // Con uno que falta, esa hora ya no va: por los demás no se insiste
    expect((await pedirla(async () => new Response('', { status: 404 }), undefined, goes)).f).toHaveBeenCalledTimes(1);
  });
  it('sabe qué parte del planeta ve el GOES-19', () => {
    const u = (z: number, y: number, x: number, capa = 'GOES-East_ABI_Air_Mass') => `https://x/${capa}/default/default/G/${z}/${y}/${x}.png`;
    expect(tieneQueEstar(u(5, 19, 10))).toBe(true); // Córdoba
    expect(tieneQueEstar(u(3, 4, 4))).toBe(false); // África
    expect(tieneQueEstar(u(3, 7, 2))).toBe(false); // Antártida
    expect(tieneQueEstar(u(5, 19, 10, 'IMERG_Precipitation_Rate_30min'))).toBe(false);
  });
  it.each([['error del servidor', async () => new Response('', { status: 503 }), /error 503/], ['un XML de error con código 200', async () => new Response('<x/>', { headers: { 'content-type': 'text/xml' } }), /no es una imagen/], ['red caída', async () => { throw new TypeError('x'); }, /No se pudo llegar/]] as const)('%s: prueba otra vez y después lo anota', async (_n, resp, dice) => {
    const { f, r } = await pedirla(resp);
    expect(f).toHaveBeenCalledTimes(2);
    expect(r.e).toBeInstanceOf(Error);
    expect(registro('x').mal).toBe(1);
    expect(registro('x').error).toMatch(dice);
  });
  it('sabe si lo que se ve está vacío, aunque la imagen siga más allá', () => {
    const d = new Uint8ClampedArray(64 * 64 * 4); // un mosaico con un solo punto pintado, arriba a la derecha
    d[(2 * 64 + 60) * 4 + 3] = 200;
    const m = manchasDe(d, 64, 1, 0, 1);
    expect(m).toEqual([[15 / 32, 16 / 32, 16 / 32, 17 / 32]]);
    const r = { ...registro('x'), manchas: m };
    expect(hayAlgo(r, [0.1, 0.55, 0.3, 0.8])).toBe(false);
    expect(hayAlgo(r, [0.1, 0.4, 0.49, 0.8])).toBe(true);
    expect(hayAlgo({ ...r, manchas: null }, [0, 0, 1, 1])).toBe(true); // sin mirar, no se afirma nada
  });
  it('cortar un pedido viejo no es una falla', async () => {
    const c = new AbortController();
    const { f, r } = await pedirla(async () => { c.abort(); throw new DOMException('', 'AbortError'); }, c);
    expect(f).toHaveBeenCalledTimes(1);
    expect(r.e!.name).toBe('AbortError');
    expect(registro('x').mal).toBe(0);
  });
});

it('la versión de las dos librerías del mapa está fija', () => {
  const d = (JSON.parse(fs.readFileSync('package.json', 'utf8')) as { dependencies: Record<string, string> }).dependencies;
  for (const k of ['maplibre-gl', '@openmeteo/weather-map-layer']) expect(d[k], k).toMatch(/^\d+\.\d+\.\d+$/);
});
