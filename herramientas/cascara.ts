/**
 * Al terminar el build deja un index.html en la dirección de cada sección, y en 404.html para las que no existen: así abren
 * bien desde un enlace en un servidor que solo sirve archivos, como GitHub Pages.
 * También arma dist/sw.js: la lista de archivos de la página y una versión que cambia si cambia cualquiera de ellos.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import type { Plugin } from 'vite';
import { RUTAS } from '../src/app/rutas.ts';

/** Lo que hace falta para abrir la página sin conexión. Lo del mapa se guarda al usarlo, y los íconos se piden a la red. */
const ADENTRO = /^(index\.html|assets\/(?!aparte\/).+(?<!\.map)|fuentes-letra\/.+|geo\/.+|clima-normal\.json|favicon\.svg|manifest\.webmanifest)$/;

export function cascara(): Plugin {
  let dist = '', base = '/';
  return {
    name: 'cascara', apply: 'build', enforce: 'post',
    configResolved(c) { dist = resolve(c.root, c.build.outDir); base = c.base; },
    async closeBundle(error) {
      if (error) return;
      const todos = (await readdir(dist, { recursive: true, withFileTypes: true }))
        .filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name).slice(dist.length + 1).split(sep).join('/'))
        .filter((f) => ADENTRO.test(f)).sort();
      const pagina = await readFile(join(dist, 'index.html'), 'utf8');
      for (const r of RUTAS) {
        if (!r.camino) continue;
        await mkdir(join(dist, r.camino), { recursive: true });
        await writeFile(join(dist, r.camino, 'index.html'), pagina.replace(/<title>.*?<\/title>/, `<title>${r.titulo} · Cielo Bell Ville</title>`));
      }
      await writeFile(join(dist, '404.html'), pagina);
      const plantilla = await readFile(new URL('../src/app/sw.js', import.meta.url), 'utf8');
      const h = createHash('sha256').update(plantilla);
      for (const f of todos) h.update(f).update(await readFile(join(dist, f)));
      const version = h.digest('hex').slice(0, 12);
      const lista = todos.map((f) => base + (f === 'index.html' ? '' : f));
      const sw = plantilla.replace("'__VERSION__'", () => JSON.stringify(version)).replace("['__ARCHIVOS__']", () => JSON.stringify(lista)).replace("'__BASE__'", () => JSON.stringify(base));
      if (/__(VERSION|ARCHIVOS|BASE)__/.test(sw)) throw new Error('No se pudo armar sw.js: cambió la plantilla.');
      await writeFile(join(dist, 'sw.js'), sw);
    },
  };
}
