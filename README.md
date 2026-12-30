# Cielo Bell Ville

Página del tiempo para Bell Ville, Córdoba. Muestra dónde está el rayo más cercano, un corte vertical de la atmósfera a escala, el mapa satelital y el pronóstico. Cada dato dice de dónde sale, de qué hora es y si es medido, modelado o estimado.

**No reemplaza las alertas oficiales del SMN:** <https://www.smn.gob.ar/alertas>

## Cómo correrlo

Necesita Node 22.19 o más nuevo. No usa claves ni servicios pagos.

```sh
npm install
npm run dev      # para programar: http://localhost:5173
npm start        # versión final, instalable y con copia sin conexión: http://localhost:4173
npm test         # pruebas
npm run worker   # lo mismo que npm start, pero sobre el Worker de Cloudflare: http://localhost:8787
```

Para verla en el celular dentro de tu red: `npm start -- --host`. Por HTTP común no se puede instalar ni usar sin conexión: el navegador lo permite solo en `localhost` o con HTTPS.

No está publicada en ningún lado. El Worker (`worker/`, `wrangler.jsonc`) ya está listo para eso, pero hay que decidirlo.

## Cómo está armada

| Carpeta | Qué tiene |
|---|---|
| `src/nucleo` | Los cálculos, sin nada de pantalla: proyección del satélite, detección de rayos, seguimiento, perfil, índice |
| `src/fuentes` | Un archivo por fuente de datos |
| `src/app`, `src/ui` | Estado de la página y lo que se ve |
| `worker` | Lo único que necesita servidor: los METAR, que no se pueden leer desde el navegador |
| `datos` | Imágenes de la tormenta del 30/12/2026 y resultados de la validación de la detección |
| `herramientas` | Programas para validar la detección y rehacer los datos guardados |
| `maquetas` | Las tres direcciones visuales que se compararon |

## Lo que conviene saber

- **Rayos:** la imagen de NOAA llega 10 a 30 minutos tarde. Por eso la página lee el dato crudo del mismo satélite, que llega en segundos, y usa la imagen si el crudo falla.
- **Geometría:** el mejor ajuste dio longitud −75,0 y no −75,2, con `px = 472,2 + x/112e-6` y `py = −330,3 − y/112e-6`. El error quedó en unos 2 km.
- **Detección en la imagen:** contra el dato crudo, en 55 imágenes, la distancia difiere 2,5 km (mediana) y 4,3 como máximo. Las dos cosas salen del mismo sensor: un rayo que el satélite no ve no aparece en ninguna.
- **Título de arriba:** usa el rayo más cercano de los últimos 10 minutos; el riesgo también tiene en cuenta los últimos 30. Si el dato tiene más de 10 minutos, no dice "riesgo bajo".
- **Seguimiento:** se ajustó y se probó con una sola noche. Dio un horario de llegada 211 veces: en el 96 % hubo rayos a menos de 10 km dentro de la hora, y en el 82 % llegaron en el horario dado, que en promedio abarca 34 minutos. Cuando dice que se alejan o que no vienen derecho, igual hubo rayos cerca dentro de la hora el 34 % y el 39 % de las veces.
- **Radar:** no hay. RainViewer no cubre la zona.
- **Open-Meteo:** hasta 10.000 llamadas por día y uso no comercial.

## Qué quedó sin hacer

- Publicarla.
- Avisos con la página cerrada: harían falta un servidor siempre prendido y notificaciones push.
- Probar el seguimiento con otras tormentas.
- Probarla en teléfonos reales: se revisó en Chromium con tamaño de celular, no en Safari ni en un iPhone.

## Créditos

Rayos e infrarrojo: NOAA GOES-19 y NASA GIBS (EOSDIS). Pronóstico: [Open-Meteo](https://open-meteo.com/) (CC BY 4.0), con modelos de NOAA, ECMWF y DWD. Aire, UV y valores normales: CAMS y ERA5 de Copernicus, vía Open-Meteo. Aeropuertos: aviationweather.gov. Mapa: Natural Earth y [GeoNames](https://www.geonames.org/) (CC BY 4.0). Letras: Archivo y Manuale (SIL OFL).
