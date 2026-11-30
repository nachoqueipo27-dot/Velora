// 41: actualizaciones solo para licencias al día, en un momento tranquilo, y el refresco suave (F5).
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { compararVersiones, versionPara, type FilaVersion } from '../../supabase/functions/_shared/versiones'
import { _paraPruebas, cambiarModo, configurarContexto, contextoActual, intentarInstalar, leerModo, marcarOcupado, motivoParaEsperar, tocaInstalar, useActualizacion, type Contexto } from '../../src/lib/actualizador'
import { alRefrescar, esTeclaRefrescar, refrescar } from '../../src/lib/refrescar'
import { usePosStore } from '../../src/store/posStore'

const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }
const db = abrirBase(':memory:')
;(globalThis as any).__baseVelora = db
await prepararBase(db as any)

// ── Qué versión le toca a cada licencia (la lógica de la Edge Function) ──────
const fila = (version: string, estado: string, prueba: number[] = []): FilaVersion => ({ version, estado, licencias_prueba: prueba, notas: [], fecha: '2026-12-09T12:00:00Z', archivo: `${version}/Velora.exe`, firma: 'x' })
ok(compararVersiones('99.0.0-test', '99.0.0') < 0 && compararVersiones('4.10.0', '4.9.3') > 0 && compararVersiones('3.7.0', '3.7.0') === 0, 'semver: 99.0.0-test < 99.0.0 y 4.10.0 > 4.9.3')
let vs = [fila('3.7.0', 'publicada'), fila('99.0.0-test', 'prueba', [7])]
ok(versionPara(vs, 7, '3.7.0')?.version === '99.0.0-test', '1. la licencia de prueba (#7) ve la 99.0.0-test en «prueba»')
ok(versionPara(vs, 8, '3.7.0') === null, '3. otra licencia (#8) no la ve mientras está en prueba')
vs = [fila('3.7.0', 'publicada'), fila('99.0.0-test', 'publicada', [7])]
ok(versionPara(vs, 8, '3.7.0')?.version === '99.0.0-test', '   … y la ve después de «liberar»')
vs = [fila('3.7.0', 'publicada'), fila('99.0.0-test', 'frenada', [7])]
ok(versionPara(vs, 7, '3.7.0') === null && versionPara(vs, 8, '3.7.0') === null, '4. «frenar»: deja de ofrecerse (también a la de prueba)')
ok(versionPara([fila('3.8.0', 'borrador'), fila('3.7.1', 'publicada')], 7, '3.7.0')?.version === '3.7.1', 'un borrador nunca se ofrece: le toca la 3.7.1')
ok(versionPara([fila('3.6.0', 'publicada')], 7, '3.7.0') === null, 'una versión más vieja que la instalada no se ofrece')

// ── Momento tranquilo ───────────────────────────────────────────────────────
const base: Contexto = { carrito: 0, esperaHaceMin: null, cobroMP: false, sincronizando: false, ahora: new Date('2026-12-09T15:00:00'), sinUsoMin: 0 }
ok(motivoParaEsperar(base) === null, 'sin nada abierto, se puede instalar')
ok(motivoParaEsperar({ ...base, carrito: 2 }) === 'Hay una venta en curso en el punto de venta.', 'con el carrito lleno, no')
ok(motivoParaEsperar({ ...base, esperaHaceMin: 3 }) !== null && motivoParaEsperar({ ...base, esperaHaceMin: 45 }) === null, 'una venta en espera de hace 3 min frena; una de hace 45, no')
ok(motivoParaEsperar({ ...base, cobroMP: true }) !== null && motivoParaEsperar({ ...base, sincronizando: true }) !== null, 'tampoco con un cobro de Mercado Pago esperando ni a mitad de una sincronización')
ok(tocaInstalar('tranquilo', 'cierre_app', base) && tocaInstalar('tranquilo', 'apertura', base) && tocaInstalar('tranquilo', 'cierre_caja', base) && !tocaInstalar('tranquilo', 'noche', base),
  '«momento tranquilo»: al cerrar, al abrir otro día y después del cierre de caja')
