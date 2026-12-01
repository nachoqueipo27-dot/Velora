// Publicar una versión de Velora (41). Lo corre Ignacio, y solo cuando él dice "publicá".
//
//   npm run publicar [patch|minor|major|X.Y.Z] [--si] [--sin-release]   (de fábrica: minor; --si: sin
//     preguntas, con las novedades de la Ayuda; --sin-release: el tag queda solo en esta PC, así GitHub
//     no arma Release: la versión llega únicamente por el actualizador de Supabase)
//     1. Sube la versión en package.json, package-lock.json, src-tauri/tauri.conf.json y Cargo.toml.
//     2. Arma las novedades con los commits desde la versión anterior y las abre en el Bloc de notas
//        para aprobarlas o editarlas.
//     3. Compila el instalador firmado (clave del actualizador en %USERPROFILE%\.tauri).
//     4. Sube el instalador al bucket privado `instaladores` y crea la fila en `versiones` en estado
//        'prueba', solo para la licencia de prueba (la de Ignacio).
//     5. Commit "chore: versión X", tag vX y push. Mientras dure la transición (github: true), el tag
//        dispara el workflow de GitHub, que deja un Release en BORRADOR para las PCs viejas (las que
//        todavía miran el latest.json de GitHub); `liberar` lo publica.
//   npm run liberar X.Y.Z   → 'publicada' para todos (y, en transición, publica el Release de GitHub).
//   npm run frenar X.Y.Z    → 'frenada': no se ofrece más (y, en transición, el Release vuelve a borrador).
//   npm run publicar estado → las versiones y cuántas PCs hay en cada una.
//
// Credenciales, nunca en el repo:
//   - clave de servicio de Supabase: variable SUPABASE_SERVICE_ROLE_KEY o el archivo
//     %USERPROFILE%\.velora\supabase-service-role.key
//   - %USERPROFILE%\.velora\publicar.json: { "licencia_prueba": <id>, "github": true }
//   - clave del actualizador: %USERPROFILE%\.tauri\velora-updater.key y velora-updater.password.txt
import { execSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline/promises'

const SUPABASE_URL = 'https://bxciuggdwtzogzscrfyf.supabase.co'
const BUCKET = 'instaladores'
const CARPETA_VELORA = join(homedir(), '.velora')
const CARPETA_TAURI = join(homedir(), '.tauri')
const SEMVER = /^(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?$/

const fallar = (m) => { console.error(`\n✗ ${m}`); process.exit(1) }
const correr = (cmd, env) => execSync(cmd, { stdio: 'inherit', env: { ...process.env, ...env } })
const leer = (cmd) => execSync(cmd, { encoding: 'utf8' }).trim()

function claveServicio() {
  const f = join(CARPETA_VELORA, 'supabase-service-role.key')
  const texto = process.env.SUPABASE_SERVICE_ROLE_KEY ?? (existsSync(f) ? readFileSync(f, 'utf8') : null)
  if (!texto) fallar(`Falta la clave de servicio de Supabase: poné SUPABASE_SERVICE_ROLE_KEY o guardala en ${f} (fuera del repo).`)
  // Si el archivo tiene más de una clave (una por línea), se usa la service_role (JWT) y si no, la sb_secret_.
  // Nunca se muestra: una clave mal pegada avisa sin imprimirla.
  const partes = texto.split(/\s+/).filter(Boolean)
  const clave = partes.find(p => p.startsWith('eyJ')) ?? partes.find(p => p.startsWith('sb_secret_'))
  if (!clave || !/^[A-Za-z0-9._-]+$/.test(clave)) fallar(`La clave de servicio de ${f} no tiene el formato esperado (eyJ… o sb_secret_…).`)
  return clave
}
function config() {
  const f = join(CARPETA_VELORA, 'publicar.json')
  if (!existsSync(f)) fallar(`Falta ${f} con { "licencia_prueba": <id de tu licencia>, "github": true }.`)
  const c = JSON.parse(readFileSync(f, 'utf8'))
  if (!Number.isInteger(c.licencia_prueba)) fallar(`En ${f}, "licencia_prueba" tiene que ser el id (número) de tu licencia.`)
  return { licenciaPrueba: c.licencia_prueba, github: c.github !== false }
}

async function supabase(ruta, op = {}) {
  const k = claveServicio()
  const r = await fetch(`${SUPABASE_URL}${ruta}`, { ...op, headers: { apikey: k, Authorization: `Bearer ${k}`, ...(op.headers ?? {}) } })
  const texto = await r.text()
  if (!r.ok) fallar(`Supabase respondió ${r.status} en ${ruta}: ${texto.slice(0, 300)}`)
  return texto ? JSON.parse(texto) : null
}
const cambiarEstado = (version, cambio) => supabase(`/rest/v1/versiones?version=eq.${encodeURIComponent(version)}`, {
  method: 'PATCH', headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify(cambio),
})

// ── Versión ──────────────────────────────────────────────────────────────────

function siguiente(actual, pedido) {
  if (SEMVER.test(pedido ?? '')) return pedido
  const [, a, b, c] = SEMVER.exec(actual).map(Number)
  if (pedido === 'major') return `${a + 1}.0.0`
  if (pedido === 'patch') return `${a}.${b}.${c + 1}`
  return `${a}.${b + 1}.0`
}

function subirVersion(v) {
  const json = (f, cambiar) => { const o = JSON.parse(readFileSync(f, 'utf8')); cambiar(o); writeFileSync(f, JSON.stringify(o, null, 2) + '\n') }
  json('package.json', o => { o.version = v })
  if (existsSync('package-lock.json')) json('package-lock.json', o => { o.version = v; if (o.packages?.['']) o.packages[''].version = v })
  json('src-tauri/tauri.conf.json', o => { o.version = v })
  const cargo = readFileSync('src-tauri/Cargo.toml', 'utf8')
  const nuevo = cargo.replace(/^version = "[^"]+"/m, `version = "${v}"`)
  if (nuevo === cargo) fallar('No se encontró la versión en src-tauri/Cargo.toml.')
  writeFileSync('src-tauri/Cargo.toml', nuevo)
}

// ── Novedades desde los commits ──────────────────────────────────────────────

function novedadesDeCommits() {
  let desde = ''
  try { desde = leer('git describe --tags --abbrev=0') } catch { /* sin tags: todo */ }
  const log = leer(`git log ${desde ? `${desde}..HEAD` : ''} --format=%s`)
  const notas = []
  for (const linea of log.split('\n').map(l => l.trim()).filter(Boolean)) {
    const m = /^(\w+)(?:\([^)]*\))?!?:\s*(.+)$/.exec(linea)
    if (!m) continue
    const [, tipo, resto] = m
    if (['chore', 'test', 'docs', 'ci', 'build', 'style'].includes(tipo)) continue
    const titulo = resto.replace(/\s*\((\d+[a-z]?)[^)]*\)\s*$/, '').replace(/^./, c => c.toUpperCase())
    notas.push({ tipo: tipo === 'feat' ? 'Nuevo' : tipo === 'fix' ? 'Arreglo' : 'Mejora', titulo: titulo.endsWith('.') ? titulo : `${titulo}.`, detalle: '' })
  }
  return { desde, notas }
}

