/** El mapa en sí, con MapLibre: fondos, capa principal con sus cuadros, y lo que va encima. No sabe nada de botones. */
import * as ml from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import rutaWorker from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import baseJSON from '../geo/base.json';
import pueblosJSON from '../geo/pueblos.json';
import regionJSON from '../geo/regional.json';
import { RADIO_MAPA_KM } from '../fuentes/rayos';
import { BELL_VILLE, destino, type Punto } from '../nucleo/geo';
import { FONDOS, capaDe, type Capa, type IdFondo, type IdSobre } from './catalogo';
import { Z_MAX, Z_MIN } from './estado';
import { SUELO_OSCURO, protocoloFondo } from './fondo';
import { urlFocos } from './gibs';
import { piezaModelo, protocoloModelo, seguirVista } from './modelos';
import { olvidar, pieza, protocolo, registro, type Caja } from './mosaicos';
import { COBERTURA, olvidarCobertura, protocoloCobertura, urlCobertura } from './radar';
import { TRAMOS } from './rayos';
import { DE_PISTA, Pista, type Cuadro, type Hora } from './pista';

type Linea = [number, number][];
const BASE = baseJSON as unknown as Record<'rios' | 'lagos' | 'provincias' | 'paises' | 'costa' | 'rutas', Linea[]>;
const REGION = regionJSON as unknown as Record<'costa' | 'paises' | 'provincias' | 'lagos', Linea[]> & { ciudades: [string, number, number, number][] };
const PUEBLOS = pueblosJSON as unknown as [string, number, number, number, number][];

ml.setWorkerUrl(new URL(rutaWorker, location.href).href);
ml.addProtocol('pieza', protocolo);
ml.addProtocol('modelo', protocoloModelo);
ml.addProtocol('cobertura', protocoloCobertura);
ml.addProtocol('oscuro', protocoloFondo);

/** MapLibre dibuja las letras con las de la página: familia y grosor */
const LETRA = ['Archivo', 'SemiBold'], LETRA_FINA = ['Archivo', 'Medium'];
const lineas = (xs: Linea[]): GeoJSON.Feature => ({ type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: xs } });
const punto = (p: Punto, properties: Record<string, unknown> = {}): GeoJSON.Feature => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } });
const juntas = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features });
export const circulo = (c: Punto, km: number, n = 96): Linea => Array.from({ length: n + 1 }, (_, i) => { const p = destino(c, (360 * i) / n, km); return [p.lon, p.lat]; });

/** Colores de lo propio según lo que haya debajo */
const TINTAS = {
  oscuro: { suelo: SUELO_OSCURO, linea: '#dfe7ec', halo: '#0b1016', letra: '#ffffff', agua: '#6fa8cf' },
  claro: { suelo: '#e6e9e2', linea: '#26313b', halo: '#ffffff', letra: '#10161c', agua: '#3f7cad' },
} as const;

/** Encima de estas capas va cada cosa: el orden no depende de cuándo se agrega */
const PISOS = ['piso-principal', 'piso-lineas', 'piso-datos', 'piso-rayos', 'piso-letras'] as const;
type Piso = (typeof PISOS)[number];

export type Trazo = 'flechas' | 'curvas';

/** Cada pueblo aparece desde cierto zoom */
const POR_TAMANO: ml.ExpressionFilterSpecification = ['<=', ['get', 'r'], ['+', ['zoom'], 0.4]];
/** El IGN nombra las capitales de provincia desde el zoom 6: con su fondo a la vista quedarían dos veces */
const SIN_CAPITALES: ml.ExpressionFilterSpecification = ['all', POR_TAMANO, ['any', ['<', ['zoom'], 6], ['!', ['in', ['get', 'n'], ['literal', ['Buenos Aires', 'Catamarca', 'Córdoba', 'Corrientes', 'Formosa', 'Jujuy', 'La Plata', 'La Rioja', 'Mendoza', 'Neuquén', 'Paraná', 'Posadas', 'Resistencia', 'Salta', 'San Juan', 'San Luis', 'San Miguel de Tucumán', 'San Salvador de Jujuy', 'Santa Fe', 'Santa Rosa', 'Santiago del Estero', 'Viedma']]]]]];

