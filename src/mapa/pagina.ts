/** La página del mapa: controles flotantes, panel de capas, leyenda y línea de tiempo. El dibujo está en lienzo.ts. */
import { html, nothing, svg, type TemplateResult } from 'lit-html';
import type { App } from '../app/app';
import { Espera } from '../app/fuente';
import { ratoVivo, type Rato } from '../app/historia';
import type { Rutas } from '../app/rutas';
import { nombreTiempo } from '../fuentes/openmeteo';
import { mensajeDe } from '../fuentes/red';
import { alturaSol } from '../nucleo/astro';
import { BELL_VILLE, distanciaKm, nombreRumbo, rumbo, type Punto } from '../nucleo/geo';
import { DIA, MIN, claveDia, edadTexto, esViejo, faltaTexto, fechaCorta, horaConDia, horaLocal, lasHoras, reloj } from '../nucleo/tiempo';
import { con, minuscula, num, procedencia, valor } from '../ui/piezas';
import { RADAR_SMN } from '../ui/secciones';
import { RADIO_MAPA_KM } from '../fuentes/rayos';
import { CREDITO_FOCOS, CREDITO_IGN, CREDITO_RAYOS, FONDOS, GRUPOS, MODELOS, RAYOS, SOBRE, capaDe, tiempoDe, type GuiaRayos, type Capa, type CapaModelo, type Credito, type IdFondo, type IdPestana, type IdSobre } from './catalogo';
import { INICIAL, escribirConsulta, leerConsulta, type EstadoMapa } from './estado';
import { pedirDiaFocos, pedirHoras, urlGibs } from './gibs';
import { cifra, leyenda, leyendaRayos } from './leyenda';
import { Lienzo, type Trazo } from './lienzo';
import { linea } from './linea';
import { CORRIDA_VIEJA, horasDe, masCercana, pedirCorrida, urlModelo, valorEn, type Corrida } from './modelos';
import { hayAlgo, registro } from './mosaicos';
import { pasadaDe } from './pasada';
import { pedirPunto, type ValoresPunto } from './punto';
import { COBERTURA, pedirRadar, urlRadar, type Radar } from './radar';
import { enElMapa } from './rayos';
import './mapa.css';

const CADA = 5 * MIN, GUARDADO = 'mapa-2';
const SIN_IGN = 'El fondo del IGN no responde. Se ven los límites y las ciudades que trae la página.';

const icono = {
  capas: svg`<path d="M12 3 2.5 8 12 13l9.5-5zM2.5 12 12 17l9.5-5M2.5 16 12 21l9.5-5" />`,
  yo: svg`<circle cx="12" cy="12" r="6.5" /><circle cx="12" cy="12" r="1.6" fill="currentColor" /><path d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4" />`,
  compartir: svg`<path d="M12 15V2.5M7.5 6.5 12 2.5l4.5 4M5 11v10h14V11" />`,
  mas: svg`<path d="M12 4v16M4 12h16" />`, menos: svg`<path d="M4 12h16" />`, cerrar: svg`<path d="m5 5 14 14M19 5 5 19" />`,
  andar: svg`<path d="M7 4.5v15l12-7.5z" fill="currentColor" />`, parar: svg`<path d="M7.5 5v14M16.5 5v14" stroke-width="3.4" />`,
};
const dibujo = (que: keyof typeof icono) => html`<svg viewBox="0 0 24 24" aria-hidden="true">${icono[que]}</svg>`;

interface Horas { id: string; v: number[]; /** Solo en los modelos */ corrida: Corrida | null; radar?: Radar; error: string | null; pidiendo: boolean; /** Horas anunciadas a las que todavía les faltan pedazos */ flojas: Set<number> }
/** Viento o isobaras que se están dibujando encima */
interface Encima { capa: CapaModelo; t: number | null; error: string | null }
/** Hasta cuántas horas publicadas para atrás se busca una completa */
const ATRAS = 6;
const PESTANAS: readonly (readonly [IdPestana, string])[] = [['satelite', 'Satélite'], ['modelos', 'Modelos'], ['radar', 'Radar'], ['encima', 'Encima']];
const pestanaDe = (id: string | null): IdPestana => GRUPOS.find((g) => g.capas.some((c) => c.id === id))?.pestana ?? 'encima';
/** Lo que se dibuja con las superposiciones: las mismas variables que las capas de viento y presión del ECMWF */
const VIENTO = capaDe('viento-suelo') as CapaModelo, ISOBARAS = capaDe('presion') as CapaModelo;

export class PaginaMapa {
  private e: EstadoMapa = INICIAL;
  private lienzo: Lienzo | null = null;
  private sinMapa: string | null = null;
  private horas: Horas | null = null;
  /** null: la última que haya */
  private elegida: number | null = null;
  private panel: 'capas' | 'punto' | null = null;
  private abridor: HTMLElement | null = null;
  private tocado: { p: Punto; v: ValoresPunto | null; error: string | null; corte: AbortController; /** Lo que marca la capa de un modelo ahí */ ahi: { url: string; v: { v: number; rumbo: number | null } | null } | null } | null = null;
  private yo: (Punto & { error: number }) | null = null;
  private buscandome = false;
  private aviso: string | null = null;
  private relojAviso = 0;
  private andando = false;
  private focos: { t: number | null; error: string | null; pidiendo: boolean } = { t: null, error: null, pidiendo: false };
  private readonly espera = new Espera();
  /** Al volver a la página se pide en el momento, salvo que se haya pedido recién */
  private readonly descanso = new Espera();
  private fallas = 0;
  private opacidad = 1;
  private escribir = 0;
  private sinFondo = false;
  private pestana: IdPestana = 'satelite';
  private encima: Record<Trazo, Encima | null> = { flechas: null, curvas: null };
  /** Los rayos que se están dibujando. `futuro`: la hora que se mira todavía no pasó */
  private rayos: { clave: string; futuro: boolean; rato: Rato | null } = { clave: '', futuro: false, rato: null };
  private demora = 0;

