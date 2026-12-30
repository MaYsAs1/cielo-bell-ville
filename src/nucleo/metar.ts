/** METAR a lenguaje común. Se traduce desde el texto crudo, que es lo que emite el aeropuerto. */
import { nombreRumbo } from './geo';

export interface Metar {
  estacion: string;
  /** ms UTC */
  hora: number;
  crudo: string;
  viento: string | null;
  visibilidad: string | null;
  fenomenos: string[];
  nubes: string[];
  temperatura: number | null;
  rocio: number | null;
  presion: number | null;
  /** Hay tormenta en la estación o en sus alrededores. */
  tormenta: boolean;
  /** Grupos que no se supieron traducir: se muestran tal cual. */
  sinTraducir: string[];
}

const KT = 1.852;
const DESCRIPTOR: Record<string, string> = {
  MI: 'baja', BC: 'en bancos', PR: 'parcial', DR: 'arrastrada por el viento', BL: 'levantada por el viento', SH: 'chaparrones', TS: 'tormenta', FZ: 'que se congela',
};
const FENOMENO: Record<string, string> = {
  DZ: 'llovizna', RA: 'lluvia', SN: 'nieve', SG: 'nieve granulada', PL: 'hielo granulado', GR: 'granizo', GS: 'granizo chico',
  UP: 'precipitación sin identificar', BR: 'neblina', FG: 'niebla', FU: 'humo', VA: 'ceniza volcánica', DU: 'polvo', SA: 'arena', HZ: 'bruma',
  PO: 'remolinos de polvo', SQ: 'turbonada', FC: 'tornado o tromba', SS: 'tormenta de arena', DS: 'tormenta de polvo',
};
const COBERTURA: Record<string, string> = { FEW: 'pocas nubes', SCT: 'nubes dispersas', BKN: 'cielo casi cubierto', OVC: 'cielo cubierto', VV: 'cielo invisible' };
const lista = (v: string[]) => (v.length < 2 ? (v[0] ?? '') : `${v.slice(0, -1).join(', ')} y ${v.at(-1)}`);

const RE_FENOMENO = /^(RE)?(\+|-|VC)?(MI|BC|PR|DR|BL|SH|TS|FZ)?((?:DZ|RA|SN|SG|PL|GR|GS|UP|BR|FG|FU|VA|DU|SA|HZ|PO|SQ|FC|SS|DS)*)$/;

export function traducirFenomeno(g: string): string | null {
  const m = RE_FENOMENO.exec(g);
  if (!m || (!m[3] && !m[4])) return null;
  const [, reciente, mod, desc, cuerpo = ''] = m;
  const partes = (cuerpo.match(/../g) ?? []).map((c) => FENOMENO[c]!);
  let texto: string;
  if (desc === 'TS') {
    const fuerza = mod === '+' ? ' fuerte' : mod === '-' ? ' débil' : '';
    // En el código, + y - califican a la precipitación, no a la tormenta.
    texto = partes.length ? `tormenta con ${partes[0]}${fuerza}${partes.length > 1 ? ` y ${lista(partes.slice(1))}` : ''}` : reciente ? 'tormenta' : 'tormenta sin lluvia en la estación';
  } else if (desc === 'SH') {
    const f = mod === '+' ? ' fuertes' : mod === '-' ? ' débiles' : '';
    texto = partes.length ? `chaparrones${f} de ${lista(partes)}` : 'chaparrones';
  } else {
    const f = mod === '+' ? ' fuerte' : mod === '-' ? ' débil' : '';
    texto = `${partes[0]}${f}${partes.length > 1 ? ` y ${lista(partes.slice(1))}` : ''}${desc ? ` ${cuerpo.startsWith('DU') ? DESCRIPTOR[desc]!.replace('ada por', 'ado por') : DESCRIPTOR[desc]}` : ''}`;
  }
  if (mod === 'VC') texto = desc === 'TS' && !partes.length ? 'tormenta en los alrededores' : `${texto} en los alrededores`;
  return reciente ? `hubo ${texto} hace menos de una hora` : texto;
}

const metros = (m: number) => (m >= 1000 ? `${(m / 1000).toLocaleString('es-AR', { maximumFractionDigits: 1 })} km` : `${m} m`);

