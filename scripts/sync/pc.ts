// Simula una PC de Velora para probar la sincronización con Supabase (solo desarrollo).
//   node --no-warnings scripts/sync/correr.mjs scripts/sync/pc.ts <carpeta> <comando> [args]
// Variables: VELORA_CLAVE_PRUEBA (clave de una licencia multi-local de prueba), VELORA_PIN_HASH
// (hash bcrypt del PIN del dueño de prueba), SIN_INTERNET=1 (simula estar sin conexión).
// Comandos: init <idSemilla> <dni> · activar <local> · seed · sync · unirse · contar · sql "<sql>" · json "<sql>"
// Multi-local (37), con la lógica de la app (numeración por caja y stock por local):
//   vender <producto> <cantidad> · cierre · stock <producto> · traspasar <producto> <cantidad> <local>
//   recibir <cantidad> · devolver <numeroVenta> <cantidad> · estado
// Multi-local (38): vender <producto> <cantidad> [forma] · gasto <pesos> [general|<local>] · cerrar <diferencia en pesos>
//   finanzas <todos|<local>|caja <n>> · mirar · cajero <local pedido> · pdf <todos|<local>>
// Copiar la configuración (38b): dispositivos · publicar [extra=<monitor>] · deshacer
//   copiar <alias de la otra PC> [impresoras=a,b] [extra=<monitor>] [impresora=<elegida>|dejar] [pin=<PIN>]
//   (<monitor> = "NOMBRE|1920x1080"; el PIN se compara con VELORA_PIN, por defecto 1234)
import { mkdirSync, readFileSync, writeFileSync, copyFileSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { prepararMaster } from '../../src/db/master'
import { TABLAS_SYNC } from '../../src/sync/esquema'
import { configurarSync, confirmarUnion, sincronizar, useSyncStore, contarPendientes } from '../../src/sync/motor'
import { hayDisparadores } from '../../src/sync/disparadores'
import { sqlInsertarMovimiento, sqlMovimientoStock } from '../../src/sync/stock'
import { paramsVentaPorNumero, proximoNumero, SQL_VENTA_POR_NUMERO } from '../../src/lib/numeracion'
import { numeroVenta } from '../../src/lib/ticket/contenido'
import { sqlMovimientoDeCobro, sqlMovimientoDeGasto } from '../../src/lib/finanzas/sql'
import { resumenFinanzas } from '../../src/lib/finanzas/resumen'
import { cierresDeTodas, efectivoPorCaja, paraMirar } from '../../src/lib/finanzas/locales'
import { alcanceEfectivo, alcanceParaEncabezado, filtroAlcance, useAlcanceStore, type Alcance } from '../../src/lib/alcance'
import { useAuthGlobalStore } from '../../src/store/authGlobalStore'
import { aplicarCopia, cambiosDe, deshacerCopia, leerFoto, prepararCopia, type MonitorFoto } from '../../src/lib/configuracion/copiar'

/** "todos", "Local Centro" o "caja 2" → alcance, con lo que esta PC sabe de las cajas. */
async function alcanceDe(texto: string): Promise<Alcance> {
  const info = await useAlcanceStore.getState().cargar()
  if (texto === 'todos') return { tipo: 'todos' }
  const m = /^caja (\d)$/i.exec(texto)
  if (m) { const c = info.cajas.find(x => x.nroCaja === Number(m[1]))!; return { tipo: 'caja', dispositivoUid: c.equipo, localId: c.localId! } }
  return { tipo: 'local', localId: info.locales.find(l => l.nombre === texto)!.id }
}
const $ = (c: number) => (c / 100).toLocaleString('es-AR', { maximumFractionDigits: 2 })

const BASE = 'https://bxciuggdwtzogzscrfyf.supabase.co/functions/v1'
const [carpeta, comando, ...args] = process.argv.slice(2)
mkdirSync(carpeta, { recursive: true })
const archivo = (n: string) => join(carpeta, n)
const conf = () => JSON.parse(readFileSync(archivo('pc.json'), 'utf8')) as { id: string; dni: string; token?: string }
const guardarConf = (c: object) => writeFileSync(archivo('pc.json'), JSON.stringify(c, null, 2))

const db = abrirBase(archivo('velora.db'))
const master = abrirBase(archivo('velora_master.db'))
;(globalThis as any).__baseVelora = db
;(globalThis as any).__baseMaster = master
await prepararBase(db as any)
await prepararMaster(master as any)

async function post(f: string, cuerpo: Record<string, unknown>) {
  if (process.env.SIN_INTERNET === '1') return { ok: false, error: 'sin_conexion' }
  const control = new AbortController()
  const t = setTimeout(() => control.abort(), 20000)
  try {
    const r = await fetch(`${BASE}/${f}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo), signal: control.signal })
    return await r.json()
  } catch { return { ok: false, error: 'sin_conexion' } } finally { clearTimeout(t) }
}

configurarSync({
  db: async () => db, master: async () => master,
  llamar: async (f, cuerpo) => { const c = conf(); return post(f, { ...cuerpo, token: c.token, id_equipo: c.id }) },
  backup: async () => { copyFileSync(archivo('velora.db'), archivo(`backup-${Date.now()}.db`)); return true },
  alDesvincular: async () => { console.log('→ esta PC quedó desvinculada') },
  alCambiarPlan: async () => { console.log('→ la licencia ya no es multi-local') },
})

const ahora = new Date().toISOString()
switch (comando) {
  case 'init': {
    const [semilla, dni] = args
    const id = createHash('sha256').update('velora-prueba-36:' + semilla).digest('hex')
    guardarConf({ id, dni })
    await master.execute(`INSERT OR IGNORE INTO usuarios_master (nombre, password, rol, creado_en, dni, es_local, pin_hash) VALUES (?, ?, 'admin_master', ?, ?, 0, ?)`,
      ['Dueño de prueba', process.env.VELORA_PIN_HASH ?? 'x', ahora, dni, process.env.VELORA_PIN_HASH ?? null])
    console.log('PC lista', id.slice(0, 8))
    break
  }
  case 'activar': {
    const c = conf()
    const r = await post('activar', { clave: process.env.VELORA_CLAVE_PRUEBA, id_equipo: c.id, nombre_equipo: 'PRUEBA-' + carpeta.slice(-1), sistema: 'Windows', version_app: '3.7.0' })
    if (!r.token) { console.log('no activó', r.error); break }
    guardarConf({ ...c, token: r.token })
    const locales = (r.locales ?? []) as { id: string; nombre: string }[]
    const existente = locales.find(l => l.nombre === args[0])
    const e = await post('dispositivos', { token: r.token, id_equipo: c.id, accion: 'este_equipo', alias: 'Caja ' + carpeta.slice(-1), ...(existente ? { local_id: existente.id } : { local: { nombre: args[0] } }) })
    console.log('activada · local', e.ok ? e.local?.nombre : e.error)
    break
  }
  case 'seed': {
    // Datos de ejemplo de un comercio (como los cargaría la app).
    const s = [
      `INSERT INTO categorias (nombre, creado_en) VALUES ('Bebidas', '${ahora}'), ('Almacén', '${ahora}');`,
      `INSERT INTO productos (nombre, tipo, categoria_id, precio, precio_costo, stock, stock_minimo, unidad_medida, activo, creado_en, actualizado_en) VALUES
        ('Gaseosa cola 1,5 L', 'simple', (SELECT id FROM categorias WHERE nombre='Bebidas'), 300000, 200000, 24, 6, 'unidad', 1, '${ahora}', '${ahora}'),
        ('Yerba mate 1 kg', 'simple', (SELECT id FROM categorias WHERE nombre='Almacén'), 480000, 310000, 12, 3, 'unidad', 1, '${ahora}', '${ahora}'),
        ('Queso cremoso', 'simple', (SELECT id FROM categorias WHERE nombre='Almacén'), 980000, 700000, 5.5, 1, 'kilogramo', 1, '${ahora}', '${ahora}');`,
      `INSERT INTO productos_codigos (producto_id, codigo, tipo, unidades_por_pack, creado_en) VALUES ((SELECT id FROM productos WHERE nombre LIKE 'Gaseosa%'), '7790895000997', 'unidad', 1, '${ahora}'), ((SELECT id FROM productos WHERE nombre LIKE 'Yerba%'), '7790070012340', 'unidad', 1, '${ahora}');`,
      `INSERT INTO clientes (nombre, telefono, categoria, creado_en, actualizado_en, documento) VALUES ('María Gómez', '1155551234', 'General', '${ahora}', '${ahora}', '27123456789'), ('Juan Pérez', NULL, 'General', '${ahora}', '${ahora}', NULL);`,
      `INSERT INTO proveedores (nombre, rubro, activo, plazo_pago_dias, creado_en, actualizado_en) VALUES ('Distribuidora Norte', 'Almacén', 1, 30, '${ahora}', '${ahora}');`,
      `INSERT INTO empleados (nombre, dni, rol_id, password, activo, tipo_horario, creado_en, actualizado_en) VALUES ('Lucía Cajera', '30999888', (SELECT id FROM roles WHERE nombre='Cajero'), 'x', 1, 'fijo', '${ahora}', '${ahora}');`,
    ]
    await db.execute(['BEGIN;', ...s, 'COMMIT;'].join('\n'))
    console.log('datos de ejemplo cargados')
    break
  }
  case 'venta': {
    // Una venta con cliente y cuenta corriente: venta, item, cobro, movimiento de stock y saldo.
    const n = (await db.select<{ n: number }[]>('SELECT COALESCE(MAX(numero), 0) + 1 AS n FROM ventas_pos'))[0].n
    const s = [
      `INSERT INTO ventas_pos (numero, empleado_nombre, subtotal, descuento, total_final, forma_pago, fecha, creado_en, cliente_id) VALUES (${n}, 'Lucía', 600000, 0, 600000, 'efectivo', '${ahora}', '${ahora}', (SELECT id FROM clientes WHERE nombre='María Gómez'));`,
      `INSERT INTO items_venta_pos (venta_id, producto_id, tipo_item, nombre, cantidad, precio_unitario, subtotal) VALUES (last_insert_rowid(), (SELECT id FROM productos WHERE nombre LIKE 'Gaseosa%'), 'simple', 'Gaseosa cola 1,5 L', 2, 300000, 600000);`,
      `INSERT INTO cobros_caja (fecha, monto, forma_pago, concepto, venta_pos_id, creado_en) VALUES ('${ahora}', 500000, 'efectivo', 'Venta #${n}', (SELECT MAX(id) FROM ventas_pos), '${ahora}');`,
      `INSERT INTO movimientos_stock (producto_id, tipo, cantidad, motivo, fecha, creado_en) VALUES ((SELECT id FROM productos WHERE nombre LIKE 'Gaseosa%'), 'salida', 2, 'Venta POS #${n}', '${ahora}', '${ahora}');`,
      `UPDATE productos SET stock = stock - 2 WHERE nombre LIKE 'Gaseosa%';`,
      `INSERT INTO saldo_clientes (cliente_id, fecha, monto, origen, origen_id, nota) VALUES ((SELECT id FROM clientes WHERE nombre='María Gómez'), '${ahora}', -100000, 'venta', (SELECT MAX(id) FROM ventas_pos), 'Cuenta corriente');`,
    ]
    await db.execute(['BEGIN;', ...s, 'COMMIT;'].join('\n'))
    console.log('venta', n)
    break
  }
  case 'sync':
  case 'unirse': {
    if (comando === 'unirse') confirmarUnion()
    for (let i = 0; i < 6; i++) {
      await sincronizar()
      const e = useSyncStore.getState()
      if (e.fase === 'ok' || e.fase === 'requiere_union' || e.fase === 'sin_conexion' || e.fase === 'error' || e.fase === 'sin_local') break
    }
    const e = useSyncStore.getState()
    console.log(JSON.stringify({ fase: e.fase, error: e.error, pendientes: await contarPendientes(db), disparadores: await hayDisparadores(db), pendFk: (await db.select<any[]>('SELECT tipo, COUNT(*) n FROM _sync_pendientes_fk GROUP BY tipo')) }))
    break
  }
  case 'contar': {
    const r: Record<string, number> = {}
    for (const t of TABLAS_SYNC) { const n = (await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM ${t}${t === 'productos' ? " WHERE tipo <> 'libre'" : ''}`))[0].n; if (n) r[t] = n }
    r.usuarios_master = (await master.select<{ n: number }[]>('SELECT COUNT(*) AS n FROM usuarios_master'))[0].n
    console.log(JSON.stringify(r))
    break
  }
  case 'vender': {
    // Como el punto de venta: número de esta caja, venta, ítem, cobro en efectivo y salida de stock.
    const p = (await db.select<any[]>('SELECT id, nombre, precio FROM productos WHERE nombre LIKE ?', [args[0] + '%']))[0]
    const cant = Number(args[1])
    const n = await proximoNumero(db, 'ventas_pos')
    const total = p.precio * cant
    const caja = `CASE WHEN (SELECT dispositivo_uid FROM _sync_estado WHERE id = 1) = 'local' THEN NULL ELSE (SELECT nro_caja FROM _sync_estado WHERE id = 1) END`
    const forma = args[2] ?? 'efectivo'
    await db.execute(['BEGIN;',
      `INSERT INTO ventas_pos (numero, empleado_nombre, subtotal, descuento, total_final, forma_pago, fecha, creado_en, caja) VALUES (${n}, 'Prueba', ${total}, 0, ${total}, 'efectivo', '${ahora}', '${ahora}', ${caja});`,
      `INSERT INTO items_venta_pos (venta_id, producto_id, tipo_item, nombre, cantidad, precio_unitario, subtotal) VALUES ((SELECT MAX(id) FROM ventas_pos), ${p.id}, 'simple', '${p.nombre}', ${cant}, ${p.precio}, ${total});`,
      `INSERT INTO cobros_caja (fecha, monto, forma_pago, concepto, venta_pos_id, creado_en) VALUES ('${ahora}', ${total}, '${forma}', 'Venta POS #${n}', (SELECT MAX(id) FROM ventas_pos), '${ahora}');`,
      sqlMovimientoDeCobro('last_insert_rowid()', ahora),
      ...sqlMovimientoStock({ productoId: p.id, tipo: 'salida', cantidad: cant, motivo: `Venta POS #${n}`, ahora }, { resta: cant }),
      'COMMIT;'].join('\n'))
    console.log('venta', numeroVenta(n), '· código', 'VTA' + String(n).padStart(6, '0'))
    break
  }
  case 'cierre': {
    // Lo que ve el cierre ciego de esta caja: solo sus cobros.
    console.log(JSON.stringify(await db.select(`SELECT COUNT(*) AS cobros, SUM(monto) AS total FROM cobros_caja WHERE dispositivo_uid = (SELECT dispositivo_uid FROM _sync_estado WHERE id = 1)`)),
      '· todas las cajas', JSON.stringify(await db.select('SELECT dispositivo_uid, COUNT(*) AS cobros, SUM(monto) AS total FROM cobros_caja GROUP BY dispositivo_uid')))
    break
  }
  case 'stock': {
    const p = (await db.select<any[]>('SELECT id, nombre, stock FROM productos WHERE nombre LIKE ?', [args[0] + '%']))[0]
    const locales = JSON.parse((await db.select<any[]>('SELECT locales FROM _sync_estado WHERE id = 1'))[0].locales ?? '[]') as { id: string; nombre: string }[]
    const sl = await db.select<any[]>('SELECT local_id, cantidad FROM stock_locales WHERE producto_id = ?', [p.id])
    const porLocal = Object.fromEntries(locales.map(l => [l.nombre, sl.find(x => x.local_id === l.id)?.cantidad ?? 0]))
    const negativos = (await db.select<any[]>(`SELECT COUNT(*) AS n FROM productos WHERE tipo = 'simple' AND stock < 0`))[0].n
    console.log(JSON.stringify({ producto: p.nombre, stock_aca: p.stock, todos_los_locales: porLocal, total: sl.reduce((s, x) => s + x.cantidad, 0), alerta_negativos: negativos }))
    break
  }
  case 'traspasar': {
    const p = (await db.select<any[]>('SELECT id FROM productos WHERE nombre LIKE ?', [args[0] + '%']))[0]
    const cant = Number(args[1])
    const e = (await db.select<any[]>('SELECT local_id, locales FROM _sync_estado WHERE id = 1'))[0]
    const destino = (JSON.parse(e.locales) as { id: string; nombre: string }[]).find(l => l.nombre === args[2])!
    await db.execute(['BEGIN;',
      `INSERT INTO traspasos_stock (producto_id, cantidad, local_origen, local_destino, nota, estado, enviado_por, creado_en) VALUES (${p.id}, ${cant}, '${e.local_id}', '${destino.id}', 'Prueba 37', 'en_camino', 'Prueba', '${ahora}');`,
      ...sqlMovimientoStock({ productoId: p.id, tipo: 'salida', cantidad: cant, motivo: `Traspaso a ${destino.nombre}`, referenciaId: '(SELECT MAX(id) FROM traspasos_stock)', ahora }, { resta: cant }),
      'COMMIT;'].join('\n'))
    console.log('traspaso enviado a', destino.nombre)
    break
  }
  case 'recibir': {
    const e = (await db.select<any[]>('SELECT local_id FROM _sync_estado WHERE id = 1'))[0]
    const t = (await db.select<any[]>(`SELECT * FROM traspasos_stock WHERE estado = 'en_camino' AND local_destino = ? ORDER BY id LIMIT 1`, [e.local_id]))[0]
    if (!t) { console.log('no hay nada en camino a este local'); break }
    const llego = Number(args[0]), falta = t.cantidad - llego
    const s = [...sqlMovimientoStock({ productoId: t.producto_id, tipo: 'entrada', cantidad: llego, motivo: 'Traspaso desde Local Centro', referenciaId: String(t.id), ahora, uid: `${t.uid}-e` }, { suma: llego })]
    if (falta > 0) s.push(sqlInsertarMovimiento({ productoId: t.producto_id, tipo: 'salida', cantidad: falta, motivo: 'Faltante de traspaso desde Local Centro', referenciaId: String(t.id), ahora, uid: `${t.uid}-f` }, { suma: 0 }))
    s.push(`UPDATE traspasos_stock SET estado = 'recibido', cantidad_recibida = ${llego}, recibido_por = 'Prueba', recibido_en = '${ahora}' WHERE id = ${t.id};`)
    await db.execute(['BEGIN;', ...s, 'COMMIT;'].join('\n'))
    console.log('recibido', llego, '· faltante', falta)
    break
  }
  case 'devolver': {
    // Busca la venta en todas las cajas; el stock vuelve a ESTE local y el dinero sale de ESTA caja.
    const v = (await db.select<any[]>(`SELECT v.id, v.numero, v.dispositivo_uid FROM ventas_pos v WHERE ${SQL_VENTA_POR_NUMERO}`, paramsVentaPorNumero(Number(args[0]))))[0]
    if (!v) { console.log('no encontré la venta', args[0]); break }
    const it = (await db.select<any[]>('SELECT producto_id, nombre, precio_unitario, cantidad FROM items_venta_pos WHERE venta_id = ?', [v.id]))[0]
    const cant = Number(args[1]), total = it.precio_unitario * cant
    const n = await proximoNumero(db, 'devoluciones')
    const idDev = `(SELECT MAX(id) FROM devoluciones WHERE numero = ${n})`
    await db.execute(['BEGIN;',
      `INSERT INTO devoluciones (numero, tipo, venta_pos_id, motivo, total_devuelto, procesado_por, fecha, creado_en, resolucion, forma_devolucion) VALUES (${n}, 'pos', ${v.id}, 'Prueba 37', ${total}, 'Prueba', '${ahora}', '${ahora}', 'dinero', 'efectivo');`,
      `INSERT INTO items_devolucion (devolucion_id, producto_id, nombre, cantidad_original, cantidad_devuelta, precio_unitario, subtotal_devuelto, vuelve_stock) VALUES (${idDev}, ${it.producto_id}, '${it.nombre}', ${it.cantidad}, ${cant}, ${it.precio_unitario}, ${total}, 1);`,
      `INSERT INTO cobros_caja (fecha, monto, forma_pago, concepto, devolucion_id, creado_en) VALUES ('${ahora}', ${-total}, 'efectivo', 'Devolución #${n}', ${idDev}, '${ahora}');`,
      ...sqlMovimientoStock({ productoId: it.producto_id, tipo: 'entrada', cantidad: cant, motivo: `Devolución #${n}`, ahora }, { suma: cant }),
      'COMMIT;'].join('\n'))
    console.log('devolución de la venta', numeroVenta(v.numero), '(caja de origen', v.dispositivo_uid.slice(0, 8) + ')')
    break
  }
  case 'gasto': {
    const monto = Math.round(Number(args[0]) * 100)
    const info = await useAlcanceStore.getState().cargar()
    const lg = !args[1] ? null : args[1] === 'general' ? 'general' : info.locales.find(l => l.nombre === args[1])!.id
    await db.execute(['BEGIN;',
      `INSERT INTO gastos_operativos (fecha, monto, categoria, descripcion, creado_en, local_gasto) VALUES ('${ahora}', ${monto}, 'Servicios', 'Prueba 38', '${ahora}', ${lg ? `'${lg}'` : 'NULL'});`,
      sqlMovimientoDeGasto('last_insert_rowid()', ahora), 'COMMIT;'].join('\n'))
    console.log('gasto', $(monto), lg ?? 'de este local')
    break
  }
  case 'cerrar': {
    // Cierre ciego de esta caja: esperado = el efectivo de sus cobros de hoy; contado = esperado + diferencia.
    const hoy = ahora.slice(0, 10)
    const esp = (await db.select<any[]>(`SELECT COALESCE(SUM(monto), 0) AS s FROM cobros_caja WHERE forma_pago = 'efectivo' AND substr(fecha, 1, 10) = ? AND dispositivo_uid = (SELECT dispositivo_uid FROM _sync_estado WHERE id = 1)`, [hoy]))[0].s
    const dif = Math.round(Number(args[0] ?? 0) * 100)
    await db.execute(`INSERT INTO cierres_caja (fecha, total_efectivo, cerrado_por, creado_en, efectivo_esperado, efectivo_contado, diferencia_efectivo, dispositivo_uid, local_id)
      SELECT ?, ?, 'Cajero ' || COALESCE(nro_caja, ''), ?, ?, ?, ?, dispositivo_uid, local_id FROM _sync_estado WHERE id = 1`, [hoy, esp, ahora, esp, esp + dif, dif])
    console.log('cierre: esperado', $(esp), '· contado', $(esp + dif), '· diferencia', $(dif))
    break
  }
  case 'finanzas': {
    const hoy = ahora.slice(0, 10)
    const r = await resumenFinanzas(hoy, hoy, undefined, await alcanceDe(args.join(' ')))
    console.log(JSON.stringify({ alcance: args.join(' '), ventas: $(r.ventas), comisiones: $(r.comisiones), gastos: $(r.gastos), resultado: $(r.resultado), generales_aparte: $(r.gastosGenerales) }))
    break
  }
  case 'mirar': {
    useAuthGlobalStore.setState({ usuario: { esAdminGeneral: true } as any })
    const mes = ahora.slice(0, 7)
    console.log('CIERRES', JSON.stringify((await cierresDeTodas(mes, { tipo: 'todos' })).map(c => `${c.local} · ${c.caja} · ${c.cajero} · esp ${$(c.esperado)} · cont ${$(c.contado)} · dif ${$(c.diferencia)}`)))
    const ef = await efectivoPorCaja({ tipo: 'todos' })
    console.log('EFECTIVO', JSON.stringify(ef.cajas.map(c => `${c.nombre} (${c.local}) ${$(c.saldo)}`)), 'total', $(ef.total))
    console.log('PARA MIRAR', JSON.stringify((await paraMirar({ tipo: 'todos' })).map(a => a.texto)))
    break
  }
  case 'cajero': {
    // Un Cajero (no dueño) pide otro local: el filtro se fuerza a su local.
    await useAlcanceStore.getState().cargar()
    useAuthGlobalStore.setState({ usuario: { esAdminGeneral: false } as any })
    useAlcanceStore.getState().elegir('reportes', await alcanceDe(args.join(' ')))
    const filtro = await filtroAlcance('reportes')
    const pedido = await alcanceDe(args.join(' '))
    const delPedido = (await db.select<any[]>(`SELECT COUNT(*) AS n FROM ventas_pos WHERE local_id = ? AND ${filtro}`, [pedido.tipo === 'todos' ? '' : pedido.localId]))[0].n
    const propias = (await db.select<any[]>(`SELECT COUNT(*) AS n FROM ventas_pos WHERE ${filtro}`))[0].n
    console.log(JSON.stringify({ pidio: args.join(' '), alcance_efectivo: alcanceEfectivo('reportes'), filtro, ventas_del_local_pedido: delPedido, ventas_que_ve: propias }))
    break
  }
  case 'pdf': {
    useAuthGlobalStore.setState({ usuario: { esAdminGeneral: true } as any })
    await useAlcanceStore.getState().cargar()
    useAlcanceStore.getState().elegir('finanzas', await alcanceDe(args.join(' ')))
    const hoy = ahora.slice(0, 10)
    const r = await resumenFinanzas(hoy, hoy, undefined, alcanceEfectivo('finanzas'))
    console.log(JSON.stringify({ encabezado_pdf: alcanceParaEncabezado('finanzas'), resultado: $(r.resultado), ventas: $(r.ventas) }))
    break
  }
  case 'dispositivos': {
    const c = conf()
    const l = await post('dispositivos', { accion: 'listar', token: c.token, id_equipo: c.id })
    if (!l.ok) { console.log('error', l.error); break }
    for (const d of l.dispositivos) console.log(JSON.stringify({ alias: d.alias, local: l.locales.find((x: any) => x.id === d.local_id)?.nombre, es_esta: d.es_esta, config_en: d.config_en }))
    break
  }
  case 'publicar':
  case 'copiar': {
    const c = conf()
    const op = Object.fromEntries(args.filter(a => a.includes('=')).map(a => [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)]))
    const monitores: MonitorFoto[] = [{ clave: 'PRINCIPAL|1366x768', x: 0, y: 0, ancho: 1366, alto: 768, principal: true }]
    if (op.extra) { const [w, h] = (op.extra.split('|')[1] ?? '1920x1080').split('x').map(Number); monitores.push({ clave: op.extra, x: 1366, y: 0, ancho: w, alto: h, principal: false }) }
    const l = await post('dispositivos', { accion: 'listar', token: c.token, id_equipo: c.id })
    if (!l.ok) { console.log('error', l.error); break }
    const yo = l.dispositivos.find((d: any) => d.es_esta)
    if (comando === 'publicar') {
      const foto = await leerFoto(db, { version: '3.9.1', localId: yo?.local_id ?? null, monitores })
      const r = await post('dispositivos', { accion: 'subir_config', datos: foto, version_app: foto.version, token: c.token, id_equipo: c.id })
      console.log('publicar', r.ok ? 'ok' : r.error, '·', Object.keys(foto.valores).length, 'ajustes')
      break
    }
    const origen = l.dispositivos.find((d: any) => d.alias === args[0])
    if (!origen) { console.log('no encontré la PC', args[0]); break }
    const r = await post('dispositivos', { accion: 'leer_config', id: origen.id, token: c.token, id_equipo: c.id })
    if (!r.ok) { console.log('leer_config', r.error); break }
    const prep = await prepararCopia(db, r.datos, {
      localId: yo?.local_id ?? null, locales: l.locales, impresoras: (op.impresoras ?? '').split(',').filter(Boolean), monitores,
      existeCarpeta: async () => false,
    })
    const cambios = cambiosDe(prep, op.impresora ? { impresora: op.impresora } : {})
    console.log(JSON.stringify({ origen: args[0], subida: r.actualizado_en, desconocidos: prep.desconocidos.length, elecciones: prep.elecciones.map(e => `${e.titulo}: ${e.opciones.map(o => o.texto).join(' / ')}`), resueltas: prep.resueltas, avisos: prep.avisos }))
    console.log('cambios', JSON.stringify(cambios.map(x => `${x.ajuste.nombre}: ${JSON.stringify(x.antes)} → ${JSON.stringify(x.despues)}`)))
    try {
      await aplicarCopia(db, cambios, { origen: `${args[0]} · ${l.locales.find((x: any) => x.id === origen.local_id)?.nombre ?? ''}`, dni: c.dni, pin: op.pin ?? '', verificar: async (_d, pin) => pin === (process.env.VELORA_PIN ?? '1234') })
      console.log('aplicado', cambios.length)
    } catch (e) { console.log('no se aplicó:', (e as Error).message) }
    break
  }
  case 'deshacer': { console.log('deshacer', await deshacerCopia(db)); break }
  case 'estado': { console.log(JSON.stringify(await db.select('SELECT dispositivo_uid, local_id, nro_caja, stock_inicial, inicializado FROM _sync_estado'))); break }
  case 'sql': { await db.execute(args[0]); console.log('ok'); break }
  case 'json': { console.log(JSON.stringify(await db.select(args[0]))); break }
  case 'post': { const c = conf(); console.log(JSON.stringify(await post(args[0], { ...JSON.parse(args[1]), token: c.token, id_equipo: c.id }))); break }
  default: console.log('comando desconocido', comando, existsSync(carpeta))
}
db.cerrar(); master.cerrar()