  constructor(private readonly app: App, private readonly rutas: Rutas) {}

  /* ---------------- Entrar y salir ---------------- */

  /** Se llama en cada dibujo con la página del mapa a la vista */
  montar(caja: HTMLElement): void {
    if (this.lienzo && this.lienzo.mapa.getContainer() === caja) return this.alDia();
    this.desmontar();
    let guardado: EstadoMapa | null = null;
    try { guardado = leerConsulta(localStorage.getItem(GUARDADO) ?? ''); } catch { /* modo privado */ }
    this.e = leerConsulta(location.search, guardado ?? INICIAL) ?? guardado ?? INICIAL;
    this.elegida = null;
    try {
      this.sinFondo = false;
      this.lienzo = new Lienzo(caja, this.e, () => {
        if (this.lienzo?.sinFondo && !this.sinFondo) { this.sinFondo = true; this.decir(SIN_IGN); }
        this.app.cambio();
      });
    } catch {
      this.sinMapa = 'Este navegador no pudo abrir el mapa: necesita WebGL, que está apagado o no está.';
      return this.app.cambio();
    }
    this.sinMapa = null;
    this.lienzo.alFaltar = (t) => this.alFaltar(t);
    const m = this.lienzo.mapa;
    m.on('moveend', () => { const c = m.getCenter().wrap(); this.poner({ lat: c.lat, lon: c.lng, z: m.getZoom() }); });
    // Moverse a mano corta la animación: cada cuadro tendría que bajar la zona nueva
    m.on('movestart', (ev) => { if ((ev as { originalEvent?: unknown }).originalEvent) this.parar(); });
    m.on('click', (ev) => this.tocar({ lat: ev.lngLat.wrap().lat, lon: ev.lngLat.wrap().lng }));
    this.lienzo.ponerSobre(this.e.sobre);
    this.aplicarCapa();
    this.poner({});
  }

  desmontar(): void {
    if (!this.lienzo) return;
    this.andando = false;
    clearTimeout(this.demora);
    this.rayos = { clave: '', futuro: false, rato: null };
    this.tocado?.corte.abort();
    this.tocado = null;
    this.panel = null;
    this.lienzo.destruir();
    this.lienzo = null;
  }

  private poner(c: Partial<EstadoMapa>): void {
    this.e = { ...this.e, ...c };
    clearTimeout(this.escribir);
    // Safari corta si la dirección cambia muchas veces seguidas
    this.escribir = window.setTimeout(() => {
      if (!this.lienzo) return;
      const q = escribirConsulta(this.e);
      this.rutas.consulta(q);
      try { localStorage.setItem(GUARDADO, q); } catch { /* modo privado */ }
    }, 250);
    this.app.cambio();
  }

  /* ---------------- Capas y horas ---------------- */

  private get capa(): Capa | null { return capaDe(this.e.capa); }
  /** De quién son las horas de la línea de tiempo: de la capa, o de lo que haya encima si no hay capa */
  private get guia(): Capa | GuiaRayos | null { return this.capa ?? (this.e.sobre.has('rayos') ? RAYOS : this.e.sobre.has('viento') ? VIENTO : this.e.sobre.has('isobaras') ? ISOBARAS : null); }
  /** Lo más parecido a «ahora»: en lo observado, lo último; en un pronóstico, la hora más cercana */
  private get deAhora(): number | null {
    const v = this.horas?.v ?? [];
    return (this.guia?.clase === 'modelo' ? masCercana(v, reloj.ahora()) ?? v[0] : v.slice(-ATRAS).filter((t) => !this.horas!.flojas.has(t)).at(-1) ?? v.at(-1)) ?? null;
  }
  /** La fuente anunció esa hora sin tener todas las imágenes: si nadie la eligió, va la anterior */
  private alFaltar(t: number): boolean {
    const h = this.horas;
    if (this.elegida !== null || !h || h.flojas.has(t) || t !== this.deAhora) return false;
    h.flojas.add(t);
    queueMicrotask(() => { if (this.horas === h && this.elegida === null) { this.ver(this.t); this.app.cambio(); } });
    return true;
  }
  private get t(): number | null { return this.elegida ?? this.deAhora; }
  private url(t: number): string | null {
    const c = this.capa, h = this.horas;
    return !c ? null : c.clase === 'gibs' ? urlGibs(c, t) : c.clase === 'radar' ? h?.radar ? urlRadar(h.radar, t) : null : h?.corrida ? urlModelo(h.corrida, c.variable, t, '&color_blend=true') : null;
  }
  /** Pone esa hora en el mapa, con todo lo que va encima */
  private ver(t: number | null, conservar: readonly string[] = []): void {
    const url = t === null ? null : this.url(t);
    if (url) this.lienzo?.mostrar({ t: t!, url }, conservar);
    this.verEncima();
    this.verRayos();
  }

  /* ---------------- Rayos ---------------- */

  /** Con un dato nuevo de rayos, o al pasar un minuto, se vuelven a pintar */
  private alDia(): void {
    if (this.guia?.clase === 'rayos' && this.horas) this.ponerHorasRayos(this.horas);
    this.verRayos();
  }

  /** Cada 5 minutos en las últimas 2 horas, y al final el último dato */
  private ponerHorasRayos(h: Horas): void {
    const d = this.app.rayos.v, paso = 5 * MIN;
    h.error = d ? null : this.app.rayos.error;
    if (!d || h.v.at(-1) === d.fin) return;
    h.v = [...Array.from({ length: 24 }, (_, k) => (Math.floor((d.fin - 2 * MIN) / paso) - 23 + k) * paso), d.fin];
    if (this.elegida !== null && !h.v.includes(this.elegida)) this.elegida = null;
  }

