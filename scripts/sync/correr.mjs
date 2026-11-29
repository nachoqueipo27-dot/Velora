// node scripts/sync/correr.mjs <archivo.ts> [args…]: compila con los stubs de Tauri y lo ejecuta.
import { compilar } from './entorno.mjs'
import { basename } from 'node:path'
import { pathToFileURL } from 'node:url'

const [entrada, ...resto] = process.argv.slice(2)
const salida = await compilar(entrada, basename(entrada).replace(/\.ts$/, '.mjs'))
process.argv = [process.argv[0], salida, ...resto]
await import(pathToFileURL(salida).href)
