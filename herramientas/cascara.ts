/** Al terminar el build arma dist/sw.js: la lista de archivos de la página y una versión que cambia si cambia cualquiera de ellos. */
import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import type { Plugin } from 'vite';

/** Lo que hace falta para abrir la página sin conexión. El resto de public/ (repetición, íconos) se pide a la red. */
const ADENTRO = /^(index\.html|assets\/.+(?<!\.map)|fuentes-letra\/.+|geo\/.+|clima-normal\.json|favicon\.svg|manifest\.webmanifest)$/;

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
