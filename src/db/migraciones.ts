import type Database from '@tauri-apps/plugin-sql'
import { getMasterDb } from './master'
import { CLAVE_POR_DEFECTO } from './claves'
import { hashPassword, esBcrypt, decodificarLegacy } from '../lib/crypto'
import { CUENTA_CAJA, sqlMovimientoDeCobro, sqlMovimientoDeGasto } from '../lib/finanzas/sql'
import { TABLAS_SYNC } from '../sync/esquema'
import { UUID_SQL } from '../sync/uid'

// Migraciones versionadas de velora.db.
//
// Cada migración corre UNA sola vez y queda registrada en `_migraciones`.
// Corren después de `respaldarSiCambioVersion()` (copia de las bases en backups/) y de
// `initSchema()`. Cada una es un único script SQL que va de BEGIN a COMMIT y que inserta
// su propia fila en `_migraciones` antes del COMMIT: o se aplica entera y queda marcada,
// o no se aplica nada.
//
// Por qué un solo execute: tauri-plugin-sql usa un pool de conexiones, así que un BEGIN,
// los UPDATE y el COMMIT mandados en llamadas separadas pueden caer en conexiones
// distintas y la transacción no protegería nada.
//
// Si una migración falla, la app NO arranca (getDb rechaza): el COMMIT nunca corrió, así
// que la base queda como estaba, la marca de versión no se actualiza y en el próximo
// inicio se vuelve a respaldar y a intentar.

export const MENSAJE_ERROR_MIGRACION =
  'No se pudo actualizar la base. Tus datos están a salvo en backups/. Contactá a soporte.'

export class ErrorMigracion extends Error {
  readonly migracion: string
  readonly causa: unknown
  constructor(migracion: string, causa: unknown) {
    super(MENSAJE_ERROR_MIGRACION)
    this.name = 'ErrorMigracion'
    this.migracion = migracion
    this.causa = causa
  }
}

interface Migracion {
  id: string
  /** Script completo BEGIN … COMMIT. `ahora` es ISO (sin comillas). */
  sql: (ahora: string, db: Database) => string | Promise<string>
  /** Paso previo fuera de la base (idempotente); corre también en instalaciones nuevas. */
  antes?: () => void
}

const MIGRACIONES: Migracion[] = [
  { id: '2026_12_centavos', sql: sqlCentavos },
  { id: '2026_12_hash_claves', sql: sqlHashClaves, antes: limpiarClavesLocalStorage },
  { id: '2026_12_codigos', sql: sqlCodigos },
  { id: '2026_12_recepcion', sql: sqlRecepcion },
  { id: '2026_12_finanzas', sql: sqlFinanzas },
  { id: '2026_12_roles_pin', sql: sqlRolesPin },
  { id: '2026_12_sync', sql: sqlSync },
  { id: '2026_12_cajas', sql: sqlCajas },
  { id: '2026_12_turnos_locales', sql: sqlTurnosLocales },
  { id: '2026_12_paquetes_precio', sql: sqlPaquetesPrecio },
  { id: '2026_12_reservas_online', sql: sqlReservasOnline },
  { id: '2026_12_catalogo_online', sql: sqlCatalogoOnline },
  { id: '2026_12_pedidos_online', sql: sqlPedidosOnline },
  { id: '2026_12_gastronomia', sql: sqlGastronomia },
  { id: '2026_12_carta_online', sql: sqlCartaOnline },
  { id: '2026_12_salon_carta', sql: sqlSalonCarta },
  { id: '2026_12_carta_comandas', sql: sqlCartaComandas },
  { id: '2026_12_editor_carta', sql: sqlEditorCarta },
]

// ─── 2026_12_editor_carta ────────────────────────────────────────────────────
// 61: el editor de la carta. Columnas nuevas (no cambia ningún dato):
//  - categorias: el orden en la carta (NULL = sin ordenar: alfabético, como hasta ahora) y el nombre en inglés;
//  - productos: el orden dentro de su categoría (igual) y si descuenta stock (1: todos los que ya
//    estaban siguen igual; los platos nuevos del editor nacen en 0);
//  - locales_compartir: `valor`, para lo que un local comparte entre sus cajas (la carta publicada, el rubro).
// Solo agrega las que faltan.
const COLUMNAS_EDITOR_CARTA: [tabla: string, columna: string, tipo: string][] = [
  ['categorias', 'orden_carta', 'INTEGER'],
  ['categorias', 'nombre_en', 'TEXT'],
  ['productos', 'orden_carta', 'INTEGER'],
  ['productos', 'controla_stock', 'INTEGER DEFAULT 1'],
  ['locales_compartir', 'valor', 'TEXT'],
]
async function sqlEditorCarta(ahora: string, db: Database): Promise<string> {
  const s: string[] = ['BEGIN;']
  for (const [tabla, columna, tipo] of COLUMNAS_EDITOR_CARTA) {
    const cols = await db.select<{ name: string }[]>(`PRAGMA table_info(${tabla})`)
    if (!cols.some(c => c.name === columna)) s.push(`ALTER TABLE ${tabla} ADD COLUMN ${columna} ${tipo};`)
  }
  s.push(`INSERT INTO _migraciones (id, aplicada_en) VALUES ('2026_12_editor_carta', '${ahora}');`, 'COMMIT;')
  return s.join('\n')
}