export class Lienzo {
  readonly mapa: ml.Map;
  private fondo: IdFondo;
  private capa: Capa | null = null;
  private opacidad = 1;
  private readonly principal: Pista;
  /** Viento e isobaras: líneas que van encima de la capa principal */
  private readonly trazos: Record<Trazo, Pista>;
  private temas: Record<Trazo, string | null> = { flechas: null, curvas: null };
  private ultimaFlecha: Hora | null = null;
  private sobre: ReadonlySet<IdSobre> = new Set();
  private listo = false;
  private pendientes: (() => void)[] = [];
  private dia: number | null = null;
  private factorCurvas = 1;
  /** A la hora pedida de la capa le faltan pedazos. Verdadero: no mostrarla, va a venir otra */
  alFaltar: (t: number) => boolean = () => false;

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
          rayos: { type: 'geojson', data: vacia },
          alcance: { type: 'geojson', data: juntas([lineas([circulo(BELL_VILLE, RADIO_MAPA_KM, 180)])]) },
          marcas: { type: 'geojson', data: vacia },
        },
        layers: [{ id: 'suelo', type: 'background' }, ...PISOS.map((id) => ({ id, type: 'background' as const, layout: { visibility: 'none' as const } }))],
      },
    });
    const m = this.mapa;
    seguirVista(() => { const b = m.getBounds(); return [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]; });
    this.principal = new Pista(m, (f, url) => this.armarPrincipal(f, url), ([c], ver) => m.setPaintProperty(c!, 'raster-opacity', ver ? this.opacidad : 0), (t) => this.alFaltar(t));
    const pintarLineas = (capas: string[], ver: boolean) => { for (const c of capas) m.setPaintProperty(c, m.getLayer(c)!.type === 'line' ? 'line-opacity' : 'text-opacity', ver ? 1 : 0); };
    this.trazos = { flechas: new Pista(m, (f, url) => this.armarFlechas(f, url), pintarLineas), curvas: new Pista(m, (f, url) => this.armarCurvas(f, url), pintarLineas) };
    this.mapa.touchZoomRotate.disableRotation();
    this.mapa.keyboard.disableRotation();
    this.mapa.once('style.load', () => {
      this.listo = true;
      this.armar();
      for (const f of this.pendientes.splice(0)) f();
    });
    // Cada imagen que falla ya quedó anotada en su registro
    this.mapa.on('error', () => {});
    this.mapa.on('sourcedata', (e) => { if (e.sourceId?.startsWith(DE_PISTA)) this.revisar(); });
    this.mapa.on('idle', () => { this.revisar(); if (this.capa?.nada || this.capa?.clase === 'radar') this.avisar(); });
    this.mapa.on('zoomend', () => { if (this.ultimaFlecha) this.trazar('flechas', this.temas.flechas, this.ultimaFlecha); });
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
    this.poner('piso-letras', { id: 'n-punto', type: 'circle', source: 'lugares', filter: POR_TAMANO, paint: { 'circle-radius': 2.2, 'circle-color': t.letra, 'circle-stroke-color': t.halo, 'circle-stroke-width': 1.2 } });
    this.poner('piso-letras', {
      id: 'n-texto', type: 'symbol', source: 'lugares', filter: POR_TAMANO,
      layout: { 'text-field': ['get', 'n'], 'text-font': LETRA_FINA, 'text-size': ['interpolate', ['linear'], ['get', 'r'], 1, 15, 7, 13], 'text-anchor': 'left', 'text-offset': [0.5, 0], 'symbol-sort-key': ['get', 'r'], 'text-padding': 5 }, paint: texto,
    });
    this.poner('piso-letras', { id: 'casa-punto', type: 'circle', source: 'casa', paint: { 'circle-radius': 5, 'circle-color': '#ffffff', 'circle-stroke-color': '#0b1016', 'circle-stroke-width': 2.5 } });
    this.poner('piso-letras', { id: 'casa-texto', type: 'symbol', source: 'casa', layout: { 'text-field': ['get', 'n'], 'text-font': ['Archivo', 'Bold'], 'text-size': 15, 'text-anchor': 'left', 'text-offset': [0.75, 0], 'text-allow-overlap': true, 'text-ignore-placement': false, 'symbol-sort-key': -1 }, paint: texto });

    this.poner('piso-rayos', { id: 'r-alcance', type: 'line', source: 'alcance', paint: { 'line-color': t.linea, 'line-width': 1.2, 'line-dasharray': [2, 4], 'line-opacity': 0.8 } });
    this.poner('piso-rayos', { id: 'r-alcance-texto', type: 'symbol', source: 'alcance', layout: { 'text-field': 'hasta acá se buscan rayos', 'symbol-placement': 'line', 'symbol-spacing': 300, 'text-allow-overlap': true, 'text-font': LETRA_FINA, 'text-size': 12.5 }, paint: texto });
    this.poner('piso-rayos', {
      id: 'r-punto', type: 'circle', source: 'rayos', layout: { 'circle-sort-key': ['-', 0, ['get', 'tramo']] },
      paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 1.3, 5, 2.3, 7, 4, 9, 6], 'circle-color': ['match', ['get', 'tramo'], 0, TRAMOS[0].color, 1, TRAMOS[1].color, TRAMOS[2].color], 'circle-stroke-color': '#0b1016', 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 4, 0.6, 7, 1.4] },
    });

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
    m.addSource('ign', { type: 'raster', scheme: 'tms', tiles: [this.fondo === 'oscuro' ? pieza('ign', url).replace(/^pieza:/, 'oscuro:') : pieza('ign', url)], tileSize: 256, minzoom: 3, maxzoom: 17 });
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

  /** Una capa que tapa todo el fondo y que ya llegó: un satélite, casi siempre oscuro, o un mapa de colores, claro */
  private get encima(): IdFondo | null {
    const c = this.capa;
    return !this.principal.visto?.registro.bien ? null : c?.clase === 'gibs' && !c.nada ? 'oscuro' : c?.clase === 'modelo' && c.llena ? 'claro' : null;
  }
  private get tinta() { return TINTAS[this.encima ?? this.fondo]; }

  /** Si no se ve el fondo del IGN, que ya trae límites, ríos y rutas */
  private get tapado(): boolean { return this.sinFondo || this.encima !== null; }
  private pintado = '';

  private tintas(): void {
    const m = this.mapa, t = this.tinta, tapado = this.tapado;
    this.pintado = `${this.encima}|${tapado}`;
    for (const l of ['l-ruta', 'l-provincia', 'l-pais', 'l-costa']) m.setPaintProperty(l, 'line-color', t.linea);
    m.setPaintProperty('l-agua', 'line-color', t.agua);
    m.setPaintProperty('c-halo', 'line-color', t.halo);
    m.setPaintProperty('c-linea', 'line-color', t.letra);
    m.setPaintProperty('r-alcance', 'line-color', t.linea);
    for (const l of ['c-texto', 'n-texto', 'casa-texto', 'r-alcance-texto']) { m.setPaintProperty(l, 'text-color', t.letra); m.setPaintProperty(l, 'text-halo-color', t.halo); }
    m.setPaintProperty('n-punto', 'circle-color', t.letra);
    m.setPaintProperty('n-punto', 'circle-stroke-color', t.halo);
    const ver = (ids: string[], si: boolean) => { for (const id of ids) m.setLayoutProperty(id, 'visibility', si ? 'visible' : 'none'); };
    ver(['l-ruta', 'l-agua', 'l-provincia', 'l-pais', 'l-costa'], tapado);
    // El IGN nombra solo las capitales, así que los pueblos van siempre
    ver(['n-punto', 'n-texto'], this.sobre.has('ciudades'));
    for (const id of ['n-punto', 'n-texto']) m.setFilter(id, tapado ? POR_TAMANO : SIN_CAPITALES);
    ver(['c-halo', 'c-linea', 'c-texto'], this.sobre.has('circulos'));
    ver(['r-alcance', 'r-alcance-texto', 'r-punto'], this.sobre.has('rayos'));
    for (const l of m.getStyle().layers) if (l.type === 'line' && l.id.startsWith(DE_PISTA)) m.setPaintProperty(l.id, 'line-color', l.id.endsWith('halo') ? t.halo : t.letra);
      else if (l.type === 'symbol' && l.id.startsWith(DE_PISTA)) { m.setPaintProperty(l.id, 'text-color', t.letra); m.setPaintProperty(l.id, 'text-halo-color', t.halo); }
  }

  /* ---------------- Capa principal ---------------- */

  /** Cambia de capa: la anterior se saca en el momento, para que nunca quede con la leyenda de la otra. */
  ponerCapa(c: Capa | null): void {
    this.cuando(() => {
      if (c?.id === this.capa?.id) return;
      this.principal.vaciar();
      this.capa = c;
      this.armarCobertura();
      this.tintas();
    });
  }

  private armarPrincipal(fuente: string, url: string): string[] {
    const c = this.capa!;
    if (c.nada) registro(fuente).manchas = [];
    this.mapa.addSource(fuente, c.clase !== 'modelo' ? { type: 'raster', tiles: [pieza(fuente, url)], tileSize: 256, maxzoom: c.nivel } : { type: 'raster', tiles: [piezaModelo(fuente, url)], tileSize: 512, maxzoom: Z_MAX });
    this.poner('piso-principal', { id: fuente, type: 'raster', source: fuente, paint: { 'raster-opacity': 0, 'raster-opacity-transition': { duration: 0 }, 'raster-fade-duration': 0 } });
    return [fuente];
  }

  /** En gris, donde no hay ningún radar. No cambia con la hora. */
  private armarCobertura(): void {
    const m = this.mapa;
    if (m.getLayer(COBERTURA)) m.removeLayer(COBERTURA);
    if (m.getSource(COBERTURA)) m.removeSource(COBERTURA);
    olvidarCobertura();
    if (this.capa?.clase !== 'radar') return;
    m.addSource(COBERTURA, { type: 'raster', tiles: [urlCobertura], tileSize: 256, maxzoom: this.capa.nivel });
    this.poner('piso-lineas', { id: COBERTURA, type: 'raster', source: COBERTURA, paint: { 'raster-fade-duration': 0 } });
    m.moveLayer(COBERTURA, 'piso-principal');
  }

  mostrar(h: Hora, conservar: readonly string[] = []): void { this.cuando(() => { if (this.capa) { this.principal.mostrar(h, conservar); this.revisar(); } }); }
  /** Baja un cuadro sin mostrarlo, para la animación */
  preparar(h: Hora): void { this.cuando(() => { if (this.capa) this.principal.preparar(h); }); }
  cuadro(url: string): Cuadro | null { return this.principal.cuadro(url); }
  get visto(): Cuadro | null { return this.principal.visto; }
  get esperando(): boolean { return this.principal.esperando; }
  /** Suelta los cuadros de la animación y deja solo el que se ve */
  soltar(): void { this.cuando(() => this.principal.soltar()); }

  reintentar(): void {
    this.cuando(() => {
      for (const p of [this.principal, this.trazos.flechas, this.trazos.curvas]) if (p.visto?.registro.mal || p.esperando) p.reintentar();
      if (this.sinFondo) this.armarFondo();
      if (registro(COBERTURA).mal) this.armarCobertura();
    });
  }

  private revisar(): void {
    if (!this.listo) return;
    let cambio = false;
    for (const p of [this.principal, this.trazos.flechas, this.trazos.curvas]) cambio = p.revisar() || cambio;
    if (`${this.encima}|${this.tapado}` !== this.pintado) { this.tintas(); cambio = true; }
    if (cambio) this.avisar();
  }

  /** Lo que se ve del mapa, sin lo que tapa el panel de abajo */
  get vista(): Caja {
    const m = this.mapa, c = m.getContainer(), tapa = c.parentElement?.querySelector('.m-abajo')?.clientHeight ?? 0;
    const a = ml.MercatorCoordinate.fromLngLat(m.unproject([0, 0])), b = ml.MercatorCoordinate.fromLngLat(m.unproject([c.clientWidth, c.clientHeight - tapa]));
    return [a.x, a.y, b.x, b.y];
  }

  ponerOpacidad(v: number): void { this.opacidad = v; this.cuando(() => this.principal.repintar()); }

  /* ---------------- Flechas y curvas ---------------- */

  /** `tema`: qué son. Si cambia, lo anterior se saca en el momento. null: nada. */
  trazar(que: Trazo, tema: string | null, h: Hora | null): void {
    if (que === 'flechas') { this.ultimaFlecha = h; if (h) h = { t: h.t, url: `${h.url}&arrows=true&hasta=${this.nivelFlechas}` }; }
    this.cuando(() => {
      const p = this.trazos[que];
      if (tema !== this.temas[que]) { p.vaciar(); this.temas[que] = tema; }
      if (que === 'curvas') { const c = capaDe(tema); this.factorCurvas = (c?.clase === 'modelo' && c.factor) || 1; }
      if (h) p.mostrar(h); else p.vaciar();
      this.revisar();
    });
  }
  trazo(que: Trazo): Pista { return this.trazos[que]; }

  /** La librería pone 25 flechas por mosaico: con los de un nivel más lejano quedan a unos 40 píxeles una de otra, y se distinguen */
  private get nivelFlechas(): number { return Math.max(0, Math.round(this.mapa.getZoom() - 1)); }

  private armarFlechas(fuente: string, url: string): string[] {
    this.mapa.addSource(fuente, { type: 'vector', tiles: [piezaModelo(fuente, url)], maxzoom: Number(/&hasta=(\d+)/.exec(url)![1]) });
    const base = { type: 'line' as const, source: fuente, 'source-layer': 'wind-arrows', layout: { 'line-cap': 'round' as const, 'line-join': 'round' as const } }, t = this.tinta, nada = { duration: 0 };
    this.poner('piso-datos', { id: `${fuente}-halo`, ...base, paint: { 'line-color': t.halo, 'line-width': 3, 'line-opacity': 0, 'line-opacity-transition': nada } });
    this.poner('piso-datos', { id: `${fuente}-linea`, ...base, paint: { 'line-color': t.letra, 'line-width': 1.3, 'line-opacity': 0, 'line-opacity-transition': nada } });
    return [`${fuente}-halo`, `${fuente}-linea`];
  }

  private armarCurvas(fuente: string, url: string): string[] {
    this.mapa.addSource(fuente, { type: 'vector', tiles: [piezaModelo(fuente, url)], maxzoom: Z_MAX });
    const base = { source: fuente, 'source-layer': 'contours' }, t = this.tinta, nada = { duration: 0 };
    this.poner('piso-datos', { id: `${fuente}-halo`, type: 'line', ...base, paint: { 'line-color': t.halo, 'line-width': 3, 'line-opacity': 0, 'line-opacity-transition': nada } });
    this.poner('piso-datos', { id: `${fuente}-linea`, type: 'line', ...base, paint: { 'line-color': t.letra, 'line-width': 1.4, 'line-opacity': 0, 'line-opacity-transition': nada } });
    this.poner('piso-letras', { id: `${fuente}-texto`, type: 'symbol', ...base, layout: { 'symbol-placement': 'line', 'symbol-spacing': 200, 'text-max-angle': 360, 'text-rotation-alignment': 'viewport', 'text-field': ['to-string', ['round', ['*', ['to-number', ['get', 'value']], this.factorCurvas]]], 'text-font': LETRA, 'text-size': 13, 'text-padding': 4 }, paint: { 'text-color': t.letra, 'text-halo-color': t.halo, 'text-halo-width': 2, 'text-opacity': 0, 'text-opacity-transition': nada } });
    return [`${fuente}-halo`, `${fuente}-linea`, `${fuente}-texto`];
  }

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

  /** null: no se muestran */
  ponerRayos(xs: readonly (Punto & { tramo: number })[] | null): void {
    this.cuando(() => (this.mapa.getSource('rayos') as ml.GeoJSONSource).setData(juntas((xs ?? []).map((q) => punto(q, { tramo: q.tramo })))));
  }

  marcar(o: { yo: (Punto & { error: number }) | null; tocado: Punto | null }): void {
    this.cuando(() => (this.mapa.getSource('marcas') as ml.GeoJSONSource).setData(juntas([
      ...(o.yo ? [punto(o.yo, { que: 'yo' }), { ...lineas([circulo(o.yo, Math.max(0.05, o.yo.error / 1000), 48)]), properties: { que: 'zona' } }] : []),
      ...(o.tocado ? [punto(o.tocado, { que: 'tocado' })] : []),
    ])));
  }

  destruir(): void {
    for (const p of [this.principal, this.trazos.flechas, this.trazos.curvas]) p.olvidar();
    seguirVista(() => null);
    this.mapa.remove();
  }
}