/** `horaRef` (ms UTC) fija mes y año, porque el METAR solo trae día y hora. */
export function traducirMetar(crudo: string, horaRef: number): Metar | null {
  const g = crudo.trim().replace(/=$/, '').split(/\s+/);
  while (g[0] && /^(METAR|SPECI|COR|AUTO)$/.test(g[0])) g.shift();
  const estacion = g.shift();
  const sello = /^(\d{2})(\d{2})(\d{2})Z$/.exec(g.shift() ?? '');
  if (!estacion || !/^[A-Z][A-Z0-9]{3}$/.test(estacion) || !sello) return null;
  const ref = new Date(horaRef);
  let hora = Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), +sello[1]!, +sello[2]!, +sello[3]!);
  if (hora - horaRef > 2 * 86_400_000) hora = Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth() - 1, +sello[1]!, +sello[2]!, +sello[3]!);
  if (horaRef - hora > 20 * 86_400_000) hora = Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth() + 1, +sello[1]!, +sello[2]!, +sello[3]!);
  const r: Metar = { estacion, hora, crudo: crudo.trim(), viento: null, visibilidad: null, fenomenos: [], nubes: [], temperatura: null, rocio: null, presion: null, tormenta: false, sinTraducir: [] };

  for (const x of g) {
    let m: RegExpExecArray | null;
    if (/^(AUTO|COR|NOSIG|\/+)$/.test(x)) continue;
    // Desde acá es pronóstico de tendencia o comentario, no observación
    if (/^(TEMPO|BECMG|RMK)$/.test(x)) break;
    if ((m = /^(\d{3}|VRB|\/{3})(\d{2,3}|\/\/)(?:G(\d{2,3}))?(KT|MPS)$/.exec(x))) {
      if (m[2] === '//') continue;
      const f = m[4] === 'MPS' ? 3.6 : KT;
      const v = Math.round(+m[2]! * f);
      const raf = m[3] ? `, con ráfagas de ${Math.round(+m[3] * f)} km/h` : '';
      if (v === 0) r.viento = 'calma';
      else r.viento = m[1] === 'VRB' || m[1] === '///' ? `variable, ${v} km/h${raf}` : `del ${nombreRumbo(+m[1]!)} a ${v} km/h${raf}`;
    } else if (/^\d{3}V\d{3}$/.test(x)) {
      if (r.viento) r.viento += ', con dirección cambiante';
    } else if (x === 'CAVOK') {
      r.visibilidad = '10 km o más';
      r.nubes.push('sin nubes importantes');
    } else if ((m = /^(\d{4})(NDV)?$/.exec(x))) {
      if (r.visibilidad === null) r.visibilidad = m[1] === '9999' ? '10 km o más' : m[1] === '0000' ? 'menos de 50 m' : metros(+m[1]!);
    } else if ((m = /^(\d{4})(N|NE|E|SE|S|SW|W|NW)$/.exec(x))) {
      if (r.visibilidad) r.visibilidad += ` (${metros(+m[1]!)} en un sector)`;
    } else if (/^R\d{2}[LCR]?\//.test(x)) {
      continue; // alcance visual en pista: solo sirve a la aviación
    } else if ((m = /^(FEW|SCT|BKN|OVC|VV)(\d{2,3}|\/{3})(CB|TCU|\/{3})?$/.exec(x))) {
      const alt = m[2] === '///' ? '' : ` a ${(Math.round((+m[2]! * 30.48) / 10) * 10).toLocaleString('es-AR')} m`;
      const tipo = m[3] === 'CB' ? ' de tormenta (cumulonimbus)' : m[3] === 'TCU' ? ' en forma de torre (cúmulos en desarrollo)' : '';
      // "cielo casi cubierto" necesita "por nubes" para poder decir de qué tipo
      const por = tipo && /^(BKN|OVC)$/.test(m[1]!) ? ' por nubes' : '';
      if (m[1] === 'VV') r.nubes.push(alt ? `cielo tapado: hacia arriba se ve hasta${alt.slice(2)}` : 'cielo tapado, no se ven las nubes');
      else r.nubes.push(`${COBERTURA[m[1]!]}${por}${tipo}${alt}`);
      if (m[3] === 'CB') r.tormenta = true;
    } else if (/^(NSC|NCD|SKC|CLR)$/.test(x)) {
      r.nubes.push('sin nubes importantes');
    } else if ((m = /^(M?\d{1,2})\/(M?\d{1,2}|\/\/)?$/.exec(x))) {
      const n = (s: string) => (s.startsWith('M') ? -+s.slice(1) : +s);
      r.temperatura = n(m[1]!);
      if (m[2] && m[2] !== '//') r.rocio = n(m[2]);
    } else if ((m = /^Q(\d{4})$/.exec(x))) {
      r.presion = +m[1]!;
    } else if ((m = /^A(\d{4})$/.exec(x))) {
      r.presion = Math.round((+m[1]! / 100) * 33.8639);
    } else {
      const f = traducirFenomeno(x);
      if (f) {
        r.fenomenos.push(f);
        if (/TS/.test(x) && !x.startsWith('RE')) r.tormenta = true;
      } else {
        // Errores de tipeo reales ("FE050CB", "//////CB"): la nube de tormenta no se puede perder
        if (/CB$/.test(x)) r.tormenta = true;
        r.sinTraducir.push(x);
      }
    }
  }
  return r;
}
