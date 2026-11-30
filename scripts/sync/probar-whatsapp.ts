// Avisos por WhatsApp (39): teléfonos argentinos al formato de wa.me.
import { normalizarTelefono, mostrarTelefono } from '../../src/lib/whatsapp/telefono'
import { linkWhatsApp, linkSinNumero } from '../../src/lib/whatsapp'
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { useAuthGlobalStore } from '../../src/store/authGlobalStore'
import { useNegocioStore, DATOS_NEGOCIO_VACIOS } from '../../src/store/negocioStore'
import {
  AVISOS, DEF, completar, estaActivo, guardarConfigAvisos, leerConfigAvisos, textoDe, textoHorario, valoresDelNegocio, variablesDesconocidas,
} from '../../src/lib/whatsapp/plantillas'
import { mensajeDeOT, textoMensaje } from '../../src/lib/whatsapp/mensajes'
import { calcularPendientes } from '../../src/lib/whatsapp/bandeja'
import { registrarAviso } from '../../src/lib/whatsapp/registro'
import { instalarDisparadores } from '../../src/sync/disparadores'
import { aplicarLote, serializar } from '../../src/sync/filas'
import { LOCAL_ORIGEN } from '../../src/lib/miCaja'

const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }

// ── 1. Teléfonos ─────────────────────────────────────────────────────────────
const CASOS: [string, string | null][] = [
  ['011 15-1234-5678', '5491112345678'],
  ['+54 9 11 1234-5678', '5491112345678'],
  ['+54 11 15 1234 5678', '5491112345678'],
  ['5491112345678', '5491112345678'],
  ['0054 9 11 1234 5678', '5491112345678'],
  ['11-1234-5678', '5491112345678'],
  ['(011) 4555-1234', '5491145551234'],
  ['9 11 1234 5678', '5491112345678'],
  ['351 155 123456', '5493515123456'],
  ['(0351) 15-512-3456', '5493515123456'],
  ['0351 4123456', '5493514123456'],
  ['+54 351 4123456', '5493514123456'],
  ['0221 15 512 3456', '5492215123456'],
  ['2965 15 123456', '5492965123456'],
  ['02965-15-123456', '5492965123456'],
  ['+54 9 2965 12-3456', '5492965123456'],
  ['341.155.123.456', '5493415123456'],
  ['+598 99 123 456', '59899123456'],
  ['15 1234 5678', null],
  ['1234', null],
  ['', null],
  ['011 1234', null],
  ['abc', null],
  ['0800 333 1234', null],
]
for (const [entrada, esperado] of CASOS) {
  const r = normalizarTelefono(entrada)
  ok(r === esperado, `«${entrada}» → ${r ?? 'no válido'}${r !== esperado ? ` (esperaba ${esperado ?? 'no válido'})` : ''}`)
}
ok(CASOS.filter(([, e]) => e).length >= 15, 'al menos 15 formatos distintos que valen')
ok(mostrarTelefono('5491112345678') === '+54 9 11 1234-5678', 'se muestra como +54 9 11 1234-5678')

// ── 2. Links ─────────────────────────────────────────────────────────────────
ok(linkWhatsApp('011 15-1234-5678', 'Hola Juan, ¿todo bien?') === 'https://wa.me/5491112345678?text=Hola%20Juan%2C%20%C2%BFtodo%20bien%3F', 'link con número y texto')
ok(linkWhatsApp('15 1234 5678', 'x') === null, 'sin un celular válido no hay link (se ofrece corregir o elegir el contacto)')
ok(linkSinNumero('Hola') === 'https://wa.me/?text=Hola', 'link sin número para elegir el contacto')

