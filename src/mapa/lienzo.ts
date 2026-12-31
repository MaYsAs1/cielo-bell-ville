/** El mapa en sí, con MapLibre: fondos, capa principal con sus cuadros, y lo que va encima. No sabe nada de botones. */
import * as ml from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import rutaWorker from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import baseJSON from '../geo/base.json';
import pueblosJSON from '../geo/pueblos.json';
import regionJSON from '../geo/regional.json';
import { BELL_VILLE, destino, type Punto } from '../nucleo/geo';
import { FONDOS, type Capa, type IdFondo, type IdSobre } from './catalogo';
import { Z_MAX, Z_MIN } from './estado';
import { urlFocos, urlGibs } from './gibs';
import { olvidar, pieza, protocolo, registro, type Registro } from './mosaicos';

type Linea = [number, number][];
const BASE = baseJSON as unknown as Record<'rios' | 'lagos' | 'provincias' | 'paises' | 'costa' | 'rutas', Linea[]>;
const REGION = regionJSON as unknown as Record<'costa' | 'paises' | 'provincias' | 'lagos', Linea[]> & { ciudades: [string, number, number, number][] };
const PUEBLOS = pueblosJSON as unknown as [string, number, number, number, number][];

ml.setWorkerUrl(new URL(rutaWorker, location.href).href);
ml.addProtocol('pieza', protocolo);

/** MapLibre dibuja las letras con las de la página: familia y grosor */
const LETRA = ['Archivo', 'SemiBold'], LETRA_FINA = ['Archivo', 'Medium'];
const lineas = (xs: Linea[]): GeoJSON.Feature => ({ type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: xs } });
const punto = (p: Punto, properties: Record<string, unknown> = {}): GeoJSON.Feature => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } });
const juntas = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features });
export const circulo = (c: Punto, km: number, n = 96): Linea => Array.from({ length: n + 1 }, (_, i) => { const p = destino(c, (360 * i) / n, km); return [p.lon, p.lat]; });

/** Colores de lo propio según lo que haya debajo */
const TINTAS = {
  oscuro: { suelo: '#10161c', linea: '#dfe7ec', halo: '#0b1016', letra: '#ffffff', agua: '#6fa8cf' },
  claro: { suelo: '#e6e9e2', linea: '#26313b', halo: '#ffffff', letra: '#10161c', agua: '#3f7cad' },
} as const;

/** Encima de estas capas va cada cosa: el orden no depende de cuándo se agrega */
const PISOS = ['piso-principal', 'piso-lineas', 'piso-datos', 'piso-rayos', 'piso-letras'] as const;
type Piso = (typeof PISOS)[number];

export interface Cuadro { fuente: string; t: number; listo: boolean; registro: Registro }

export class Lienzo {
  readonly mapa: ml.Map;
  private fondo: IdFondo;
  private capa: Capa | null = null;
  private opacidad = 1;
  private cuadros = new Map<number, Cuadro>();
  /** El cuadro que se ve */
  private a_la_vista: number | null = null;
  private pedido: number | null = null;
  private serie = 0;
  private sobre: ReadonlySet<IdSobre> = new Set();
  private listo = false;
  private pendientes: (() => void)[] = [];
  private dia: number | null = null;