// ─── 2026_12_carta_comandas ──────────────────────────────────────────────────
// 58: comandas en vivo. La tabla carta_comandas la crea initSchema (nueva, sin datos; también acá,
// por las dudas). Las comandas de Supabase se crearon antes de esta versión, con cambios que el
// cursor del salón ya pasó: el cursor vuelve a 0 para traerlas (la primera vuelta no suena ni
// imprime nada: es la "primera vez" de salon.ts; con `recargar`, las mesas por limpiar siguen así).
// No cambia ningún otro dato.
async function sqlCartaComandas(ahora: string): Promise<string> {
  return [
    'BEGIN;',
    `CREATE TABLE IF NOT EXISTS carta_comandas (id TEXT PRIMARY KEY, sesion_id TEXT NOT NULL, ronda_id TEXT NOT NULL, estacion TEXT NOT NULL, estado TEXT NOT NULL, datos TEXT NOT NULL, pedida_en TEXT);`,
    `UPDATE configuracion SET valor = json_set(valor, '$.cursor', 0, '$.recargar', json('true')) WHERE clave = 'carta_online' AND json_valid(valor);`,
    `INSERT INTO _migraciones (id, aplicada_en) VALUES ('2026_12_carta_comandas', '${ahora}');`,
    'COMMIT;',
  ].join('\n')
}

// ─── 2026_12_salon_carta ─────────────────────────────────────────────────────
// 55: el salón en vivo. Columnas nuevas (no cambia ningún dato):
//  - ventas_pos: la mesa de la carta (sesión de Supabase) que se cobró con la venta;
//  - cobros_caja: si el cobro es una propina (no es de la venta: va al mozo o al turno).
// Las tablas carta_sesiones, carta_rondas, carta_avisos y carta_pagos las crea initSchema (nuevas,
// sin datos). Solo agrega las columnas que faltan.
const COLUMNAS_SALON: [tabla: string, columna: string, tipo: string][] = [
  ['ventas_pos', 'carta_sesion_id', 'TEXT'],
  ['cobros_caja', 'propina', 'INTEGER DEFAULT 0'],
]
async function sqlSalonCarta(ahora: string, db: Database): Promise<string> {
  const s: string[] = ['BEGIN;']
  for (const [tabla, columna, tipo] of COLUMNAS_SALON) {
    const cols = await db.select<{ name: string }[]>(`PRAGMA table_info(${tabla})`)
    if (!cols.some(c => c.name === columna)) s.push(`ALTER TABLE ${tabla} ADD COLUMN ${columna} ${tipo};`)
  }
  s.push(`INSERT INTO _migraciones (id, aplicada_en) VALUES ('2026_12_salon_carta', '${ahora}');`, 'COMMIT;')
  return s.join('\n')
}

// ─── 2026_12_carta_online ────────────────────────────────────────────────────
// 54: carta online. Columnas nuevas (no cambia ningún dato):
//  - categorias: si está en la carta (de fábrica, no) y en qué turnos se ofrece (JSON, vacío = siempre);
//  - productos: si está en la carta dentro de su categoría (de fábrica, sí), el nombre y la
//    descripción en inglés, el orden en "Sugerencias del día" con su fecha, y si está agotado;
//  - mesas: cuándo y cómo se imprimió su QR.
// Solo agrega las que faltan.
const COLUMNAS_CARTA: [tabla: string, columna: string, tipo: string][] = [
  ['categorias', 'en_carta', 'INTEGER DEFAULT 0'],
  ['categorias', 'turnos_carta', 'TEXT'],
  ['productos', 'en_carta', 'INTEGER DEFAULT 1'],
  ['productos', 'nombre_en', 'TEXT'],
  ['productos', 'descripcion_en', 'TEXT'],
  ['productos', 'sugerido_hoy', 'INTEGER'],
  ['productos', 'sugerido_fecha', 'TEXT'],
  ['productos', 'agotado_carta', 'INTEGER DEFAULT 0'],
  ['mesas', 'qr_impreso_en', 'TEXT'],
  ['mesas', 'qr_formato', 'TEXT'],
]
async function sqlCartaOnline(ahora: string, db: Database): Promise<string> {
  const s: string[] = ['BEGIN;']
  for (const [tabla, columna, tipo] of COLUMNAS_CARTA) {
    const cols = await db.select<{ name: string }[]>(`PRAGMA table_info(${tabla})`)
    if (!cols.some(c => c.name === columna)) s.push(`ALTER TABLE ${tabla} ADD COLUMN ${columna} ${tipo};`)
  }
  s.push(`INSERT INTO _migraciones (id, aplicada_en) VALUES ('2026_12_carta_online', '${ahora}');`, 'COMMIT;')
  return s.join('\n')
}

// ─── 2026_12_gastronomia ─────────────────────────────────────────────────────
// 53: gastronomía, la base. Columnas nuevas (no cambia ningún dato):
//  - empleados: si atiende mesas (de fábrica, no);
//  - productos: el sector (cocina o barra; NULL = cocina) y las etiquetas de dieta (JSON).
// Las tablas salones, mesas, opciones_grupos, opciones y producto_opciones_grupos las crea
// initSchema (son nuevas, sin datos). Solo agrega las columnas que faltan.
const COLUMNAS_GASTRONOMIA: [tabla: string, columna: string, tipo: string][] = [
  ['empleados', 'mozo', 'INTEGER DEFAULT 0'],
  ['productos', 'sector', 'TEXT'],
  ['productos', 'etiquetas_online', 'TEXT'],
]
async function sqlGastronomia(ahora: string, db: Database): Promise<string> {
  const s: string[] = ['BEGIN;']
  for (const [tabla, columna, tipo] of COLUMNAS_GASTRONOMIA) {
    const cols = await db.select<{ name: string }[]>(`PRAGMA table_info(${tabla})`)
    if (!cols.some(c => c.name === columna)) s.push(`ALTER TABLE ${tabla} ADD COLUMN ${columna} ${tipo};`)
  }
  s.push(`INSERT INTO _migraciones (id, aplicada_en) VALUES ('2026_12_gastronomia', '${ahora}');`, 'COMMIT;')
  return s.join('\n')
}