// ── 3. Plantillas ────────────────────────────────────────────────────────────
const db = abrirBase(':memory:')
;(globalThis as any).__baseVelora = db
await prepararBase(db as any)
useAuthGlobalStore.setState({ usuario: { nombre: 'Ignacio', dni: '1', rol: 'admin_master', esAdminGeneral: true, empleadoId: null } })
useNegocioStore.setState({ datos: { ...DATOS_NEGOCIO_VACIOS, nombreNegocio: 'Taller Sol', direccion: 'San Martín 100', horario: { dias: [1, 2, 3, 4, 5, 6], desde: '09:00', hasta: '18:30' }, linkResenas: 'https://g.page/sol' } })
ok(textoHorario({ dias: [1, 2, 3, 4, 5, 6], desde: '09:00', hasta: '18:30' }) === 'lunes a sábado de 9 a 18:30 h', 'horario: «lunes a sábado de 9 a 18:30 h»')
ok(textoHorario({ dias: [1, 3, 5], desde: '10:00', hasta: '14:00' }) === 'lunes, miércoles y viernes de 10 a 14 h', 'horario con días salteados')
const negocio = await valoresDelNegocio()
ok(negocio.negocio === 'Taller Sol' && negocio.direccion === 'San Martín 100', 'datos del negocio para {negocio} y {dirección}')
const v = { ...negocio, cliente: 'Juan', equipo: 'Notebook Lenovo', numero: '#0012' }
const lista = completar(DEF.ot_lista.texto, v)
ok(lista === 'Hola Juan, ya podés pasar a retirar tu Notebook Lenovo (orden #0012). Te esperamos de lunes a sábado de 9 a 18:30 h. Saludos, Taller Sol.', `OT lista: «${lista}»`)
// 42c: los de fidelidad siguen Fidelidad.dc.html: terminan invitando a responder el mensaje.
ok(AVISOS.filter(a => !a.id.startsWith('fid_')).every(a => /\{negocio\}\.?$/.test(a.texto.trim())), 'todos los textos de fábrica terminan con el nombre del negocio')
ok(completar('Pasá por {dirección} y dejanos una reseña en {link_reseña}. {Cliente}', { ...negocio, cliente: 'Ana' }) === 'Pasá por San Martín 100 y dejanos una reseña en https://g.page/sol. Ana', 'variables con tilde, eñe y mayúscula')
ok(completar('Hola {cliente}, {inventada}', { cliente: 'Ana' }) === 'Hola Ana, {inventada}', 'una variable que no existe queda como se escribió')
ok(variablesDesconocidas('Hola {cliente} {inventada} {dirección}').join() === '{inventada}', 'la vista previa avisa la variable que no existe')
ok(completar('Hola {cliente} , tu saldo es {saldo} .', { cliente: 'Ana' }) === 'Hola Ana, tu saldo es.', 'una variable sin dato no deja espacios de más')

// Editar, guardar y restaurar.
let cfg = await leerConfigAvisos()
ok(textoDe(cfg, 'turno') === DEF.turno.texto && cfg.diasSaldo === 30 && !estaActivo(cfg, 'garantia') && estaActivo(cfg, 'saldo'), 'de fábrica: textos originales, saldo a 30 días, garantía apagada')
await guardarConfigAvisos({ ...cfg, textos: { turno: '{cliente}: mañana {fecha} {hora} en {dirección}. {negocio}' }, activos: { garantia: true }, diasSaldo: 45 })
cfg = await leerConfigAvisos()
ok(textoDe(cfg, 'turno').startsWith('{cliente}: mañana') && estaActivo(cfg, 'garantia') && cfg.diasSaldo === 45, 'la plantilla editada, la garantía prendida y 45 días quedan guardados')
ok(completar(textoDe(cfg, 'turno'), { ...negocio, cliente: 'Ana', fecha: 'jueves 3/12', hora: '10:30' }) === 'Ana: mañana jueves 3/12 10:30 en San Martín 100. Taller Sol', 'la vista previa de la plantilla editada sale bien')
const { turno: _t, ...resto } = cfg.textos
await guardarConfigAvisos({ ...cfg, textos: resto, diasSaldo: 30 })
cfg = await leerConfigAvisos()
ok(textoDe(cfg, 'turno') === DEF.turno.texto, '«Restaurar texto original» vuelve al texto de fábrica')
useAuthGlobalStore.setState({ usuario: { nombre: 'Caja', dni: '2', rol: 'Cajero', esAdminGeneral: false, empleadoId: null } })
let rechazo = ''
try { await guardarConfigAvisos(cfg) } catch (e) { rechazo = e instanceof Error ? e.message : String(e) }
ok(rechazo.includes('dueño o el encargado'), 'un Cajero no puede editar las plantillas')
useAuthGlobalStore.setState({ usuario: { nombre: 'Ignacio', dni: '1', rol: 'admin_master', esAdminGeneral: true, empleadoId: null } })

