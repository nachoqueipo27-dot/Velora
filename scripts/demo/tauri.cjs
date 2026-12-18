// Los módulos de @tauri-apps que usa la demo, hechos con Node (solo desarrollo): así gastro.ts corre el
// código real de la app (base, backup, licencia, publicación) sobre la carpeta de datos de esta PC.
// Lo que no está acá lanza un error.
const fs = require('node:fs/promises')
const { existsSync, readFileSync } = require('node:fs')
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const path = require('node:path')

/** La carpeta de datos: la de `npm run tauri dev` o, para probar sobre una copia, VELORA_DATOS_DIR. */
const deCopia = () => process.env.VELORA_DATOS_DIR?.trim() || null
const carpetaDatos = () => deCopia() ?? path.join(process.env.APPDATA ?? '', 'com.velora.app')

/** Igual que id_equipo en src-tauri/src/lib.rs: sha256("velora:" + id de la máquina). */
function idEquipo() {
  const r = execFileSync('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'], { encoding: 'utf8' })
  const guid = /MachineGuid\s+REG_SZ\s+(\S+)/.exec(r)?.[1]
  if (!guid) throw new Error('No se pudo leer el id de esta PC.')
  return createHash('sha256').update(`velora:${guid}`).digest('hex')
}
const COMANDOS = {
  id_equipo: idEquipo,
  carpeta_datos_prueba: deCopia,
  nombre_equipo: () => process.env.COMPUTERNAME ?? '',
}

const load = url => globalThis.__abrirBase(path.resolve(carpetaDatos(), String(url).replace(/^sqlite:/, '')))

module.exports = {
  carpetaDatos,
  '@tauri-apps/plugin-sql': { default: { load }, load },
  '@tauri-apps/plugin-fs': {
    readFile: async r => new Uint8Array(await fs.readFile(r)),
    writeFile: (r, b) => fs.writeFile(r, b),
    mkdir: async (r, o) => { await fs.mkdir(r, o) },
    exists: async r => existsSync(r),
    remove: (r, o) => fs.rm(r, o),
    copyFile: (a, b) => fs.copyFile(a, b),
    readDir: async r => (await fs.readdir(r, { withFileTypes: true })).map(e => ({ name: e.name, isDirectory: e.isDirectory(), isFile: e.isFile(), isSymlink: e.isSymbolicLink() })),
    stat: async r => { const s = await fs.stat(r); return { size: s.size, isDirectory: s.isDirectory(), isFile: s.isFile() } },
  },
  '@tauri-apps/api/path': { appDataDir: async () => carpetaDatos(), join: async (...p) => path.join(...p) },
  '@tauri-apps/api/app': { getVersion: async () => JSON.parse(readFileSync('package.json', 'utf8')).version },
  '@tauri-apps/api/core': {
    invoke: async c => { if (!COMANDOS[c]) throw new Error(`No disponible fuera de la app: ${c}`); return COMANDOS[c]() },
  },
  // Después de restaurar, la app se reinicia; acá alcanza con abrirla de nuevo.
  '@tauri-apps/plugin-process': { relaunch: async () => {} },
}
