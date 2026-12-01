// Capturas de la Ayuda (44). Solo desarrollo.
//   npm run capturas                         rehace todas
//   npm run capturas -- --guia abrir-cerrar-caja   rehace solo las de una guía
//
// 1. Arma la base de demostración (scripts/capturas/demo.ts) en %TEMP%\velora-capturas (nunca la de la app).
// 2. Abre `tauri dev` con esa carpeta (VELORA_DATOS_DIR) y el modo capturas (VITE_CAPTURAS): ventana de
//    1440 × 900, en otro puerto (1430) y con su propia carpeta de compilación, así no choca con un
//    `tauri dev` abierto. La app recorre src/modules/ayuda/contenido/capturas.ts y, por cada entrada,
//    saca la captura de la ventana (la de Rust de Soporte) y avisa acá.
// 3. Acá se recorta (24 px de margen), se marca el elemento (terracota, 3 px, bordes redondeados), se
//    achica a 1100 px de ancho como mucho y se guarda en src/modules/ayuda/capturas/<guia>-<paso>.webp.
// 4. Al terminar cierra la app y borra la carpeta de demostración.
import { spawn, spawnSync, execSync } from 'node:child_process'
import { createServer } from 'node:http'
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const CARPETA = join(tmpdir(), 'velora-capturas')
const CRUDAS = join(CARPETA, 'crudas')
const SALIDA = join(RAIZ, 'src', 'modules', 'ayuda', 'capturas')
// Cuando una entrada falla, la pantalla de ese momento queda acá (para ver qué pasó). Se vacía en cada corrida.
const ERRORES = join(tmpdir(), 'velora-capturas-errores')
const ANCHO_MAX = 1100
const MARGEN = 24
const TERRACOTA = '#D9572B'
const ESPERA_MAX_MS = 20 * 60_000      // la corrida entera
const SIN_NOTICIAS_MS = 4 * 60_000      // sin avances de la app (la primera compilación puede tardar)

const args = process.argv.slice(2)
const i = args.indexOf('--guia')
const guia = i >= 0 ? args[i + 1] ?? null : null
if (i >= 0 && !guia) { console.error('Falta el id de la guía: npm run capturas -- --guia <id>'); process.exit(1) }
const inicio = Date.now()
// La hora de la demostración: hoy (en Argentina) a las 18:40. La base y la app usan la misma, así las
// capturas salen iguales a cualquier hora que se corra (la caja abierta desde la mañana, etc.).
const hoyAr = new Date(Date.now() - 3 * 3600000)
const AHORA_DEMO = new Date(Date.UTC(hoyAr.getUTCFullYear(), hoyAr.getUTCMonth(), hoyAr.getUTCDate(), 21, 40)).toISOString()
const seg = () => ((Date.now() - inicio) / 1000).toFixed(0)

// ── 1. Base de demostración ─────────────────────────────────────────────────
// La carpeta es solo de esta herramienta (nombre fijo en %TEMP%): si quedó de una corrida cortada, se borra.
if (existsSync(CARPETA)) rmSync(CARPETA, { recursive: true, force: true })
if (existsSync(ERRORES)) rmSync(ERRORES, { recursive: true, force: true })
console.log('→ Armando la base de demostración…')
const demo = spawnSync(process.execPath, ['--no-warnings', join(RAIZ, 'scripts', 'sync', 'correr.mjs'), join(RAIZ, 'scripts', 'capturas', 'demo.ts'), CARPETA], { stdio: 'inherit', cwd: RAIZ, env: { ...process.env, VELORA_DEMO_AHORA: AHORA_DEMO } })
if (demo.status !== 0) { console.error('✗ No se pudo armar la base de demostración.'); limpiar(); process.exit(1) }
mkdirSync(CRUDAS, { recursive: true })
mkdirSync(SALIDA, { recursive: true })

// ── 2. Lo que manda la app ──────────────────────────────────────────────────
const hechas = []        // ids procesados (bien o con error)
const guardadas = []     // { id, archivo, bytes }
const errores = []       // { id, mensaje }
let ultimaNoticia = Date.now()
let terminar = null
const fin = new Promise(r => { terminar = r })