// ── 4. Bandeja "Para avisar hoy" ─────────────────────────────────────────────
const DIA = 86400000
const ahora = new Date()
const iso = (ms: number) => new Date(ms).toISOString()
const manana1030 = (() => { const d = new Date(ahora); d.setDate(d.getDate() + 1); d.setHours(10, 30, 0, 0); return d })()
const idDe = async (base: typeof db, sql: string, p: unknown[] = []) => Number((await base.execute(sql, p)).lastInsertId)
const cliente = (base: typeof db, nombre: string, tel: string, acepta: number | null = null) =>
  idDe(base, `INSERT INTO clientes (nombre, telefono, categoria, creado_en, actualizado_en, acepta_avisos) VALUES (?, ?, 'General', ?, ?, ?)`, [nombre, tel, iso(Date.now()), iso(Date.now()), acepta])
const juan = await cliente(db, 'Juan Pérez', '011 15-1234-5678')
const ana = await cliente(db, 'Ana Gómez', '351 155 123456', 0) // desmarcó "Acepta avisos"
const pedro = await cliente(db, 'Pedro Ruiz', '+54 9 2965 12-3456')
const sinTel = await cliente(db, 'Sin Teléfono', '')

// Una OT que pasa a terminada.
const ot = await idDe(db, `INSERT INTO ordenes_trabajo (numero, cliente_id, producto_id, tipo_item, producto_nombre, estado, precio, total_final, creado_por, creado_en, actualizado_en)
  VALUES (12, ?, 0, 'simple', 'Notebook Lenovo', 'en_proceso', 4500000, 4500000, 'Lucía', ?, ?)`, [juan, iso(Date.now()), iso(Date.now())])
ok(!(await calcularPendientes()).some(m => m.tipo === 'ot_lista'), 'una OT en proceso no está en la bandeja')
await db.execute(`UPDATE ordenes_trabajo SET estado = 'finalizado', actualizado_en = ? WHERE id = ?`, [iso(Date.now()), ot])
const otLista = await mensajeDeOT(ot, 'ot_lista')
const cfgB = await leerConfigAvisos()
ok(textoMensaje(otLista!, cfgB) === 'Hola Juan Pérez, ya podés pasar a retirar tu Notebook Lenovo (orden #0012). Te esperamos de lunes a sábado de 9 a 18:30 h. Saludos, Taller Sol.',
  `OT terminada → «Avisar por WhatsApp» con el texto correcto: «${textoMensaje(otLista!, cfgB)}»`)
ok(linkWhatsApp(otLista!.telefono, 'x')!.startsWith('https://wa.me/5491112345678?'), 'el link va al celular de Juan (549 11…)')

// Citas de mañana (Pedro sí; Ana desmarcó los avisos) y una de pasado mañana.
const cita = await idDe(db, `INSERT INTO citas (titulo, cliente_id, fecha_inicio, fecha_fin, creado_por, creado_en, actualizado_en) VALUES ('Service', ?, ?, ?, 'Lucía', ?, ?)`,
  [pedro, manana1030.toISOString(), iso(manana1030.getTime() + 3600000), iso(Date.now()), iso(Date.now())])
await db.execute(`INSERT INTO citas (titulo, cliente_id, fecha_inicio, fecha_fin, creado_por, creado_en, actualizado_en) VALUES ('Visita', ?, ?, ?, 'Lucía', ?, ?)`,
  [ana, manana1030.toISOString(), iso(manana1030.getTime() + 3600000), iso(Date.now()), iso(Date.now())])
await db.execute(`INSERT INTO citas (titulo, cliente_id, fecha_inicio, fecha_fin, creado_por, creado_en, actualizado_en) VALUES ('Lejos', ?, ?, ?, 'Lucía', ?, ?)`,
  [pedro, iso(manana1030.getTime() + DIA), iso(manana1030.getTime() + DIA + 3600000), iso(Date.now()), iso(Date.now())])