// ─── 2026_12_pedidos_online ──────────────────────────────────────────────────
// 52: pedidos online. Agrega ventas_pos.pedido_online_id (el pedido que se pasó a esa venta) si
// falta. No cambia ningún dato. La tabla pedidos_online la crea initSchema (es nueva, sin datos).
async function sqlPedidosOnline(ahora: string, db: Database): Promise<string> {
  const s: string[] = ['BEGIN;']
  const cols = await db.select<{ name: string }[]>('PRAGMA table_info(ventas_pos)')
  if (!cols.some(c => c.name === 'pedido_online_id')) s.push('ALTER TABLE ventas_pos ADD COLUMN pedido_online_id TEXT;')
  s.push(`INSERT INTO _migraciones (id, aplicada_en) VALUES ('2026_12_pedidos_online', '${ahora}');`, 'COMMIT;')
  return s.join('\n')
}

// ─── 2026_12_catalogo_online ─────────────────────────────────────────────────
// 51: catálogo online y mayorista. Columnas nuevas (no cambia ningún dato):
//  - categorias y productos: si se publican en el catálogo (de fábrica, sí);
//  - productos: su lugar en el carrusel de destacados (NULL = no está);
//  - listas_precio: "ven solo estos productos" y para quién es.
// La tabla fotos_online la crea initSchema (es nueva, sin datos). Solo agrega las que faltan.
const COLUMNAS_CATALOGO: [tabla: string, columna: string, tipo: string][] = [
  ['categorias', 'en_catalogo', 'INTEGER DEFAULT 1'],
  ['productos', 'en_catalogo', 'INTEGER DEFAULT 1'],
  ['productos', 'destacado_online', 'INTEGER'],
  ['listas_precio', 'solo_estos', 'INTEGER DEFAULT 0'],
  ['listas_precio', 'para_quien', 'TEXT'],
]
async function sqlCatalogoOnline(ahora: string, db: Database): Promise<string> {
  const s: string[] = ['BEGIN;']
  for (const [tabla, columna, tipo] of COLUMNAS_CATALOGO) {
    const cols = await db.select<{ name: string }[]>(`PRAGMA table_info(${tabla})`)
    if (!cols.some(c => c.name === columna)) s.push(`ALTER TABLE ${tabla} ADD COLUMN ${columna} ${tipo};`)
  }
  s.push(`INSERT INTO _migraciones (id, aplicada_en) VALUES ('2026_12_catalogo_online', '${ahora}');`, 'COMMIT;')
  return s.join('\n')
}

// ─── 2026_12_reservas_online ─────────────────────────────────────────────────
// 48: reservas online. Columnas nuevas (no cambia ningún dato):
//  - empleados: la foto y el rol que se ven en la página, y si se muestra (de fábrica, sí);
//  - productos (servicios): descripción para la web, si se reserva online (de fábrica, sí) y
//    "Lo más pedido";
//  - citas: el id de la reserva online que creó el turno.
// Solo agrega las que faltan (una base nueva ya nace con ellas).
const COLUMNAS_RESERVAS: [tabla: string, columna: string, tipo: string][] = [
  ['empleados', 'foto_url', 'TEXT'],
  ['empleados', 'rol_publico', 'TEXT'],
  ['empleados', 'mostrar_online', 'INTEGER DEFAULT 1'],
  ['productos', 'descripcion_online', 'TEXT'],
  ['productos', 'reserva_online', 'INTEGER DEFAULT 1'],
  ['productos', 'popular_online', 'INTEGER DEFAULT 0'],
  ['citas', 'reserva_online_id', 'TEXT'],
]
async function sqlReservasOnline(ahora: string, db: Database): Promise<string> {
  const s: string[] = ['BEGIN;']
  for (const [tabla, columna, tipo] of COLUMNAS_RESERVAS) {
    const cols = await db.select<{ name: string }[]>(`PRAGMA table_info(${tabla})`)
    if (!cols.some(c => c.name === columna)) s.push(`ALTER TABLE ${tabla} ADD COLUMN ${columna} ${tipo};`)
  }
  s.push(`INSERT INTO _migraciones (id, aplicada_en) VALUES ('2026_12_reservas_online', '${ahora}');`, 'COMMIT;')
  return s.join('\n')
}

// ─── 2026_12_paquetes_precio ─────────────────────────────────────────────────
// 39d: el paquete vendido guarda el precio cobrado de verdad. Hasta acá quedaba el subtotal del
// ítem (ya con su descuento y su promoción) sin el descuento de toda la venta. Los vendidos en una
// venta con descuento (general, cupón o promoción del medio de pago: ventas_pos.descuento > 0) se
// recalculan desde la venta (así da lo mismo en todas las PCs, aunque ya haya llegado de otra):
// precio = subtotal del ítem × total ÷ subtotal de la venta, por unidad; valor por sesión = precio ÷
// sesiones. Las sesiones ya usadas y sus comisiones quedan como estaban. Los demás no cambian.
const PAQUETE_CON_DESCUENTO = `FROM items_venta_pos i JOIN ventas_pos v ON v.id = i.venta_id
   WHERE i.venta_id = paquetes_cliente.venta_pos_id AND i.producto_id = paquetes_cliente.producto_id AND i.tipo_item = 'paquete'
     AND COALESCE(v.descuento, 0) > 0 AND v.subtotal > 0`
function sqlPaquetesPrecio(ahora: string): string {
  return [
    'BEGIN;',
    `INSERT INTO historial_actividad (usuario, modulo, accion, detalle, fecha, creado_en)
      SELECT 'Sistema', 'Sistema', 'Recalculó el precio de los paquetes vendidos con descuento',
        'Migración 2026_12_paquetes_precio. Paquetes recalculados (vendidos en una venta con descuento): '
        || (SELECT COUNT(*) FROM paquetes_cliente WHERE EXISTS (SELECT 1 ${PAQUETE_CON_DESCUENTO})) || ' de '
        || (SELECT COUNT(*) FROM paquetes_cliente) || '. Las sesiones ya usadas quedaron como estaban.',
        '${ahora}', '${ahora}';`,
    `UPDATE paquetes_cliente SET precio = (SELECT CAST(ROUND(ROUND(CAST(i.subtotal AS REAL) * v.total_final / v.subtotal) / MAX(1, ROUND(i.cantidad))) AS INTEGER) ${PAQUETE_CON_DESCUENTO} LIMIT 1)
      WHERE EXISTS (SELECT 1 ${PAQUETE_CON_DESCUENTO});`,
    `UPDATE paquetes_cliente SET valor_sesion = CAST(ROUND(CAST(precio AS REAL) / sesiones) AS INTEGER)
      WHERE sesiones > 0 AND EXISTS (SELECT 1 ${PAQUETE_CON_DESCUENTO});`,
    `INSERT INTO _migraciones (id, aplicada_en) VALUES ('2026_12_paquetes_precio', '${ahora}');`,
    'COMMIT;',
  ].join('\n')
}

