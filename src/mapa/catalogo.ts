/** Todo lo que se puede poner en el mapa. Lo que cambia de una capa a otra está acá; cómo se dibuja, en lienzo.ts. */
import { MIN } from '../nucleo/tiempo';
import { AEROSOLES, INFRARROJO, LLUVIA_NASA, type Escala } from './escalas';

export type Leyenda =
  | { tipo: 'escala'; unidad: string; escala: Escala; marcas: readonly number[]; log?: boolean; /** «o más» en la última marca */ yMas?: boolean }
  | { tipo: 'muestras'; items: readonly (readonly [color: string, texto: string])[] };

export interface Credito { texto: string; url: string }
const NASA: Credito = { texto: 'NASA GIBS / EOSDIS', url: 'https://earthdata.nasa.gov/gibs' };
const NOAA: Credito = { texto: 'NOAA, GOES-19', url: 'https://www.star.nesdis.noaa.gov/goes/' };

interface Comun {
  id: string;
  nombre: string;
  /** Un renglón, para la lista */
  corto: string;
  /** Cómo leerla, con la capa ya puesta */
  que: string;
  leyenda: Leyenda;
  credito: readonly Credito[];
}
export interface CapaGibs extends Comun {
  clase: 'gibs';
  /** Nombre en el catálogo de la NASA y hasta qué acercamiento hay imágenes */
  capa: string; nivel: number;
  cada: 'minutos' | 'dia';
  /** Cuánto para atrás se ofrece */
  atras: number;
  /** Necesita luz del sol */
  deDia?: boolean;
  /** Lo que suele tardar en llegar */
  demora: string;
}
export type Capa = CapaGibs;