ok(tocaInstalar('cerrar', 'cierre_app', base) && !tocaInstalar('cerrar', 'cierre_caja', base), '«al cerrar Velora»: solo al cerrar')
const n = (h: number, sinUso: number) => ({ ahora: new Date(`2026-12-10T0${h}:30:00`), sinUsoMin: sinUso })
ok(tocaInstalar('noche', 'noche', n(3, 40)) && !tocaInstalar('noche', 'noche', n(3, 10)) && !tocaInstalar('noche', 'noche', n(6, 90)), '«a la noche»: a las 3:30 sin uso hace 40 min sí; con uso reciente o a las 6, no')
ok(!tocaInstalar('preguntar', 'cierre_app', base) && tocaInstalar('preguntar', 'manual', base), '«preguntarme antes»: solo con «Instalar ahora»')

// La preferencia se guarda en la PC (de fábrica, «momento tranquilo»).
ok(await leerModo() === 'tranquilo', 'de fábrica: «Solas, en un momento tranquilo»')
await cambiarModo('cerrar')
ok(await leerModo() === 'cerrar', 'se guarda la preferencia')
await cambiarModo('tranquilo')

// Con una versión descargada: no se instala con el carrito lleno ni si falla el backup.
let instaladas = 0
const item = { productoId: 1, tipoItem: 'simple', nombre: 'Yerba', precioUnitario: 250000, cantidad: 2, descuentoItem: 0, subtotal: 500000, imagen: null, unidadMedida: 'unidad' } as any
_paraPruebas.ponerDescargada({ version: '99.0.0-test', body: 'Nuevo: Prueba.', date: undefined, install: async () => { instaladas++ } }, { version: '99.0.0-test', notas: [{ tipo: 'Nuevo', titulo: 'Prueba.' }], fecha: null })
configurarContexto(async () => ({ carrito: usePosStore.getState().carrito.length, esperaHaceMin: null, sincronizando: false }))
usePosStore.setState({ carrito: [item] })
ok(!(await intentarInstalar('cierre_app')) && instaladas === 0 && useActualizacion.getState().espera === 'Hay una venta en curso en el punto de venta.', '6. con el carrito lleno no instala (ni al cerrar): queda esperando')
marcarOcupado('cobro_mp_qr', true)
ok((await contextoActual()).cobroMP, 'un QR de Mercado Pago abierto cuenta como ocupado')
marcarOcupado('cobro_mp_qr', false)
usePosStore.setState({ carrito: [] })
// Acá el backup no se puede hacer (no hay carpeta de datos fuera de la app): no se instala y se avisa.
// El "Error en backup" que eso anota en la consola es de este entorno: no se muestra.
const errorOriginal = console.error
console.error = (...a: unknown[]) => { if (!String(a[0]).startsWith('Error en backup')) errorOriginal(...a) }
const instalo = await intentarInstalar('cierre_app')
console.error = errorOriginal
ok(!instalo && instaladas === 0 && /backup/.test(useActualizacion.getState().error ?? '') && useActualizacion.getState().fase === 'lista',
  'si el backup falla, no se instala y se avisa («No se pudo hacer el backup antes de actualizar…»)')

// ── F5 / ↻: refresco suave ──────────────────────────────────────────────────
const tecla = (key: string, ctrlKey = false, shiftKey = false) => esTeclaRefrescar({ key, ctrlKey, shiftKey, altKey: false, metaKey: false })
ok(tecla('F5') && tecla('r', true) && !tecla('R', true, true) && !tecla('r'), 'F5 y Ctrl+R son el refresco suave (Ctrl+Shift+R y la «r» sola, no)')
let globales = 0
const quitar = alRefrescar(() => { globales++ })
usePosStore.setState({ carrito: [item] })
const r = await refrescar('reportes')
ok(r.remontar && globales === 1, 'una pantalla sin recarga propia se vuelve a montar; siempre corre lo global (sincronizar, Mercado Pago, avisos)')
ok(usePosStore.getState().carrito.length === 1 && usePosStore.getState().carrito[0].cantidad === 2, '7. F5 con un carrito cargado: el carrito queda como estaba')
quitar()

db.cerrar()
console.log('✓ Actualizaciones y refresco: todo bien')