// ─── 2026_12_turnos_locales ──────────────────────────────────────────────────
// 39d: los turnos viajan a todas las PCs (en 39b llegaban solo a las de su local).
//  - Si ya sincroniza, en el próximo ciclo vuelve a bajar SOLO los turnos (citas, sus servicios,
//    señas, lista de espera y bloqueos) de los otros locales, que antes no se aplicaban.
//  - Las fotos de la ficha que ya había: su registro (fotos_cliente, lo crea initSchema), para que
//    las otras PCs sepan que existen. El archivo sigue en esta PC.
function sqlTurnosLocales(ahora: string): string {
  return [
    'BEGIN;',
    `UPDATE _sync_estado SET rebajar = 'turnos' WHERE id = 1 AND inicializado = 1;`,
    `INSERT INTO fotos_cliente (cliente_id, cita_id, adjunto_id, etiqueta, creado_en, local_origen)
       SELECT a.entidad_id, a.cita_id, a.id, a.etiqueta, a.creado_en, (SELECT NULLIF(local_id, 'local') FROM _sync_estado WHERE id = 1)
         FROM adjuntos a WHERE a.entidad = 'cliente' AND a.tipo = 'imagen' AND NOT EXISTS (SELECT 1 FROM fotos_cliente f WHERE f.adjunto_id = a.id);`,
    `INSERT INTO _migraciones (id, aplicada_en) VALUES ('2026_12_turnos_locales', '${ahora}');`,
    'COMMIT;',
  ].join('\n')
}

// ─── 2026_12_cajas ───────────────────────────────────────────────────────────
// Multi-local (3.8.0): cada caja es suya. initSchema ya agregó dispositivo_uid y local_id (con
// 'local', esta PC) a las tablas de alcance 'dispositivo', delta a movimientos_stock y caja a ventas_pos.
//  - Cierres y aperturas viejos (dispositivo_uid sin valor por defecto): pasan a 'local'.
//  - delta de los movimientos de antes: entrada suma, salida resta; los ajustes (fijaban un valor)
//    quedan sin delta: el "Stock inicial" de multi-local cubre la diferencia.
//  - Si ya sincronizaba (3.7.0), vuelve a bajar todo: así las filas de otras cajas quedan con su
//    caja y su local (las propias pasan de 'local' a esta PC en la próxima sincronización).
//  - Configuración que guardaba ids de otra tabla: pasa a uid (no se rompe si una PC se suma y
//    cambian los ids). Hoy es 'etiquetas_reimprimir' (productos).
async function sqlCajas(ahora: string, db: Database): Promise<string> {
  const s: string[] = [
    'BEGIN;',
    `UPDATE cierres_caja SET dispositivo_uid = 'local' WHERE dispositivo_uid IS NULL;`,
    `UPDATE aperturas_caja SET dispositivo_uid = 'local' WHERE dispositivo_uid IS NULL;`,
    `UPDATE movimientos_stock SET delta = CASE tipo WHEN 'entrada' THEN cantidad WHEN 'salida' THEN -cantidad END WHERE delta IS NULL;`,
    `UPDATE _sync_estado SET cursor = 0 WHERE id = 1 AND inicializado = 1;`,
  ]
  const f = await db.select<{ valor: string }[]>(`SELECT valor FROM configuracion WHERE clave = 'etiquetas_reimprimir'`)
  let ids: number[] = []
  try { const v = f[0] ? JSON.parse(f[0].valor) : []; ids = Array.isArray(v) ? v.filter((x): x is number => Number.isInteger(x)) : [] } catch { ids = [] }
  if (f[0]) {
    for (const id of ids) s.push(`UPDATE productos SET uid = ${UUID_SQL} WHERE id = ${id} AND uid IS NULL;`)
    s.push(`UPDATE configuracion SET valor = (SELECT COALESCE(json_group_array(uid), '[]') FROM productos WHERE id IN (${ids.length ? ids.join(', ') : 'NULL'}) AND uid IS NOT NULL)
            WHERE clave = 'etiquetas_reimprimir';`)
  }
  s.push(`INSERT INTO _migraciones (id, aplicada_en) VALUES ('2026_12_cajas', '${ahora}');`, 'COMMIT;')
  return s.join('\n')
}

