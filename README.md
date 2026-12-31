# Cielo Bell Ville

Página del tiempo actual de Bell Ville, Córdoba. Cada dato dice de dónde sale, de qué hora es y si es medido, modelado o estimado. Si un dato es viejo o falta, lo dice.

| Sección | Dirección | Qué tiene |
|---|---|---|
| Ahora | `/` | Condiciones actuales, próximas horas, sol y avisos |
| Mapa | `/mapa/` | Satélite, modelos, rayos y radar a pantalla completa |
| Radar Argentina | `/mapa/radar/` | El radar de Windy, en su marco |
| Pronóstico | `/pronostico/` | 48 horas, 7 días y comparación de modelos |
| Tormentas | `/tormentas/` | Rayo más cercano, índice, corte vertical y calculadora de trueno |
| Más | `/mas/` | Aeropuertos, avisos, ajustes, sol, aire y fuentes |

La dirección del mapa guarda la capa, lo que va encima y el lugar, así que se puede compartir.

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
| `src/app`, `src/ui` | Estado de la página, direcciones y lo que se ve |
| `src/mapa` | El mapa. Las capas están en `catalogo.ts`; se baja recién al entrar |
| `.github/workflows` | La publicación en GitHub Pages |
| `worker` | Lo único que necesita servidor: los METAR, que no se pueden leer desde el navegador |
| `datos` | Material de las pruebas automáticas y de la validación: imágenes y rayos de noches de tormenta. La página no usa nada de acá |
| `herramientas` | Programas para validar la detección (`validar-rayos.ts`), medir el seguimiento (`retroprueba.ts`) y rehacer los valores normales |

## Lo que conviene saber

- **Rayos:** la imagen de NOAA llega 10 a 30 minutos tarde. Por eso la página lee el dato crudo del mismo satélite, que llega en segundos, y usa la imagen si el crudo falla.
- **Geometría:** el mejor ajuste dio longitud −75,0 y no −75,2, con `px = 472,2 + x/112e-6` y `py = −330,3 − y/112e-6`. El error quedó en unos 2 km.
- **Detección en la imagen:** contra el dato crudo, en 55 imágenes, la distancia difiere 2,5 km (mediana) y 4,3 como máximo. Las dos cosas salen del mismo sensor: un rayo que el satélite no ve no aparece en ninguna.
- **Título de arriba:** usa el rayo más cercano de los últimos 10 minutos; el riesgo también tiene en cuenta los últimos 30. Si el dato tiene más de 10 minutos, no dice "riesgo bajo".
- **Seguimiento:** se ajustó con 5 noches de tormenta y se midió, una sola vez, con otras 8, desde puntos cada 80 km. Dio un horario de llegada 141 veces: en el 83 % hubo rayos a menos de 10 km dentro de la hora, y en el 72 % llegaron en el horario dado, que en promedio abarca 39 minutos. Cambia mucho de una noche a otra. Cuando dice que un núcleo viene, sin dar hora, hubo rayos cerca el 49 % de las veces; cuando dice que se aleja o que pasa lejos, igual los hubo el 9 %. Sin mirar el seguimiento, esa cifra es 32 %.
- **Hora:** si el teléfono tiene mal la hora, la página usa la del servidor o la del satélite, y lo avisa.
- **Rayos en el mapa:** cada punto es una celda del sensor, con 10 a 15 km de error. Se dibujan hasta 1200 km; el rayo más cercano y el riesgo se calculan con los de hasta 300 km.
- **Radar:** el regional (RainViewer) no llega a Bell Ville, y el mapa pinta de gris lo que no cubre. El de la Argentina se ve en el marco de Windy. El del SMN no se puede leer en forma automática: hay un botón que lo abre.
- **Modelos en el mapa:** usa `@openmeteo/weather-map-layer`, que está en desarrollo, con la versión fija (0.4.2). Qué variables y horas hay sale de `latest.json` cada vez. La librería tiene licencia GPL-2.0.
- **COOP y COEP:** la página no los usa. GitHub Pages no deja ponerlos, la librería anda sin ellos y el marco de Windy se rompería.
- **Fondo del IGN:** el oscuro es casi negro, así que se aclara en el navegador. Si el IGN no responde, quedan los límites y las ciudades que trae la página.
- **Open-Meteo:** hasta 10.000 llamadas por día y uso no comercial.

## Qué quedó sin hacer

- Avisos con la página cerrada: harían falta un servidor siempre prendido y notificaciones push.
- La capa de incendios del GOES (FireTemp): los focos de calor salen de VIIRS.
- Verla con una tormenta real de día: de día se probó con datos de la madrugada corridos de hora.
- Probarla en teléfonos reales: se revisó en Chromium y, el mapa, también en WebKit (el motor de Safari) en una computadora.

## Créditos

Rayos y satélite: NOAA GOES-19 y NASA GIBS (EOSDIS), con IMERG, OMPS y VIIRS/FIRMS. Radar: RainViewer y Windy.com. Fondo del mapa: Instituto Geográfico Nacional de la República Argentina. Pronóstico: [Open-Meteo](https://open-meteo.com/) (CC BY 4.0), con modelos de NOAA, ECMWF y DWD. Aire, UV y valores normales: CAMS y ERA5 de Copernicus, vía Open-Meteo. Aeropuertos: aviationweather.gov. Límites y pueblos: Natural Earth y [GeoNames](https://www.geonames.org/) (CC BY 4.0). Mapa hecho con [MapLibre](https://maplibre.org/). Letras: Archivo y Manuale (SIL OFL).
