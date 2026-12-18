// Prueba de "Copiar la configuración de otra PC" (38b, y la salida de audio del 38c), sin internet (npm run test:sync):
//  1. El catálogo (src/lib/configuracion/catalogo.ts) tiene TODAS las claves de configuración del
//     código (tabla configuracion y localStorage) y todos los campos de sus JSON. Si aparece una
//     clave nueva sin clasificar, falla (prueba 7).
//  2. Copiar de A a B (mismo local), de A a C (otro local, otra impresora, sin segunda pantalla),
//     sin PIN o con PIN incorrecto (no cambia nada), lo de "nunca" no cambia y Deshacer vuelve
//     exactamente a lo de antes.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { abrirBase } from './baseNode'
import { prendidosDe } from '../../src/lib/rubros'
import { prepararBase } from '../../src/db/index'
import { AJUSTES, CATALOGO, enCatalogo } from '../../src/lib/configuracion/catalogo'
import { aplicarCopia, cambiosDe, copiaParaDeshacer, deshacerCopia, leerFoto, prepararCopia, valoresActuales, type ContextoPC, type FotoConfig } from '../../src/lib/configuracion/copiar'
import { useThemeStore } from '../../src/store/themeStore'
import { cuentaPorDefectoDelGasto } from '../../src/lib/finanzas/gastoSinCaja'
import { resolverSalida, salidaSugerida } from '../../src/lib/pantalla/audio'

let fallas = 0
const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); fallas++ } else console.log('✓ ' + m) }

// ── 1. Catálogo ──────────────────────────────────────────────────────────────

/** Las claves de configuración que aparecen en un archivo (tabla configuracion o localStorage). */
/** Constantes CLAVE_* que no son claves de configuración. */
const NO_SON_CLAVES = new Set(['cambiar']) // db/claves.ts: la contraseña por defecto de un usuario nuevo

