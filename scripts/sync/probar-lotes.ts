// Cuánto sube cada pedido de la sincronización, contra un servidor que rechaza más de 500 filas (62):
//  1. 500 cambios y 1 usuario: antes iban 501 en un pedido, «datos_invalidos», y quedaba trabada para siempre.
//  2. Una fila borrada y vuelta a crear (con el mismo id) ocupa dos lugares: tampoco se pasa.
import { readFileSync } from 'node:fs'
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { ejecutar, instalarDisparadores } from '../../src/sync/disparadores'
import { configurarSync, contarPendientes, sincronizar, useSyncStore } from '../../src/sync/motor'

const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }
const TOPE = Number(/const MAX_SUBIR = (\d+)/.exec(readFileSync('supabase/functions/sync/index.ts', 'utf8'))?.[1])
ok(TOPE === 500, 'el servidor acepta hasta 500 filas por pedido')

const base = abrirBase(':memory:'), master = abrirBase(':memory:')
;(globalThis as any).__baseVelora = base
await prepararBase(base as any)
await master.execute(`CREATE TABLE usuarios_master (id INTEGER PRIMARY KEY, nombre TEXT, password TEXT, rol TEXT, dni TEXT, es_local INTEGER, creado_en TEXT)`)
for (const c of (await import('../../src/sync/esquema')).USUARIOS_MASTER.columnas) await master.execute(`ALTER TABLE usuarios_master ADD COLUMN ${c} TEXT`).catch(() => {})
const usuario = (dni: string) => master.execute('INSERT INTO usuarios_master (nombre, password, rol, dni, es_local) VALUES (?, ?, ?, ?, 0)', ['Usuario de prueba', 'x', 'admin_master', dni])
await base.execute(`UPDATE _sync_estado SET dispositivo_uid = 'caja-1', local_id = 'centro', inicializado = 1 WHERE id = 1`)
await instalarDisparadores(base)

let pedidos: { filas: number; usuarios: number }[] = []
const servidor = new Map<string, boolean>()
let version = 0
configurarSync({
  db: async () => base as any, master: async () => master as any, backup: async () => true, alDesvincular: async () => {}, alCambiarPlan: async () => {},
  llamar: async (_f, c: any) => {
    const subir = (c.subir ?? []) as { tabla: string; uid: string; borrado: boolean }[]
    pedidos.push({ filas: subir.length, usuarios: subir.filter(f => f.tabla === 'usuarios_master').length })
    if (subir.length > TOPE) return { ok: false, error: 'datos_invalidos' }
    for (const f of subir) servidor.set(`${f.tabla}:${f.uid}`, !f.borrado)
    version += subir.length
    return { ok: true, local_id: 'centro', yo: { equipo: 'caja-1', nro_caja: 1 }, cajas: [], filas: [], cursor_nuevo: version, hay_mas: false, hay_datos: true }
  },
})
const clientes = (desde: number, n: number) => ejecutar(base, ['BEGIN;',
  ...Array.from({ length: n }, (_, i) => `INSERT INTO clientes (nombre, creado_en, actualizado_en) VALUES ('Cliente ${desde + i}', 'x', 'x');`), 'COMMIT;'])

// ── 1. 500 + 1 usuario ────────────────────────────────────────────────────────
await sincronizar() // lo que trae una base nueva
await usuario('20111222')
await clientes(0, 500)
ok(await contarPendientes(base) === 500, '1. hay 500 cambios y 1 usuario nuevo para subir')
pedidos = []
await sincronizar()
ok(useSyncStore.getState().fase === 'ok', `1. sincroniza sin error (${useSyncStore.getState().error ?? 'ok'})`)
ok(pedidos[0].filas === 500 && pedidos[0].usuarios === 1 && pedidos[1].filas === 1, '1. el primer pedido lleva 499 cambios y el usuario; el que falta va en el segundo')
ok(await contarPendientes(base) === 0, '1. no queda nada sin subir')
ok([...servidor.keys()].filter(k => k.startsWith('clientes:')).length === 500 && [...servidor.keys()].some(k => k.startsWith('usuarios_master:')), '1. el servidor tiene los 500 clientes y el usuario')

// ── 2. Borradas y vueltas a crear ─────────────────────────────────────────────
await clientes(500, 499)
const [{ id }] = await base.select<{ id: number }[]>('SELECT MAX(id) AS id FROM clientes')
await sincronizar()
await ejecutar(base, ['BEGIN;', 'UPDATE clientes SET nombre = nombre || \' *\' WHERE id < ' + (id - 498) + ';',
  `DELETE FROM clientes WHERE id = ${id};`, `INSERT INTO clientes (id, nombre, creado_en, actualizado_en) VALUES (${id}, 'De nuevo', 'x', 'x');`, 'COMMIT;'])
await master.execute("UPDATE usuarios_master SET nombre = 'Otro nombre'")
pedidos = []
await sincronizar()
ok(useSyncStore.getState().fase === 'ok' && pedidos.every(p => p.filas <= TOPE) && await contarPendientes(base) === 0, '2. con una fila borrada y vuelta a crear tampoco se pasa, y sube todo')

console.log('\nLotes de la sincronización: todo OK')
