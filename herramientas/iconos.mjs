/**
 * Dibuja los íconos de la página instalada: la regla, la base de la nube, el rayo y el suelo.
 * Se corre a mano solo si cambia el dibujo: `node herramientas/iconos.mjs` (necesita Playwright con Chromium, que no es dependencia del proyecto).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const FONDO = '#050d1b', LINEA = '#eef3f0', RAYO = '#ffd755';

/** @param escala tamaño del dibujo dentro del cuadro @param chico menos marcas y trazos más gruesos */
function dibujo(escala = 1, chico = false) {
  const g = chico ? 44 : 20, x = chico ? 124 : 140, y0 = 92, y1 = 420, n = chico ? 3 : 8;
  const marcas = Array.from({ length: n + 1 }, (_, i) => {
    const y = y0 + ((y1 - y0) * i) / n;
    return `M${x} ${y}h${chico || i % 4 === 0 ? -56 : -32}`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="${FONDO}"/>
<g transform="translate(256 256) scale(${escala}) translate(-256 -256)" fill="none" stroke="${LINEA}" stroke-width="${g}">
<path d="M${x} ${y0 - g / 2}V${y1 + g / 2}${marcas}"/>${chico
  ? `<path d="M288 72H400L340 224H436L262 440H196L262 292H188Z" fill="${RAYO}" stroke="none"/>`
  : `<path d="M${x} ${y1}H440M${x} 174H440"/><path d="M322 164H372L322 278H388L302 430H250L312 318H248Z" fill="${RAYO}" stroke="${FONDO}" stroke-width="16" paint-order="stroke"/>`}</g></svg>\n`;
}

const publico = new URL('../public/', import.meta.url);
mkdirSync(new URL('iconos/', publico), { recursive: true });
writeFileSync(new URL('favicon.svg', publico), dibujo(1.12, true));

const nav = await chromium.launch();
const p = await nav.newPage();
for (const [nombre, lado, escala] of [['icono-192', 192, 1], ['icono-512', 512, 1], ['icono-recortable-512', 512, 0.84], ['apple-touch-icon', 180, 0.94]]) {
  await p.setViewportSize({ width: lado, height: lado });
  await p.setContent(`<style>*{margin:0}svg{display:block;width:100vw}</style>${dibujo(escala)}`);
  await p.screenshot({ path: new URL(`iconos/${nombre}.png`, publico).pathname });
}
await nav.close();