  /** En la animación, cada cuadro lleva solo sus 5 minutos: con 30 serían unos 14 MB */
  private ratoDe(t: number | null): Rato {
    const f = this.app.rayos;
    return t === null ? ratoVivo(f.v, f.error, f.pidiendo, reloj.ahora()) : this.app.historia.en(t, this.andando ? 5 : 30);
  }

  private verRayos(): void {
    const l = this.lienzo, t = this.elegida, ahora = reloj.ahora();
    if (!l) return;
    if (!this.e.sobre.has('rayos')) { if (this.rayos.clave) { this.rayos = { clave: '', futuro: false, rato: null }; l.ponerRayos(null); } return; }
    const futuro = t !== null && t > ahora + MIN, rato = futuro ? null : this.ratoDe(t), ref = t ?? ahora;
    if (rato?.cargando && t !== null && !this.andando) {
      // Al arrastrar la línea de tiempo se pasa por muchas horas: se baja la que queda
      clearTimeout(this.demora);
      this.demora = window.setTimeout(() => { if (this.elegida === t) void this.app.historia.pedir(t); }, 350);
    }
    const clave = `${t}|${Math.floor(ref / MIN)}|${rato?.fin}|${rato?.ventanas.map((w) => w.celdas.length + (w.lejos?.length ?? 0)).join()}`;
    if (clave !== this.rayos.clave) l.ponerRayos(rato && enElMapa(rato.ventanas, ref));
    this.rayos = { clave, futuro, rato };
  }

  /** Viento e isobaras: a la hora de lo que se está mirando, o a la de ahora */
  private verEncima(): void {
    const c = this.capa?.clase === 'modelo' ? this.capa : null, t = this.t ?? reloj.ahora();
    this.trazar('flechas', c?.flechas ? c : this.e.sobre.has('viento') ? VIENTO : null, t);
    this.trazar('curvas', c?.curvas ? c : this.e.sobre.has('isobaras') ? ISOBARAS : null, t);
  }
  private trazar(que: Trazo, capa: CapaModelo | null, t: number): void {
    if (!capa) { this.encima[que] = null; return void this.lienzo?.trazar(que, null, null); }
    const antes = this.encima[que], e: Encima = (this.encima[que] = antes?.capa === capa ? antes : { capa, t: null, error: null });
    pedirCorrida(capa.modelo, reloj.ahora()).then((r) => {
      if (this.encima[que] !== e) return;
      horasDe(r, capa.variable, reloj.ahora());
      e.t = masCercana(r.horas, t);
      e.error = e.t === null ? 'El modelo no tiene esa hora.' : null;
      this.lienzo?.trazar(que, capa.id, e.t === null ? null : { t: e.t, url: urlModelo(r, capa.variable, e.t, que === 'curvas' ? `&contours=true&intervals=${capa.curvas! / (capa.factor ?? 1)}` : '') });
    }).catch((x: unknown) => { e.error = mensajeDe(x); if (e.t === null) this.lienzo?.trazar(que, capa.id, null); }).finally(() => this.app.cambio());
  }

  elegirCapa(id: string | null): void {
    if (id === this.e.capa) return;
    this.parar();
    this.elegida = null;
    this.poner({ capa: id });
    this.aplicarCapa();
  }

  private aplicarCapa(): void {
    const c = this.guia;
    this.lienzo?.ponerCapa(this.capa);
    if (this.horas?.id !== c?.id) this.horas = c && { id: c.id, v: [], corrida: null, error: null, pidiendo: false, flojas: new Set() };
    this.fallas = 0;
    if (!this.horas?.v.length) this.verEncima();
    this.verRayos();
    this.actualizar();
  }

  /** Pide las horas publicadas, y si hay una más nueva la pone */
  actualizar(): void {
    this.espera.poner(CADA);
    this.descanso.poner(30_000);
    void this.actualizarFocos();
    const c = this.guia, h = this.horas;
    if (!c || !h || h.pidiendo) return;
    if (c.clase === 'rayos') {
      // Los pide la página, cada minuto
      if (this.app.rayos.error) void this.app.rayos.pedir();
      this.ponerHorasRayos(h);
      return this.ver(this.t);
    }
    h.pidiendo = true;
    this.app.cambio();
    const ahora = reloj.ahora();
    (c.clase === 'gibs' ? pedirHoras(c, ahora) : c.clase === 'radar' ? pedirRadar().then((r) => { h.radar = r; return r.horas.map((x) => x.t); }) : pedirCorrida(c.modelo, ahora).then((r) => { const v = horasDe(r, c.variable, ahora); h.corrida = r; return v; })).then((v) => {
      h.v = v;
      h.flojas.clear(); // puede que ya estén
      h.error = null;
      if (this.horas !== h) return;
      this.fallas = 0;
      if (this.elegida !== null && !v.includes(this.elegida)) this.elegida = null;
      if (!this.andando) this.ver(this.t);
    }, (e: unknown) => {
      h.error = mensajeDe(e);
      if (this.horas === h) this.espera.poner(Math.min(CADA, 30_000 * 2 ** this.fallas++));
    }).finally(() => { h.pidiendo = false; this.app.cambio(); });
  }

  private async actualizarFocos(): Promise<void> {
    const f = this.focos;
    if (!this.e.sobre.has('focos') || f.pidiendo) return;
    f.pidiendo = true;
    try { f.t = await pedirDiaFocos(reloj.ahora()); f.error = null; this.lienzo?.ponerDiaFocos(f.t); } catch (e) { f.error = mensajeDe(e); }
    f.pidiendo = false;
    this.app.cambio();
  }

  /** Cada tanto, y al volver a la página */
  latido(): void { if (this.lienzo && !document.hidden && this.espera.cumplida) this.actualizar(); }
  volver(): void { if (this.lienzo && this.descanso.cumplida) this.actualizar(); }

