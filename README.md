# Cielo Bell Ville

Página del tiempo para Bell Ville, Córdoba. Muestra dónde está el rayo más cercano, un corte vertical de la atmósfera a escala, el mapa satelital y el pronóstico. Cada dato dice de dónde sale, de qué hora es y si es medido, modelado o estimado.

**No reemplaza las alertas oficiales del SMN:** <https://www.smn.gob.ar/alertas>

**Está publicada en <https://maysas1.github.io/cielo-bell-ville/>**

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

## Cómo publicarla

**GitHub Pages:** en el repositorio, Settings → Pages → Source: "GitHub Actions". Desde ahí, `.github/workflows/publicar.yml` la publica con cada cambio en `main`, y cada media hora para renovar los informes de los aeropuertos. El resto de los datos los pide el navegador a cada fuente. Con el plan gratis, el repositorio tiene que ser público. GitHub apaga las tareas programadas si pasan 60 días sin cambios: ahí los aeropuertos quedan viejos, la página lo avisa, y se vuelven a prender desde la pestaña Actions.

**Cloudflare:** el Worker (`worker/`, `wrangler.jsonc`) también está listo, y ahí los aeropuertos se piden en el momento.

## Cómo está armada

| Carpeta | Qué tiene |
|---|---|
| `src/nucleo` | Los cálculos, sin nada de pantalla: proyección del satélite, detección de rayos, seguimiento, perfil, índice |
| `src/fuentes` | Un archivo por fuente de datos |
| `src/app`, `src/ui` | Estado de la página y lo que se ve |
| `.github/workflows` | La publicación en GitHub Pages |
| `worker` | Lo único que necesita servidor: los METAR, que no se pueden leer desde el navegador |
| `datos` | Imágenes de la tormenta del 30/12/2026, validación de la detección y las 13 noches de rayos con las que se ajustó y midió el seguimiento |
| `herramientas` | Programas para validar la detección (`validar-rayos.ts`), medir el seguimiento (`retroprueba.ts`) y rehacer los datos guardados |
| `maquetas` | Las tres direcciones visuales que se compararon |

## Lo que conviene saber

- **Rayos:** la imagen de NOAA llega 10 a 30 minutos tarde. Por eso la página lee el dato crudo del mismo satélite, que llega en segundos, y usa la imagen si el crudo falla.
- **Geometría:** el mejor ajuste dio longitud −75,0 y no −75,2, con `px = 472,2 + x/112e-6` y `py = −330,3 − y/112e-6`. El error quedó en unos 2 km.
- **Detección en la imagen:** contra el dato crudo, en 55 imágenes, la distancia difiere 2,5 km (mediana) y 4,3 como máximo. Las dos cosas salen del mismo sensor: un rayo que el satélite no ve no aparece en ninguna.
- **Título de arriba:** usa el rayo más cercano de los últimos 10 minutos; el riesgo también tiene en cuenta los últimos 30. Si el dato tiene más de 10 minutos, no dice "riesgo bajo".
- **Seguimiento:** se ajustó con 5 noches de tormenta y se midió, una sola vez, con otras 8, desde puntos cada 80 km. Dio un horario de llegada 141 veces: en el 83 % hubo rayos a menos de 10 km dentro de la hora, y en el 72 % llegaron en el horario dado, que en promedio abarca 39 minutos. Cambia mucho de una noche a otra. Cuando dice que un núcleo viene, sin dar hora, hubo rayos cerca el 49 % de las veces; cuando dice que se aleja o que pasa lejos, igual los hubo el 9 %. Sin mirar el seguimiento, esa cifra es 32 %.
- **Hora:** si el teléfono tiene mal la hora, la página usa la del servidor o la del satélite, y lo avisa.
- **Radar:** no hay. RainViewer no cubre la zona.
- **Open-Meteo:** hasta 10.000 llamadas por día y uso no comercial.

## Qué quedó sin hacer

- Avisos con la página cerrada: harían falta un servidor siempre prendido y notificaciones push.
- Verla con una tormenta real de día: de día se probó con datos de la madrugada corridos de hora.
- Probarla en teléfonos reales: se revisó en Chromium y, el mapa, también en WebKit (el motor de Safari) en una computadora.

## Créditos

Rayos e infrarrojo: NOAA GOES-19 y NASA GIBS (EOSDIS). Pronóstico: [Open-Meteo](https://open-meteo.com/) (CC BY 4.0), con modelos de NOAA, ECMWF y DWD. Aire, UV y valores normales: CAMS y ERA5 de Copernicus, vía Open-Meteo. Aeropuertos: aviationweather.gov. Mapa: Natural Earth y [GeoNames](https://www.geonames.org/) (CC BY 4.0). Letras: Archivo y Manuale (SIL OFL).
