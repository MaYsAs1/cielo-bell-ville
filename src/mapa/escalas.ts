/**
 * Escalas de color oficiales de NASA GIBS, resumidas para las leyendas: valor y color.
 * Salen de https://gibs.earthdata.nasa.gov/colormaps/v1.3/ (Clean_Longwave_Infrared_Window_Band, GPM_Precipitation_Rate y OMPS_Aerosol_Index).
 */
export type Escala = readonly (readonly [valor: number, color: string])[];
/** °C de lo más alto de la nube, o del suelo si está despejado */
export const INFRARROJO: Escala = [[-90, '#8c0d87'], [-87, '#b2339d'], [-84, '#d959b4'], [-81, '#ff7fcb'], [-78, '#b1b1b1'], [-75, '#666666'], [-72, '#1b1b1b'], [-69, '#330000'], [-66, '#800000'], [-63, '#cc0000'], [-60, '#ff1a00'], [-57, '#ff6600'], [-54, '#ffb300'], [-51, '#ffff00'], [-48, '#b3ff00'], [-45, '#66ff00'], [-42, '#1aff00'], [-39, '#00d413'], [-36, '#009530'], [-33, '#00554d'], [-32, '#004056'], [-30, '#000073'], [-28, '#002688'], [-26, '#0059a4'], [-24, '#008cc0'], [-22, '#00bfdc'], [-20, '#00f2f8'], [-18, '#c2c2c2'], [-10, '#aeaeae'], [-2, '#999999'], [6, '#848484'], [14, '#707070'], [22, '#5b5b5b'], [30, '#464646'], [38, '#323232'], [46, '#1d1d1d']];
/** mm por hora; se dibuja en escala logarítmica */
export const LLUVIA_NASA: Escala = [[0.1, '#00764e'], [0.2, '#00971f'], [0.355, '#1eb200'], [0.708, '#85d400'], [1.413, '#f5e000'], [2.818, '#ff8117'], [3.981, '#ff5927'], [5.623, '#ff2626'], [7.943, '#ff0101'], [11.22, '#da0000'], [15.849, '#b50000'], [22.387, '#900000'], [31.623, '#6a0000'], [44.668, '#450000']];
/** Índice de aerosoles, sin unidad */
export const AEROSOLES: Escala = [[0.25, '#e9e9cc'], [0.5, '#e2e2a9'], [0.9, '#dbdb70'], [1.3, '#eded38'], [1.75, '#fcfb00'], [2.2, '#e1de00'], [2.6, '#cfbd00'], [2.8, '#db9300'], [3, '#e76800'], [3.3, '#f92900'], [3.7, '#eb0c00'], [4.2, '#cb0100'], [4.8, '#a70020']];

/* ---- Modelos: los mismos números arman la leyenda y pintan el mapa. En la unidad que se muestra. Los dos últimos dígitos, si están, son la opacidad ---- */