  constructor(caja: HTMLElement, o: { lat: number; lon: number; z: number; fondo: IdFondo }, private readonly avisar: () => void) {
    this.fondo = o.fondo;
    const vacia = juntas([]);
    this.mapa = new ml.Map({
      container: caja, center: [o.lon, o.lat], zoom: o.z, minZoom: Z_MIN, maxZoom: Z_MAX,
      attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false, rollEnabled: false, fadeDuration: 0,
      // Con tres píxeles por punto, un iPhone dibuja más del doble que con dos y no se nota
      pixelRatio: Math.min(devicePixelRatio, 2),
      locale: { 'Map.Title': 'Mapa del tiempo' },
      style: {
        version: 8,
        sources: {
          limites: { type: 'geojson', data: juntas([
            { ...lineas(REGION.provincias), properties: { que: 'provincia' } }, { ...lineas(REGION.paises), properties: { que: 'pais' } },
            { ...lineas([...REGION.costa, ...REGION.lagos]), properties: { que: 'costa' } }, { ...lineas([...BASE.rios, ...BASE.lagos]), properties: { que: 'agua' } }, { ...lineas(BASE.rutas), properties: { que: 'ruta' } },
          ]) },
          lugares: { type: 'geojson', data: juntas([
            ...REGION.ciudades.filter(([n]) => !PUEBLOS.some(([p]) => p === n) && n !== 'Bell Ville').map(([n, lon, lat, r]) => punto({ lat, lon }, { n, r })),
            // Los pueblos de la zona aparecen de cerca, los más grandes primero
            ...PUEBLOS.map(([n, lat, lon, hab]) => punto({ lat, lon }, { n, r: hab > 400_000 ? 4 : hab > 80_000 ? 5.5 : hab > 15_000 ? 7.5 : hab > 5_000 ? 8.4 : 9.2 })),
          ]) },
          casa: { type: 'geojson', data: punto(BELL_VILLE, { n: 'Bell Ville' }) },
          circulos: { type: 'geojson', data: juntas([10, 50, 100].flatMap((km) => [lineas([circulo(BELL_VILLE, km)]), punto(destino(BELL_VILLE, 0, km), { n: `${km} km` })])) },
          marcas: { type: 'geojson', data: vacia },
        },
        layers: [{ id: 'suelo', type: 'background' }, ...PISOS.map((id) => ({ id, type: 'background' as const, layout: { visibility: 'none' as const } }))],
      },
    });
    this.mapa.touchZoomRotate.disableRotation();
    this.mapa.keyboard.disableRotation();
    this.mapa.once('style.load', () => {
      this.listo = true;
      this.armar();
      for (const f of this.pendientes.splice(0)) f();
    });
    // Cada imagen que falla ya quedó anotada en su registro
    this.mapa.on('error', () => {});
    this.mapa.on('sourcedata', (e) => { if (e.sourceId?.startsWith('cuadro-')) this.revisar(); });
    this.mapa.on('idle', () => this.revisar());
  }

  private cuando(f: () => void): void { if (this.listo) f(); else this.pendientes.push(f); }

  private poner(piso: Piso, capa: ml.AddLayerObject): void { this.mapa.addLayer(capa, piso); }

