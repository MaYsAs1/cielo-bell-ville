import { traducirMetar, type Metar } from '../nucleo/metar';
import { ErrorFuente, pedirJSON, propia } from './red';
import { horaPedido } from './hora';

export const ESTACIONES = [
  { id: 'SACO', nombre: 'Córdoba', km: 204, dir: 'noroeste' },
  { id: 'SAOC', nombre: 'Río Cuarto', km: 155, dir: 'oeste' },
  { id: 'SAAR', nombre: 'Rosario', km: 181, dir: 'este' },
] as const;

export interface InformeMetar {
  pedido: number;
  /** Último de cada estación; null = no informó en 3 h */
  por: Record<string, Metar | null>;
}

interface Bruto { icaoId?: string; rawOb?: string; obsTime?: number }

export async function pedirMetar(): Promise<InformeMetar> {
  const v = await pedirJSON<Bruto[] | { error?: string }>(propia('api/metar'));
  if (!Array.isArray(v)) throw new ErrorFuente(v.error ?? 'El servicio de aeropuertos respondió otra cosa.');
  const pedido = await horaPedido();
  const por: InformeMetar['por'] = Object.fromEntries(ESTACIONES.map((e) => [e.id, null]));
  for (const b of v) {
    if (!b.rawOb || !b.icaoId || !(b.icaoId in por)) continue;
    const m = traducirMetar(b.rawOb, b.obsTime ? b.obsTime * 1000 : pedido);
    if (!m) continue;
    const previo = por[b.icaoId];
    if (!previo || m.hora > previo.hora) por[b.icaoId] = m;
  }
  return { pedido, por };
}
