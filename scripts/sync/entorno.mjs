// Pruebas de la sincronización (desde 3.7.0) fuera de la app: corren el código real de src/ con
// Node (node:sqlite) en lugar de tauri-plugin-sql. Solo para desarrollo.
//
// compilar(entrada) arma un .cjs con esbuild: los módulos de @tauri-apps quedan como stubs y
// '@tauri-apps/plugin-sql' usa una base de node:sqlite (ver abrirBase).
import { build } from 'esbuild'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const aqui = dirname(fileURLToPath(import.meta.url))
export const RAIZ = join(aqui, '..', '..')

const stubTauri = {
  name: 'stub-tauri',
  setup(b) {
    b.onResolve({ filter: /^@tauri-apps\// }, a => ({ path: a.path, namespace: 'tauri' }))
    b.onLoad({ filter: /.*/, namespace: 'tauri' }, a => ({
      loader: 'js',
      contents: a.path === '@tauri-apps/plugin-sql'
        ? 'module.exports = { default: { load: async url => (String(url).includes("master") ? globalThis.__baseMaster : globalThis.__baseVelora) ?? globalThis.__baseVelora } }'
        : `const f = () => { throw new Error('No disponible fuera de la app: ${a.path}') };
           module.exports = new Proxy({}, { get: (t, k) => k === '__esModule' ? false : k === 'default' ? new Proxy({}, { get: () => f }) : f })`,
    }))
  },
}

/** Compila un archivo .ts de prueba a un .mjs que se puede importar. Devuelve la ruta. `tauri`: otro reemplazo de @tauri-apps (60). */
export async function compilar(entrada, salidaNombre, tauri = stubTauri) {
  const salida = join(RAIZ, 'scripts', 'sync', '.salida', salidaNombre)
  mkdirSync(dirname(salida), { recursive: true })
  await build({
    entryPoints: [entrada], bundle: true, platform: 'node', format: 'esm', outfile: salida, banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); globalThis.localStorage ??= { getItem: () => null, setItem: () => {}, removeItem: () => {} };" },
    plugins: [tauri], logLevel: 'error', define: { 'import.meta.env.DEV': 'true' },
  })
  return salida
}
