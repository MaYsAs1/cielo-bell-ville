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