export const GRUPOS: readonly { id: string; nombre: string; tiempo: 'observado' | 'pronosticado'; capas: readonly Capa[] }[] = [
  {
    id: 'satelite', nombre: 'Satélite', tiempo: 'observado', capas: [
      {
        id: 'color', clase: 'gibs', nombre: 'Color natural', capa: 'GOES-East_ABI_GeoColor', nivel: 7, cada: 'minutos', atras: 180 * MIN, demora: 'entre 40 y 60 minutos',
        corto: 'Como se ve desde el espacio, de día y de noche',
        que: 'De día es parecido a una foto. De noche se arma con infrarrojo, y las luces de las ciudades son un dibujo fijo: no muestran un corte de luz.',
        leyenda: { tipo: 'muestras', items: [['#e9edf0', 'nube alta, de hielo'], ['#8fb4dc', 'de noche, nube baja o niebla'], ['#d9a441', 'de noche, luces de ciudades']] },
        credito: [NASA, NOAA],
      },
      {
        id: 'infrarrojo', clase: 'gibs', nombre: 'Infrarrojo', capa: 'GOES-East_ABI_Band13_Clean_Infrared', nivel: 6, cada: 'minutos', atras: 180 * MIN, demora: 'entre 20 y 40 minutos',
        corto: 'Temperatura del tope de las nubes: cuanto más fría, más alta',
        que: 'Mide la temperatura de lo primero que ve desde arriba: el tope de la nube, o el suelo si está despejado. Los topes de tormenta fuerte suelen estar por debajo de −50 °C. No muestra dónde llueve.',
        leyenda: { tipo: 'escala', unidad: '°C', escala: INFRARROJO, marcas: [-80, -60, -40, -20, 0, 20, 40] },
        credito: [NASA, NOAA],
      },
      {
        id: 'visible', clase: 'gibs', nombre: 'Visible en detalle', capa: 'GOES-East_ABI_Band2_Red_Visible_1km', nivel: 7, cada: 'minutos', atras: 180 * MIN, deDia: true, demora: 'entre 40 y 60 minutos',
        corto: 'Blanco y negro, con más detalle. Solo de día',
        que: 'Es la luz del sol reflejada: cuanto más blanco, más gruesa la nube. Con el sol bajo, las sombras marcan los topes de las tormentas. De noche sale negra.',
        leyenda: { tipo: 'muestras', items: [['#f4f4f4', 'nube gruesa'], ['#8a8a8a', 'nube fina'], ['#2b2b2b', 'suelo, agua o noche']] },
        credito: [NASA, NOAA],
      },
      {
        id: 'masas', clase: 'gibs', nombre: 'Masas de aire', capa: 'GOES-East_ABI_Air_Mass', nivel: 6, cada: 'minutos', atras: 180 * MIN, demora: 'entre 40 y 60 minutos',
        corto: 'Dónde hay aire tropical, polar o seco en altura',
        que: 'Los colores cambian algo con la hora, la estación y cerca del borde del planeta. El rojizo también puede ser suelo muy caliente y seco. No distingue bien las nubes muy bajas.',
        leyenda: { tipo: 'muestras', items: [['#5f8a3c', 'aire cálido y húmedo'], ['#4a4f9e', 'aire frío, polar'], ['#a8502b', 'aire seco que baja, cerca de la corriente en chorro'], ['#f2f4ea', 'nube alta y gruesa']] },
        credito: [NASA, NOAA],
      },
      {
        id: 'polvo', clase: 'gibs', nombre: 'Polvo', capa: 'GOES-East_ABI_Dust', nivel: 7, cada: 'minutos', atras: 180 * MIN, demora: 'entre 60 y 80 minutos',
        corto: 'Tierra o arena en el aire, también de noche',
        que: 'Es una combinación de canales infrarrojos. De noche el suelo despejado también sale rosado o violeta, parecido al polvo: fijate si tiene forma de pluma y si se mueve. Una nube gruesa tapa el polvo que haya abajo.',
        leyenda: { tipo: 'muestras', items: [['#e0439f', 'polvo, magenta fuerte'], ['#b56cc4', 'suelo, de noche'], ['#8aa7ee', 'suelo, de día'], ['#a5281c', 'nube gruesa y fría']] },
        credito: [NASA, NOAA],
      },
      {
        id: 'lluvia-satelite', clase: 'gibs', nombre: 'Lluvia estimada', capa: 'IMERG_Precipitation_Rate_30min', nivel: 6, cada: 'minutos', atras: 12 * 60 * MIN, demora: 'varias horas',
        corto: 'Llega con horas de demora: no es lo que llueve ahora',
        que: 'La NASA junta varios satélites y estima cuánto llovió cada media hora, en celdas de unos 10 km. Tarda varias horas en publicarse: sirve para ver qué pasó, no qué está pasando. En celeste y violeta, nieve.',
        leyenda: { tipo: 'escala', unidad: 'mm por hora', escala: LLUVIA_NASA, marcas: [0.1, 1, 3, 10, 40], log: true, yMas: true },
        credito: [{ texto: 'IMERG, NASA GIBS / EOSDIS', url: NASA.url }],
      },
      {
        id: 'humo', clase: 'gibs', nombre: 'Humo y polvo en altura', capa: 'OMPS_NOAA21_NadirMapper_AerosolIndex_380', nivel: 6, cada: 'dia', atras: 0, demora: 'un día',
        corto: 'Una imagen por día, en celdas de unos 50 km',
        que: 'Índice de aerosoles: marca partículas que absorben la luz ultravioleta, como el humo de incendios y el polvo. Cerca de 5 es una concentración muy alta; los valores bajos son aire más limpio.',
        leyenda: { tipo: 'escala', unidad: 'índice', escala: AEROSOLES, marcas: [1, 2, 3, 4, 5], yMas: true },
        credito: [{ texto: 'OMPS, NASA GIBS / EOSDIS', url: NASA.url }],
      },
    ],
  },
];
export const CAPAS: readonly Capa[] = GRUPOS.flatMap((g) => g.capas);
/** null: solo el fondo */
export const capaDe = (id: string | null): Capa | null => CAPAS.find((c) => c.id === id) ?? null;
export const tiempoDe = (id: string | null) => GRUPOS.find((g) => g.capas.some((c) => c.id === id))?.tiempo ?? null;

export const SOBRE = [
  { id: 'ciudades', nombre: 'Ciudades', corto: 'Nombres y límites de provincias' },
  { id: 'circulos', nombre: 'Círculos de distancia', corto: 'A 10, 50 y 100 km de Bell Ville' },
  { id: 'focos', nombre: 'Focos de calor', corto: 'Posibles incendios que vio el satélite en el día' },
] as const;
export type IdSobre = (typeof SOBRE)[number]['id'];

export const FONDOS = [
  { id: 'oscuro', nombre: 'Oscuro', capa: 'argenmap_oscuro' },
  { id: 'claro', nombre: 'Claro', capa: 'capabaseargenmap' },
] as const;
export type IdFondo = (typeof FONDOS)[number]['id'];
export const CREDITO_IGN: Credito = { texto: 'IGN Argentina', url: 'https://www.ign.gob.ar/AreaServicios/Argenmap/Introduccion' };
export const CREDITO_FOCOS: Credito = { texto: 'focos: VIIRS, NASA FIRMS', url: 'https://www.earthdata.nasa.gov/data/tools/firms' };