// Deudas: Pedro debe hace 40 días (pagó una parte), Ana también (pero no acepta), Juan hace 10 días.
const deuda = (cli: number, monto: number, dias: number) => idDe(db, `INSERT INTO por_cobrar (cliente_id, origen, descripcion, monto, estado, creado_en) VALUES (?, 'manual', 'Fiado', ?, 'pendiente', ?)`, [cli, monto, iso(Date.now() - dias * DIA)])
const dp = await deuda(pedro, 2000000, 40)
await db.execute(`INSERT INTO cobros_deuda (por_cobrar_id, fecha, monto, forma_pago) VALUES (?, ?, 150000, 'efectivo')`, [dp, iso(Date.now())])
await db.execute(`UPDATE por_cobrar SET estado = 'parcial' WHERE id = ?`, [dp])
await deuda(ana, 500000, 40)
await deuda(juan, 300000, 10)
await deuda(sinTel, 300000, 40)

let p = await calcularPendientes()
const de = (tipo: string, cli: number) => p.filter(m => m.tipo === tipo && m.clienteId === cli)
ok(de('ot_lista', juan).length === 1, 'la OT terminada aparece en la bandeja')
ok(de('turno', pedro).length === 1 && p.filter(m => m.tipo === 'turno').length === 1, 'la cita de mañana aparece (la de pasado mañana todavía no)')
ok(de('saldo', pedro).length === 1 && de('saldo', pedro)[0].valores.saldo === '$ 18.500', `Pedro debe hace 40 días: aparece una vez, con el total ($ 18.500) → ${de('saldo', pedro)[0]?.valores.saldo}`)
ok(!p.some(m => m.clienteId === ana), 'Ana (Acepta avisos desmarcado) nunca aparece')
ok(!p.some(m => m.clienteId === sinTel), 'un cliente sin teléfono (sin marcar) no aparece')
ok(de('saldo', juan).length === 0, 'Juan debe hace 10 días: todavía no')
const textoSaldo = textoMensaje(de('saldo', pedro)[0], cfgB)
ok(!/Fiado|DNI/.test(textoSaldo) && textoSaldo.includes('$ 18.500'), `el texto del saldo lleva solo el total: «${textoSaldo}»`)

// Enviar: abre WhatsApp (acá no), lo marca y sale de la lista; queda en la ficha.
await registrarAviso(otLista!, 'enviado', textoMensaje(otLista!, cfgB))
const ficha = await db.select<{ resumen: string; responsable: string }[]>('SELECT resumen, responsable FROM log_comunicaciones WHERE cliente_id = ?', [juan])
ok(ficha.some(f => f.resumen === 'WhatsApp · OT lista para retirar'), 'el envío queda en las comunicaciones de Juan («WhatsApp · OT lista para retirar»)')
const turno = de('turno', pedro)[0]
await registrarAviso(turno, 'enviado', textoMensaje(turno, cfgB))
await registrarAviso(de('saldo', pedro)[0], 'enviado', textoSaldo)
p = await calcularPendientes()
ok(!de('ot_lista', juan).length && !de('turno', pedro).length && !de('saldo', pedro).length, 'lo enviado desaparece de la bandeja')
const en = (dias: number) => calcularPendientes(new Date(Date.now() + dias * DIA))
ok(!(await en(29)).some(m => m.tipo === 'saldo' && m.clienteId === pedro), 'el saldo de Pedro no vuelve antes de los 30 días')
const a31 = (await en(31)).filter(m => m.tipo === 'saldo' && m.clienteId === pedro)
ok(a31.length === 1, 'a los 31 días vuelve a aparecer, una sola vez')
ok((await en(31)).some(m => m.tipo === 'saldo' && m.clienteId === juan), 'y para entonces también Juan (más de 30 días)')
// Moverla a otro día la vuelve a recordar (otro período).
await db.execute(`UPDATE citas SET fecha_inicio = ? WHERE id = ?`, [iso(manana1030.getTime() + DIA), cita])
ok((await en(1)).some(m => m.tipo === 'turno' && m.refId === cita), 'si la cita pasa a otro día, se vuelve a recordar el día anterior')
await db.execute(`UPDATE citas SET fecha_inicio = ? WHERE id = ?`, [manana1030.toISOString(), cita])
// "No avisar" la saca; la garantía está apagada de fábrica.
const pres = await idDe(db, `INSERT INTO presupuestos (numero, cliente_id, estado, total_final, vigencia_dias, fecha_vigencia, creado_por, creado_en, actualizado_en)
  VALUES (15, ?, 'enviado', 1200000, 7, ?, 'Lucía', ?, ?)`, [pedro, iso(Date.now() + 1.5 * DIA), iso(Date.now()), iso(Date.now())])
