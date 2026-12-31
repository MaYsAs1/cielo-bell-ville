/** La página del mapa: controles flotantes, panel de capas, leyenda y línea de tiempo. El dibujo está en lienzo.ts. */
import { html, nothing, svg, type TemplateResult } from 'lit-html';
import type { App } from '../app/app';
import { Espera } from '../app/fuente';
import type { Rutas } from '../app/rutas';
import { nombreTiempo } from '../fuentes/openmeteo';
import { mensajeDe } from '../fuentes/red';
import { alturaSol } from '../nucleo/astro';
import { BELL_VILLE, distanciaKm, nombreRumbo, rumbo, type Punto } from '../nucleo/geo';
import { DIA, MIN, claveDia, edadTexto, esViejo, fechaCorta, horaConDia, reloj } from '../nucleo/tiempo';
import { con, minuscula, num, procedencia, valor } from '../ui/piezas';
import { CAPAS, CREDITO_FOCOS, CREDITO_IGN, FONDOS, GRUPOS, SOBRE, capaDe, tiempoDe, type Capa, type IdFondo, type IdSobre } from './catalogo';
import { INICIAL, escribirConsulta, leerConsulta, type EstadoMapa } from './estado';
import { pedirDiaFocos, pedirHoras } from './gibs';
import { leyenda } from './leyenda';
import { Lienzo } from './lienzo';
import { linea } from './linea';
import { registro } from './mosaicos';
import { pedirPunto, type ValoresPunto } from './punto';
import './mapa.css';

const CADA = 5 * MIN, GUARDADO = 'mapa-2';
/** Cuadros de una pasada: más no se notan y se bajan igual */
const CUADROS = 10;
const SIN_IGN = 'El fondo del IGN no responde. Se ven los límites y las ciudades que trae la página.';

const icono = {
  capas: svg`<path d="M12 3 2.5 8 12 13l9.5-5zM2.5 12 12 17l9.5-5M2.5 16 12 21l9.5-5" />`,
  yo: svg`<circle cx="12" cy="12" r="6.5" /><circle cx="12" cy="12" r="1.6" fill="currentColor" /><path d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4" />`,
  compartir: svg`<path d="M12 15V2.5M7.5 6.5 12 2.5l4.5 4M5 11v10h14V11" />`,
  mas: svg`<path d="M12 4v16M4 12h16" />`, menos: svg`<path d="M4 12h16" />`, cerrar: svg`<path d="m5 5 14 14M19 5 5 19" />`,
  andar: svg`<path d="M7 4.5v15l12-7.5z" fill="currentColor" />`, parar: svg`<path d="M7.5 5v14M16.5 5v14" stroke-width="3.4" />`,
};
const dibujo = (que: keyof typeof icono) => html`<svg viewBox="0 0 24 24" aria-hidden="true">${icono[que]}</svg>`;

interface Horas { id: string; v: number[]; error: string | null; pidiendo: boolean; pedido: number }

export class PaginaMapa {
  private e: EstadoMapa = INICIAL;
  private lienzo: Lienzo | null = null;
  private sinMapa: string | null = null;
  private horas: Horas | null = null;
  /** null: la última que haya */
  private elegida: number | null = null;
  private panel: 'capas' | 'punto' | null = null;
  private abridor: HTMLElement | null = null;
  private tocado: { p: Punto; v: ValoresPunto | null; error: string | null; corte: AbortController } | null = null;
  private yo: (Punto & { error: number }) | null = null;
  private buscandome = false;
  private aviso: string | null = null;
  private relojAviso = 0;
  private andando = false;
  private focos: { t: number | null; error: string | null; pidiendo: boolean } = { t: null, error: null, pidiendo: false };
  private readonly espera = new Espera();
  private fallas = 0;
  private opacidad = 1;
  private escribir = 0;
  private sinFondo = false;

  constructor(private readonly app: App, private readonly rutas: Rutas) {}

  /* ---------------- Entrar y salir ---------------- */

