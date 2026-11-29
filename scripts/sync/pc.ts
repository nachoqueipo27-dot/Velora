// Simula una PC de Velora para probar la sincronización con Supabase (solo desarrollo).
//   node --no-warnings scripts/sync/correr.mjs scripts/sync/pc.ts <carpeta> <comando> [args]
// Variables: VELORA_CLAVE_PRUEBA (clave de una licencia multi-local de prueba), VELORA_PIN_HASH
// (hash bcrypt del PIN del dueño de prueba), SIN_INTERNET=1 (simula estar sin conexión).
// Comandos: init <idSemilla> <dni> · activar <local> · seed · sync · unirse · contar · sql "<sql>" · json "<sql>"
import { mkdirSync, readFileSync, writeFileSync, copyFileSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { prepararMaster } from '../../src/db/master'
import { TABLAS_SYNC } from '../../src/sync/esquema'
import { configurarSync, confirmarUnion, sincronizar, useSyncStore, contarPendientes } from '../../src/sync/motor'
import { hayDisparadores } from '../../src/sync/disparadores'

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
  case 'sql': { await db.execute(args[0]); console.log('ok'); break }
  case 'json': { console.log(JSON.stringify(await db.select(args[0]))); break }
  case 'post': { const c = conf(); console.log(JSON.stringify(await post(args[0], { ...JSON.parse(args[1]), token: c.token, id_equipo: c.id }))); break }
  default: console.log('comando desconocido', comando, existsSync(carpeta))
}
db.cerrar(); master.cerrar()
