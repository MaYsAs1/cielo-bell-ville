/** Corte vertical sobre Bell Ville: cruza la temperatura infrarroja con el perfil del modelo. */
import { temperaturaIR, type CampoIR } from '../fuentes/infrarrojo';
import { BELL_VILLE, ELEVACION_M, dePlano, type Punto } from './geo';
import { baseEstimada, isotermaCero, ordenarPerfil, topeNube, tropopausa, type Nivel, type Tope, type Tropopausa } from './perfil';

export interface NivelHumedo extends Nivel { hr: number | null }

export interface Corte {
  /** Ordenado de abajo hacia arriba, solo por encima del suelo */
  perfil: NivelHumedo[];
  tropo: Tropopausa | null;
  cero: number | null;
  /** Base estimada de una nube que se forme desde el suelo, m sobre el nivel del mar */
  base: number | null;
  /** Sobre Bell Ville. null = falta la imagen infrarroja */
  tope: Tope | null;
}

/**
 * Tope de la nube sobre `p`. El satélite mira de costado: una nube alta se ve corrida en la imagen.
 * Se baja desde 18 km y se toma la primera altura en la que lo que se ve en esa línea de mirada está, justamente, a esa altura.
 * Si lo que se ve está mucho más alto, es otra nube que tapa la vista de `p`: se sigue bajando.
 */
export function topeSobre(campo: CampoIR, p: Punto, perfil: Nivel[], tSuelo: number): Tope | null {
  let tapado: Tope | null = null, suelo: Tope | null = null;
  for (let h = 18_000; h >= 0; h -= 250) {
    const t = temperaturaIR(campo, p, h);
    if (t === null) continue;
    const tope = topeNube(perfil, t, tSuelo);
    if (tope.tipo === 'nube' && tope.z >= h) {
      if (tope.z - h <= 1000) return tope;
      tapado ??= tope;
    }
    if (h === 0) suelo = tope;
  }
  // Tapado hasta el suelo: lo único que se sabe es que hay una nube pegada, y se toma esa
  return suelo?.tipo === 'nube' ? tapado : suelo;
}

export function armarCorte(niveles: NivelHumedo[], tSuelo: number | null, rocio: number | null, campo: CampoIR | null, elevacion = ELEVACION_M): Corte {
  const perfil = ordenarPerfil(niveles, elevacion) as NivelHumedo[];
  const ref = tSuelo ?? perfil[0]?.t ?? null;
  return {
    perfil,
    tropo: tropopausa(perfil),
    cero: isotermaCero(perfil),
    base: tSuelo === null || rocio === null ? null : baseEstimada(tSuelo, rocio, elevacion),
    tope: campo && perfil.length && ref !== null ? topeSobre(campo, BELL_VILLE, perfil, ref) : null,
  };
}

/** Tope de la nube a lo largo de la línea oeste-este que pasa por Bell Ville. x en km, z en m (0 = sin nube alta, null = sin dato). */
export function topesOesteEste(campo: CampoIR, perfil: Nivel[], tSuelo: number, desdeKm: number, hastaKm: number, pasoKm = 2): { x: number; z: number | null }[] {
  const out: { x: number; z: number | null }[] = [];
  for (let x = desdeKm; x <= hastaKm + 1e-6; x += pasoKm) {
    const t = topeSobre(campo, dePlano(x, 0), perfil, tSuelo);
    out.push({ x, z: t === null ? null : t.tipo === 'nube' ? t.z : 0 });
  }
  return out;
}

/** Interpola un campo del perfil a la altura `z` (m). Fuera del perfil devuelve el extremo. */
export function enPerfil(perfil: NivelHumedo[], z: number, k: 't' | 'hr'): number | null {
  if (!perfil.length) return null;
  if (z <= perfil[0]!.z) return perfil[0]![k];
  for (let i = 1; i < perfil.length; i++) {
    const a = perfil[i - 1]!, b = perfil[i]!;
    if (z > b.z) continue;
    const u = a[k], v = b[k];
    return u === null || v === null ? (u ?? v) : u + ((v - u) * (z - a.z)) / (b.z - a.z);
  }
  return perfil.at(-1)![k];
}