p = await calcularPendientes()
const pv = p.find(m => m.tipo === 'presupuesto_vence' && m.refId === pres)
ok(!!pv, 'un presupuesto enviado que vence en 2 días aparece')
await registrarAviso(pv!, 'descartado', null)
ok(!(await calcularPendientes()).some(m => m.tipo === 'presupuesto_vence'), '«No avisar» lo saca de la lista')

// ── 5. Multi-local: dos PCs simuladas (A y B, Local Centro) ──────────────────
const A = db
const B = abrirBase(':memory:')
;(globalThis as any).__baseVelora = B
await prepararBase(B as any)
const locales = `[{"id":"centro","nombre":"Local Centro","direccion":"Colón 500"},{"id":"norte","nombre":"Local Norte","direccion":null}]`
const cajas = `[{"equipo":"caja-a","nro_caja":1,"local_id":"centro"},{"equipo":"caja-b","nro_caja":2,"local_id":"centro"}]`
await A.execute(`UPDATE _sync_estado SET dispositivo_uid = 'caja-a', local_id = 'centro', nro_caja = 1, inicializado = 1, cajas = ?, locales = ? WHERE id = 1`, [cajas, locales])
await B.execute(`UPDATE _sync_estado SET dispositivo_uid = 'caja-b', local_id = 'centro', nro_caja = 2, inicializado = 1, cajas = ?, locales = ? WHERE id = 1`, [cajas, locales])
await instalarDisparadores(A)
await instalarDisparadores(B)
/** Lo que A anotó para subir llega a B (como haría el servidor). */
const viajar = async (de: typeof db, a: typeof db, equipo: string, tablas?: string[]) => {
  const salida = await de.select<{ id: number; tabla: string; id_local: number }[]>('SELECT id, tabla, id_local FROM _sync_salida ORDER BY id')
  const filasSync = []
  for (const s of salida) {
    if (tablas && !tablas.includes(s.tabla)) continue
    const f = await serializar(de, s.tabla, s.id_local)
    if (f) filasSync.push({ ...f, equipo, local_id: 'centro' })
  }
  await de.execute('DELETE FROM _sync_salida')
  return aplicarLote(a, null, filasSync, null)
}
// Primer viaje: lo que A ya tenía (como al sumarse B).
for (const t of ['clientes', 'ordenes_trabajo', 'presupuestos', 'citas', 'por_cobrar', 'cobros_deuda', 'avisos_whatsapp']) {
  for (const r of await A.select<{ r: number }[]>(`SELECT rowid AS r FROM ${t}`)) await A.execute(`INSERT INTO _sync_salida (tabla, id_local, op) VALUES (?, ?, 'guardar')`, [t, r.r])
}
const r1 = await viajar(A, B, 'caja-a')
ok(r1.errores.length === 0, `B recibe los datos de A sin errores (${r1.aplicadas} filas)`)
// Mañana Juan tiene turno (cargado en A, con el local de A). Y otro en el Local Norte.
;(globalThis as any).__baseVelora = A
const citaJuan = await idDe(A, `INSERT INTO citas (titulo, cliente_id, fecha_inicio, fecha_fin, creado_por, creado_en, actualizado_en, local_origen) VALUES ('Retiro', ?, ?, ?, 'Lucía', ?, ?, ${LOCAL_ORIGEN})`,
  [juan, iso(manana1030.getTime() + 3600000), iso(manana1030.getTime() + 7200000), iso(Date.now()), iso(Date.now())])
ok((await A.select<any[]>('SELECT local_origen FROM citas WHERE id = ?', [citaJuan]))[0].local_origen === 'centro', 'la cita nueva queda con el local de la PC (Centro)')
await A.execute(`INSERT INTO citas (titulo, cliente_id, fecha_inicio, fecha_fin, creado_por, creado_en, actualizado_en, local_origen) VALUES ('En Norte', ?, ?, ?, 'Lucía', ?, ?, 'norte')`,
  [pedro, iso(manana1030.getTime() + 3600000), iso(manana1030.getTime() + 7200000), iso(Date.now()), iso(Date.now())])