  private elegirHora(t: number): void {
    this.parar();
    this.elegida = t === this.deAhora ? null : t;
    this.ver(t);
    this.app.cambio();
  }

  private alternar(id: IdSobre, si: boolean): void {
    const s = new Set(this.e.sobre);
    if (si) s.add(id); else s.delete(id);
    this.poner({ sobre: s });
    this.lienzo?.ponerSobre(s);
    if (id === 'focos' && si) void this.actualizarFocos();
    // Sin capa principal, la línea de tiempo es de lo que haya encima
    if (this.horas?.id !== this.guia?.id) { this.parar(); this.elegida = null; this.aplicarCapa(); } else { this.verEncima(); this.verRayos(); }
  }

  private ponerFondo(f: IdFondo): void { this.poner({ fondo: f }); this.lienzo?.ponerFondo(f); }

  /* ---------------- Animación ---------------- */

  private parar(): void {
    if (!this.andando) return;
    this.andando = false;
    this.lienzo?.soltar();
    this.app.cambio();
  }

  private async andar(): Promise<void> {
    const h = this.horas, l = this.lienzo;
    if (!h || !l || h.v.length < 2) return;
    this.andando = true;
    const desde = this.elegida, pasada = pasadaDe(h.v.filter((t) => !h.flojas.has(t)), this.guia!.clase === 'modelo' ? this.t : null), urls = pasada.map((t) => this.url(t));
    // Lo que manda cuándo pasar al siguiente: la capa, o lo que haya encima si no hay capa
    const conRayos = this.e.sobre.has('rayos') && !this.app.ahorro, yaPaso = (t: number) => t <= reloj.ahora();
    const listo = (k: number) => (urls[k] ? l.cuadro(urls[k])?.listo : !l.trazo('flechas').esperando && !l.trazo('curvas').esperando) && !(conRayos && yaPaso(pasada[k]!) && this.app.historia.en(pasada[k]!, 5).cargando);
    this.app.cambio();
    for (const [k, t] of pasada.entries()) {
      // Este y los dos que siguen: bajar todos juntos demora el primero
      for (const x of [k, k + 1, k + 2]) if (urls[x]) l.preparar({ t: pasada[x]!, url: urls[x] });
      if (conRayos) for (const x of [k, k + 1, k + 2]) if (pasada[x] && yaPaso(pasada[x])) void this.app.historia.pedir(pasada[x], 5);
      if (!urls[k]) { this.elegida = t; this.ver(t); }
      const tope = performance.now() + 9000;
      while (this.andando && !listo(k) && performance.now() < tope) await new Promise((s) => setTimeout(s, 60));
      if (!this.andando || this.lienzo !== l) return;
      // Un cuadro con agujeros se confunde con cielo despejado: se saltea
      if (urls[k] && l.cuadro(urls[k])?.registro.faltan) continue;
      this.elegida = t;
      this.ver(t, urls.filter((x) => x !== null));
      this.app.cambio();
      await new Promise((s) => setTimeout(s, k === pasada.length - 1 ? 1100 : 480));
    }
    if (!this.andando || this.lienzo !== l) return;
    // Terminada, vuelve a donde estaba: un cuadro de otra hora, quieto, se confunde con lo que pasa ahora
    this.parar();
    this.elegida = this.guia?.clase === 'modelo' ? desde : null;
    this.ver(this.t);
    l.soltar();
    this.app.cambio();
  }

  /* ---------------- Tocar, ubicarse, compartir ---------------- */

  private tocar(p: Punto): void {
    if (this.panel === 'capas') return this.cerrar();
    this.tocado?.corte.abort();
    const q = (this.tocado = { p, v: null as ValoresPunto | null, error: null as string | null, corte: new AbortController(), ahi: null });
    this.panel = 'punto';
    this.lienzo?.marcar({ yo: this.yo, tocado: p });
    this.app.cambio();
    pedirPunto(p, q.corte.signal).then((v) => { q.v = v; }, (e: unknown) => { if (!q.corte.signal.aborted) q.error = mensajeDe(e); }).finally(() => this.app.cambio());
  }

  private abrir(que: 'capas', ev: Event): void {
    if (this.panel === que) return this.cerrar();
    this.panel = que;
    this.pestana = pestanaDe(this.e.capa);
    this.abridor = ev.currentTarget as HTMLElement;
    this.app.cambio();
    requestAnimationFrame(() => requestAnimationFrame(() => {
      document.getElementById('m-hoja')?.focus({ preventScroll: true });
      // Que se vea la capa puesta, aunque esté al final de la lista
      const r = document.querySelector<HTMLElement>('.m-rollo'), si = r?.querySelector('input[name=capa]:checked')?.closest('label');
      if (r && si) r.scrollTop += si.getBoundingClientRect().top - r.getBoundingClientRect().top - 60;
    }));
  }

  private cerrar(): void {
    this.tocado?.corte.abort();
    this.tocado = null;
    this.panel = null;
    this.lienzo?.marcar({ yo: this.yo, tocado: null });
    this.abridor?.focus({ preventScroll: true });
    this.abridor = null;
    this.app.cambio();
  }

  private decir(s: string): void {
    this.aviso = s;
    clearTimeout(this.relojAviso);
    this.relojAviso = window.setTimeout(() => { this.aviso = null; this.app.cambio(); }, 6000);
    this.app.cambio();
  }

