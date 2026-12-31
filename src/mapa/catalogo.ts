/** Todo lo que se puede poner en el mapa. Lo que cambia de una capa a otra está acá; cómo se dibuja, en lienzo.ts. */
import { MIN } from '../nucleo/tiempo';
import * as E from './escalas';
import { SIN_RADAR } from './radar';
import { AEROSOLES, INFRARROJO, LLUVIA_NASA, type Escala } from './escalas';

export interface LeyendaEscala { tipo: 'escala'; unidad: string; escala: Escala; marcas: readonly number[]; log?: boolean; /** «o más» en la última marca */ yMas?: boolean; /** Un color que no es de la escala */ aparte?: readonly [color: string, texto: string] }
export type Leyenda =
  | LeyendaEscala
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
  /** Qué quiere decir que en toda la vista no haya nada pintado */
  nada?: string;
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
export const MODELOS = {
  ecmwf_ifs: { nombre: 'ECMWF', celda: 'celdas de 9 km' },
  ncep_gfs025: { nombre: 'GFS', celda: 'celdas de unos 25 km' },
  ncep_gfs013: { nombre: 'GFS', celda: 'celdas de unos 12 km' },
} as const;
export type IdModelo = keyof typeof MODELOS;
export interface CapaModelo extends Comun {
  clase: 'modelo';
  modelo: IdModelo;
  /** Como la llama Open-Meteo */
  variable: string;
  /** De la unidad del archivo a la que se muestra */
  factor?: number;
  decimales?: number;
  leyenda: LeyendaEscala;
  /** Flechas, o curvas cada tanto (en la unidad que se muestra), que van siempre con la capa */
  flechas?: boolean; curvas?: number;
  /** Tapa el fondo por completo */
  llena?: boolean;
}
/** Mosaicos de RainViewer */
export interface CapaRadar extends Comun { clase: 'radar'; nivel: number; leyenda: LeyendaEscala }
export type Capa = CapaGibs | CapaModelo | CapaRadar;
/** Los rayos van siempre encima, pero si no hay otra capa la línea de tiempo es de ellos */
export interface GuiaRayos { clase: 'rayos'; id: 'rayos'; nombre: string; nada?: undefined }
export const RAYOS: GuiaRayos = { clase: 'rayos', id: 'rayos', nombre: 'Rayos' };

const OM: Credito = { texto: 'Open-Meteo (CC BY 4.0)', url: 'https://open-meteo.com/en/licence' };
const DE: Record<IdModelo, Credito> = {
  ecmwf_ifs: { texto: 'ECMWF IFS', url: 'https://www.ecmwf.int/en/forecasts/datasets/open-data' },
  ncep_gfs025: { texto: 'NOAA GFS', url: 'https://www.ncei.noaa.gov/products/weather-climate-models/global-forecast' },
  ncep_gfs013: { texto: 'NOAA GFS', url: 'https://www.ncei.noaa.gov/products/weather-climate-models/global-forecast' },
};
const modelo = (id: string, m: IdModelo, variable: string, nombre: string, corto: string, que: string, l: Omit<LeyendaEscala, 'tipo'>, o: Pick<CapaModelo, 'factor' | 'decimales' | 'flechas' | 'curvas' | 'llena' | 'nada'> = {}): CapaModelo =>
  ({ id, clase: 'modelo', modelo: m, variable, nombre, corto, que, leyenda: { tipo: 'escala', ...l }, credito: [OM, DE[m]], ...o });
const TEMP = { unidad: '°C', escala: E.TEMPERATURA, marcas: [-20, -10, 0, 10, 20, 30, 40] };