async function procesar(c) {
  const meta = await sharp(c.archivo).metadata()
  const W = meta.width, H = meta.height, k = c.dpr || 1
  const px = v => Math.round(v * k)
  let x0 = 0, y0 = 0, x1 = W, y1 = H
  if (c.recorte) {
    x0 = Math.max(0, px(c.recorte.x) - px(MARGEN)); y0 = Math.max(0, px(c.recorte.y) - px(MARGEN))
    x1 = Math.min(W, px(c.recorte.x + c.recorte.w) + px(MARGEN)); y1 = Math.min(H, px(c.recorte.y + c.recorte.h) + px(MARGEN))
  }
  const ancho = x1 - x0, alto = y1 - y0
  const capas = []
  if (c.resalte) {
    // El rectángulo va un poco por fuera del elemento (como el tour), sin salirse de la imagen.
    const aire = px(6), trazo = px(3)
    const rx = Math.max(trazo, px(c.resalte.x) - x0 - aire), ry = Math.max(trazo, px(c.resalte.y) - y0 - aire)
    const rw = Math.min(ancho - trazo, px(c.resalte.x + c.resalte.w) - x0 + aire) - rx
    const rh = Math.min(alto - trazo, px(c.resalte.y + c.resalte.h) - y0 + aire) - ry
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${ancho}" height="${alto}"><rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" rx="${px(10)}" ry="${px(10)}" fill="none" stroke="${TERRACOTA}" stroke-width="${trazo}"/></svg>`
    capas.push({ input: Buffer.from(svg), top: 0, left: 0 })
  }
  // Primero el recorte y el rectángulo; después se achica (sharp achica antes de componer si va todo junto).
  const marcada = await sharp(c.archivo).extract({ left: x0, top: y0, width: ancho, height: alto }).composite(capas).png().toBuffer()
  for (const viejo of readdirSync(SALIDA).filter(f => f.replace(/\.(webp|png)$/, '') === c.id)) rmSync(join(SALIDA, viejo))
  const destino = join(SALIDA, `${c.id}.webp`)
  try {
    await sharp(marcada).resize({ width: ANCHO_MAX, withoutEnlargement: true }).webp({ quality: 80, effort: 6 }).toFile(destino)
    return destino
  } catch {
    const png = join(SALIDA, `${c.id}.png`)
    await sharp(marcada).resize({ width: ANCHO_MAX, withoutEnlargement: true }).png({ compressionLevel: 9, palette: true }).toFile(png)
    return png
  }
}

function leerCuerpo(req) {
  return new Promise((res, rej) => { let s = ''; req.on('data', d => { s += d }); req.on('end', () => { try { res(s ? JSON.parse(s) : {}) } catch (e) { rej(e) } }); req.on('error', rej) })
}

const servidor = createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return }
  const responder = (o, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)) }
  ultimaNoticia = Date.now()
  try {
    if (req.method === 'GET' && req.url === '/estado') return responder({ guia, hechas, crudas: CRUDAS })
    const cuerpo = await leerCuerpo(req)
    if (req.url === '/log') { console.log(`   · ${cuerpo.texto}`); return responder({ ok: true }) }
    if (req.url === '/captura') {
      const destino = await procesar(cuerpo)
      const bytes = statSync(destino).size
      hechas.push(cuerpo.id); guardadas.push({ id: cuerpo.id, archivo: destino, bytes })
      console.log(`✓ ${cuerpo.id} (${(bytes / 1024).toFixed(0)} KB) · ${seg()} s`)
      return responder({ ok: true })
    }
    if (req.url === '/error') {
      hechas.push(cuerpo.id); errores.push({ id: cuerpo.id, mensaje: cuerpo.mensaje })
      let donde = ''
      if (cuerpo.archivo && existsSync(cuerpo.archivo)) { mkdirSync(ERRORES, { recursive: true }); copyFileSync(cuerpo.archivo, join(ERRORES, `${cuerpo.id}.png`)); donde = ` (pantalla en ${join(ERRORES, `${cuerpo.id}.png`)})` }
      console.log(`✗ ${cuerpo.id}: ${cuerpo.mensaje}${donde}`)
      return responder({ ok: true })
    }
    if (req.url === '/fin') { responder({ ok: true }); terminar({ todas: cuerpo.todas ?? [] }); return }
    responder({ error: 'no' }, 404)
  } catch (e) {
    console.log(`✗ ${req.url}: ${e?.message ?? e}`)
    responder({ ok: false, error: String(e?.message ?? e) }, 500)
  }
})
await new Promise(r => servidor.listen(0, '127.0.0.1', r))
const puerto = servidor.address().port

// ── 3. La app en modo capturas ──────────────────────────────────────────────
console.log(`→ Abriendo Velora en modo capturas${guia ? ` (solo «${guia}»)` : ''}…`)
const app = spawn('npx', ['tauri', 'dev', '--no-watch', '--config', join('scripts', 'capturas', 'tauri.capturas.json')], {
  cwd: RAIZ, shell: true, stdio: ['ignore', 'pipe', 'pipe'],
  env: {
    ...process.env,
    VELORA_DATOS_DIR: CARPETA, VITE_CAPTURAS: '1', VITE_CAPTURAS_PUERTO: String(puerto), VITE_CAPTURAS_AHORA: AHORA_DEMO,
    // Otra carpeta de compilación: no pisa el velora.exe de un `tauri dev` abierto.
    CARGO_TARGET_DIR: join(RAIZ, 'src-tauri', 'target', 'capturas'),
  },
})
let salidaApp = ''
const guardarSalida = d => { salidaApp = (salidaApp + d.toString()).slice(-6000) }
app.stdout.on('data', guardarSalida)
app.stderr.on('data', guardarSalida)
let appTermino = false
app.on('exit', () => { appTermino = true; terminar({ todas: null, cerro: true }) })

const vigia = setInterval(() => {
  if (Date.now() - inicio > ESPERA_MAX_MS) terminar({ todas: null, motivo: 'la corrida pasó los 20 minutos' })
  else if (Date.now() - ultimaNoticia > SIN_NOTICIAS_MS) terminar({ todas: null, motivo: 'la app no avanza hace 4 minutos' })
}, 5000)

const r = await fin
clearInterval(vigia)
if (!appTermino) {
  try { execSync(`taskkill /pid ${app.pid} /T /F`, { stdio: 'ignore' }) } catch { /* ya cerró */ }
}
servidor.close()

// Las capturas que ya no están en la lista (corrida completa y sin errores): se borran.
if (!guia && r.todas && !errores.length) {
  const vigentes = new Set(r.todas)
  for (const f of readdirSync(SALIDA)) if (/\.(webp|png)$/.test(f) && !vigentes.has(f.replace(/\.(webp|png)$/, ''))) { rmSync(join(SALIDA, f)); console.log(`  (se borró ${f}: ya no está en la lista)`) }
}

function limpiar() {
  for (let n = 0; n < 10 && existsSync(CARPETA); n++) {
    try { rmSync(CARPETA, { recursive: true, force: true }) } catch { execSync('ping -n 2 127.0.0.1 > NUL') }
  }
}
limpiar()

const total = readdirSync(SALIDA).filter(f => /\.(webp|png)$/.test(f)).reduce((t, f) => t + statSync(join(SALIDA, f)).size, 0)
console.log('')
if (r.motivo || (r.cerro && r.todas === null)) {
  console.log(`✗ La corrida no terminó: ${r.motivo ?? 'la app se cerró'}.`)
  console.log(salidaApp.split('\n').slice(-25).join('\n'))
}
console.log(`${guardadas.length} capturas en ${seg()} s · ${errores.length} con error · las ${readdirSync(SALIDA).filter(f => /\.(webp|png)$/.test(f)).length} de la carpeta pesan ${(total / 1024 / 1024).toFixed(2)} MB`)
console.log(existsSync(CARPETA) ? `⚠ No se pudo borrar ${CARPETA}: borrala a mano.` : 'Se borró la base de demostración.')
process.exit(errores.length || r.motivo || r.todas === null ? 1 : 0)