  /** Se llama en cada dibujo con la página del mapa a la vista */
  montar(caja: HTMLElement): void {
    if (this.lienzo && this.lienzo.mapa.getContainer() === caja) return;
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
  private get t(): number | null { return this.elegida ?? this.horas?.v.at(-1) ?? null; }

  elegirCapa(id: string | null): void {
    if (id === this.e.capa) return;
    this.parar();
    this.elegida = null;
    this.poner({ capa: id });
    this.aplicarCapa();
  }

  private aplicarCapa(): void {
    const c = this.capa;
    this.lienzo?.ponerCapa(c, this.opacidad);
    if (this.horas?.id !== c?.id) this.horas = c && { id: c.id, v: [], error: null, pidiendo: false, pedido: 0 };
    this.fallas = 0;
    this.actualizar();
  }

  /** Pide las horas publicadas, y si hay una más nueva la pone */
  actualizar(): void {
    this.espera.poner(CADA);
    void this.actualizarFocos();
    const c = this.capa, h = this.horas;
    if (!c || !h || h.pidiendo) return;
    h.pidiendo = true;
    this.app.cambio();
    pedirHoras(c, reloj.ahora()).then((v) => {
      h.v = v;
      h.error = null;
      h.pedido = reloj.ahora();
      if (this.horas !== h) return;
      this.fallas = 0;
      if (this.elegida !== null && !v.includes(this.elegida)) this.elegida = null;
      if (!this.andando) this.lienzo?.mostrar(this.t!);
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
  volver(): void { if (this.lienzo && this.horas && reloj.ahora() - this.horas.pedido > 30_000) this.actualizar(); }

  private elegirHora(t: number): void {
    this.parar();
    this.elegida = t === this.horas?.v.at(-1) && tiempoDe(this.e.capa) === 'observado' ? null : t;
    this.lienzo?.mostrar(t);
    this.app.cambio();
  }

  private alternar(id: IdSobre, si: boolean): void {
    const s = new Set(this.e.sobre);
    if (si) s.add(id); else s.delete(id);
    this.poner({ sobre: s });
    this.lienzo?.ponerSobre(s);
    if (id === 'focos' && si) void this.actualizarFocos();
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
    const n = Math.min(CUADROS, h.v.length), u = h.v.length - 1;
    const pasada = [...new Set(Array.from({ length: n }, (_, k) => h.v[Math.round((u * k) / (n - 1))]!))];
    this.app.cambio();
    for (const [k, t] of pasada.entries()) {
      // Este y los dos que siguen: bajar todos juntos demora el primero
      for (const x of pasada.slice(k, k + 3)) l.preparar(x);
      const tope = performance.now() + 9000;
      while (this.andando && !l.cuadro(t)?.listo && performance.now() < tope) await new Promise((s) => setTimeout(s, 60));
      if (!this.andando || this.lienzo !== l) return;
      this.elegida = t;
      l.mostrar(t, pasada);
      this.app.cambio();
      await new Promise((s) => setTimeout(s, k === pasada.length - 1 ? 1100 : 480));
    }
    if (!this.andando || this.lienzo !== l) return;
    // Terminada, vuelve a lo último: un cuadro viejo quieto se confunde con lo que pasa ahora
    this.parar();
    this.elegida = null;
    l.mostrar(this.t!);
    l.soltar();
    this.app.cambio();
  }

  /* ---------------- Tocar, ubicarse, compartir ---------------- */

  private tocar(p: Punto): void {
    if (this.panel === 'capas') return this.cerrar();
    this.tocado?.corte.abort();
    const q = (this.tocado = { p, v: null as ValoresPunto | null, error: null as string | null, corte: new AbortController() });
    this.panel = 'punto';
    this.lienzo?.marcar({ yo: this.yo, tocado: p });
    this.app.cambio();
    pedirPunto(p, q.corte.signal).then((v) => { q.v = v; }, (e: unknown) => { if (!q.corte.signal.aborted) q.error = mensajeDe(e); }).finally(() => this.app.cambio());
  }

  private abrir(que: 'capas', ev: Event): void {
    if (this.panel === que) return this.cerrar();
    this.panel = que;
    this.abridor = ev.currentTarget as HTMLElement;
    this.app.cambio();
    requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById('m-hoja')?.focus({ preventScroll: true })));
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
  private estadoCapa(ahora: number): { hora: TemplateResult | string; falla: string | null; nota: string | null } {
    const c = this.capa, h = this.horas, v = this.lienzo?.visto ?? null;
    if (!c || !h) return { hora: '', falla: null, nota: null };
    const r = v?.registro, real = v ? r?.real ?? v.t : null;
    const roto = v && r && !r.bien && r.mal > 0;
    const partes = v && r && r.bien > 0 && r.mal > 0;
    const falla = h.error && !h.v.length ? h.error : roto ? r.error ?? 'No llegó la imagen.' : partes ? 'Faltan partes de la imagen: no llegaron todas.' : h.error ? `No se pudo buscar una más nueva. ${h.error}` : null;
    let nota: string | null = null;
    if (v && r && !r.bien && !r.mal && r.vacias > 0) nota = 'La fuente no tiene imagen para esta zona a esta hora.';
    else if (v && real !== null && c.deDia && alturaSol(real, { lat: this.e.lat, lon: this.e.lon }) < 2) nota = 'A esa hora era de noche acá, y esta capa necesita sol. De noche sirven el infrarrojo y el color natural.';
    if (real === null || roto) return { hora: falla ? '' : 'Buscando la última…', falla, nota };
    const dia = c.cada === 'dia';
    const medio = real + 12 * 60 * MIN, dias = Math.round((Date.parse(claveDia(ahora)) - Date.parse(claveDia(medio))) / DIA);
    const hora = dia ? html`día ${fechaCorta(medio)} entero${dias > 0 ? html` <strong class="viejo">Dato de ${dias === 1 ? 'ayer' : `hace ${dias} días`}</strong>` : nothing}` : html`${horaConDia(real, ahora)}${this.elegida !== null || !esViejo(real, ahora) ? `, ${edadTexto(real, ahora)}` : nothing}
      ${this.elegida === null && esViejo(real, ahora) ? html`<strong class="viejo">Dato de ${edadTexto(real, ahora)}</strong>` : nothing}`;
    return { hora, falla, nota };
  }

  vista(ahora: number): TemplateResult {
    const c = this.capa, h = this.horas, t = this.t, l = this.lienzo, est = this.estadoCapa(ahora), tiempo = tiempoDe(this.e.capa);
    const cargando = !!c && (l?.esperando || (h?.pidiendo && !h.v.length));
    return html`<div class="mapa ${this.panel ? 'con-hoja' : ''}" @keydown=${(ev: KeyboardEvent) => { if (ev.key === 'Escape' && this.panel) this.cerrar(); }}>
      <h1 class="oculto">Mapa</h1>
      <div class="m-lienzo" id="lienzo"></div>
      ${this.sinMapa ? html`<div class="m-roto"><p>${this.sinMapa}</p><p class="mas-links"><a href=${this.rutas.href('ahora')}>Ir a Ahora</a></p></div>` : html`
      <div class="m-arriba">
        <div class="m-titulo" aria-live="polite">
          <p class="m-nombre">${c ? c.nombre : 'Solo el mapa'}</p>
          ${c ? html`<p class="m-hora">${est.hora && typeof est.hora !== 'string' ? html`<span class="m-tipo ${tiempo}">${tiempo === 'observado' ? 'Observado' : 'Pronosticado'}</span> ` : nothing}${est.hora}</p>` : nothing}
          ${cargando && l?.visto && t !== null ? html`<p class="m-chico">Cargando ${horaConDia(t, ahora)}…</p>` : nothing}
          ${est.falla ? html`<p class="m-falla">${est.falla} <button type="button" class="enlace" @click=${() => { this.lienzo?.reintentar(); this.actualizar(); }}>Reintentar</button></p>` : nothing}
          ${est.nota ? html`<p class="m-chico">${est.nota}</p>` : nothing}
          ${this.elegida !== null && !this.andando ? html`<button type="button" class="enlace" @click=${() => this.elegirHora(h!.v.at(-1)!)}>Volver a lo último</button>` : nothing}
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
        ${c ? leyenda(c.leyenda, c.nombre) : nothing}
        ${c && h && h.v.length > 1 && t !== null ? html`<div class="m-tiempo">
          <button type="button" class="m-andar" aria-label=${this.andando ? 'Parar' : 'Ver la animación'} @click=${() => (this.andando ? this.parar() : void this.andar())}>${dibujo(this.andando ? 'parar' : 'andar')}</button>
          ${linea({ tiempo: tiempo!, horas: h.v, t, ahora, elegir: (x) => this.elegirHora(x), afuera: () => this.decir(tiempo === 'observado' ? 'El satélite no ve el futuro. Para lo que viene, elegí un modelo en Capas.' : 'Esto es un pronóstico. Para lo que ya pasó, elegí un satélite en Capas.') })}</div>` : nothing}
        ${this.creditos()}
      </div>`}
    </div>`;
  }

  private creditos(): TemplateResult {
    const xs = [CREDITO_IGN, ...(this.capa?.credito ?? []), ...(this.e.sobre.has('focos') ? [CREDITO_FOCOS] : [])];
    return html`<p class="m-credito">${xs.map((x, i) => html`${i ? ' · ' : ''}<a href=${x.url} target="_blank" rel="noopener">${x.texto}</a>`)} · Natural Earth · <a href="https://maplibre.org/" target="_blank" rel="noopener">MapLibre</a></p>`;
  }

  private hojaCapas(ahora: number): TemplateResult {
    const est = this.estadoCapa(ahora), f = this.focos;
    const opcion = (c: Capa | null) => {
      const si = (c?.id ?? null) === this.e.capa;
      return html`<label class="m-op"><input type="radio" name="capa" .checked=${si} @change=${() => this.elegirCapa(c?.id ?? null)} />
        <span><b>${c?.nombre ?? 'Ninguna'}</b><small>${c?.corto ?? 'Solo el fondo y lo que va encima'}</small>
        ${si && c ? html`<small class="m-que">${c.que} Suele llegar con ${c.demora} de demora.</small>${est.falla ? html`<small class="m-falla">${est.falla}</small>` : nothing}` : nothing}</span></label>`;
    };
    return html`<section class="m-hoja" id="m-hoja" tabindex="-1" aria-label="Capas del mapa">
      <div class="m-hoja-t"><h2>Capas</h2><button type="button" aria-label="Cerrar" @click=${() => this.cerrar()}>${dibujo('cerrar')}</button></div>
      <div class="m-rollo">
        <p class="m-chico">Una capa por vez, y encima lo que quieras.</p>
        ${GRUPOS.map((g) => html`<fieldset><legend>${g.nombre} <span class="m-tipo ${g.tiempo}">${g.tiempo === 'observado' ? 'Observado' : 'Pronosticado'}</span></legend>${g.capas.map(opcion)}</fieldset>`)}
        <fieldset>${opcion(null)}</fieldset>
        <fieldset><legend>Encima</legend>${SOBRE.map((s) => html`<label class="m-op"><input type="checkbox" .checked=${this.e.sobre.has(s.id)} @change=${(x: Event) => this.alternar(s.id, (x.target as HTMLInputElement).checked)} />
          <span><b>${s.nombre}</b><small>${s.corto}</small>
          ${s.id === 'focos' && this.e.sobre.has('focos') ? html`<small class="m-que">${f.t !== null ? `Día ${fechaCorta(f.t + 12 * 60 * MIN)} entero, de los satélites NOAA-20 y NOAA-21. ` : f.error ? '' : 'Buscando… '}Marcan calor: puede ser un incendio, una quema o una industria.</small>${f.error || registro('focos').mal ? html`<small class="m-falla">${f.error ?? registro('focos').error}</small>` : nothing}` : nothing}</span></label>`)}</fieldset>
        <fieldset><legend>Fondo</legend><div class="m-dos">${FONDOS.map((x) => html`<label class="m-op"><input type="radio" name="fondo" .checked=${this.e.fondo === x.id} @change=${() => this.ponerFondo(x.id)} /><span><b>${x.nombre}</b></span></label>`)}</div>${this.lienzo?.sinFondo ? html`<p class="m-falla">${SIN_IGN} <button type="button" class="enlace" @click=${() => this.lienzo?.reintentar()}>Reintentar</button></p>` : nothing}</fieldset>
        ${this.capa ? html`<fieldset><legend>Transparencia de la capa</legend><input class="m-opaco" type="range" min="0" max="80" step="5" aria-label="Transparencia de la capa" .value=${String(Math.round((1 - this.opacidad) * 100))} aria-valuetext=${`${Math.round((1 - this.opacidad) * 100)} por ciento`}
          @input=${(x: Event) => { this.opacidad = 1 - Number((x.target as HTMLInputElement).value) / 100; this.lienzo?.ponerOpacidad(this.opacidad); }} /></fieldset>` : nothing}
      </div></section>`;
  }

  private hojaPunto(ahora: number): TemplateResult {
    const { p, v, error } = this.tocado!, km = distanciaKm(BELL_VILLE, p);
    const coord = (x: number, pos: string, neg: string) => `${num(Math.abs(x), 3)}° ${x < 0 ? neg : pos}`;
    const fila = (n: string, x: string) => html`<div><dt>${n}</dt><dd>${x === 'sin dato' ? x : valor('mod', x)}</dd></div>`;
    return html`<section class="m-hoja m-punto" id="m-hoja" tabindex="-1" aria-label="Lugar tocado">
      <div class="m-hoja-t"><h2>${km < 1 ? 'Bell Ville' : `A ${num(km, km < 10 ? 1 : 0)}\u00a0km al ${nombreRumbo(rumbo(BELL_VILLE, p))} de Bell Ville`}</h2><button type="button" aria-label="Cerrar" @click=${() => this.cerrar()}>${dibujo('cerrar')}</button></div>
      <div class="m-rollo" aria-live="polite"><p class="m-chico">${coord(p.lat, 'norte', 'sur')}, ${coord(p.lon, 'este', 'oeste')}</p>
      ${v ? html`<p class="m-ahi"><b>${con(v.temperature_2m, '°C', 1)}</b> ${minuscula(nombreTiempo(v.weather_code))}</p><dl class="m-valores">
        ${fila('Viento', v.wind_speed_10m === null ? 'sin dato' : `${con(v.wind_speed_10m, 'km/h')}${v.wind_direction_10m === null ? '' : ` del ${nombreRumbo(v.wind_direction_10m)}`}`)}
        ${fila('Ráfagas', con(v.wind_gusts_10m, 'km/h'))}${fila('Lluvia en 15 min', con(v.precipitation, 'mm', 1))}${fila('Humedad', con(v.relative_humidity_2m, '%'))}
        ${fila('Nubes', con(v.cloud_cover, '%'))}${fila('Presión', v.pressure_msl === null ? 'sin dato' : `${Math.round(v.pressure_msl)}\u00a0hPa`)}</dl>
        ${procedencia({ tipo: 'mod', por: 'por Open-Meteo para ese punto', hora: v.t, ahora })}`
        : error ? html`<p class="m-falla">${error} <button type="button" class="enlace" @click=${() => this.tocar(p)}>Reintentar</button></p>` : html`<p class="m-chico">Pidiendo los valores de ahí…</p>`}</div></section>`;
  }
}

/** Para las pruebas: ninguna capa se queda sin crédito */
export const TODAS = CAPAS;