export type IdPestana = 'satelite' | 'modelos' | 'radar' | 'encima';
export const GRUPOS: readonly { id: string; pestana: IdPestana; nombre: string; tiempo: 'observado' | 'pronosticado'; capas: readonly Capa[] }[] = [
  {
    id: 'satelite', pestana: 'satelite', nombre: 'Satélite', tiempo: 'observado', capas: [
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
        que: 'Los colores cambian algo con la hora, la estación y cerca del borde del planeta. El rojizo también puede ser suelo muy caliente y seco. No distingue bien las nubes muy bajas. La NASA no publica algunas zonas, como el norte de Córdoba: ahí queda un hueco fijo.',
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
        nada: 'El satélite no estimó lluvia en esta zona a esa hora.',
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
  {
    id: 'tiempo', pestana: 'modelos', nombre: 'El tiempo', tiempo: 'pronosticado', capas: [
      modelo('temperatura', 'ecmwf_ifs', 'temperature_2m', 'Temperatura', 'A 2 metros del suelo', 'Es un promedio de cada celda: en el centro de una ciudad o en un bajo puede haber un par de grados de diferencia.', TEMP, { decimales: 1, llena: true }),
      modelo('lluvia', 'ecmwf_ifs', 'precipitation', 'Lluvia', 'Cuánto llueve por hora', 'Las tormentas chicas no entran en las celdas del modelo: puede errarle al lugar por decenas de kilómetros y a la hora por varias.', { unidad: 'mm por hora', escala: E.LLUVIA, marcas: [0.2, 1, 5, 20, 80], log: true, yMas: true }, { decimales: 1, nada: 'Sin lluvia pronosticada en esta zona a esta hora.' }),
      modelo('viento-suelo', 'ecmwf_ifs', 'wind_speed_10m', 'Viento', 'Promedio a 10 metros, con flechas', 'Las flechas apuntan hacia donde va el viento. Es el promedio, no las ráfagas.', { unidad: 'km/h', escala: E.VIENTO, marcas: [0, 30, 60, 100, 130], yMas: true }, { factor: 3.6, flechas: true }),
      modelo('rafagas', 'ecmwf_ifs', 'wind_gusts_10m', 'Ráfagas', 'Las más fuertes de cada hora', 'Las de una tormenta pueden ser mucho más fuertes que las que ve el modelo.', { unidad: 'km/h', escala: E.VIENTO, marcas: [0, 30, 60, 100, 130], yMas: true }, { factor: 3.6 }),
      modelo('humedad', 'ncep_gfs013', 'relative_humidity_2m', 'Humedad', 'Relativa, a 2 metros', 'Depende de la temperatura: con el mismo vapor, de noche sube y a la tarde baja. Para saber cuánto vapor hay, mirá el punto de rocío.', { unidad: '%', escala: E.HUMEDAD, marcas: [0, 20, 40, 60, 80, 100] }, { llena: true }),
      modelo('uv', 'ncep_gfs013', 'uv_index', 'Índice UV', 'Con las nubes que espera el modelo', 'Colores de la Organización Mundial de la Salud: desde 3 conviene protegerse, desde 8 es muy alto y desde 11, extremo. De noche es 0.', { unidad: 'índice', escala: E.UV, marcas: [0, 3, 6, 8, 11], yMas: true }, { decimales: 1 }),
      modelo('visibilidad', 'ecmwf_ifs', 'visibility', 'Visibilidad', 'Para niebla y lluvia fuerte', 'Con menos de 1 km hay niebla. La niebla de un bajo o de un río no entra en las celdas del modelo.', { unidad: 'km', escala: E.VISIBILIDAD, marcas: [0, 1, 4, 10, 20], yMas: true }, { factor: 0.001, decimales: 1, nada: 'Más de 20 km de visibilidad en toda esta zona.' }),
    ],
  },
  {
    id: 'nubes', pestana: 'modelos', nombre: 'Nubes', tiempo: 'pronosticado', capas: [
      modelo('nubes', 'ecmwf_ifs', 'cloud_cover', 'Nubosidad', 'Todas las alturas juntas', 'Qué parte del cielo está tapada. No dice si la nube es gruesa: un velo alto también cuenta como tapado.', { unidad: '%', escala: E.NUBES, marcas: [0, 25, 50, 75, 100] }, { nada: 'Cielo despejado en toda esta zona a esta hora.' }),
      modelo('nubes-bajas', 'ecmwf_ifs', 'cloud_cover_low', 'Nubes bajas', 'Hasta unos 2 km: las más grises', 'Son las que más tapan el sol y las que traen llovizna.', { unidad: '%', escala: E.NUBES_BAJAS, marcas: [0, 25, 50, 75, 100] }, { nada: 'Sin nubes bajas en esta zona a esta hora.' }),
      modelo('nubes-medias', 'ecmwf_ifs', 'cloud_cover_mid', 'Nubes medias', 'Entre unos 2 y 6 km', 'Suelen llegar antes que un frente.', { unidad: '%', escala: E.NUBES_MEDIAS, marcas: [0, 25, 50, 75, 100] }, { nada: 'Sin nubes medias en esta zona a esta hora.' }),
      modelo('nubes-altas', 'ecmwf_ifs', 'cloud_cover_high', 'Nubes altas', 'Arriba de unos 6 km, de hielo', 'Dejan pasar bastante sol. También aparecen alrededor de las tormentas lejanas.', { unidad: '%', escala: E.NUBES_ALTAS, marcas: [0, 25, 50, 75, 100] }, { nada: 'Sin nubes altas en esta zona a esta hora.' }),
    ],
  },
  {
    id: 'tormentas', pestana: 'modelos', nombre: 'Para tormentas y altura', tiempo: 'pronosticado', capas: [
      modelo('cape', 'ecmwf_ifs', 'cape', 'CAPE', 'Energía disponible para tormentas', 'Más de 1000 es bastante y más de 2500, mucha. Es combustible: sin algo que la dispare no hay tormenta.', { unidad: 'J/kg', escala: E.CAPE, marcas: [0, 1000, 2000, 3000, 4000, 5000], yMas: true }, { nada: 'Casi nada de energía para tormentas en esta zona a esta hora.' }),
      modelo('levantamiento', 'ncep_gfs025', 'lifted_index', 'Índice de levantamiento', 'Cuánto empuja hacia arriba el aire', 'Negativo es inestable; por debajo de −6, muy inestable. Como el CAPE, dice si hay condiciones, no si va a haber tormenta.', { unidad: '°C', escala: E.LEVANTAMIENTO, marcas: [-10, -7, -5, -3, -1, 1, 3] }, { decimales: 1, nada: 'Aire estable en toda esta zona a esta hora: el índice pasa de 3.' }),
      modelo('rocio', 'ecmwf_ifs', 'dew_point_2m', 'Punto de rocío', 'Cuánto vapor de agua hay', 'Desde unos 18 °C el aire se siente pesado. El vapor alimenta las tormentas.', { unidad: '°C', escala: E.ROCIO, marcas: [-10, 0, 8, 16, 24] }, { decimales: 1, llena: true }),
      modelo('presion', 'ecmwf_ifs', 'pressure_msl', 'Presión', 'A nivel del mar, con isobaras cada 2 hPa', 'Donde las isobaras están juntas hay más viento. En los Andes y las sierras altas es una cuenta y se ve desprolija.', { unidad: 'hPa', escala: E.PRESION, marcas: [990, 1000, 1010, 1020, 1030, 1040] }, { factor: 0.01, curvas: 2, llena: true }),
      modelo('cero', 'ncep_gfs025', 'freezing_level_height', 'Altura de los 0 °C', 'Desde el nivel del mar', 'Más abajo, el granizo tiene menos aire cálido para derretirse antes de llegar al suelo.', { unidad: 'm', escala: E.ISOTERMA, marcas: [0, 1000, 2000, 3000, 4000, 5000] }, { llena: true }),
      modelo('t850', 'ncep_gfs025', 'temperature_850hPa', 'Temperatura a 850 hPa', 'A unos 1500 m: marca las masas de aire', 'A esa altura casi no se nota el día y la noche, y se ven mejor los frentes. En las montañas más altas que eso el valor es inventado.', TEMP, { decimales: 1, llena: true }),
      modelo('z500', 'ncep_gfs025', 'geopotential_height_500hPa', 'Altura de 500 hPa', 'La circulación a unos 5,5 km, con curvas', 'Las ondas hacia el norte son vaguadas, que traen inestabilidad; hacia el sur, dorsales, con tiempo más tranquilo.', { unidad: 'm', escala: E.ALTURA_500, marcas: [5100, 5300, 5500, 5700, 5900] }, { curvas: 40, llena: true }),
      modelo('viento-alto', 'ncep_gfs025', 'wind_speed_250hPa', 'Viento a 250 hPa', 'La corriente en chorro, a unos 10 km', 'Un viento fuerte en altura ayuda a que una tormenta se organice y dure.', { unidad: 'km/h', escala: E.VIENTO_ALTO, marcas: [0, 80, 160, 240, 300], yMas: true }, { factor: 3.6, flechas: true }),
    ],
  },
  {
    id: 'radar', pestana: 'radar', nombre: 'Radar regional', tiempo: 'observado', capas: [
      {
        id: 'radar', clase: 'radar', nombre: 'Radar regional', nivel: 7,
        corto: 'Misiones, sur de Brasil y parte de Paraguay y Uruguay. No llega a Bell Ville',
        que: 'Muestra dónde está lloviendo o cayendo granizo, según los radares que junta RainViewer. En gris, donde no hay ninguno: ahí puede estar lloviendo y no se ve.',
        leyenda: { tipo: 'escala', unidad: 'dBZ', escala: E.RADAR, marcas: [5, 15, 25, 35, 45, 55, 65], yMas: true, aparte: [SIN_RADAR, 'sin radar'] },
        credito: [{ texto: 'Radar: RainViewer', url: 'https://www.rainviewer.com/' }],
      },
    ],
  },
];
export const CAPAS: readonly Capa[] = GRUPOS.flatMap((g) => g.capas);
/** null: solo el fondo */
export const capaDe = (id: string | null): Capa | null => CAPAS.find((c) => c.id === id) ?? null;
export const tiempoDe = (id: string | null) => id === RAYOS.id ? 'observado' as const : GRUPOS.find((g) => g.capas.some((c) => c.id === id))?.tiempo ?? null;

export const SOBRE = [
  { id: 'rayos', nombre: 'Rayos', corto: 'Los de los últimos 30 minutos, vistos por el satélite GOES-19' },
  { id: 'ciudades', nombre: 'Ciudades', corto: 'Nombres y límites de provincias' },
  { id: 'circulos', nombre: 'Círculos de distancia', corto: 'A 10, 50 y 100 km de Bell Ville' },
  { id: 'viento', nombre: 'Viento', corto: 'Flechas a 10 metros. Pronóstico del ECMWF' },
  { id: 'isobaras', nombre: 'Isobaras', corto: 'Presión a nivel del mar, cada 2 hPa. Pronóstico del ECMWF' },
  { id: 'focos', nombre: 'Focos de calor', corto: 'Posibles incendios que vio el satélite en el día' },
] as const;
export type IdSobre = (typeof SOBRE)[number]['id'];

export const FONDOS = [
  { id: 'oscuro', nombre: 'Oscuro', capa: 'argenmap_oscuro' },
  { id: 'claro', nombre: 'Claro', capa: 'capabaseargenmap' },
] as const;
export type IdFondo = (typeof FONDOS)[number]['id'];
export const CREDITO_IGN: Credito = { texto: 'IGN Argentina', url: 'https://www.ign.gob.ar/AreaServicios/Argenmap/Introduccion' };
export const CREDITO_RAYOS: Credito = { texto: 'rayos: NOAA, GOES-19', url: 'https://www.star.nesdis.noaa.gov/goes/' };
export const CREDITO_FOCOS: Credito = { texto: 'focos: VIIRS, NASA FIRMS', url: 'https://www.earthdata.nasa.gov/data/tools/firms' };