  private armar(): void {
    const t = TINTAS[this.fondo], que = (q: string): ml.FilterSpecification => ['==', ['get', 'que'], q];
    const linea = (id: string, q: string, paint: ml.LineLayerSpecification['paint'], minzoom = 0) =>
      this.poner('piso-lineas', { id, type: 'line', source: 'limites', filter: que(q), minzoom, paint: { 'line-color': t.linea, ...paint } });
    linea('l-ruta', 'ruta', { 'line-opacity': 0.4, 'line-width': 1 }, 7);
    linea('l-agua', 'agua', { 'line-color': t.agua, 'line-opacity': 0.75, 'line-width': 1.1 }, 6);
    linea('l-provincia', 'provincia', { 'line-opacity': 0.6, 'line-width': 1, 'line-dasharray': [4, 2.5] });
    linea('l-pais', 'pais', { 'line-opacity': 0.9, 'line-width': 1.5 });
    linea('l-costa', 'costa', { 'line-opacity': 0.75, 'line-width': 1 });

    this.poner('piso-datos', { id: 'c-halo', type: 'line', source: 'circulos', filter: ['!=', ['geometry-type'], 'Point'], paint: { 'line-color': t.halo, 'line-width': 3.5, 'line-opacity': 0.5 } });
    this.poner('piso-datos', { id: 'c-linea', type: 'line', source: 'circulos', filter: ['!=', ['geometry-type'], 'Point'], paint: { 'line-color': t.letra, 'line-width': 1.4 } });
    const texto = { 'text-color': t.letra, 'text-halo-color': t.halo, 'text-halo-width': 1.6 };
    this.poner('piso-letras', { id: 'c-texto', type: 'symbol', source: 'circulos', filter: ['==', ['geometry-type'], 'Point'], minzoom: 5, layout: { 'text-field': ['get', 'n'], 'text-font': LETRA, 'text-size': 13 }, paint: texto });
    this.poner('piso-letras', { id: 'n-punto', type: 'circle', source: 'lugares', filter: ['<=', ['get', 'r'], ['+', ['zoom'], 0.4]], paint: { 'circle-radius': 2.2, 'circle-color': t.letra, 'circle-stroke-color': t.halo, 'circle-stroke-width': 1.2 } });
    this.poner('piso-letras', {
      id: 'n-texto', type: 'symbol', source: 'lugares', filter: ['<=', ['get', 'r'], ['+', ['zoom'], 0.4]],
      layout: { 'text-field': ['get', 'n'], 'text-font': LETRA_FINA, 'text-size': ['interpolate', ['linear'], ['get', 'r'], 1, 15, 7, 13], 'text-anchor': 'left', 'text-offset': [0.5, 0], 'symbol-sort-key': ['get', 'r'], 'text-padding': 5 }, paint: texto,
    });
    this.poner('piso-letras', { id: 'casa-punto', type: 'circle', source: 'casa', paint: { 'circle-radius': 5, 'circle-color': '#ffffff', 'circle-stroke-color': '#0b1016', 'circle-stroke-width': 2.5 } });
    this.poner('piso-letras', { id: 'casa-texto', type: 'symbol', source: 'casa', layout: { 'text-field': ['get', 'n'], 'text-font': ['Archivo', 'Bold'], 'text-size': 15, 'text-anchor': 'left', 'text-offset': [0.75, 0], 'text-allow-overlap': true, 'text-ignore-placement': false, 'symbol-sort-key': -1 }, paint: texto });

    const marca = (id: string, q: string, paint: ml.CircleLayerSpecification['paint']) => this.mapa.addLayer({ id, type: 'circle', source: 'marcas', filter: ['==', ['get', 'que'], q], paint: paint! });
    this.mapa.addLayer({ id: 'm-zona', type: 'line', source: 'marcas', filter: ['==', ['get', 'que'], 'zona'], paint: { 'line-color': '#4da3ff', 'line-width': 1.5 } });
    marca('m-yo', 'yo', { 'circle-radius': 7, 'circle-color': '#4da3ff', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2.5 });
    marca('m-aro', 'tocado', { 'circle-radius': 11, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#0b1016', 'circle-stroke-width': 5 });
    marca('m-tocado', 'tocado', { 'circle-radius': 11, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2.5 });
    this.armarFondo();
  }

  /* ---------------- Fondo ---------------- */

  private armarFondo(): void {
    const m = this.mapa, t = TINTAS[this.fondo];
    if (m.getLayer('ign')) m.removeLayer('ign');
    if (m.getSource('ign')) m.removeSource('ign');
    olvidar('ign');
    m.setPaintProperty('suelo', 'background-color', t.suelo);
    // El IGN numera las filas de abajo hacia arriba (TMS)
    const url = `https://wms.ign.gob.ar/geoserver/gwc/service/tms/1.0.0/${FONDOS.find((f) => f.id === this.fondo)!.capa}@EPSG:3857@png/{z}/{x}/{y}.png`;
    m.addSource('ign', { type: 'raster', scheme: 'tms', tiles: [pieza('ign', url)], tileSize: 256, minzoom: 3, maxzoom: 17 });
    this.poner('piso-principal', { id: 'ign', type: 'raster', source: 'ign', paint: { 'raster-fade-duration': 0 } });
    m.moveLayer('ign', this.masBajo());
    this.tintas();
  }

  /** La primera capa por encima del fondo */
  private masBajo(): string {
    return this.mapa.getStyle().layers.find((l) => l.id !== 'suelo' && l.id !== 'ign')!.id;
  }

  ponerFondo(f: IdFondo): void {
    if (f === this.fondo) return;
    this.fondo = f;
    this.cuando(() => this.armarFondo());
  }

  /** true si no llegó ninguna imagen del IGN y varias fallaron */
  get sinFondo(): boolean { const r = registro('ign'); return !r.bien && r.mal > 1; }

  /** Lo propio se lee distinto sobre un satélite, casi siempre oscuro, que sobre el fondo claro */
  private tintas(): void {
    const m = this.mapa, t = TINTAS[this.capa?.clase === 'gibs' ? 'oscuro' : this.fondo], tapado = this.capa !== null || this.sinFondo;
    for (const l of ['l-ruta', 'l-provincia', 'l-pais', 'l-costa']) m.setPaintProperty(l, 'line-color', t.linea);
    m.setPaintProperty('l-agua', 'line-color', t.agua);
    m.setPaintProperty('c-halo', 'line-color', t.halo);
    m.setPaintProperty('c-linea', 'line-color', t.letra);
    for (const l of ['c-texto', 'n-texto', 'casa-texto']) { m.setPaintProperty(l, 'text-color', t.letra); m.setPaintProperty(l, 'text-halo-color', t.halo); }
    m.setPaintProperty('n-punto', 'circle-color', t.letra);
    m.setPaintProperty('n-punto', 'circle-stroke-color', t.halo);
    // El fondo del IGN ya trae sus límites y sus nombres
    const ver = (ids: string[], si: boolean) => { for (const id of ids) m.setLayoutProperty(id, 'visibility', si ? 'visible' : 'none'); };
    ver(['l-ruta', 'l-agua', 'l-provincia', 'l-pais', 'l-costa'], tapado);
    ver(['n-punto', 'n-texto'], tapado && this.sobre.has('ciudades'));
    ver(['c-halo', 'c-linea', 'c-texto'], this.sobre.has('circulos'));
  }

  /* ---------------- Capa principal ---------------- */

  /** Cambia de capa: la anterior se saca en el momento, para que nunca quede con la leyenda de la otra. */
  ponerCapa(c: Capa | null, opacidad = 1): void {
    this.cuando(() => {
      this.opacidad = opacidad;
      if (c?.id === this.capa?.id) return this.pintarCuadros();
      for (const t of [...this.cuadros.keys()]) this.sacar(t);
      this.capa = c;
      this.a_la_vista = this.pedido = null;
      this.tintas();
    });
  }

  /** Muestra esa hora apenas esté bajada. Mientras tanto sigue la que estaba, y lo que ya no hace falta se corta. */
  mostrar(t: number, conservar: readonly number[] = []): void {
    this.cuando(() => {
      if (!this.capa) return;
      this.pedido = t;
      for (const k of [...this.cuadros.keys()]) if (k !== t && k !== this.a_la_vista && !conservar.includes(k)) this.sacar(k);
      this.agregar(t);
      this.revisar();
    });
  }

  /** Baja un cuadro sin mostrarlo, para la animación */
  preparar(t: number): void { this.cuando(() => { if (this.capa) this.agregar(t); }); }

  cuadro(t: number): Cuadro | null { return this.cuadros.get(t) ?? null; }
  get visto(): Cuadro | null { return this.a_la_vista === null ? null : this.cuadros.get(this.a_la_vista) ?? null; }
  get esperando(): boolean { return this.pedido !== null && !this.cuadros.get(this.pedido)?.listo; }

  /** Vuelve a pedir lo que está a la vista, después de una falla */
  reintentar(): void {
    const t = this.pedido;
    if (t !== null) { this.sacar(t); if (this.a_la_vista === t) this.a_la_vista = null; this.mostrar(t); }
    if (this.sinFondo) this.cuando(() => this.armarFondo());
  }

  private agregar(t: number): void {
    if (this.cuadros.has(t)) return;
    const c = this.capa!, fuente = `cuadro-${++this.serie}`;
    this.mapa.addSource(fuente, { type: 'raster', tiles: [pieza(fuente, urlGibs(c, t))], tileSize: 256, maxzoom: c.nivel });
    this.poner('piso-principal', { id: fuente, type: 'raster', source: fuente, paint: { 'raster-opacity': 0, 'raster-opacity-transition': { duration: 0 }, 'raster-fade-duration': 0 } });
    this.cuadros.set(t, { fuente, t, listo: false, registro: registro(fuente) });
  }

  private sacar(t: number): void {
    const q = this.cuadros.get(t);
    if (!q) return;
    this.mapa.removeLayer(q.fuente);
    this.mapa.removeSource(q.fuente); // corta lo que estuviera bajando
    olvidar(q.fuente);
    this.cuadros.delete(t);
  }

  private revisar(): void {
    if (!this.listo) return;
    let cambio = false;
    for (const q of this.cuadros.values()) if (!q.listo && this.mapa.getSource(q.fuente) && this.mapa.isSourceLoaded(q.fuente)) q.listo = cambio = true;
    if (this.pedido !== null && this.pedido !== this.a_la_vista && this.cuadros.get(this.pedido)?.listo) {
      this.a_la_vista = this.pedido;
      this.pintarCuadros();
      cambio = true;
    }
    if (this.sinFondo && this.mapa.getLayoutProperty('l-costa', 'visibility') === 'none') { this.tintas(); cambio = true; }
    if (cambio) this.avisar();
  }

  private pintarCuadros(): void {
    for (const [t, q] of this.cuadros) this.mapa.setPaintProperty(q.fuente, 'raster-opacity', t === this.a_la_vista ? this.opacidad : 0);
  }

  ponerOpacidad(v: number): void { this.opacidad = v; this.cuando(() => this.pintarCuadros()); }

  /** Suelta los cuadros de la animación y deja solo el que se ve */
  soltar(): void { this.cuando(() => { for (const t of [...this.cuadros.keys()]) if (t !== this.a_la_vista && t !== this.pedido) this.sacar(t); }); }

  /* ---------------- Encima ---------------- */

  ponerSobre(s: ReadonlySet<IdSobre>): void { this.sobre = s; this.cuando(() => { this.tintas(); this.armarFocos(); }); }

  ponerDiaFocos(t: number | null): void { if (t !== this.dia) { this.dia = t; this.cuando(() => { this.sacarFocos(); this.armarFocos(); }); } }

  private sacarFocos(): void {
    if (this.mapa.getLayer('focos')) this.mapa.removeLayer('focos');
    if (this.mapa.getSource('focos')) this.mapa.removeSource('focos');
    olvidar('focos');
  }
  private armarFocos(): void {
    const si = this.sobre.has('focos') && this.dia !== null;
    if (!si) return this.sacarFocos();
    if (this.mapa.getSource('focos')) return;
    this.mapa.addSource('focos', { type: 'raster', tiles: [pieza('focos', urlFocos(this.dia!))], tileSize: 512, maxzoom: 10 });
    this.poner('piso-datos', { id: 'focos', type: 'raster', source: 'focos', paint: { 'raster-fade-duration': 0 } });
  }

  marcar(o: { yo: (Punto & { error: number }) | null; tocado: Punto | null }): void {
    this.cuando(() => (this.mapa.getSource('marcas') as ml.GeoJSONSource).setData(juntas([
      ...(o.yo ? [punto(o.yo, { que: 'yo' }), { ...lineas([circulo(o.yo, Math.max(0.05, o.yo.error / 1000), 48)]), properties: { que: 'zona' } }] : []),
      ...(o.tocado ? [punto(o.tocado, { que: 'tocado' })] : []),
    ])));
  }

  destruir(): void {
    for (const q of this.cuadros.values()) olvidar(q.fuente);
    this.mapa.remove();
  }
}