await viajar(A, B, 'caja-a')
;(globalThis as any).__baseVelora = B
const enB = await calcularPendientes()
const turnoJuanB = enB.find(m => m.tipo === 'turno' && m.nombre === 'Juan Pérez')
ok(!!turnoJuanB, 'B ve el turno de Juan de mañana en su bandeja')
ok(!enB.some(m => m.detalle.includes('En Norte')), 'B (Centro) no ve el turno cargado en el Local Norte')
ok(!enB.some(m => m.tipo === 'turno' && m.nombre === 'Pedro Ruiz' && m.detalle.includes('Service')), 'B tampoco ve el turno que A ya mandó')
;(globalThis as any).__baseVelora = A
const enA = await calcularPendientes()
const turnoJuanA = enA.find(m => m.tipo === 'turno' && m.nombre === 'Juan Pérez')!
ok(!!turnoJuanA, 'A también lo ve')
await registrarAviso(turnoJuanA, 'enviado', textoMensaje(turnoJuanA, cfgB))
ok(!(await calcularPendientes()).some(m => m.tipo === 'turno' && m.nombre === 'Juan Pérez'), 'A lo envía: sale de la bandeja de A')
const r2 = await viajar(A, B, 'caja-a')
ok(r2.errores.length === 0 && r2.aplicadas >= 1, 'al sincronizar, el aviso enviado llega a B')
;(globalThis as any).__baseVelora = B
ok(!(await calcularPendientes()).some(m => m.tipo === 'turno' && m.nombre === 'Juan Pérez'), 'un aviso enviado en A desaparece de la bandeja de B')
const llegado = (await B.select<{ estado: string; local_aviso: string; responsable: string }[]>(`SELECT estado, local_aviso, responsable FROM avisos_whatsapp WHERE tipo = 'turno' ORDER BY id DESC LIMIT 1`))[0]
ok(llegado?.estado === 'enviado' && llegado.local_aviso === 'centro', 'en B queda registrado como enviado, del Local Centro')
// Si B lo hubiera mandado al mismo tiempo, queda uno solo (clave natural tipo + referencia + período).
await registrarAviso(turnoJuanB!, 'enviado', 'otra vez')
const antes = (await A.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM avisos_whatsapp WHERE tipo = 'turno' AND periodo = ?`, [turnoJuanA.periodo]))[0].n
await viajar(B, A, 'caja-b', ['avisos_whatsapp'])
const despues = (await A.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM avisos_whatsapp WHERE tipo = 'turno' AND periodo = ? AND ref_id = ?`, [turnoJuanA.periodo, citaJuan]))[0].n
ok(antes >= 1 && despues === 1, `el mismo aviso mandado en las dos cajas queda una vez en A (${despues})`)
;(globalThis as any).__baseVelora = A

// Saldos: los ve el local donde se generó la deuda (o el dueño, todos). Pedro y Juan ya están avisados.
const roberto = await cliente(A, 'Roberto Sosa', '11 5555-1234')
const venta = await idDe(A, `INSERT INTO ventas_pos (numero, subtotal, total_final, forma_pago, fecha, creado_en, dispositivo_uid, local_id) VALUES (900, 800000, 800000, 'cuenta_corriente', ?, ?, 'caja-n', 'norte')`, [iso(Date.now() - 40 * DIA), iso(Date.now() - 40 * DIA)])
await idDe(A, `INSERT INTO por_cobrar (cliente_id, origen, origen_id, descripcion, monto, estado, creado_en) VALUES (?, 'venta', ?, 'Venta a cuenta', 800000, 'pendiente', ?)`, [roberto, venta, iso(Date.now() - 40 * DIA)])
useAuthGlobalStore.setState({ usuario: { nombre: 'Caja', dni: '2', rol: 'Cajero', esAdminGeneral: false, empleadoId: null } })
ok(!(await calcularPendientes()).some(m => m.tipo === 'saldo' && m.clienteId === roberto), 'la deuda de una venta del Local Norte no aparece en el Centro')
useAuthGlobalStore.setState({ usuario: { nombre: 'Ignacio', dni: '1', rol: 'admin_master', esAdminGeneral: true, empleadoId: null } })
ok((await calcularPendientes()).some(m => m.tipo === 'saldo' && m.clienteId === roberto), 'el dueño la ve en cualquier local')

console.log('WhatsApp: teléfonos, links, plantillas, bandeja y multi-local ok')