// Si la Ayuda ya tiene las novedades de esta versión (src/modules/ayuda/contenido/novedades.md,
// "## X.Y.Z" y "- Texto (guia: id)"), se usan esas: son las que se escribieron para el cliente (43).
function novedadesDeAyuda(version) {
  const f = 'src/modules/ayuda/contenido/novedades.md'
  if (!existsSync(f)) return null
  const bloque = readFileSync(f, 'utf8').replace(/\r\n/g, '\n').split(/\n(?=## )/).find(b => b.startsWith(`## ${version}\n`))
  if (!bloque) return null
  const notas = bloque.split('\n').filter(l => l.startsWith('- '))
    .map(l => l.slice(2).replace(/\s*\(guia: [^)]*\)\s*$/, '').trim()).filter(Boolean)
    .map(t => ({ tipo: 'Nuevo', titulo: t.endsWith('.') ? t : `${t}.`, detalle: '' }))
  return notas.length ? { origen: 'la Ayuda (novedades.md)', notas } : null
}

async function aprobarNotas(version) {
  const ayuda = novedadesDeAyuda(version)
  const { desde, notas } = ayuda ?? novedadesDeCommits()
  const archivo = join(tmpdir(), `velora-novedades-${version}.json`)
  writeFileSync(archivo, JSON.stringify(notas, null, 2) + '\n')
  console.log(`\nNovedades de la ${version} (${ayuda ? `de ${ayuda.origen}` : `commits desde ${desde || 'el principio'}`}): ${notas.length}.`)
  console.log('Se abren en el Bloc de notas: escribilas en castellano simple, borrá las que no van, guardá y cerrá.')
  console.log('Cada una: { "tipo": "Nuevo" | "Mejora" | "Arreglo", "titulo": "…", "detalle": "…" }')
  spawnSync('notepad.exe', [archivo], { stdio: 'inherit' })
  let final
  try { final = JSON.parse(readFileSync(archivo, 'utf8')) } catch { fallar(`Las novedades no quedaron como JSON válido (${archivo}).`) }
  if (!Array.isArray(final) || final.some(n => !['Nuevo', 'Mejora', 'Arreglo'].includes(n?.tipo) || typeof n?.titulo !== 'string' || !n.titulo.trim())) {
    fallar('Cada novedad necesita "tipo" (Nuevo, Mejora o Arreglo) y "titulo".')
  }
  for (const n of final) console.log(`  · ${n.tipo}: ${n.titulo}${n.detalle ? ` ${n.detalle}` : ''}`)
  return final.map(n => ({ tipo: n.tipo, titulo: n.titulo.trim(), ...(n.detalle?.trim() ? { detalle: n.detalle.trim() } : {}) }))
}

// ── Comandos ─────────────────────────────────────────────────────────────────

async function publicar(pedido) {
  const cfg = config()
  claveServicio()
  const claveFirma = join(CARPETA_TAURI, 'velora-updater.key')
  const claveFirmaPass = join(CARPETA_TAURI, 'velora-updater.password.txt')
  if (!existsSync(claveFirma)) fallar(`Falta la clave del actualizador en ${claveFirma}.`)
  if (leer('git status --porcelain')) fallar('Hay cambios sin commitear: commitealos antes de publicar.')
  if (leer('git rev-parse --abbrev-ref HEAD') !== 'main') fallar('Publicá desde la rama main.')

  const actual = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')).version
  const version = siguiente(actual, pedido)
  if (!SEMVER.test(version)) fallar(`Versión inválida: ${version}`)
  let notas
  if (SIN_PREGUNTAR) {
    // --si: Ignacio ya dijo "publicá" en el chat y aprobó las novedades de la Ayuda (43).
    const ayuda = novedadesDeAyuda(version)
    if (!ayuda) fallar(`Con --si, las novedades de la ${version} tienen que estar en novedades.md.`)
    notas = ayuda.notas.map(n => ({ tipo: n.tipo, titulo: n.titulo }))
    console.log(`Publicando la ${version} (ahora está la ${actual}) con las novedades de la Ayuda:`)
    for (const n of notas) console.log(`  · ${n.tipo}: ${n.titulo}`)
  } else {
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    const si = async (p) => /^s/i.test((await rl.question(`${p} (s/n) `)).trim())
    if (!(await si(`Publicar la ${version} (ahora está la ${actual})?`))) { rl.close(); return }
    notas = await aprobarNotas(version)
    if (!(await si('¿Publicar con estas novedades?'))) { rl.close(); return }
    rl.close()
  }

  // Si la versión ya está en los archivos (ej. el commit "Versión 4.0.0"), no se tocan.
  if (version !== actual) subirVersion(version)
  console.log('\nCompilando el instalador firmado (tarda unos minutos)…')
  correr('npx tauri build', {
    TAURI_SIGNING_PRIVATE_KEY: readFileSync(claveFirma, 'utf8').trim(),
    TAURI_SIGNING_PRIVATE_KEY_PASSWORD: existsSync(claveFirmaPass) ? readFileSync(claveFirmaPass, 'utf8').trim() : '',
  })
  const nombre = `Velora_${version}_x64-setup.exe`
  const exe = join('src-tauri', 'target', 'release', 'bundle', 'nsis', nombre)
  if (!existsSync(exe) || !existsSync(`${exe}.sig`)) fallar(`No se encontró ${exe} y su .sig después de compilar.`)
  const bytes = readFileSync(exe)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const ruta = `${version}/${nombre}`

  console.log(`\nSubiendo ${nombre} (${(bytes.length / 1048576).toFixed(1)} MB) al bucket privado…`)
  await supabase(`/storage/v1/object/${BUCKET}/${ruta}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'x-upsert': 'true' }, body: bytes })
  await supabase('/rest/v1/versiones?on_conflict=version', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ version, notas, fecha: new Date().toISOString(), archivo: ruta, firma: readFileSync(`${exe}.sig`, 'utf8').trim(), sha256, estado: 'prueba', licencias_prueba: [cfg.licenciaPrueba] }),
  })

  correr('git add package.json package-lock.json src-tauri/tauri.conf.json src-tauri/Cargo.toml src-tauri/Cargo.lock')
  // Si la versión ya estaba subida en un commit (ej. "Versión 4.0.0"), no hay nada que commitear.
  if (leer('git diff --cached --name-only')) correr(`git commit -m "chore: versión ${version}"`)
  correr(`git tag -a v${version} -m "Velora v${version}"`)
  correr('git push origin main')
  if (!SIN_RELEASE) correr(`git push origin v${version}`)

  console.log(`\n✓ La ${version} está en PRUEBA: solo la recibe tu licencia (#${cfg.licenciaPrueba}).`)
  if (SIN_RELEASE) console.log(`  Sin Release de GitHub: el tag v${version} quedó solo en esta PC. Las PCs anteriores a la 4.0 no la reciben.`)
  else if (cfg.github) console.log('  Transición: GitHub está compilando el Release en borrador para las PCs viejas (~15-20 min).')
  console.log(`  Cuando la pruebes en tu PC: npm run liberar ${version}    ·    Si algo anda mal: npm run frenar ${version}`)
}

async function liberar(version, estado) {
  if (!SEMVER.test(version ?? '')) fallar(`Indicá la versión: npm run ${estado === 'publicada' ? 'liberar' : 'frenar'} X.Y.Z`)
  const cfg = config()
  const filas = await cambiarEstado(version, { estado })
  if (!filas?.length) fallar(`No hay una versión ${version} en Supabase.`)
  console.log(`✓ La ${version} quedó ${estado === 'publicada' ? 'publicada para todas las licencias con el soporte al día' : 'frenada: no se ofrece más'}.`)
  if (cfg.github) {
    const r = spawnSync('gh', ['release', 'edit', `v${version}`, `--draft=${estado === 'publicada' ? 'false' : 'true'}`, ...(estado === 'publicada' ? ['--latest'] : [])], { stdio: 'inherit' })
    if (r.status !== 0) console.log(`  Ojo: no se pudo ${estado === 'publicada' ? 'publicar' : 'volver a borrador'} el Release v${version} de GitHub. Hacelo a mano en GitHub → Releases.`)
    else console.log(`  GitHub: el Release v${version} ${estado === 'publicada' ? 'quedó publicado (las PCs viejas la reciben)' : 'volvió a borrador'}.`)
  }
}

async function estadoGeneral() {
  const vs = await supabase('/rest/v1/versiones?select=version,estado,fecha,licencias_prueba&order=fecha.desc&limit=10')
  console.log('Versiones:')
  for (const v of vs) console.log(`  ${v.version.padEnd(14)} ${v.estado.padEnd(10)} ${v.fecha.slice(0, 10)}${v.estado === 'prueba' ? ` · prueba: ${v.licencias_prueba.join(', ')}` : ''}`)
  const ds = await supabase('/rest/v1/dispositivos?select=version_app&desvinculado_en=is.null')
  const cuenta = new Map()
  for (const d of ds) cuenta.set(d.version_app ?? 'sin dato', (cuenta.get(d.version_app ?? 'sin dato') ?? 0) + 1)
  console.log('\nPCs por versión:')
  for (const [v, n] of [...cuenta].sort((a, b) => b[1] - a[1])) console.log(`  ${String(v).padEnd(14)} ${n}`)
}

// --si: sin preguntas ni Bloc de notas (las novedades salen de la Ayuda). Para publicar desde Claude Code.
const SIN_PREGUNTAR = process.argv.includes('--si')
const SIN_RELEASE = process.argv.includes('--sin-release')
const [comando, arg] = process.argv.slice(2).filter(a => a !== '--si' && a !== '--sin-release')
if (comando === 'liberar') await liberar(arg, 'publicada')
else if (comando === 'frenar') await liberar(arg, 'frenada')
else if (comando === 'estado') await estadoGeneral()
else await publicar(comando)