/** °C, a cualquier altura */
export const TEMPERATURA: Escala = [[-30, '#5b2a86'], [-20, '#4452b0'], [-10, '#3f7fd0'], [0, '#7cc4e8'], [5, '#8fd6c2'], [10, '#7fc07a'], [15, '#b9d565'], [20, '#f3e06a'], [25, '#f7b84b'], [30, '#ef7f3a'], [35, '#d9412f'], [40, '#a3193a'], [45, '#5e0d3c']];
/** °C: de aire seco, en marrones, a muy húmedo */
export const ROCIO: Escala = [[-10, '#7a5230'], [0, '#b08a5c'], [8, '#dcc99a'], [12, '#cfe0a2'], [16, '#86c47c'], [20, '#3a9a86'], [24, '#2467a6'], [28, '#3b2f86']];
/** mm por hora, en escala logarítmica */
export const LLUVIA: Escala = [[0.1, '#a8d8f000'], [0.2, '#a8d8f0b0'], [0.5, '#6db6e8e0'], [1, '#3a86d6'], [2, '#2456b8'], [5, '#3fa34d'], [10, '#f2d13d'], [20, '#ee7f2d'], [40, '#cf2f3c'], [80, '#8e2a8b']];
const nubes = (c: string): Escala => [[0, `${c}00`], [10, `${c}20`], [50, `${c}99`], [100, `${c}f2`]];
export const NUBES = nubes('#8497ab'), NUBES_BAJAS = nubes('#a58a74'), NUBES_MEDIAS = nubes('#6f9c80'), NUBES_ALTAS = nubes('#7489c8');
/** hPa, con lo normal en el medio */
export const PRESION: Escala = [[985, '#5a3d8f'], [995, '#5f74c4'], [1005, '#9cc0e0'], [1013, '#eceadf'], [1021, '#f0c48a'], [1030, '#d9823f'], [1040, '#9c4a1c']];
/** km/h cerca del suelo */
export const VIENTO: Escala = [[0, '#4b6b8a00'], [5, '#4b6b8a80'], [15, '#4f9bb8'], [30, '#5fb98a'], [45, '#e3d35a'], [60, '#ee9a3a'], [80, '#dc4b35'], [100, '#a52365'], [130, '#5d1a6e']];
/** km/h a 10 km de altura */
export const VIENTO_ALTO: Escala = [[0, '#4b6b8a00'], [40, '#4b6b8a80'], [80, '#4f9bb8'], [120, '#5fb98a'], [160, '#e3d35a'], [200, '#ee9a3a'], [240, '#dc4b35'], [300, '#a52365']];
export const CAPE: Escala = [[0, '#8fc6a000'], [100, '#8fc6a040'], [500, '#9ed05f'], [1000, '#f0dc50'], [2000, '#f29a38'], [3000, '#dc4434'], [4000, '#9b1f6a'], [5000, '#5d1a6e']];
/** °C: cuanto más negativo, más inestable */
export const LEVANTAMIENTO: Escala = [[-10, '#7a1f6e'], [-7, '#cf3535'], [-5, '#ee7f2d'], [-3, '#f0cf45'], [-1, '#b8d98a'], [1, '#cfd8c860'], [3, '#cfd8c800']];
export const VISIBILIDAD: Escala = [[0, '#8e2a8b'], [1, '#cf2f3c'], [2, '#ee7f2d'], [4, '#f2d13d'], [7, '#a9c77a'], [10, '#7fb0a070'], [20, '#7fb0a000']];
/** Metros */
export const ISOTERMA: Escala = [[0, '#5b3a9a'], [1000, '#4a74c9'], [2000, '#6fb7d6'], [3000, '#9ad08f'], [4000, '#f0d35a'], [5000, '#ec8a3a'], [5500, '#c8402f']];
export const ALTURA_500: Escala = [[5100, '#5b3a9a'], [5300, '#4a74c9'], [5500, '#6fb7d6'], [5650, '#9ad08f'], [5800, '#f0d35a'], [5900, '#ec8a3a'], [5960, '#c8402f']];
/** Índice UV, con los cinco colores de la OMS */
export const UV: Escala = [[0, '#4eb40000'], [0.5, '#4eb400'], [2.9, '#4eb400'], [3, '#f7e400'], [5.9, '#f7e400'], [6, '#f85900'], [7.9, '#f85900'], [8, '#d8001d'], [10.9, '#d8001d'], [11, '#6b49c8'], [14, '#6b49c8']];
export const HUMEDAD: Escala = [[0, '#9a6a36'], [20, '#d0a566'], [40, '#ece2c0'], [60, '#b4dcc6'], [80, '#4fa7b8'], [100, '#1f4f9a']];

/** Reflectividad del radar: la tabla «Universal Blue» que publica RainViewer, con sus saltos de color */
export const RADAR: Escala = [
  [5, '#92887164'], [10, '#cec08796'], [14.9, '#ded097be'], [15, '#88ddee'], [20, '#00a3e0'], [25, '#0077aa'], [30, '#005588'], [34.9, '#004768'], [35, '#ffee00'], [40, '#ffaa00'],
  [44.9, '#ff8100'], [45, '#ff4400'], [50, '#c10000'], [54.9, '#5d0000'], [55, '#ffaaff'], [60, '#ff77ff'], [64.9, '#ff4eff'], [65, '#ffffff'],
];