// ─── 2026_12_sync ────────────────────────────────────────────────────────────
// Sincronización multi-local (3.7.0). initSchema ya agregó las columnas uid y dispositivo_uid.
//  - Cierres y aperturas de caja: el UNIQUE de fecha pasa a ser por caja (dispositivo_uid + fecha),
//    porque las de otras cajas del local van a llegar con la misma fecha. SQLite no deja quitar un
//    UNIQUE con ALTER: se rehace la tabla con las mismas columnas y se copian las filas.
//  - uid para las filas que ya existían en las tablas que se sincronizan.
async function sqlSync(ahora: string, db: Database): Promise<string> {
  const s: string[] = ['BEGIN;']
  for (const t of ['cierres_caja', 'aperturas_caja']) {
    const f = await db.select<{ sql: string }[]>(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?`, [t])
    const crear = f[0]?.sql ?? ''
    if (!/fecha\s+TEXT\s+NOT\s+NULL\s+UNIQUE/i.test(crear)) continue
    const cols = (await db.select<{ name: string }[]>(`PRAGMA table_info(${t})`)).map(c => c.name).join(', ')
    const nueva = crear
      .replace(/fecha\s+TEXT\s+NOT\s+NULL\s+UNIQUE/i, 'fecha TEXT NOT NULL')
      .replace(new RegExp(`CREATE TABLE\\s+(IF NOT EXISTS\\s+)?"?${t}"?`, 'i'), `CREATE TABLE ${t}__nueva`)
    s.push(
      `${nueva};`,
      `INSERT INTO ${t}__nueva (${cols}) SELECT ${cols} FROM ${t};`,
      `DROP TABLE ${t};`,
      `ALTER TABLE ${t}__nueva RENAME TO ${t};`,
      `CREATE UNIQUE INDEX IF NOT EXISTS ux_${t}_fecha ON ${t}(ifnull(dispositivo_uid, ''), fecha);`,
      `CREATE UNIQUE INDEX IF NOT EXISTS ux_${t}_uid ON ${t}(uid);`,
    )
  }
  for (const t of TABLAS_SYNC) s.push(`UPDATE ${t} SET uid = ${UUID_SQL} WHERE uid IS NULL;`)
  s.push(`INSERT INTO _migraciones (id, aplicada_en) VALUES ('2026_12_sync', '${ahora}');`, 'COMMIT;')
  return s.join('\n')
}

// ─── 2026_12_roles_pin ───────────────────────────────────────────────────────
// Roles de 2.7.0: Supervisor → Encargado y Operario → Cajero (mismo id, solo el nombre, así
// los empleados y los permisos que ya configuró el comercio siguen igual) y el rol nuevo
// Técnico. Si el comercio ya tenía un rol con ese nombre, no se toca.
// El PIN de cada usuario vive en velora_master.db (db/pin.ts): no se puede sacar de las
// contraseñas guardadas (están con hash), así que se toma al ingresar.
function sqlRolesPin(ahora: string): string {
  return [
    'BEGIN;',
    `UPDATE roles SET nombre = 'Encargado' WHERE nombre = 'Supervisor' AND NOT EXISTS (SELECT 1 FROM roles WHERE nombre = 'Encargado');`,
    `UPDATE roles SET nombre = 'Cajero' WHERE nombre = 'Operario' AND NOT EXISTS (SELECT 1 FROM roles WHERE nombre = 'Cajero');`,
    `INSERT INTO roles (nombre, es_admin, creado_en) SELECT 'Técnico', 0, '${ahora}'
       WHERE NOT EXISTS (SELECT 1 FROM roles WHERE nombre IN ('Técnico', 'Tecnico', 'Técnica', 'Tecnica'));`,
    `INSERT INTO historial_actividad (usuario, modulo, accion, detalle, fecha, creado_en)
      VALUES ('Sistema', 'Sistema', 'Actualizó los roles', 'Migración 2026_12_roles_pin: Supervisor pasó a Encargado, Operario a Cajero y se agregó Técnico. Los permisos que el comercio ya había configurado quedaron igual.', '${ahora}', '${ahora}');`,
    `INSERT INTO _migraciones (id, aplicada_en) VALUES ('2026_12_roles_pin', '${ahora}');`,
    'COMMIT;',
  ].join('\n')
}

/** true si la base todavía no tiene tablas de negocio (hay que llamarla ANTES de initSchema). */
export async function esInstalacionNueva(db: Database): Promise<boolean> {
  const filas = await db.select<{ n: number }[]>(
    `SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'productos'`
  )
  return (filas[0]?.n ?? 0) === 0
}

/**
 * Aplica las migraciones pendientes. En una instalación nueva las tablas ya nacen con el
 * formato final, así que solo se marcan como aplicadas.
 * Lanza `ErrorMigracion` si alguna falla.
 */
export async function aplicarMigraciones(db: Database, instalacionNueva: boolean): Promise<void> {
  await db.execute(`CREATE TABLE IF NOT EXISTS _migraciones (id TEXT PRIMARY KEY, aplicada_en TEXT)`)
  const filas = await db.select<{ id: string }[]>('SELECT id FROM _migraciones')
  const aplicadas = new Set(filas.map(f => f.id))

  for (const m of MIGRACIONES) {
    if (aplicadas.has(m.id)) continue
    const ahora = new Date().toISOString()
    m.antes?.()

    if (instalacionNueva) {
      await db.execute('INSERT OR IGNORE INTO _migraciones (id, aplicada_en) VALUES (?, ?)', [m.id, ahora])
      continue
    }

    try {
      await db.execute(await m.sql(ahora, db))
    } catch (e) {
      console.error(`Falló la migración ${m.id}:`, e)
      // Si la conexión que falló quedó con la transacción abierta, se descarta igual al
      // cerrarse la app; este ROLLBACK es por las dudas y puede caer en otra conexión.
      try { await db.execute('ROLLBACK') } catch { /* no había transacción abierta en esta conexión */ }
      throw new ErrorMigracion(m.id, e)
    }
  }
}

// ─── 2026_12_centavos ────────────────────────────────────────────────────────
// Pasa todos los montos en pesos (REAL) a enteros en centavos (× 100, redondeado).
// No toca stock, cantidades, horas, porcentajes ni tipos de cambio.
// SQLite no cambia el tipo declarado de columnas existentes: en bases viejas la columna
// sigue diciendo REAL pero guarda enteros. No se recrean tablas.

/** Columnas que se convierten siempre. */
const COLUMNAS_PLATA: Record<string, string[]> = {
  productos:          ['precio', 'precio_costo'],
  ordenes_compra:     ['total'],
  items_orden_compra: ['precio_costo'],
  historial_precios:  ['precio_anterior', 'precio_nuevo'],
  presupuestos:       ['subtotal', 'total_final'],            // descuento: solo si es monto (abajo)
  items_presupuesto:  ['precio_unitario', 'descuento_item', 'subtotal'],
  ordenes_trabajo:    ['precio', 'total_final'],              // descuento: solo si es monto (abajo)
  ventas_pos:         ['subtotal', 'descuento', 'total_final'],
  items_venta_pos:    ['precio_unitario', 'subtotal'],        // descuento_item: solo si es monto (abajo)
  cobros_caja:        ['monto'],
  gastos_operativos:  ['monto'],
  cierres_caja:       ['total_efectivo', 'total_transferencia', 'total_tarjeta', 'total_ingresos', 'total_gastos', 'saldo_neto'],
  cierres_mes:        ['total_ingresos', 'total_gastos', 'margen_operativo'],
  devoluciones:       ['total_devuelto'],
  items_devolucion:   ['precio_unitario', 'subtotal_devuelto'],
}

const x100 = (col: string) => `${col} = CAST(ROUND(${col} * 100) AS INTEGER)`

// items_venta_pos.descuento_item guardaba el número crudo (% o $ según el tipo global del
// carrito, que no se guardaba). Se infiere con el subtotal guardado (valores viejos, en pesos),
// tolerancia $ 0,01. Si encaja en las dos fórmulas (bruto = $ 100) se toma porcentaje:
// el monto resultante es el mismo y el valor queda igual.
const ENCAJA_PORCENTAJE =
  `ABS(subtotal - MAX(0, cantidad * precio_unitario * (1 - descuento_item / 100.0))) <= 0.010001`
const ENCAJA_MONTO =
  `ABS(subtotal - MAX(0, cantidad * precio_unitario - descuento_item)) <= 0.010001`

// Snapshots JSON (aprobado por Ignacio: se convierten en la misma migración).
const SNAPSHOT_LISTA_VALIDO =
  `CASE WHEN json_valid(snapshot) THEN json_type(snapshot) = 'array' ELSE 0 END`
const CAMPOS_CIERRE_MES = ['totalIngresos', 'totalGastos', 'margenOperativo']

function sqlCentavos(ahora: string): string {
  const s: string[] = ['BEGIN;']

  // 1. Tipo de descuento de los ítems POS viejos (antes de convertir: usa valores en pesos).
  s.push(`UPDATE items_venta_pos SET tipo_descuento_item = 'monto'
    WHERE descuento_item > 0 AND (${ENCAJA_MONTO}) AND NOT (${ENCAJA_PORCENTAJE});`)

  // 2. Registro en el historial de actividad, con los conteos (también antes de convertir).
  s.push(`INSERT INTO historial_actividad (usuario, modulo, accion, detalle, fecha, creado_en)
    SELECT 'Sistema', 'Sistema', 'Convirtió los montos a centavos',
      'Migración 2026_12_centavos. Descuentos por ítem de ventas POS: '
      || (SELECT COUNT(*) FROM items_venta_pos WHERE tipo_descuento_item = 'monto') || ' en pesos, '
      || (SELECT COUNT(*) FROM items_venta_pos WHERE descuento_item > 0 AND tipo_descuento_item <> 'monto' AND (${ENCAJA_PORCENTAJE})) || ' en porcentaje, '
      || (SELECT COUNT(*) FROM items_venta_pos WHERE descuento_item > 0 AND NOT (${ENCAJA_PORCENTAJE}) AND NOT (${ENCAJA_MONTO})) || ' sin tipo identificable (quedaron igual). '
      || 'Snapshots con JSON inválido (quedaron igual): '
      || (SELECT COUNT(*) FROM listas_precios_snapshot WHERE NOT (${SNAPSHOT_LISTA_VALIDO})) || ' de listas de precios, '
      || (SELECT COUNT(*) FROM cierres_mes WHERE NOT COALESCE(json_valid(snapshot), 0)) || ' de cierres de mes.',
      '${ahora}', '${ahora}';`)

  // 3. Descuentos que dependen del tipo.
  s.push(`UPDATE items_venta_pos SET ${x100('descuento_item')} WHERE tipo_descuento_item = 'monto';`)
  s.push(`UPDATE presupuestos SET ${x100('descuento')} WHERE tipo_descuento = 'monto';`)
  s.push(`UPDATE ordenes_trabajo SET ${x100('descuento')} WHERE tipo_descuento = 'monto';`)

  // 4. Columnas que son siempre plata.
  for (const [tabla, cols] of Object.entries(COLUMNAS_PLATA)) {
    s.push(`UPDATE ${tabla} SET ${cols.map(x100).join(', ')};`)
  }

  // 5. Snapshot de listas de precios: [{ productoId, nombre, precio }] → precio × 100.
  //    restaurarSnapshot() escribe ese precio en productos.precio: tiene que estar en centavos.
  s.push(`UPDATE listas_precios_snapshot SET snapshot = (
      SELECT json_group_array(json(CASE
        WHEN e.type = 'object' AND json_type(e.value, '$.precio') IN ('integer', 'real')
          THEN json_set(e.value, '$.precio', CAST(ROUND(json_extract(e.value, '$.precio') * 100) AS INTEGER))
        WHEN e.type IN ('object', 'array') THEN e.value
        ELSE json_quote(e.value)
      END))
      FROM (SELECT value, type FROM json_each(listas_precios_snapshot.snapshot) ORDER BY key) AS e
    )
    WHERE ${SNAPSHOT_LISTA_VALIDO};`)

  // 6. Snapshot de cierres de mes: los tres totales en pesos → centavos.
  for (const campo of CAMPOS_CIERRE_MES) {
    s.push(`UPDATE cierres_mes
      SET snapshot = json_set(snapshot, '$.${campo}', CAST(ROUND(json_extract(snapshot, '$.${campo}') * 100) AS INTEGER))
      WHERE CASE WHEN json_valid(snapshot) THEN json_type(snapshot, '$.${campo}') IN ('integer', 'real') ELSE 0 END;`)
  }

  // 7. Marca (dentro de la transacción) y fin.
  s.push(`INSERT INTO _migraciones (id, aplicada_en) VALUES ('2026_12_centavos', '${ahora}');`)
  s.push('COMMIT;')
  return s.join('\n')
}

/** Solo para verificar el script fuera de la app (no se usa en runtime). */
export const _sqlCentavosParaPruebas = sqlCentavos

// ─── 2026_12_hash_claves ─────────────────────────────────────────────────────
// Pasa a bcrypt las claves que quedaron en btoa: empleados.password (velora.db) y
// usuarios_master.password / respuesta_seguridad_hash (velora_master.db).
// Un valor corrupto queda como estaba y solo se cuenta en el historial.
// A los empleados con la contraseña por defecto se les marca debe_cambiar_clave (la columna
// la agrega initSchema antes de migrar).
//
// Son dos archivos, así que no hay una transacción común: primero va master y al final
// velora.db junto con la marca. Cada UPDATE solo toca valores que todavía no son bcrypt,
// así que si se corta en el medio el reintento retoma sin hashear dos veces.

const FORMATO_BCRYPT = /^\$2[ab]\$\d{2}\$[./A-Za-z0-9]{53}$/

async function convertirClaves(tabla: string, columna: string, filas: { id: number; valor: string | null }[]) {
  const updates: string[] = []
  let corruptas = 0
  let porDefecto = 0
  for (const { id, valor } of filas) {
    if (valor === null || esBcrypt(valor)) continue
    const texto = decodificarLegacy(valor)
    if (texto === null) { corruptas++; continue }
    const hash = await hashPassword(texto)
    // El hash y el id van como literales en el script: no se acepta otra cosa.
    if (!FORMATO_BCRYPT.test(hash) || !Number.isInteger(id)) {
      throw new Error(`Hash o id inesperado en ${tabla}.${columna}`)
    }
    const marcar = tabla === 'empleados' && texto === CLAVE_POR_DEFECTO
    if (marcar) porDefecto++
    updates.push(`UPDATE ${tabla} SET ${columna} = '${hash}'${marcar ? ', debe_cambiar_clave = 1' : ''} WHERE id = ${id} AND ${columna} NOT LIKE '$2_$%';`)
  }
  return { updates, corruptas, porDefecto }
}

async function sqlHashClaves(ahora: string, db: Database): Promise<string> {
  const master = await getMasterDb()

  // 1. Todos los hashes primero (bcrypt en Rust, asíncrono).
  const empleados = await convertirClaves('empleados', 'password',
    await db.select('SELECT id, password AS valor FROM empleados'))
  const usuarios = await convertirClaves('usuarios_master', 'password',
    await master.select('SELECT id, password AS valor FROM usuarios_master'))
  const respuestas = await convertirClaves('usuarios_master', 'respuesta_seguridad_hash',
    await master.select('SELECT id, respuesta_seguridad_hash AS valor FROM usuarios_master'))

  // 2. velora_master.db, en su propia transacción.
  const updatesMaster = [...usuarios.updates, ...respuestas.updates]
  if (updatesMaster.length > 0) {
    try {
      await master.execute(['BEGIN;', ...updatesMaster, 'COMMIT;'].join('\n'))
    } catch (e) {
      try { await master.execute('ROLLBACK') } catch { /* no había transacción abierta en esta conexión */ }
      throw e
    }
  }

  // 3. velora.db: claves, historial y marca, en una sola transacción.
  const resumen = (r: { updates: string[]; corruptas: number }) =>
    `${r.updates.length} convertidas, ${r.corruptas} con valor inválido (quedaron igual)`
  return [
    'BEGIN;',
    ...empleados.updates,
    `INSERT INTO historial_actividad (usuario, modulo, accion, detalle, fecha, creado_en)
      VALUES ('Sistema', 'Sistema', 'Protegió las contraseñas con hash',
        'Migración 2026_12_hash_claves. Contraseñas de empleados: ${resumen(empleados)}; ${empleados.porDefecto} con la contraseña por defecto (la cambian al ingresar). Contraseñas de usuarios del sistema: ${resumen(usuarios)}. Respuestas de seguridad: ${resumen(respuestas)}.',
        '${ahora}', '${ahora}');`,
    `INSERT INTO _migraciones (id, aplicada_en) VALUES ('2026_12_hash_claves', '${ahora}');`,
    'COMMIT;',
  ].join('\n')
}

// Versiones anteriores persistían el onboarding completo (con la contraseña del admin en
// texto plano). Se borran esos campos de lo que ya quedó guardado en la PC.
const STORES_PERSISTIDOS = ['velora-onboarding', 'velora-session', 'velora-auth-global']
const CAMPOS_SECRETOS = new Set([
  'adminPassword', 'adminRespuestaSeguridad', 'password', 'passwordHash', 'pin', 'pinHash',
  'respuestaSeguridad', 'respuestaHash', 'respuesta_seguridad_hash',
])

function limpiarClavesLocalStorage(): void {
  for (const clave of STORES_PERSISTIDOS) {
    try {
      const guardado = localStorage.getItem(clave)
      if (!guardado) continue
      const limpio = JSON.stringify(JSON.parse(guardado), (campo, valor) =>
        CAMPOS_SECRETOS.has(campo) ? undefined : valor)
      if (limpio !== guardado) localStorage.setItem(clave, limpio)
    } catch (e) {
      console.error(`No se pudo limpiar ${clave}:`, e)
    }
  }
}

// ─── 2026_12_codigos ─────────────────────────────────────────────────────────
// Copia cada productos.codigo_barras no vacío a productos_codigos (tipo 'unidad').
// La tabla la crea initSchema antes de migrar. productos.codigo_barras no se borra,
// pero deja de usarse. Si dos productos tienen el mismo código, se queda el de menor id y
// los demás se cuentan (y se listan) en el historial de actividad: no frena.

const CODIGO_VIEJO = `TRIM(COALESCE(codigo_barras, ''))`
const ES_REPETIDO = `${CODIGO_VIEJO} <> '' AND EXISTS (
    SELECT 1 FROM productos q WHERE TRIM(COALESCE(q.codigo_barras, '')) = TRIM(COALESCE(p.codigo_barras, '')) AND q.id < p.id)`

function sqlCodigos(ahora: string): string {
  return [
    'BEGIN;',
    // 1. Registro con los conteos, antes de copiar.
    `INSERT INTO historial_actividad (usuario, modulo, accion, detalle, fecha, creado_en)
      SELECT 'Sistema', 'Sistema', 'Pasó los códigos de barras a la tabla de códigos',
        'Migración 2026_12_codigos. Códigos copiados: '
        || (SELECT COUNT(*) FROM productos p WHERE ${CODIGO_VIEJO} <> '' AND NOT (${ES_REPETIDO}))
        || '. Repetidos sin copiar (el código quedó en el primer producto): '
        || (SELECT COUNT(*) FROM productos p WHERE ${ES_REPETIDO})
        || COALESCE(' → ' || (SELECT group_concat(p.nombre || ' (' || TRIM(p.codigo_barras) || ')', '; ')
             FROM productos p WHERE ${ES_REPETIDO}), '')
        || '.',
        '${ahora}', '${ahora}';`,
    // 2. Copia en orden de id: con el UNIQUE de codigo, el primero gana y los repetidos se ignoran.
    `INSERT OR IGNORE INTO productos_codigos (producto_id, codigo, tipo, unidades_por_pack, creado_en)
      SELECT id, ${CODIGO_VIEJO}, 'unidad', 1, '${ahora}'
      FROM productos WHERE ${CODIGO_VIEJO} <> '' ORDER BY id;`,
    `INSERT INTO _migraciones (id, aplicada_en) VALUES ('2026_12_codigos', '${ahora}');`,
    'COMMIT;',
  ].join('\n')
}

/** Solo para verificar el script fuera de la app (no se usa en runtime). */
export const _sqlCodigosParaPruebas = sqlCodigos

// ─── 2026_12_recepcion ───────────────────────────────────────────────────────
// items_orden_compra.recibido era un sí/no (0/1). Pasa a ser la cantidad recibida
// acumulada: donde era 1 (la orden se recibió entera) queda la cantidad pedida; donde era 0,
// queda 0. Las órdenes ya recibidas siguen 'recibida'.

function sqlRecepcion(ahora: string): string {
  return [
    'BEGIN;',
    `INSERT INTO historial_actividad (usuario, modulo, accion, detalle, fecha, creado_en)
      SELECT 'Sistema', 'Sistema', 'Pasó lo recibido de las órdenes de compra a cantidades',
        'Migración 2026_12_recepcion. Ítems de órdenes marcados como recibidos: '
        || (SELECT COUNT(*) FROM items_orden_compra WHERE recibido = 1) || ' (quedan con la cantidad pedida).',
        '${ahora}', '${ahora}';`,
    `UPDATE items_orden_compra SET recibido = cantidad WHERE recibido = 1;`,
    `INSERT INTO _migraciones (id, aplicada_en) VALUES ('2026_12_recepcion', '${ahora}');`,
    'COMMIT;',
  ].join('\n')
}

// ─── 2026_12_finanzas ────────────────────────────────────────────────────────
// Las cuentas (Caja, Banco, Mercado Pago) y los medios de cobro de fábrica los crea initSchema
// antes de migrar. Acá: un medio por cada forma de pago rara que haya en los cobros (va a Caja)
// y un movimiento por cada cobro y cada gasto que ya existían, con comisión 0 (no se sabe cuál
// fue). Idempotente: no repite un cobro o gasto que ya tenga su movimiento. No toca la caja.

const SIN_MOVIMIENTO = (origen: string, alias: string) =>
  `NOT EXISTS (SELECT 1 FROM movimientos_fin f WHERE f.origen ${origen} AND f.origen_id = ${alias}.id)`

function sqlFinanzas(ahora: string): string {
  const cobroSinMov = SIN_MOVIMIENTO(`IN ('cobro', 'cobro_deuda')`, 'c')
  const gastoSinMov = SIN_MOVIMIENTO(`= 'gasto'`, 'g')
  return [
    'BEGIN;',
    `INSERT OR IGNORE INTO medios_pago (forma_pago, cuenta_id)
      SELECT DISTINCT forma_pago, ${CUENTA_CAJA} FROM cobros_caja WHERE forma_pago IS NOT NULL AND TRIM(forma_pago) <> '';`,
    // Registro con los conteos, antes de generar.
    `INSERT INTO historial_actividad (usuario, modulo, accion, detalle, fecha, creado_en)
      SELECT 'Sistema', 'Sistema', 'Pasó los cobros y gastos de la caja a Finanzas',
        'Migración 2026_12_finanzas. Movimientos generados: '
        || (SELECT COUNT(*) FROM cobros_caja c WHERE ${cobroSinMov}) || ' cobros por '
        || (SELECT COALESCE(SUM(monto), 0) FROM cobros_caja c WHERE ${cobroSinMov}) || ' centavos y '
        || (SELECT COUNT(*) FROM gastos_operativos g WHERE ${gastoSinMov}) || ' gastos por '
        || (SELECT COALESCE(SUM(monto), 0) FROM gastos_operativos g WHERE ${gastoSinMov}) || ' centavos. Comisión 0 en el pasado (no se conoce).',
        '${ahora}', '${ahora}';`,
    sqlMovimientoDeCobro('c.id', ahora, { sinComision: true }).replace(/WHERE c\.id = c\.id;$/, `WHERE ${cobroSinMov};`),
    sqlMovimientoDeGasto('g.id', ahora).replace(/WHERE g\.id = g\.id;$/, `WHERE ${gastoSinMov};`),
    `INSERT INTO _migraciones (id, aplicada_en) VALUES ('2026_12_finanzas', '${ahora}');`,
    'COMMIT;',
  ].join('\n')
}

/** Solo para verificar el script fuera de la app (no se usa en runtime). */
export const _sqlFinanzasParaPruebas = sqlFinanzas
