// Huella Austral como restaurante de prueba (60). Solo desarrollo, sobre la base de `npm run tauri dev`.
//   npm run demo:gastro                     la deja lista (se puede correr las veces que haga falta)
//   npm run demo:gastro -- --forzar         aunque el negocio no se llame Huella Austral
//   npm run demo:gastro -- --deshacer       vuelve al backup de antes de la primera corrida
// Para probarlo sobre una copia: VELORA_DATOS_DIR=<carpeta> y SIN_INTERNET=1 (no publica nada).
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { compilar, RAIZ } from '../sync/entorno.mjs'

const aqui = dirname(fileURLToPath(import.meta.url))
process.chdir(RAIZ)

const tauriDeVerdad = {
  name: 'tauri-node',
  setup(b) {
    b.onResolve({ filter: /^@tauri-apps\// }, a => ({ path: a.path, namespace: 'tauri' }))
    b.onLoad({ filter: /.*/, namespace: 'tauri' }, a => ({
      loader: 'js', resolveDir: aqui,
      contents: `const m = require(${JSON.stringify(join(aqui, 'tauri.cjs'))})[${JSON.stringify(a.path)}] ?? {}
        const f = k => () => { throw new Error('No disponible fuera de la app: ${a.path} ' + String(k)) }
        module.exports = new Proxy(m, { get: (t, k) => k in t ? t[k] : k === '__esModule' ? false : f(k) })`,
    }))
  },
}

const salida = await compilar(join(aqui, 'gastro.ts'), 'demo-gastro.mjs', tauriDeVerdad)
await import(pathToFileURL(salida).href)
