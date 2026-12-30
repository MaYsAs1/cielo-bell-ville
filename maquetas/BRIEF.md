# Brief común de las maquetas: "Cielo Bell Ville"

Página meteorológica local para Bell Ville, Córdoba, Argentina (-32.6259, -62.6887). La usa gente común desde el celular, muchas veces de noche y con tormenta encima. Español rioplatense (vos), claro, sin jerga suelta. Tiene que parecer un INSTRUMENTO meteorológico, no una plantilla de tarjetas iguales.

## Qué entregar
Un solo archivo `maquetas/<letra>/index.html` autocontenido (CSS y JS en línea, datos de muestra embebidos; la imagen `ir_0510.png` embebida como data URI si la usás), más capturas `maquetas/<letra>/390-tormenta.png`, `390-despejado.png`, `1280-tormenta.png` (página completa) y `390-tormenta-pantalla1.png` (solo la primera pantalla, 390x844). Nada de red: sin CDNs ni fuentes web; si querés tipografía propia, bajala por npm (`npm pack @fontsource-variable/...`, licencia OFL) y embebé el woff2 del subconjunto latino.
Dos estados con `?estado=tormenta` (noche, por defecto) y `?estado=despejado` (mediodía): los colores salen del estado real del cielo, no de un tema claro/oscuro genérico.

## Contenido (en este orden de importancia; la composición la decidís vos)
1. Estado ahora: frase clara. Tormenta: "Rayos a unos 13 km al este, alejándose" · riesgo alto · dato de las 02:16. Despejado: "Sin rayos detectados en 200 km" + "que no se detecten no significa que sea seguro salir".
2. Valores actuales: 24,9 °C, humedad 77 %, viento 14 km/h del SE, ráfagas 38, presión 1002 hPa.
3. Corte vertical de la atmósfera, EL ELEMENTO DISTINTIVO. A escala real en km, de 0 a ~18: suelo, base estimada 1,1 km, isoterma de 0 °C 4,1 km, tropopausa 13,2 km, tope estimado 13–14 km, Everest 8,85 km, avión de línea ~11 km. Texto: "Estimado: el satélite no distingue núcleo de yunque".
4. Mapa: rayos de los últimos 30 min con círculos de 10, 50 y 100 km y la imagen infrarroja de fondo. `muestra.json` trae `rayos_min_dxkm_dykm` = [minutos atrás, km al este, km al norte]; `ir_0510.png` cubre 400x400 km centrados en Bell Ville (más claro = más frío = nube más alta).
5. Próximas 48 h: temperatura, lluvia (prob. y mm), ráfagas y CAPE, cada uno en su eje (nunca dos ejes Y en un gráfico). Y 7 días. Inventá series verosímiles.
6. Índice de tormenta 0–100 (71) con el aporte de cada factor visible (CAPE 22/30, índice de levantamiento 14/20, ráfagas 9/15, lluvia 16/20, rayos cerca 10/15).
7. Calculadora de trueno (dos toques grandes) y cuenta regresiva de 30 min.
8. METAR traducidos (Córdoba, Marcos Juárez, Rosario).
9. Texto fijo siempre visible: "No reemplaza las alertas oficiales del SMN" con enlace a smn.gob.ar.

Cada dato lleva procedencia: fuente, hora y si es MEDIDO, MODELADO o ESTIMADO. Resolvé ese sistema con elegancia: es parte central de la identidad (un dato medido, uno modelado y uno estimado se tienen que distinguir de un vistazo, sin depender solo del color).

## Prohibido
Grilla de tarjetas redondeadas iguales; vidrio esmerilado; degradados violeta-azul de plantilla; neón verde sobre negro; emojis o iconos de clima genéricos; etiquetas en mayúsculas espaciadas arriba de cada sección; animaciones decorativas; texto de menos de 12 px; contraste menor a 4.5:1 en texto. Los colores de rayos/riesgo se reservan para eso.

## Reglas
- Primero celular (390 px, un pulgar). A 1280 px se recompone de verdad, no es la columna del celular estirada.
- Textos en voz normal, en oraciones con mayúscula inicial solamente.
- Playwright ya está instalado: `require('playwright')` funciona desde cualquier carpeta y `chromium.launch()` va sin opciones. Mirá tus capturas y corregí lo que esté mal antes de terminar (solapes, cortes, texto chico, desborde horizontal).
- Trabajá SOLO dentro de tu carpeta `maquetas/<letra>/`. No hagas commits. No uses más subagentes.