export function clavesEnCodigo(fuente: string): string[] {
  // Las constantes CLAVE_* cuentan en cualquier archivo (ej. lotesCarga.ts declara la de lotes.ts).
  const constantes = [...fuente.matchAll(/\bCLAVE[A-Z_]*\s*=\s*'([^']+)'/g)].map(m => m[1]).filter(c => !NO_SON_CLAVES.has(c) && !/^[0-9a-f]{32,}$/.test(c))
  const usaConfig = /\bconfiguracion\b/.test(fuente) && /(FROM|INTO|UPDATE)\s+configuracion\b|getKV|setKV|leerKV|escribirKV|leerConfig|escribirConfig/.test(fuente)
  const usaLocal = /localStorage|persist\(/.test(fuente)
  if (!usaConfig && !usaLocal) return constantes
  const k = new Set<string>(constantes)
  const sumar = (re: RegExp) => { for (const m of fuente.matchAll(re)) k.add(m[1]) }
  sumar(/\bCLAVE[A-Z_]*\s*=\s*'([^']+)'/g)                                  // const CLAVE_X = 'clave'
  sumar(/clave\s*=\s*'([a-z_]+)'/g)                                         // WHERE clave = 'clave'
  sumar(/INTO configuracion \(clave, valor\) VALUES \('([a-z_]+)'/g)         // INSERT … VALUES ('clave', …)
  sumar(/clave = \?', \['([a-z_]+)'\]/g)                                    // WHERE clave = ?', ['clave']
  sumar(/\b(?:getKV|setKV|leerKV|escribirKV)\(db, '([a-z_]+)'/g)
  sumar(/^\s+\w+: '(licencia_[a-z_]+)',?$/gm)                               // const K = { token: 'licencia_token' }
  sumar(/name: '(velora[^']*)'/g)                                           // persist({ name: 'velora-x' })
  sumar(/localStorage\.(?:getItem|setItem)\('([^']+)'/g)
  for (const m of fuente.matchAll(/`(velora[.\-_][a-z.\-_]*)\$\{/g)) k.add(m[1] + 'x') // `velora.alcance.${p}`
  // No son claves de configuración: la clave pública de las licencias (hex).
  return [...k].filter(c => !/^[0-9a-f]{32,}$/.test(c))
}

function archivos(dir: string): string[] {
  return readdirSync(dir).flatMap(n => {
    const r = join(dir, n)
    return statSync(r).isDirectory() ? archivos(r) : /\.(ts|tsx)$/.test(n) ? [r] : []
  })
}

const enAlguna = (clave: string) => enCatalogo('configuracion', clave) ?? enCatalogo('localStorage', clave)
const encontradas = new Map<string, string>()
for (const a of archivos(join(process.cwd(), 'src'))) {
  if (a.includes(join('components', 'dev'))) continue // DevPanel: herramienta de desarrollo
  for (const c of clavesEnCodigo(readFileSync(a, 'utf8'))) encontradas.set(c, a.slice(process.cwd().length + 1))
}
const sinClasificar = [...encontradas].filter(([c]) => !enAlguna(c))
ok(sinClasificar.length === 0, `todas las claves de configuración del código están en el catálogo (${encontradas.size})${sinClasificar.length ? ': faltan ' + sinClasificar.map(([c, a]) => `${c} (${a})`).join(', ') : ''}`)
const viejas = CATALOGO.filter(e => (e.fuente === 'configuracion' || e.fuente === 'localStorage') && ![...encontradas.keys()].some(c => enCatalogo(e.fuente, c) === e))
ok(viejas.length === 0, `el catálogo no tiene claves que ya no existen${viejas.length ? ': ' + viejas.map(e => e.clave).join(', ') : ''}`)

// Prueba 7: una clave nueva sin clasificar se detecta.
const nueva = clavesEnCodigo(`const CLAVE_NUEVA = 'opcion_nueva'\nawait db.select('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE_NUEVA])`)
ok(nueva.includes('opcion_nueva') && !enAlguna('opcion_nueva'), 'prueba 7: una clave nueva sin clasificar hace fallar este test')
const nuevaLs = clavesEnCodigo(`localStorage.setItem('velora-algo-nuevo', '1')`)
ok(nuevaLs.includes('velora-algo-nuevo') && !enAlguna('velora-algo-nuevo'), 'prueba 7: también una clave nueva de localStorage')

// Los campos de cada JSON: todos son ajustes o "nunca".
for (const e of CATALOGO) {
  if (e.formato !== 'json' || !e.porDefecto) continue
  const conocidos = new Set([...(e.ajustes ?? []).map(a => a.campo), ...(e.camposNunca ?? [])])
  const faltan = Object.keys(e.porDefecto as object).filter(c => !conocidos.has(c))
  ok(faltan.length === 0, `${e.clave}: todos sus campos están clasificados${faltan.length ? ' (faltan ' + faltan.join(', ') + ')' : ''}`)
}
const ids = AJUSTES.map(a => a.id)
ok(new Set(ids).size === ids.length, 'los ids de los ajustes no se repiten')
const secretos = CATALOGO.filter(e => /token|password|contrasena|secret|pin_hash|licencia_clave/i.test(e.clave) && e.destino !== 'nunca')
ok(secretos.length === 0, 'nada de secretos: tokens, claves y contraseñas están en "nunca"')
ok(!AJUSTES.some(a => /token|password|pin/i.test(a.id)), 'ningún ajuste lleva tokens, contraseñas ni PIN')

// ── 2. Copiar entre PCs simuladas ────────────────────────────────────────────

async function pc(estado: { equipo: string; local: string; nro: number }) {
  const db = abrirBase(':memory:')
  ;(globalThis as any).__baseVelora = db
  await prepararBase(db as any)
  await db.execute(`UPDATE _sync_estado SET dispositivo_uid = ?, local_id = ?, nro_caja = ?, cursor = 41 WHERE id = 1`, [estado.equipo, estado.local, estado.nro])
  return db
}
const pon = (db: Awaited<ReturnType<typeof pc>>, clave: string, valor: unknown) =>
  db.execute('INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor', [clave, typeof valor === 'string' ? valor : JSON.stringify(valor)])
const prepararDe = (rubro: unknown) => ({ ...JSON.parse(JSON.stringify(fotoA)), valores: { 'datos_negocio.rubro': rubro } }) as FotoConfig
const tabla = async (db: Awaited<ReturnType<typeof pc>>) => JSON.stringify(await db.select('SELECT clave, valor FROM configuracion ORDER BY clave'))
const tablaPdf = async (db: Awaited<ReturnType<typeof pc>>) => JSON.stringify(await db.select('SELECT tipo, bloques, actualizado_en FROM configuracion_pdf ORDER BY tipo'))
const sync = async (db: Awaited<ReturnType<typeof pc>>) => JSON.stringify(await db.select('SELECT dispositivo_uid, local_id, nro_caja, cursor FROM _sync_estado'))

// A (Caja 1 · Centro): ticket personalizado, balanza, umbral de cierre, tema oscuro y pantalla externa.
const A = await pc({ equipo: 'caja-a', local: 'centro', nro: 1 })
await pon(A, 'ticket_config', { impresora: 'EPSON TM-T20', ancho: 58, pagina: 'pc850', qrNativo: false, modo: 'directa', cajon: true, alConfirmar: 'preguntar', mensajeDia: 'Gracias por venir', regalo: 'preguntar', garantia: true, garantiaMeses: 12, cupon: true, cuponPct: 15, cuponDias: 20, resena: true, resenaCada: 3, cierre: true, sistemaVelora: false })
await pon(A, 'escaneo', { sonido: false, accionDesconocido: 'alta', balanza: { activo: true, prefijo: '21', digitosProducto: 4, trae: 'peso', decimales: 3 } })
await pon(A, 'cierre_umbral_diferencia', '250000')
await pon(A, 'datos_negocio', { nombreNegocio: 'Almacén Sol', rubro: 'almacen', rubroSecundario: 'frescos', modulos: prendidosDe('almacen', 'frescos'), avisoRubroVisto: true, direccion: 'San Martín 100', telefono: '351 111 1111', email: 'sol@ejemplo.com', logo: null, horario: { dias: [1, 2, 3, 4, 5], desde: '08:00', hasta: '20:00' }, linkResenas: 'https://g.page/sol' })
await pon(A, 'pantalla_externa', { monitores: { 'DELL P2219H|1920x1080': { uso: 'pagos', duplicar: true, orientacion: 'horizontal', letraGrande: true, qrGrande: true, cuponResena: false, pasarAPagos: true, bucle: true, sinSonido: true } }, volumen: 30, silencio: false, segundosImagen: 10, archivos: [{ archivo: 'promo.mp4', nombre: 'promo.mp4', tipo: 'video', duracion: 12, error: null }] })
await pon(A, 'backup', { frecuencia: 'horas', cadaHoras: 4, horaDiaria: '23:00', destinos: ['D:\\Backups Velora'], limite: 10, umbralEspacioMB: 500 })
await pon(A, 'licencia_token', 'token-de-A')
await pon(A, 'ultimo_codigo_interno', '120')
await A.execute(`UPDATE configuracion_pdf SET bloques = '[{"id":"encabezado","tipo":"encabezado","activo":false}]' WHERE tipo = 'presupuesto'`)
useThemeStore.setState({ theme: 'dark' })
const fotoA: FotoConfig = await leerFoto(A, {
  version: '3.9.1', localId: 'centro',
  monitores: [{ clave: 'LG|1366x768', x: 0, y: 0, ancho: 1366, alto: 768, principal: true }, { clave: 'DELL P2219H|1920x1080', x: 1366, y: 0, ancho: 1920, alto: 1080, principal: false }],
})
ok(!JSON.stringify(fotoA).includes('token-de-A') && !JSON.stringify(fotoA).includes('"120"'), 'la foto no lleva el token ni los contadores de A')
ok(!JSON.stringify(fotoA).includes('promo.mp4'), 'la foto no lleva los videos de la pantalla (están en A)')
// Una versión más nueva de Velora en A: 3 ajustes que esta no conoce.
fotoA.valores['futuro.uno'] = 1; fotoA.valores['futuro.dos'] = 'x'; fotoA.valores['futuro.tres'] = true

// B (Caja 2 · Centro), con lo de siempre.
useThemeStore.setState({ theme: 'light' })
const B = await pc({ equipo: 'caja-b', local: 'centro', nro: 2 })
await pon(B, 'licencia_token', 'token-de-B')
await pon(B, 'ultimo_codigo_interno', '7')
await pon(B, 'fichaje_activo', '{"dni":"30999888"}')
await pon(B, 'datos_negocio', { nombreNegocio: 'Almacén', direccion: 'San Martín 100', telefono: '351 222 2222' })
await pon(B, 'etiquetas', { incluirPrecio: false, formato: 'rollo', inicio: { a4_24: 5 }, filaNueva: false })
const ctxB: ContextoPC = {
  localId: 'centro', locales: [{ id: 'centro', nombre: 'Local Centro', direccion: 'San Martín 100' }, { id: 'norte', nombre: 'Local Norte', direccion: 'Av. Colón 500' }],
  impresoras: ['Microsoft Print to PDF', 'EPSON TM-T20'],
  monitores: [{ clave: 'HP|1920x1080', x: 0, y: 0, ancho: 1920, alto: 1080, principal: true }, { clave: 'SAMSUNG S22|1920x1080', x: 1920, y: 0, ancho: 1920, alto: 1080, principal: false }],
  existeCarpeta: async r => r === 'D:\\Backups Velora',
}
const antesB = { cfg: await tabla(B), pdf: await tablaPdf(B), sync: await sync(B), tema: useThemeStore.getState().theme }

const prepB = await prepararCopia(B, fotoA, ctxB)
const cambiosB = cambiosDe(prepB)
ok(!cambiosDe(await prepararCopia(B, prepararDe('Kiosco de barrio'), ctxB)).some(c => c.ajuste.id === 'datos_negocio.rubro'), '59: el rubro de texto libre de una PC con una versión de antes no se copia')
ok(prepB.desconocidos.length === 3, `"3 ajustes no se pueden copiar a esta versión" → ${prepB.desconocidos.length}`)
ok(prepB.elecciones.length === 0, 'B: nada para elegir (misma impresora, una segunda pantalla)')
ok(prepB.resueltas.some(r => r.includes('EPSON TM-T20')) && prepB.resueltas.some(r => r.includes('misma posición')), 'B: la impresora por nombre y la pantalla por posición se resuelven solas')

// Prueba 5: sin PIN o con PIN incorrecto no se aplica nada.
let rechazo = 0
for (const pin of ['', '0000']) {
  try { await aplicarCopia(B, cambiosB, { origen: 'Caja 1 · Local Centro', dni: '20111222', pin, verificar: async (_d, p) => p === '4321' }) } catch { rechazo++ }
}
ok(rechazo === 2 && (await tabla(B)) === antesB.cfg && useThemeStore.getState().theme === 'light', 'prueba 5: sin PIN o con PIN incorrecto no cambia nada')

// Prueba 1: con el PIN, B queda igual que A.
await aplicarCopia(B, cambiosB, { origen: 'Caja 1 · Local Centro', dni: '20111222', pin: '4321', verificar: async (_d, p) => p === '4321' })
const vA = await valoresActuales(A)
const vB = await valoresActuales(B)
const distintos = AJUSTES.filter(a => a.id !== 'pantalla_externa.monitores' && a.id !== 'tema' && JSON.stringify(vA[a.id]) !== JSON.stringify(vB[a.id])).map(a => a.id)
ok(distintos.length === 0, `prueba 1: todo igual en B${distintos.length ? ' (distintos: ' + distintos.join(', ') + ')' : ''}`)
ok(useThemeStore.getState().theme === 'dark', 'prueba 1: tema oscuro en B')
const negocioB = JSON.parse((await B.select<{ valor: string }[]>(`SELECT valor FROM configuracion WHERE clave = 'datos_negocio'`))[0].valor)
ok(negocioB.rubro === 'almacen' && negocioB.rubroSecundario === 'frescos' && negocioB.modulos.peso?.origen === 'secundario', '59: el rubro, el segundo rubro y los módulos viajan con la configuración copiada')
const pantallaB = JSON.parse((await B.select<{ valor: string }[]>(`SELECT valor FROM configuracion WHERE clave = 'pantalla_externa'`))[0].valor)
ok(pantallaB.monitores['SAMSUNG S22|1920x1080']?.uso === 'pagos' && pantallaB.monitores['SAMSUNG S22|1920x1080']?.letraGrande === true && !pantallaB.archivos,
  'prueba 1: la pantalla de Pagos va al monitor de B en la misma posición (sin los videos de A)')
// Prueba 6: lo de "nunca" no cambia.
const nuncaB = await B.select<{ clave: string; valor: string }[]>(`SELECT clave, valor FROM configuracion WHERE clave IN ('licencia_token', 'ultimo_codigo_interno', 'fichaje_activo') ORDER BY clave`)
ok(JSON.stringify(nuncaB) === JSON.stringify([{ clave: 'fichaje_activo', valor: '{"dni":"30999888"}' }, { clave: 'licencia_token', valor: 'token-de-B' }, { clave: 'ultimo_codigo_interno', valor: '7' }])
  && (await sync(B)) === antesB.sync, 'prueba 6: id, local, número de caja, sincronización, token y contadores de B no cambian')
const etiq = JSON.parse((await B.select<{ valor: string }[]>(`SELECT valor FROM configuracion WHERE clave = 'etiquetas'`))[0].valor)
ok(etiq.inicio?.a4_24 === 5, 'los campos "nunca" de un JSON (etiquetas.inicio) quedan los de B')
ok(!!(await copiaParaDeshacer(B)), '"Configuración copiada de Caja 1 · Local Centro" con Deshacer')

// Prueba 4: Deshacer vuelve exactamente a lo que tenía.
ok(await deshacerCopia(B), 'deshacer')
ok((await tabla(B)) === antesB.cfg && (await tablaPdf(B)) === antesB.pdf && useThemeStore.getState().theme === antesB.tema,
  'prueba 4: la tabla configuracion (y los PDF y el tema) de B quedan exactamente como antes')
ok(!(await copiaParaDeshacer(B)), 'después de deshacer ya no hay nada para deshacer')

// Prueba 2: C (Norte), con otra impresora y sin segunda pantalla.
const C = await pc({ equipo: 'caja-c', local: 'norte', nro: 3 })
await pon(C, 'datos_negocio', { nombreNegocio: 'Almacén Sol', direccion: 'Colón 500', telefono: '351 333 3333' })
await pon(C, 'ticket_config', { impresora: 'Xprinter XP-58', ancho: 80, pagina: 'pc858' })
const ctxC: ContextoPC = { ...ctxB, localId: 'norte', impresoras: ['Xprinter XP-58', 'HP LaserJet'], monitores: [{ clave: 'AOC|1600x900', x: 0, y: 0, ancho: 1600, alto: 900, principal: true }], existeCarpeta: async () => false }
const prepC = await prepararCopia(C, fotoA, ctxC)
const elegirImp = prepC.elecciones.find(e => e.id === 'impresora')
ok(!!elegirImp && elegirImp.opciones.some(o => o.valor === 'HP LaserJet') && elegirImp.opciones.some(o => o.texto.includes('Dejar la que tengo')), 'prueba 2: la impresora se pregunta (con "Dejar la que tengo")')
const cambiosC = cambiosDe(prepC, { impresora: 'HP LaserJet' })
const de = (id: string) => cambiosC.find(c => c.ajuste.id === id)?.despues
ok(de('datos_negocio.direccion') === 'Av. Colón 500' && !cambiosC.some(c => c.ajuste.id === 'datos_negocio.telefono'), 'prueba 2: la dirección del ticket es la del Norte y el teléfono queda el de C')
ok(de('ticket_config.impresora') === 'HP LaserJet' && de('ticket_config.ancho') === 58 && de('ticket_config.pagina') === 'pc850', 'prueba 2: el ancho y la página de códigos vienen con la impresora elegida')
ok(!cambiosC.some(c => c.ajuste.id === 'pantalla_externa.monitores') && (de('pantalla_externa.predeterminadas') as any)?.uso === 'off' && prepC.resueltas.some(r => r.includes('No hay una segunda pantalla')),
  'prueba 2: sin segunda pantalla se guardan las preferencias y queda apagada')
ok(!cambiosC.some(c => c.ajuste.id === 'backup.destinos') && prepC.avisos.some(a => a.includes('no existe')), 'la carpeta de backups que no existe en C no se copia (y se avisa)')
const cambiosCDejar = cambiosDe(prepC, { impresora: 'dejar' })
ok(!cambiosCDejar.some(c => c.ajuste.grupo === 'impresoras'), '"Dejar la que tengo": nada de la impresora cambia')

// 4 del 38b: gasto desde una PC sin caja abierta → Banco (o Mercado Pago) por defecto.
const cuentas = [{ id: 1, tipo: 'efectivo' as const }, { id: 2, tipo: 'banco' as const }, { id: 3, tipo: 'mercadopago' as const }]
ok(cuentaPorDefectoDelGasto(cuentas, false) === 2, 'gasto sin caja abierta: Banco preseleccionado')
ok(cuentaPorDefectoDelGasto(cuentas, true) === 1, 'gasto con la caja abierta: Caja, como siempre')
ok(cuentaPorDefectoDelGasto([cuentas[0], cuentas[2]], false) === 3, 'sin Banco: Mercado Pago')

// ── 38c: salida de audio de la pantalla externa ──────────────────────────────
{
  const lg = 'LG TV (NVIDIA High Definition Audio)'
  const salidas = [{ id: 'r1', nombre: 'Altavoces (Realtek High Definition Audio)' }, { id: 'h1', nombre: lg }]
  ok(resolverSalida(null, salidas).id === '' && !resolverSalida(null, salidas).noEsta, '38c: sin elegir, la salida predeterminada de Windows')
  ok(resolverSalida({ id: 'h1', nombre: lg }, salidas).id === 'h1', '38c: la salida elegida, por id')
  ok(resolverSalida({ id: 'id-viejo', nombre: lg }, salidas).id === 'h1', '38c: si el id cambió, se encuentra por nombre')
  const falta = resolverSalida({ id: 'x', nombre: 'Samsung TV (HDMI)' }, salidas)
  ok(falta.id === '' && falta.noEsta, '38c: si no está conectada, la predeterminada y "El parlante elegido no está conectado"')
  ok(salidaSugerida(salidas, 'LG TV') === 'h1', '38c: sugerida por el modelo del monitor')
  ok(salidaSugerida(salidas, null) === 'h1', '38c: sin modelo, la única que parece de un monitor (no la Realtek de la PC)')
  ok(salidaSugerida([salidas[0]], 'DELL') === null, '38c: sin una clara, no se sugiere nada')
  // Los de esta PC: un Samsung LF22T35 (sin parlantes) y un Philips PHL 223V5 con audio por AMD.
  const reales = [{ id: 'g', nombre: 'Altavoces (Logitech G733 Gaming Headset)' }, { id: 'p', nombre: '1 - PHL 223V5 (AMD High Definition Audio Device)' }, { id: 'r', nombre: 'Realtek Digital Output (Realtek High Definition Audio)' }]
  ok(salidaSugerida(reales, 'PHL 223V5') === 'p' && salidaSugerida(reales, 'LF22T35') === null, '38c: al Philips se le sugiere su parlante; al Samsung, ninguno (no el del Philips)')

  // Copiar: con o sin sonido y el volumen se copian; la salida se adapta por nombre.
  const D = await pc({ equipo: 'caja-d', local: 'centro', nro: 4 })
  const opciones = { uso: 'videos', duplicar: true, orientacion: 'horizontal', letraGrande: false, qrGrande: true, cuponResena: true, pasarAPagos: true, bucle: true, sinSonido: false, volumen: 40, salidaAudio: { id: 'h1-de-A', nombre: lg } }
  const fotoV: FotoConfig = { ...fotoA, valores: { ...fotoA.valores, 'pantalla_externa.monitores': { 'DELL P2219H|1920x1080': opciones } } }
  const conLg = cambiosDe(await prepararCopia(D, fotoV, { ...ctxB, salidasAudio: [lg] }))
  const m1 = (conLg.find(c => c.ajuste.id === 'pantalla_externa.monitores')?.despues as any)?.['SAMSUNG S22|1920x1080']
  ok(m1?.sinSonido === false && m1?.volumen === 40 && m1?.salidaAudio?.nombre === lg && m1?.salidaAudio?.id === '', '38c: con el mismo parlante en esta PC, se usa por nombre (con sonido y volumen copiados)')
  const prepSin = await prepararCopia(D, fotoV, { ...ctxB, salidasAudio: ['Altavoces (Realtek High Definition Audio)'] })
  const m2 = (cambiosDe(prepSin).find(c => c.ajuste.id === 'pantalla_externa.monitores')?.despues as any)?.['SAMSUNG S22|1920x1080']
  ok(m2?.salidaAudio === null && prepSin.avisos.some(a => a.includes('no está en esta PC')), '38c: sin ese parlante, queda la predeterminada y se avisa')
}

if (fallas) { console.error(`\n${fallas} prueba(s) fallaron`); process.exit(1) }
console.log('\nCopiar configuración: todo ok')