  private ubicarme(): void {
    if (!navigator.geolocation) return this.decir('Este navegador no permite saber dónde estás.');
    this.buscandome = true;
    this.app.cambio();
    navigator.geolocation.getCurrentPosition(({ coords: c }) => {
      this.buscandome = false;
      this.yo = { lat: c.latitude, lon: c.longitude, error: c.accuracy };
      this.lienzo?.marcar({ yo: this.yo, tocado: this.tocado?.p ?? null });
      this.lienzo?.mapa.flyTo({ center: [c.longitude, c.latitude], zoom: Math.max(8, this.e.z) });
      const km = distanciaKm(BELL_VILLE, this.yo);
      this.decir(km < 3 ? 'Estás en Bell Ville o muy cerca.' : `Estás a ${num(km)} km de Bell Ville.`);
    }, (e) => {
      this.buscandome = false;
      this.decir(e.code === 1 ? 'No diste permiso para usar tu ubicación. Se cambia en los ajustes del navegador.' : e.code === 3 ? 'La ubicación tardó demasiado. Probá de nuevo al aire libre.' : 'El teléfono no pudo saber dónde está.');
    }, { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 });
  }

  private async compartir(): Promise<void> {
    const url = location.origin + location.pathname + escribirConsulta(this.e);
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) return void (await navigator.share({ title: 'Cielo Bell Ville', url }));
      await navigator.clipboard.writeText(url);
      this.decir('Enlace copiado. Abre esta capa y este lugar, siempre con lo último que haya.');
    } catch (e) {
      if ((e as Error).name !== 'AbortError') this.decir('No se pudo copiar. El enlace es la dirección de esta página.');
    }
  }

  /* ---------------- Lo que se ve ---------------- */

  /** Qué hora tiene lo que está dibujado, y qué anda mal */
  private estadoCapa(ahora: number): { hora: TemplateResult | string; falla: string | null; nota: string | null; corrida?: TemplateResult } {
    const c = this.guia, h = this.horas, l = this.lienzo, v = (this.capa ? l?.visto : l?.trazo(this.e.sobre.has('viento') ? 'flechas' : 'curvas').visto) ?? null;
    if (!c || !h) return { hora: '', falla: null, nota: null };
    if (c.clase === 'rayos') {
      const r = this.rayos.rato;
      if (!r?.fin) return { hora: r?.cargando ? 'Buscando los últimos…' : '', falla: r?.cargando ? null : `Falta el dato de rayos: no se sabe si hubo. ${r?.motivo ?? ''}`, nota: null };
      return { hora: html`${horaConDia(r.fin, ahora)}, ${edadTexto(r.fin, ahora)}`, falla: null, nota: this.textoRayos(r) };
    }
    const r = v?.registro, real = v ? r?.real ?? v.t : null;
    const roto = v && r && !r.bien && r.mal > 0;
    const partes = v && r && r.bien > 0 && (r.mal > 0 || r.faltan > 0);
    const falla = h.error && !h.v.length ? h.error : roto ? r.error ?? 'No llegó la imagen.' : partes ? r.faltan ? 'Faltan partes: la fuente todavía no tiene la imagen completa. Donde falta, no se sabe qué hay.' : 'Faltan partes de la imagen: no llegaron todas.' : h.error ? `No se pudo buscar una más nueva. ${h.error}` : null;
    let nota: string | null = null;
    if (v && r && !r.bien && !r.mal && r.vacias + r.faltan > 0) nota = 'La fuente no tiene imagen para esta zona a esta hora.';
    else if (v && real !== null && c.clase === 'gibs' && c.deDia && alturaSol(real, { lat: this.e.lat, lon: this.e.lon }) < 2) nota = 'A esa hora era de noche acá, y esta capa necesita sol. De noche sirven el infrarrojo y el color natural.';
    else if (c.id === 'uv' && real !== null && alturaSol(real, { lat: this.e.lat, lon: this.e.lon }) < 0) nota = 'A esa hora es de noche acá y el índice es 0. Corré la línea de tiempo hasta el mediodía.';
    else if (c.clase === 'radar' && v?.listo) nota = registro(COBERTURA).mal ? 'No llegó el mapa de cobertura: que no haya colores no quiere decir que no llueva.' : !hayAlgo(registro(COBERTURA), l!.vista) ? 'Ningún radar de esta red ve esta zona: no se sabe si llueve.' : 'Esta red no llega a Bell Ville. En gris, donde no hay radar.';
    else if (c.nada && this.capa && v?.listo && r?.bien && !r.mal && !hayAlgo(r, l!.vista)) nota = c.nada;
    if (real === null || roto) return { hora: falla ? '' : 'Buscando la última…', falla, nota };
    if (c.clase === 'modelo') {
      const viejo = h.corrida && ahora - h.corrida.salida > CORRIDA_VIEJA;
      return { hora: html`${horaConDia(real, ahora)}, ${real <= ahora ? 'la hora que corre' : faltaTexto(real, ahora)}`, falla, nota, corrida: h.corrida
        ? html`${MODELOS[c.modelo].nombre}, calculado con los datos de ${lasHoras(h.corrida.salida, ahora)}${viejo ? html` <strong class="viejo">Corrida de ${edadTexto(h.corrida.salida, ahora)}</strong>` : nothing}` : undefined };
    }
    const dia = c.clase === 'gibs' && c.cada === 'dia';
    const medio = real + 12 * 60 * MIN, dias = Math.round((Date.parse(claveDia(ahora)) - Date.parse(claveDia(medio))) / DIA);
    const hora = dia ? html`día ${fechaCorta(medio)} entero${dias > 0 ? html` <strong class="viejo">Dato de ${dias === 1 ? 'ayer' : `hace ${dias} días`}</strong>` : nothing}` : html`${horaConDia(real, ahora)}${this.elegida !== null || !esViejo(real, ahora) ? `, ${edadTexto(real, ahora)}` : nothing}
      ${this.elegida === null && esViejo(real, ahora) ? html`<strong class="viejo">Dato de ${edadTexto(real, ahora)}</strong>` : nothing}`;
    return { hora, falla, nota };
  }

  vista(ahora: number): TemplateResult {
    const c = this.guia, h = this.horas, t = this.t, l = this.lienzo, est = this.estadoCapa(ahora), tiempo = tiempoDe(c?.id ?? null), deModelo = c?.clase === 'modelo';
    const cargando = !!c && (l?.esperando || (!this.capa && (l?.trazo('flechas').esperando || l?.trazo('curvas').esperando)) || (h?.pidiendo && !h.v.length));
    return html`<div class="mapa ${this.panel ? 'con-hoja' : ''}" @keydown=${(ev: KeyboardEvent) => { if (ev.key === 'Escape' && this.panel) this.cerrar(); }}>
      <h1 class="oculto">Mapa</h1>
      <div class="m-lienzo" id="lienzo"></div>
      ${this.sinMapa ? html`<div class="m-roto"><p>${this.sinMapa}</p><p class="mas-links"><a href=${this.rutas.href('ahora')}>Ir a Ahora</a></p></div>` : html`
      <div class="m-arriba">
        <div class="m-titulo" aria-live="polite">
          <p class="m-nombre">${this.capa ? this.capa.nombre : c?.clase === 'rayos' ? c.nombre : c ? [this.e.sobre.has('viento') ? 'Viento' : '', this.e.sobre.has('isobaras') ? 'Isobaras' : ''].filter(Boolean).join(' e ').replace('e I', 'e i') : 'Solo el mapa'}</p>
          ${c ? html`<p class="m-hora">${est.hora && typeof est.hora !== 'string' ? html`<span class="m-tipo ${tiempo}">${tiempo === 'observado' ? 'Observado' : 'Pronosticado'}</span> ` : nothing}${est.hora}</p>` : nothing}
          ${est.corrida ? html`<p class="m-chico">${est.corrida}</p>` : nothing}
          ${this.renglonEncima(ahora)}${this.renglonRayos(ahora)}
          ${cargando && l?.visto && t !== null ? html`<p class="m-chico">Cargando ${horaConDia(t, ahora)}…</p>` : nothing}
          ${est.falla ? html`<p class="m-falla">${est.falla} <button type="button" class="enlace" @click=${() => { this.lienzo?.reintentar(); this.actualizar(); }}>Reintentar</button></p>` : nothing}
          ${est.nota ? html`<p class="m-chico">${est.nota}</p>` : nothing}
          ${c?.clase === 'radar' && est.nota && !this.andando && !hayAlgo(registro(COBERTURA), l!.vista) ? html`<button type="button" class="enlace" @click=${() => l?.mapa.flyTo({ center: [-59, -30], zoom: 4 })}>Ver dónde hay radar</button>` : nothing}
          ${this.elegida !== null && !this.andando ? html`<button type="button" class="enlace" @click=${() => this.elegirHora(this.deAhora!)}>${deModelo ? 'Volver a ahora' : 'Volver a lo último'}</button>` : nothing}
        </div>
        ${this.aviso ? html`<p class="m-suelto" role="status">${this.aviso}</p>` : nothing}
      </div>
      <div class="m-botones">
        <button type="button" class="m-capas" aria-expanded=${this.panel === 'capas'} aria-controls="m-hoja" @click=${(ev: Event) => this.abrir('capas', ev)}>${dibujo('capas')}<span>Capas</span></button>
        <button type="button" aria-label="Mi ubicación" ?disabled=${this.buscandome} @click=${() => this.ubicarme()}>${dibujo('yo')}</button>
        <button type="button" aria-label="Compartir este mapa" @click=${() => void this.compartir()}>${dibujo('compartir')}</button>
        <span class="m-zoom"><button type="button" aria-label="Acercar" @click=${() => l?.mapa.zoomIn()}>${dibujo('mas')}</button><button type="button" aria-label="Alejar" @click=${() => l?.mapa.zoomOut()}>${dibujo('menos')}</button></span>
        <button type="button" class="m-casa" aria-label="Volver a Bell Ville" @click=${() => l?.mapa.flyTo({ center: [BELL_VILLE.lon, BELL_VILLE.lat], zoom: INICIAL.z })}>BV</button>
      </div>
      ${this.panel === 'capas' ? this.hojaCapas(ahora) : this.panel === 'punto' && this.tocado ? this.hojaPunto(ahora) : nothing}
      <div class="m-abajo">
        ${this.capa ? leyenda(this.capa.leyenda, this.capa.nombre) : nothing}${this.e.sobre.has('rayos') ? leyendaRayos() : nothing}
        ${c && h && h.v.length > 1 && t !== null ? html`<div class="m-tiempo">
          <button type="button" class="m-andar" aria-label=${this.andando ? 'Parar' : 'Ver la animación'} @click=${() => (this.andando ? this.parar() : void this.andar())}>${dibujo(this.andando ? 'parar' : 'andar')}</button>
          ${linea({ tiempo: tiempo!, horas: h.v, t, ahora, elegir: (x) => this.elegirHora(x), afuera: () => this.decir(tiempo === 'observado' ? 'Eso todavía no pasó. Para lo que viene, elegí un modelo en Capas.' : 'Esto es un pronóstico. Para lo que ya pasó, elegí un satélite en Capas.') })}</div>` : nothing}
        ${this.creditos()}
      </div>`}
    </div>`;
  }

  /** Con un satélite debajo, viento e isobaras igual son un pronóstico, y a veces de otra hora */
  private renglonEncima(ahora: number): TemplateResult | typeof nothing {
    if (tiempoDe(this.guia?.id ?? null) !== 'observado') return nothing;
    const xs = (['flechas', 'curvas'] as const).filter((q) => this.encima[q]);
    if (!xs.length) return nothing;
    const n = xs.map((q) => (q === 'flechas' ? 'viento' : 'isobaras')).join(' e '), e = this.encima[xs[0]!]!, mal = xs.map((q) => this.encima[q]!.error ?? this.lienzo?.trazo(q).visto?.registro.error).find(Boolean);
    return html`<p class="m-chico"><span class="m-tipo pronosticado">Pronosticado</span> ${n}${mal ? html`: ${minuscula(mal)}` : e.t !== null ? `, ${horaConDia(e.t, ahora)}` : ''}</p>`;
  }

  /** Que no se vean solo se dice cuando llegó todo el dato */
  private textoRayos(r: Rato): string | null {
    const hay = r.ventanas.some((w) => w.celdas.length || w.lejos?.length);
    return r.cargando ? 'Bajando el resto…' : r.falta ? 'Falta una parte del dato: puede haber más.' : hay ? null : `No se detectó ninguno a menos de ${RADIO_MAPA_KM} km. No significa que sea seguro salir.`;
  }
  private renglonRayos(ahora: number): TemplateResult | typeof nothing {
    const { rato: r, futuro } = this.rayos;
    if (!this.capa || !this.e.sobre.has('rayos') || !this.rayos.clave) return nothing;
    if (futuro) return html`<p class="m-chico">Los rayos no se pronostican: se ven solo hasta ahora.</p>`;
    if (!r?.fin) return r?.cargando ? html`<p class="m-chico">Buscando los rayos de esa hora…</p>` : html`<p class="m-chico"><strong class="viejo">Falta el dato de rayos</strong> No se sabe si hubo. ${r?.motivo ?? ''}</p>`;
    const nota = this.textoRayos(r);
    return html`<p class="m-chico"><span class="m-tipo observado">Observado</span> rayos, de ${horaConDia(r.inicio!, ahora)} a ${horaLocal(r.fin)}${nota ? html`. ${nota}` : nothing}</p>`;
  }

  private detalleEncima(id: IdSobre, ahora: number): TemplateResult | typeof nothing {
    if (id === 'rayos' && this.e.sobre.has(id)) return html`<small class="m-que">Cada punto es una celda del sensor: el rayo puede haber caído a 10 o 15 km de ahí. Se buscan hasta a ${RADIO_MAPA_KM} km de Bell Ville. Para ver los de antes, corré la línea de tiempo.</small>`;
    if ((id !== 'viento' && id !== 'isobaras') || !this.e.sobre.has(id)) return nothing;
    const que = id === 'viento' ? 'flechas' : 'curvas', e = this.encima[que], mal = e?.error ?? this.lienzo?.trazo(que).visto?.registro.error;
    return html`${e?.t ? html`<small class="m-que">Ahora se ve: ${minuscula(e.capa.nombre)}, pronosticado para ${lasHoras(e.t, ahora)}.</small>` : nothing}${mal ? html`<small class="m-falla">${mal}</small>` : nothing}`;
  }

  /** Lo que marca la capa del modelo en el lugar tocado, a la hora que se está viendo */
  private valorAhi(ahora: number): TemplateResult | typeof nothing {
    const q = this.tocado, c = this.capa, l = this.lienzo, v = l?.visto, r = this.horas?.corrida;
    if (!q || !v || !r || c?.clase !== 'modelo') return nothing;
    if (q.ahi?.url !== v.url) {
      const ahi: NonNullable<typeof q.ahi> = (q.ahi = { url: v.url, v: null });
      void valorEn(c, r, v.t, q.p, l.mapa.getZoom()).then((x) => { ahi.v = x; this.app.cambio(); });
    }
    const x = q.ahi!.v, u = c.leyenda.unidad;
    return x ? html`<p class="m-ahi-capa"><span class="m-tipo pronosticado">Pronosticado</span> ${c.nombre}, ${horaConDia(v.t, ahora)}: <b>${cifra(x.v, c.decimales ?? 0)}${u === 'índice' ? '' : u === '%' ? '\u00a0%' : `\u00a0${u}`}${x.rumbo === null ? '' : ` del ${nombreRumbo(x.rumbo)}`}</b></p>` : nothing;
  }

  private creditos(): TemplateResult {
    const xs = [...new Map<string, Credito>([CREDITO_IGN, ...(this.capa?.credito ?? []), ...Object.values(this.encima).flatMap((x) => x?.capa.credito ?? []), ...(this.e.sobre.has('rayos') ? [CREDITO_RAYOS] : []), ...(this.e.sobre.has('focos') ? [CREDITO_FOCOS] : [])].map((x) => [x.texto, x])).values()];
    return html`<p class="m-credito">${xs.map((x, i) => html`${i ? ' · ' : ''}<a href=${x.url} target="_blank" rel="noopener">${x.texto}</a>`)} · Natural Earth · <a href="https://maplibre.org/" target="_blank" rel="noopener">MapLibre</a></p>`;
  }

  private hojaCapas(ahora: number): TemplateResult {
    const est = this.estadoCapa(ahora), f = this.focos;
    const opcion = (c: Capa | null) => {
      const si = (c?.id ?? null) === this.e.capa;
      return html`<label class="m-op"><input type="radio" name="capa" .checked=${si} @change=${() => this.elegirCapa(c?.id ?? null)} />
        <span><b>${c?.nombre ?? 'Ninguna'}</b><small>${c?.corto ?? 'Solo el fondo y lo que va encima'}</small>
        ${si && c ? html`<small class="m-que">${c.que} ${c.clase === 'gibs' ? `Suele llegar con ${c.demora} de demora.` : c.clase === 'modelo' ? `Modelo ${MODELOS[c.modelo].nombre}, ${MODELOS[c.modelo].celda}.` : ''}</small>${est.falla ? html`<small class="m-falla">${est.falla}</small>` : nothing}` : nothing}</span></label>`;
    };
    return html`<section class="m-hoja" id="m-hoja" tabindex="-1" aria-label="Capas del mapa">
      <div class="m-hoja-t"><h2 class="oculto">Capas</h2><div class="m-pestanas" role="tablist" aria-label="Tipos de capa">${PESTANAS.map(([id, n]) => html`<button type="button" role="tab" aria-selected=${this.pestana === id} @click=${() => { this.pestana = id; document.querySelector('.m-rollo')?.scrollTo(0, 0); this.app.cambio(); }}>${n}</button>`)}</div><button type="button" aria-label="Cerrar" @click=${() => this.cerrar()}>${dibujo('cerrar')}</button></div>
      <div class="m-rollo">
        ${GRUPOS.filter((g) => g.pestana === this.pestana).map((g) => html`<fieldset><legend>${g.nombre} <span class="m-tipo ${g.tiempo}">${g.tiempo === 'observado' ? 'Observado' : 'Pronosticado'}</span></legend>${g.capas.map(opcion)}</fieldset>`)}
        ${this.pestana === 'radar' ? html`<fieldset><legend>Radar de Argentina</legend><p class="m-que">El radar oficial lo publica el Servicio Meteorológico Nacional. No permite leerlo en forma automática, así que se abre en su página. Windy también lo muestra, y llega a Bell Ville.</p><p class="botones"><a class="chico" href=${this.rutas.href('radar')}>Radar Argentina, por Windy</a><a class="chico" href=${RADAR_SMN} target="_blank" rel="noopener">Radar oficial del SMN</a></p></fieldset>` : nothing}
        ${this.pestana !== 'encima' ? html`<fieldset>${opcion(null)}</fieldset>${this.transparencia()}` : html`<fieldset><legend>Encima de la capa</legend>${SOBRE.map((s) => html`<label class="m-op"><input type="checkbox" .checked=${this.e.sobre.has(s.id)} @change=${(x: Event) => this.alternar(s.id, (x.target as HTMLInputElement).checked)} />
          <span><b>${s.nombre}</b><small>${s.corto}</small>
          ${s.id === 'focos' && this.e.sobre.has('focos') ? html`<small class="m-que">${f.t !== null ? `Día ${fechaCorta(f.t + 12 * 60 * MIN)} entero, de los satélites NOAA-20 y NOAA-21. ` : f.error ? '' : 'Buscando… '}Marcan calor: puede ser un incendio, una quema o una industria.</small>${f.error || registro('focos').mal ? html`<small class="m-falla">${f.error ?? registro('focos').error}</small>` : nothing}` : this.detalleEncima(s.id, ahora)}</span></label>`)}</fieldset>
        <fieldset><legend>Fondo</legend><div class="m-dos">${FONDOS.map((x) => html`<label class="m-op"><input type="radio" name="fondo" .checked=${this.e.fondo === x.id} @change=${() => this.ponerFondo(x.id)} /><span><b>${x.nombre}</b></span></label>`)}</div>${this.lienzo?.sinFondo ? html`<p class="m-falla">${SIN_IGN} <button type="button" class="enlace" @click=${() => this.lienzo?.reintentar()}>Reintentar</button></p>` : nothing}</fieldset>`}
      </div></section>`;
  }

  private transparencia(): TemplateResult | typeof nothing {
    return this.capa ? html`<fieldset><legend>Transparencia de la capa</legend><input class="m-opaco" type="range" min="0" max="80" step="5" aria-label="Transparencia de la capa" .value=${String(Math.round((1 - this.opacidad) * 100))} aria-valuetext=${`${Math.round((1 - this.opacidad) * 100)} por ciento`}
          @input=${(x: Event) => { this.opacidad = 1 - Number((x.target as HTMLInputElement).value) / 100; this.lienzo?.ponerOpacidad(this.opacidad); }} /></fieldset>` : nothing;
  }

  private hojaPunto(ahora: number): TemplateResult {
    const { p, v, error } = this.tocado!, km = distanciaKm(BELL_VILLE, p);
    const coord = (x: number, pos: string, neg: string) => `${num(Math.abs(x), 3)}° ${x < 0 ? neg : pos}`;
    const fila = (n: string, x: string) => html`<div><dt>${n}</dt><dd>${x === 'sin dato' ? x : valor('mod', x)}</dd></div>`;
    return html`<section class="m-hoja m-punto" id="m-hoja" tabindex="-1" aria-label="Lugar tocado">
      <div class="m-hoja-t"><h2>${km < 1 ? 'Bell Ville' : `A ${num(km, km < 10 ? 1 : 0)}\u00a0km al ${nombreRumbo(rumbo(BELL_VILLE, p))} de Bell Ville`}</h2><button type="button" aria-label="Cerrar" @click=${() => this.cerrar()}>${dibujo('cerrar')}</button></div>
      <div class="m-rollo" aria-live="polite"><p class="m-chico">${coord(p.lat, 'norte', 'sur')}, ${coord(p.lon, 'este', 'oeste')}</p>
      ${this.valorAhi(ahora)}
      ${v ? html`<p class="m-ahi"><b>${con(v.temperature_2m, '°C', 1)}</b> ${minuscula(nombreTiempo(v.weather_code))}</p><dl class="m-valores">
        ${fila('Viento', v.wind_speed_10m === null ? 'sin dato' : `${con(v.wind_speed_10m, 'km/h')}${v.wind_direction_10m === null ? '' : ` del ${nombreRumbo(v.wind_direction_10m)}`}`)}
        ${fila('Ráfagas', con(v.wind_gusts_10m, 'km/h'))}${fila('Lluvia en 15 min', con(v.precipitation, 'mm', 1))}${fila('Humedad', con(v.relative_humidity_2m, '%'))}
        ${fila('Nubes', con(v.cloud_cover, '%'))}${fila('Presión', v.pressure_msl === null ? 'sin dato' : `${Math.round(v.pressure_msl)}\u00a0hPa`)}</dl>
        ${procedencia({ tipo: 'mod', por: 'por Open-Meteo para ese punto', hora: v.t, ahora })}`
        : error ? html`<p class="m-falla">${error} <button type="button" class="enlace" @click=${() => this.tocar(p)}>Reintentar</button></p>` : html`<p class="m-chico">Pidiendo los valores de ahí…</p>`}</div></section>`;
  }
}

