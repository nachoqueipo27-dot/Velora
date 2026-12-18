import Database from '@tauri-apps/plugin-sql'
import { respaldarSiCambioVersion, confirmarVersionInstalada } from './respaldoActualizacion'
import { aplicarMigraciones, esInstalacionNueva } from './migraciones'
import { ESTA_PC, TABLAS_DISPOSITIVO, TABLAS_SYNC } from '../sync/esquema'
import { rutaBase } from './carpetaPrueba'

// Una única conexión SQLite fija — instalación single-tenant (un negocio, un local).
// Guardamos la PROMESA (no la conexión resuelta) para que llamadas concurrentes
// compartan la misma inicialización y no corran initSchema/seedDemoData dos veces.
let dbPromise: Promise<Db> | null = null

export function getDb(): Promise<Db> {
  // Solo en desarrollo: las pruebas de scripts/sync usan su base de node:sqlite (en el build no existe).
  if (import.meta.env.DEV && (globalThis as { __baseVelora?: Db }).__baseVelora) return Promise.resolve((globalThis as { __baseVelora?: Db }).__baseVelora!)
  if (!dbPromise) {
    dbPromise = (async () => {
      // Si cambió la versión instalada, copiar las bases antes de abrirlas y migrarlas.
      const respaldos = await respaldarSiCambioVersion()
      const database = await Database.load(await rutaBase('velora.db'))
      await prepararBase(database)
      await confirmarVersionInstalada(database, respaldos)
      return database
    })()
  }
  return dbPromise
}

/**
 * Tablas, migraciones y datos base de una conexión ya abierta. La usa getDb y, desde 3.7.0, las
 * pruebas de la sincronización (con otra base en otra carpeta).
 */
export async function prepararBase(database: Db): Promise<void> {
  const instalacionNueva = await esInstalacionNueva(database)
  await initSchema(database)
  // Si una migración falla lanza ErrorMigracion y la app no arranca (sin datos a medias).
  await aplicarMigraciones(database, instalacionNueva)
  await seedDemoData(database)
  await asegurarDniUnico(database)
}

async function initSchema(database: Db) {
  await database.execute(`
    CREATE TABLE IF NOT EXISTS configuracion (
      id    INTEGER PRIMARY KEY,
      clave TEXT NOT NULL UNIQUE,
      valor TEXT NOT NULL
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS clientes (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre         TEXT NOT NULL,
      telefono       TEXT,
      email          TEXT,
      direccion      TEXT,
      categoria      TEXT DEFAULT 'General',
      notas          TEXT,
      creado_en      TEXT NOT NULL,
      actualizado_en TEXT NOT NULL,
      documento      TEXT
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS log_comunicaciones (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      cliente_id  INTEGER NOT NULL,
      fecha       TEXT NOT NULL,
      responsable TEXT NOT NULL,
      resumen     TEXT NOT NULL,
      creado_en   TEXT NOT NULL,
      FOREIGN KEY (cliente_id) REFERENCES clientes(id)
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS roles (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre    TEXT NOT NULL UNIQUE,
      es_admin  INTEGER DEFAULT 0,
      creado_en TEXT NOT NULL
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS permisos (
      id     INTEGER PRIMARY KEY AUTOINCREMENT,
      rol_id INTEGER NOT NULL,
      modulo TEXT NOT NULL,
      nivel  TEXT NOT NULL
    )
  `)

  // Acciones sensibles por rol (desde 2.7.0): puede | autorizacion | no_puede. Sin fila, los de fábrica.
  await database.execute(`
    CREATE TABLE IF NOT EXISTS permisos_accion (
      rol_id INTEGER NOT NULL,
      accion TEXT NOT NULL,
      nivel  TEXT NOT NULL,
      PRIMARY KEY (rol_id, accion)
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS empleados (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre         TEXT NOT NULL,
      dni            TEXT,
      rol_id         INTEGER NOT NULL,
      password       TEXT NOT NULL,
      debe_cambiar_clave INTEGER DEFAULT 0,
      avatar         TEXT,
      activo         INTEGER DEFAULT 1,
      tipo_horario   TEXT DEFAULT 'fijo',
      creado_en      TEXT NOT NULL,
      actualizado_en TEXT NOT NULL,
      foto_url       TEXT,
      rol_publico    TEXT,
      mostrar_online INTEGER DEFAULT 1,
      mozo           INTEGER DEFAULT 0
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS horarios_fijos (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      empleado_id INTEGER NOT NULL,
      dia_semana  INTEGER NOT NULL,
      entrada     TEXT,
      salida      TEXT,
      laborable   INTEGER DEFAULT 1
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS turnos (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre    TEXT NOT NULL,
      entrada   TEXT NOT NULL,
      salida    TEXT NOT NULL,
      creado_en TEXT NOT NULL
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS asignacion_turnos (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      empleado_id INTEGER NOT NULL,
      turno_id    INTEGER NOT NULL,
      desde       TEXT NOT NULL,
      hasta       TEXT
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS fichajes (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      empleado_id      INTEGER NOT NULL,
      fecha            TEXT NOT NULL,
      entrada          TEXT,
      salida           TEXT,
      horas_trabajadas REAL,
      editado_por      TEXT,
      creado_en        TEXT NOT NULL
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS horas_extras (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      empleado_id     INTEGER NOT NULL,
      fecha           TEXT NOT NULL,
      horario_vigente TEXT NOT NULL,
      hora_salida_real TEXT NOT NULL,
      minutos_extra   INTEGER NOT NULL,
      tipo            TEXT NOT NULL,
      observacion     TEXT,
      registrado_por  TEXT NOT NULL,
      creado_en       TEXT NOT NULL
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS ausencias (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      empleado_id      INTEGER NOT NULL,
      tipo             TEXT NOT NULL,
      fecha_inicio     TEXT NOT NULL,
      fecha_fin        TEXT NOT NULL,
      horario_afectado TEXT NOT NULL,
      observacion      TEXT NOT NULL,
      comprobante      TEXT,
      creado_en        TEXT NOT NULL
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS categorias (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre    TEXT NOT NULL UNIQUE,
      creado_en TEXT NOT NULL,
      en_catalogo INTEGER DEFAULT 1,
      en_carta  INTEGER DEFAULT 0,
      turnos_carta TEXT,
      orden_carta INTEGER,
      nombre_en TEXT
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS productos (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre          TEXT NOT NULL,
      tipo            TEXT NOT NULL,
      descripcion     TEXT,
      categoria_id    INTEGER,
      precio          INTEGER NOT NULL DEFAULT 0,
      precio_costo    INTEGER DEFAULT 0,
      moneda_costo    TEXT DEFAULT 'ARS',
      codigo_sku      TEXT,
      codigo_barras   TEXT,
      stock           REAL DEFAULT 0,
      stock_minimo    INTEGER DEFAULT 5,
      imagen          TEXT,
      trazabilidad    TEXT DEFAULT 'ninguna',
      unidad_medida   TEXT NOT NULL DEFAULT 'unidad',
      borrador        INTEGER DEFAULT 0,
      activo          INTEGER DEFAULT 1,
      creado_en       TEXT NOT NULL,
      actualizado_en  TEXT NOT NULL,
      descripcion_online TEXT,
      reserva_online  INTEGER DEFAULT 1,
      popular_online  INTEGER DEFAULT 0,
      en_catalogo     INTEGER DEFAULT 1,
      destacado_online INTEGER,
      sector          TEXT,
      etiquetas_online TEXT,
      en_carta        INTEGER DEFAULT 1,
      nombre_en       TEXT,
      descripcion_en  TEXT,
      sugerido_hoy    INTEGER,
      sugerido_fecha  TEXT,
      agotado_carta   INTEGER DEFAULT 0,
      orden_carta     INTEGER,
      controla_stock  INTEGER DEFAULT 1
    )
  `)

  // Códigos de barras de cada producto (varios por producto; un código = un producto).
  // tipo 'pack': un escaneo suma unidades_por_pack unidades. Reemplaza a productos.codigo_barras.
  await database.execute(`
    CREATE TABLE IF NOT EXISTS productos_codigos (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      producto_id       INTEGER NOT NULL,
      codigo            TEXT NOT NULL UNIQUE,
      tipo              TEXT NOT NULL DEFAULT 'unidad',
      unidades_por_pack REAL DEFAULT 1,
      creado_en         TEXT NOT NULL,
      FOREIGN KEY (producto_id) REFERENCES productos(id)
    )
  `)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_productos_codigos_producto ON productos_codigos(producto_id)`)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS conjunto_componentes (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      conjunto_id    INTEGER NOT NULL,
      componente_id  INTEGER NOT NULL,
      cantidad       REAL NOT NULL DEFAULT 1,
      FOREIGN KEY (conjunto_id)   REFERENCES productos(id),
      FOREIGN KEY (componente_id) REFERENCES productos(id)
    )
  `)

  // Ingresos de stock por escaneo ("Agregar stock"). Un ingreso abierto por usuario; el
  // stock de los productos cambia recién al confirmarlo (movimientos_stock con
  // motivo 'Ingreso #0001' y referencia_id = ingresos_stock.id).
  await database.execute(`
    CREATE TABLE IF NOT EXISTS ingresos_stock (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      numero          INTEGER NOT NULL,
      estado          TEXT NOT NULL DEFAULT 'abierto',
      empleado_id     INTEGER,
      empleado_nombre TEXT,
      notas           TEXT,
      creado_en       TEXT NOT NULL,
      confirmado_en   TEXT
    )
  `)
  await database.execute(`
    CREATE TABLE IF NOT EXISTS items_ingreso_stock (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      ingreso_id  INTEGER NOT NULL,
      producto_id INTEGER NOT NULL,
      cantidad    REAL NOT NULL,
      stock_antes REAL,
      lotes       TEXT,
      FOREIGN KEY (ingreso_id)  REFERENCES ingresos_stock(id),
      FOREIGN KEY (producto_id) REFERENCES productos(id)
    )
  `)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_items_ingreso_stock_ingreso ON items_ingreso_stock(ingreso_id)`)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS movimientos_stock (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      producto_id   INTEGER NOT NULL,
      tipo          TEXT NOT NULL,
      cantidad      REAL NOT NULL,
      motivo        TEXT,
      referencia_id INTEGER,
      lote          TEXT,
      serie         TEXT,
      fecha         TEXT NOT NULL,
      creado_en     TEXT NOT NULL,
      FOREIGN KEY (producto_id) REFERENCES productos(id)
    )
  `)

  // Multi-local (3.8.0): stock de cada producto en cada local, sumado de los movimientos
  // sincronizados (para "Todos los locales" sin sumar cada vez). Solo en esta PC: se rehace.
  await database.execute(`
    CREATE TABLE IF NOT EXISTS stock_locales (
      producto_id INTEGER NOT NULL,
      local_id    TEXT NOT NULL,
      cantidad    REAL NOT NULL DEFAULT 0,
      PRIMARY KEY (producto_id, local_id)
    )
  `)
  // Multi-local (3.8.0): mercadería que pasa de un local a otro. Sale del origen al enviarla y
  // entra al destino cuando allá confirman "Recibí" (con la cantidad real; lo que falte queda
  // como "Faltante de traspaso"). estado: 'en_camino' | 'recibido'.
  await database.execute(`
    CREATE TABLE IF NOT EXISTS traspasos_stock (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      producto_id       INTEGER NOT NULL,
      cantidad          REAL NOT NULL,
      local_origen      TEXT NOT NULL,
      local_destino     TEXT NOT NULL,
      nota              TEXT,
      estado            TEXT NOT NULL DEFAULT 'en_camino',
      cantidad_recibida REAL,
      enviado_por       TEXT,
      recibido_por      TEXT,
      recibido_en       TEXT,
      creado_en         TEXT NOT NULL,
      FOREIGN KEY (producto_id) REFERENCES productos(id)
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS proveedores (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre         TEXT NOT NULL,
      rubro          TEXT,
      contacto       TEXT,
      telefono       TEXT,
      email          TEXT,
      direccion      TEXT,
      notas          TEXT,
      activo         INTEGER DEFAULT 1,
      plazo_pago_dias INTEGER DEFAULT 0,
      creado_en      TEXT NOT NULL,
      actualizado_en TEXT NOT NULL
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS ordenes_compra (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      proveedor_id     INTEGER NOT NULL,
      estado           TEXT NOT NULL DEFAULT 'borrador',
      numero           INTEGER NOT NULL,
      notas            TEXT,
      total            INTEGER DEFAULT 0,
      fecha_envio      TEXT,
      fecha_recepcion  TEXT,
      creado_en        TEXT NOT NULL,
      actualizado_en   TEXT NOT NULL,
      FOREIGN KEY (proveedor_id) REFERENCES proveedores(id)
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS items_orden_compra (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      orden_id     INTEGER NOT NULL,
      producto_id  INTEGER NOT NULL,
      cantidad     REAL NOT NULL,
      precio_costo INTEGER DEFAULT 0,
      recibido     REAL DEFAULT 0, -- cantidad recibida acumulada (desde 1.5.0; antes 0/1)
      FOREIGN KEY (orden_id)    REFERENCES ordenes_compra(id),
      FOREIGN KEY (producto_id) REFERENCES productos(id)
    )
  `)

  // Recepciones de mercadería por escaneo (contra una orden o directas). Una abierta por
  // usuario; el stock y los costos cambian recién al confirmar (motivo 'Recepción #0001').
  await database.execute(`
    CREATE TABLE IF NOT EXISTS recepciones (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      numero          INTEGER NOT NULL,
      orden_id        INTEGER,
      proveedor_id    INTEGER NOT NULL,
      estado          TEXT NOT NULL DEFAULT 'abierta',
      empleado_id     INTEGER,
      empleado_nombre TEXT,
      notas           TEXT,
      total_cobrado   INTEGER DEFAULT 0,
      creado_en       TEXT NOT NULL,
      confirmado_en   TEXT,
      reclamo_enviado_en TEXT,
      FOREIGN KEY (orden_id)     REFERENCES ordenes_compra(id),
      FOREIGN KEY (proveedor_id) REFERENCES proveedores(id)
    )
  `)
  await database.execute(`
    CREATE TABLE IF NOT EXISTS items_recepcion (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      recepcion_id  INTEGER NOT NULL,
      producto_id   INTEGER NOT NULL,
      cantidad      REAL NOT NULL,
      costo_pactado INTEGER,
      costo_cobrado INTEGER,
      estado        TEXT NOT NULL DEFAULT 'ok',
      nota          TEXT,
      lotes         TEXT,
      FOREIGN KEY (recepcion_id) REFERENCES recepciones(id),
      FOREIGN KEY (producto_id)  REFERENCES productos(id)
    )
  `)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_items_recepcion_recepcion ON items_recepcion(recepcion_id)`)

  // Lotes y vencimientos (productos con trazabilidad 'lote'). Nacen al confirmar una recepción
  // o un ingreso; al vender se descuenta del que vence primero. vencimiento: 'YYYY-MM-DD'.
  await database.execute(`
    CREATE TABLE IF NOT EXISTS lotes (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      producto_id      INTEGER NOT NULL,
      codigo           TEXT,
      vencimiento      TEXT,
      cantidad_inicial REAL NOT NULL DEFAULT 0,
      cantidad_actual  REAL NOT NULL DEFAULT 0,
      recepcion_id     INTEGER,
      creado_en        TEXT NOT NULL,
      FOREIGN KEY (producto_id)  REFERENCES productos(id),
      FOREIGN KEY (recepcion_id) REFERENCES recepciones(id)
    )
  `)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_lotes_producto ON lotes(producto_id)`)

  // Archivos adjuntos (fotos o PDF del remito de una recepción). El archivo vive en
  // <datos de la app>/adjuntos/…; `ruta` es relativa a esa carpeta de datos (viaja en el backup).
  await database.execute(`
    CREATE TABLE IF NOT EXISTS adjuntos (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      entidad    TEXT NOT NULL,
      entidad_id INTEGER NOT NULL,
      ruta       TEXT NOT NULL,
      nombre     TEXT NOT NULL,
      tipo       TEXT NOT NULL,
      creado_en  TEXT NOT NULL
    )
  `)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_adjuntos_entidad ON adjuntos(entidad, entidad_id)`)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS historial_precios (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      producto_id     INTEGER NOT NULL,
      precio_anterior INTEGER NOT NULL,
      precio_nuevo    INTEGER NOT NULL,
      porcentaje      REAL,
      motivo          TEXT,
      tipo            TEXT DEFAULT 'precio',
      aplicado_por    TEXT NOT NULL,
      fecha           TEXT NOT NULL,
      creado_en       TEXT NOT NULL,
      FOREIGN KEY (producto_id) REFERENCES productos(id)
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS listas_precios_snapshot (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre         TEXT NOT NULL,
      descripcion    TEXT,
      snapshot       TEXT NOT NULL,
      creado_por     TEXT NOT NULL,
      vigencia_desde TEXT NOT NULL,
      creado_en      TEXT NOT NULL
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS presupuestos (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      numero           INTEGER NOT NULL,
      cliente_id       INTEGER NOT NULL,
      estado           TEXT NOT NULL DEFAULT 'borrador',
      descripcion      TEXT,
      descuento        INTEGER DEFAULT 0,
      tipo_descuento   TEXT DEFAULT 'porcentaje',
      subtotal         INTEGER DEFAULT 0,
      total_final      INTEGER DEFAULT 0,
      motivo_rechazo   TEXT,
      vigencia_dias    INTEGER DEFAULT 7,
      fecha_vigencia   TEXT,
      ot_id            INTEGER,
      creado_por       TEXT NOT NULL,
      creado_en        TEXT NOT NULL,
      actualizado_en   TEXT NOT NULL,
      FOREIGN KEY (cliente_id) REFERENCES clientes(id)
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS items_presupuesto (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      presupuesto_id   INTEGER NOT NULL,
      producto_id      INTEGER NOT NULL,
      tipo_item        TEXT NOT NULL,
      nombre           TEXT NOT NULL,
      cantidad         REAL NOT NULL DEFAULT 1,
      precio_unitario  INTEGER NOT NULL,
      descuento_item   INTEGER DEFAULT 0,
      subtotal         INTEGER NOT NULL,
      FOREIGN KEY (presupuesto_id) REFERENCES presupuestos(id),
      FOREIGN KEY (producto_id)    REFERENCES productos(id)
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS etiquetas_ot (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre    TEXT NOT NULL,
      color     TEXT NOT NULL DEFAULT '#4A7FA5',
      creado_en TEXT NOT NULL
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS plantillas_ot (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre      TEXT NOT NULL,
      descripcion TEXT,
      producto_id INTEGER,
      tipo_item   TEXT,
      creado_en   TEXT NOT NULL
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS ordenes_trabajo (
      id                 INTEGER PRIMARY KEY AUTOINCREMENT,
      numero             INTEGER NOT NULL,
      cliente_id         INTEGER NOT NULL,
      empleado_id        INTEGER,
      producto_id        INTEGER NOT NULL,
      tipo_item          TEXT NOT NULL,
      producto_nombre    TEXT NOT NULL,
      descripcion        TEXT,
      estado             TEXT NOT NULL DEFAULT 'recepcion',
      descuento          INTEGER DEFAULT 0,
      tipo_descuento     TEXT DEFAULT 'porcentaje',
      precio             INTEGER NOT NULL,
      total_final        INTEGER NOT NULL,
      motivo_cancelacion TEXT,
      notas              TEXT,
      presupuesto_id     INTEGER,
      es_recurrente      INTEGER DEFAULT 0,
      frecuencia         TEXT,
      proxima_fecha      TEXT,
      garantia_dias      INTEGER DEFAULT 0,
      garantia_vence     TEXT,
      creado_por         TEXT NOT NULL,
      creado_en          TEXT NOT NULL,
      actualizado_en     TEXT NOT NULL,
      fecha_entrega      TEXT,
      cobrada_en         TEXT,
      FOREIGN KEY (cliente_id)  REFERENCES clientes(id),
      FOREIGN KEY (producto_id) REFERENCES productos(id)
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS ot_etiquetas (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      ot_id       INTEGER NOT NULL,
      etiqueta_id INTEGER NOT NULL
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS ot_notas (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      ot_id      INTEGER NOT NULL,
      nota       TEXT NOT NULL,
      creado_por TEXT NOT NULL,
      creado_en  TEXT NOT NULL
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS garantias (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      ot_id         INTEGER NOT NULL,
      cliente_id    INTEGER NOT NULL,
      producto_id   INTEGER NOT NULL,
      dias_garantia INTEGER NOT NULL,
      fecha_inicio  TEXT NOT NULL,
      fecha_vence   TEXT NOT NULL,
      activa        INTEGER DEFAULT 1
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS citas (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      titulo         TEXT NOT NULL,
      cliente_id     INTEGER,
      empleado_id    INTEGER,
      ot_id          INTEGER,
      fecha_inicio   TEXT NOT NULL,
      fecha_fin      TEXT NOT NULL,
      descripcion    TEXT,
      color          TEXT DEFAULT '#4A7FA5',
      creado_por     TEXT NOT NULL,
      creado_en      TEXT NOT NULL,
      actualizado_en TEXT NOT NULL,
      reserva_online_id TEXT,
      FOREIGN KEY (cliente_id)  REFERENCES clientes(id),
      FOREIGN KEY (empleado_id) REFERENCES empleados(id),
      FOREIGN KEY (ot_id)       REFERENCES ordenes_trabajo(id)
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS ventas_pos (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      numero           INTEGER NOT NULL,
      empleado_id      INTEGER,
      empleado_nombre  TEXT,
      subtotal         INTEGER NOT NULL,
      descuento        INTEGER DEFAULT 0,
      total_final      INTEGER NOT NULL,
      forma_pago       TEXT NOT NULL,
      fecha            TEXT NOT NULL,
      creado_en        TEXT NOT NULL,
      cliente_id            INTEGER,
      credito               INTEGER DEFAULT 0,
      credito_devolucion_id INTEGER,
      saldo_usado           INTEGER DEFAULT 0,
      pedido_online_id      TEXT,
      carta_sesion_id       TEXT
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS items_venta_pos (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      venta_id         INTEGER NOT NULL,
      producto_id      INTEGER NOT NULL,
      tipo_item        TEXT NOT NULL,
      nombre           TEXT NOT NULL,
      cantidad         REAL NOT NULL,
      precio_unitario  INTEGER NOT NULL,
      descuento_item   INTEGER DEFAULT 0,
      subtotal         INTEGER NOT NULL,
      tipo_descuento_item TEXT DEFAULT 'porcentaje',
      codigo           TEXT,
      nota             TEXT,
      FOREIGN KEY (venta_id)    REFERENCES ventas_pos(id),
      FOREIGN KEY (producto_id) REFERENCES productos(id)
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS cobros_caja (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      fecha         TEXT NOT NULL,
      monto         INTEGER NOT NULL,
      forma_pago    TEXT NOT NULL,
      concepto      TEXT,
      ot_id         INTEGER,
      venta_pos_id  INTEGER,
      empleado_id   INTEGER,
      creado_en     TEXT NOT NULL,
      devolucion_id INTEGER,
      propina       INTEGER DEFAULT 0
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS gastos_operativos (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      fecha        TEXT NOT NULL,
      monto        INTEGER NOT NULL,
      categoria    TEXT NOT NULL,
      descripcion  TEXT,
      comprobante  TEXT,
      empleado_id  INTEGER,
      cuenta_id    INTEGER,
      creado_en    TEXT NOT NULL
    )
  `)

  // ─── Finanzas (desde 1.8.0): se monta encima de la caja, sin cambiar cómo se cobra ───
  // Cuentas donde está la plata (Caja, Banco, Mercado Pago…). saldo_inicial en centavos,
  // tomado en fecha_saldo_inicial (lo anterior no suma al saldo).
  await database.execute(`
    CREATE TABLE IF NOT EXISTS cuentas (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre              TEXT NOT NULL,
      tipo                TEXT NOT NULL DEFAULT 'otra',
      saldo_inicial       INTEGER NOT NULL DEFAULT 0,
      fecha_saldo_inicial TEXT,
      activa              INTEGER NOT NULL DEFAULT 1,
      orden               INTEGER NOT NULL DEFAULT 0,
      creado_en           TEXT NOT NULL
    )
  `)
  // A qué cuenta va cada forma de pago de la caja y cuánto cobra de comisión.
  await database.execute(`
    CREATE TABLE IF NOT EXISTS medios_pago (
      forma_pago         TEXT PRIMARY KEY,
      cuenta_id          INTEGER,
      comision_pct       REAL DEFAULT 0,
      comision_fija      INTEGER DEFAULT 0,
      iva_sobre_comision INTEGER DEFAULT 1,
      FOREIGN KEY (cuenta_id) REFERENCES cuentas(id)
    )
  `)
  // El libro de Finanzas. monto: bruto y positivo (en los ajustes lleva signo: + suma, − resta).
  // origen: cobro | gasto | cobro_deuda | pago_proveedor | transferencia | ajuste | manual.
  await database.execute(`
    CREATE TABLE IF NOT EXISTS movimientos_fin (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      fecha       TEXT NOT NULL,
      cuenta_id   INTEGER NOT NULL,
      tipo        TEXT NOT NULL,
      monto       INTEGER NOT NULL,
      comision    INTEGER NOT NULL DEFAULT 0,
      origen      TEXT NOT NULL,
      origen_id   INTEGER,
      categoria   TEXT,
      descripcion TEXT,
      empleado_id INTEGER,
      creado_en   TEXT NOT NULL,
      FOREIGN KEY (cuenta_id) REFERENCES cuentas(id)
    )
  `)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_movimientos_fin_origen ON movimientos_fin(origen, origen_id)`)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_movimientos_fin_fecha ON movimientos_fin(fecha)`)
  await seedFinanzasBase(database)

  // Cuentas por cobrar (presupuesto aprobado, OT entregada sin cobrar o a mano). Cada cobro
  // crea un cobros_caja del día (aparece en la caja) y se registra en cobros_deuda.
  // estado: 'pendiente' | 'parcial' | 'cobrado' | 'anulado' (se actualiza solo al cobrar).
  await database.execute(`
    CREATE TABLE IF NOT EXISTS por_cobrar (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      cliente_id  INTEGER,
      origen      TEXT NOT NULL DEFAULT 'manual',
      origen_id   INTEGER,
      descripcion TEXT,
      monto       INTEGER NOT NULL,
      vencimiento TEXT,
      estado      TEXT NOT NULL DEFAULT 'pendiente',
      creado_en   TEXT NOT NULL,
      FOREIGN KEY (cliente_id) REFERENCES clientes(id)
    )
  `)
  await database.execute(`
    CREATE TABLE IF NOT EXISTS cobros_deuda (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      por_cobrar_id INTEGER NOT NULL,
      fecha         TEXT NOT NULL,
      monto         INTEGER NOT NULL,
      forma_pago    TEXT NOT NULL,
      cobro_caja_id INTEGER,
      FOREIGN KEY (por_cobrar_id) REFERENCES por_cobrar(id),
      FOREIGN KEY (cobro_caja_id) REFERENCES cobros_caja(id)
    )
  `)
  // Cuentas por pagar (sobre todo, recepciones de mercadería). Cada pago es un egreso de la
  // cuenta elegida (movimientos_fin, origen 'pago_proveedor').
  await database.execute(`
    CREATE TABLE IF NOT EXISTS por_pagar (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      proveedor_id INTEGER,
      origen       TEXT NOT NULL DEFAULT 'manual',
      origen_id    INTEGER,
      descripcion  TEXT,
      monto        INTEGER NOT NULL,
      vencimiento  TEXT,
      estado       TEXT NOT NULL DEFAULT 'pendiente',
      creado_en    TEXT NOT NULL,
      FOREIGN KEY (proveedor_id) REFERENCES proveedores(id)
    )
  `)
  await database.execute(`
    CREATE TABLE IF NOT EXISTS pagos_proveedor (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      por_pagar_id INTEGER NOT NULL,
      fecha        TEXT NOT NULL,
      monto        INTEGER NOT NULL,
      cuenta_id    INTEGER NOT NULL,
      nota         TEXT,
      FOREIGN KEY (por_pagar_id) REFERENCES por_pagar(id),
      FOREIGN KEY (cuenta_id)    REFERENCES cuentas(id)
    )
  `)

  // ─── Cotizaciones del dólar e IPC (desde 1.9.0) ───
  // Datos públicos que se bajan de la Edge Function `cotizaciones` (para ver Finanzas en valor
  // real y en dólares). No son plata del comercio: pesos por dólar e índice, con decimales.
  // casa: 'oficial' | 'mep' | 'blue'. mes del IPC: 'YYYY-MM' (INDEC, base dic 2016 = 100).
  await database.execute(`
    CREATE TABLE IF NOT EXISTS cotizaciones (
      fecha  TEXT NOT NULL,
      casa   TEXT NOT NULL,
      compra REAL,
      venta  REAL NOT NULL,
      PRIMARY KEY (fecha, casa)
    )
  `)
  await database.execute(`
    CREATE TABLE IF NOT EXISTS ipc (
      mes    TEXT PRIMARY KEY,
      indice REAL NOT NULL
    )
  `)
  // Avisos de Finanzas que el usuario ignoró (alerta de reposición, posibles fugas): no se
  // vuelven a mostrar. tipo: reposicion | aumento | pactado | gasto | pago. clave: el caso.
  await database.execute(`
    CREATE TABLE IF NOT EXISTS avisos_ignorados (
      tipo      TEXT NOT NULL,
      clave     TEXT NOT NULL,
      creado_en TEXT NOT NULL,
      PRIMARY KEY (tipo, clave)
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS cierres_caja (
      id                   INTEGER PRIMARY KEY AUTOINCREMENT,
      fecha                TEXT NOT NULL,
      total_efectivo       INTEGER DEFAULT 0,
      total_transferencia  INTEGER DEFAULT 0,
      total_tarjeta        INTEGER DEFAULT 0,
      total_ingresos       INTEGER DEFAULT 0,
      total_gastos         INTEGER DEFAULT 0,
      saldo_neto           INTEGER DEFAULT 0,
      cerrado_por          TEXT NOT NULL,
      notas                TEXT,
      creado_en            TEXT NOT NULL
    )
  `)

  // Apertura de caja (desde 2.9.0): una por día y PC, con el fondo inicial en efectivo (centavos).
  await database.execute(`
    CREATE TABLE IF NOT EXISTS aperturas_caja (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      fecha           TEXT NOT NULL,
      empleado_id     INTEGER,
      empleado_nombre TEXT,
      fondo_inicial   INTEGER NOT NULL DEFAULT 0,
      abierta_en      TEXT NOT NULL,
      cierre_id       INTEGER
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS cierres_mes (
      id                   INTEGER PRIMARY KEY AUTOINCREMENT,
      anio                 INTEGER NOT NULL,
      mes                  INTEGER NOT NULL,
      total_ingresos       INTEGER DEFAULT 0,
      total_gastos         INTEGER DEFAULT 0,
      margen_operativo     INTEGER DEFAULT 0,
      ots_completadas      INTEGER DEFAULT 0,
      ots_canceladas       INTEGER DEFAULT 0,
      producto_mas_vendido TEXT,
      empleado_destacado   TEXT,
      snapshot             TEXT NOT NULL,
      cerrado_por          TEXT NOT NULL,
      creado_en            TEXT NOT NULL
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS devoluciones (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      numero          INTEGER NOT NULL,
      tipo            TEXT NOT NULL,
      ot_id           INTEGER,
      venta_pos_id    INTEGER,
      cliente_id      INTEGER,
      cliente_nombre  TEXT,
      motivo          TEXT NOT NULL,
      observacion     TEXT,
      total_devuelto  INTEGER DEFAULT 0,
      procesado_por   TEXT NOT NULL,
      fecha           TEXT NOT NULL,
      creado_en       TEXT NOT NULL,
      resolucion       TEXT,
      forma_devolucion TEXT,
      fuera_plazo_dias INTEGER,
      autorizado_por   TEXT
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS items_devolucion (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      devolucion_id       INTEGER NOT NULL,
      producto_id         INTEGER NOT NULL,
      nombre              TEXT NOT NULL,
      cantidad_original   INTEGER NOT NULL,
      cantidad_devuelta   INTEGER NOT NULL,
      precio_unitario     INTEGER NOT NULL,
      subtotal_devuelto   INTEGER NOT NULL,
      vuelve_stock        INTEGER DEFAULT 1,
      motivo_sin_stock    TEXT,
      FOREIGN KEY (devolucion_id) REFERENCES devoluciones(id),
      FOREIGN KEY (producto_id)   REFERENCES productos(id)
    )
  `)

  // Saldo a favor de los clientes (desde 2.3.0). monto en centavos: + suma (devolución,
  // diferencia de un cambio, ajuste), − usa (pago de una venta). Saldo = SUM(monto).
  await database.execute(`
    CREATE TABLE IF NOT EXISTS saldo_clientes (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      cliente_id  INTEGER NOT NULL,
      fecha       TEXT NOT NULL,
      monto       INTEGER NOT NULL,
      origen      TEXT NOT NULL,
      origen_id   INTEGER,
      nota        TEXT,
      empleado_id INTEGER,
      FOREIGN KEY (cliente_id) REFERENCES clientes(id)
    )
  `)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_saldo_clientes_cliente ON saldo_clientes(cliente_id)`)

  // Crédito de una devolución "Cambio por otro producto" que todavía no se usó (desde 2.4.0).
  // Nace con la devolución, en la misma transacción; pasa a 'usado' con la venta que lo
  // descuenta o a 'convertido' si se deja como saldo a favor. Nunca se borra.
  await database.execute(`
    CREATE TABLE IF NOT EXISTS cambios_pendientes (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      devolucion_id INTEGER NOT NULL,
      monto         INTEGER NOT NULL,
      cliente_id    INTEGER,
      estado        TEXT NOT NULL DEFAULT 'pendiente',
      creado_en     TEXT NOT NULL,
      FOREIGN KEY (devolucion_id) REFERENCES devoluciones(id)
    )
  `)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_cambios_pendientes_estado ON cambios_pendientes(estado)`)

  // Promociones automáticas (desde 2.9.0): tipo nxm | segunda | combo | mayorista | medio_pago, config en JSON.
  await database.execute(`
    CREATE TABLE IF NOT EXISTS promociones (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre      TEXT NOT NULL,
      tipo        TEXT NOT NULL,
      config      TEXT NOT NULL,
      desde       TEXT,
      hasta       TEXT,
      dias_semana TEXT,
      activa      INTEGER NOT NULL DEFAULT 1,
      creado_en   TEXT NOT NULL
    )
  `)
  // Qué promoción se aplicó en cada venta (reportes): lo vendido con la promo y lo descontado (centavos).
  await database.execute(`
    CREATE TABLE IF NOT EXISTS venta_promociones (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      venta_id     INTEGER NOT NULL,
      promocion_id INTEGER NOT NULL,
      nombre       TEXT NOT NULL,
      vendido      INTEGER NOT NULL DEFAULT 0,
      ahorro       INTEGER NOT NULL DEFAULT 0,
      fecha        TEXT NOT NULL
    )
  `)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_venta_promociones_fecha ON venta_promociones(fecha)`)

  // Cupones para la próxima compra (desde 2.8.0): se imprimen en el ticket y se usan una vez.
  await database.execute(`
    CREATE TABLE IF NOT EXISTS cupones (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      codigo          TEXT NOT NULL UNIQUE,
      porcentaje      REAL NOT NULL,
      venta_origen_id INTEGER,
      vence           TEXT NOT NULL,
      usado_venta_id  INTEGER,
      usado_en        TEXT,
      creado_en       TEXT NOT NULL
    )
  `)

  // Ventas que quedaron en espera al desbloquear otra persona (desde 2.7.0). El carrito va en JSON.
  await database.execute(`
    CREATE TABLE IF NOT EXISTS ventas_en_espera (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      empleado_nombre TEXT NOT NULL,
      carrito         TEXT NOT NULL,
      creado_en       TEXT NOT NULL
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS historial_actividad (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      usuario        TEXT NOT NULL,
      modulo         TEXT NOT NULL,
      accion         TEXT NOT NULL,
      detalle        TEXT,
      entidad_tipo   TEXT,
      entidad_id     INTEGER,
      campo_anterior TEXT,
      campo_nuevo    TEXT,
      fecha          TEXT NOT NULL,
      creado_en      TEXT NOT NULL
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS backups (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      ruta      TEXT NOT NULL,
      tamanio   INTEGER DEFAULT 0,
      estado    TEXT NOT NULL,
      tipo      TEXT NOT NULL,
      creado_en TEXT NOT NULL
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS configuracion_ticket (
      id               INTEGER PRIMARY KEY,
      bloques          TEXT NOT NULL,
      ancho_papel      TEXT DEFAULT '80mm',
      impresora_nombre TEXT,
      actualizado_en   TEXT NOT NULL
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS configuracion_pdf (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      tipo           TEXT NOT NULL UNIQUE,
      bloques        TEXT NOT NULL,
      actualizado_en TEXT NOT NULL
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS motivos_cancelacion (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre    TEXT NOT NULL,
      fijo      INTEGER DEFAULT 0,
      creado_en TEXT NOT NULL
    )
  `)

  await database.execute(`
    CREATE TABLE IF NOT EXISTS tipos_cambio (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      valor      REAL NOT NULL,
      fecha      TEXT NOT NULL,
      creado_por TEXT NOT NULL,
      creado_en  TEXT NOT NULL
    )
  `)

  // Importaciones desde Excel (desde 3.4.0): cada una es un lote que se puede deshacer.
  // importaciones_items: qué se creó o cambió (entidad 'producto' | 'categoria' | 'codigo' |
  // 'cliente' | 'proveedor') y, si se actualizó, los valores de antes (JSON) para restaurarlos.
  await database.execute(`
    CREATE TABLE IF NOT EXISTS importaciones (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      tipo         TEXT NOT NULL,
      archivo      TEXT NOT NULL,
      creados      INTEGER NOT NULL DEFAULT 0,
      actualizados INTEGER NOT NULL DEFAULT 0,
      salteados    INTEGER NOT NULL DEFAULT 0,
      usuario      TEXT NOT NULL,
      creado_en    TEXT NOT NULL,
      deshecha_en  TEXT
    )
  `)
  await database.execute(`
    CREATE TABLE IF NOT EXISTS importaciones_items (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      importacion_id INTEGER NOT NULL,
      entidad        TEXT NOT NULL,
      entidad_id     INTEGER NOT NULL,
      accion         TEXT NOT NULL,
      antes          TEXT,
      FOREIGN KEY (importacion_id) REFERENCES importaciones(id)
    )
  `)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_importaciones_items ON importaciones_items(importacion_id)`)

  // Avisos por WhatsApp (39): cada aviso que se mandó ('enviado') o que se sacó de la bandeja
  // ('descartado'). Los pendientes se calculan (no se guardan): así no aparecen dos veces ni se
  // repiten entre PCs. tipo + ref_id + periodo dicen qué aviso es (ref_id apunta a la OT, el
  // presupuesto, la cita, el cliente del saldo, la garantía o la orden de compra según el tipo;
  // periodo: el día del turno, el día del aviso de saldo…). local_aviso: el local de la PC que lo
  // mandó (NULL con 1 PC). Viaja a todas las PCs: lo enviado en una caja sale de la bandeja de las demás.
  await database.execute(`
    CREATE TABLE IF NOT EXISTS avisos_whatsapp (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      tipo         TEXT NOT NULL,
      ref_id       INTEGER,
      periodo      TEXT NOT NULL DEFAULT '',
      cliente_id   INTEGER,
      proveedor_id INTEGER,
      estado       TEXT NOT NULL,
      texto        TEXT,
      local_aviso  TEXT,
      responsable  TEXT NOT NULL,
      fecha        TEXT NOT NULL,
      FOREIGN KEY (cliente_id)   REFERENCES clientes(id),
      FOREIGN KEY (proveedor_id) REFERENCES proveedores(id)
    )
  `)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_avisos_whatsapp_ref ON avisos_whatsapp(tipo, ref_id)`)

  // Agenda de turnos (39b). Un servicio es un producto de tipo 'servicio' (sin stock): sus datos
  // de agenda son columnas de productos (más abajo). Recursos que se reservan (sillón, camilla,
  // equipo láser), de un local (local_recurso; NULL = todos).
  await database.execute(`
    CREATE TABLE IF NOT EXISTS recursos_agenda (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre        TEXT NOT NULL,
      tipo          TEXT,
      local_recurso TEXT,
      activo        INTEGER NOT NULL DEFAULT 1,
      orden         INTEGER NOT NULL DEFAULT 0,
      creado_en     TEXT NOT NULL
    )
  `)
  // Insumos que descuenta cada servicio al cobrarlo (tintura 60 ml).
  await database.execute(`
    CREATE TABLE IF NOT EXISTS servicio_insumos (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      servicio_id INTEGER NOT NULL,
      producto_id INTEGER NOT NULL,
      cantidad    REAL NOT NULL,
      FOREIGN KEY (servicio_id) REFERENCES productos(id),
      FOREIGN KEY (producto_id) REFERENCES productos(id)
    )
  `)
  // Quién hace cada servicio y su comisión: 'general' (el % del profesional), 'pct' o 'fijo' (centavos).
  await database.execute(`
    CREATE TABLE IF NOT EXISTS servicio_profesionales (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      servicio_id    INTEGER NOT NULL,
      empleado_id    INTEGER NOT NULL,
      comision_tipo  TEXT NOT NULL DEFAULT 'general',
      comision_valor REAL NOT NULL DEFAULT 0,
      FOREIGN KEY (servicio_id) REFERENCES productos(id),
      FOREIGN KEY (empleado_id) REFERENCES empleados(id)
    )
  `)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_servicio_insumos ON servicio_insumos(servicio_id)`)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_servicio_profesionales ON servicio_profesionales(servicio_id)`)
  // Turnos (39b): una cita es un turno (columnas estado, origen… en citas, más abajo). Sus servicios,
  // con quién los hace y el precio y la duración de ese momento. local_origen = el de la cita.
  await database.execute(`
    CREATE TABLE IF NOT EXISTS cita_servicios (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      cita_id         INTEGER NOT NULL,
      servicio_id     INTEGER,
      empleado_id     INTEGER,
      nombre          TEXT NOT NULL,
      duracion_min    INTEGER NOT NULL,
      preparacion_min INTEGER NOT NULL DEFAULT 0,
      precio          INTEGER NOT NULL DEFAULT 0,
      orden           INTEGER NOT NULL DEFAULT 0,
      local_origen    TEXT,
      FOREIGN KEY (cita_id) REFERENCES citas(id),
      FOREIGN KEY (servicio_id) REFERENCES productos(id)
    )
  `)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_cita_servicios ON cita_servicios(cita_id)`)
  // Descansos de cada profesional por día de la semana (0 = domingo), "13:00" a "14:00".
  await database.execute(`
    CREATE TABLE IF NOT EXISTS agenda_descansos (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      empleado_id INTEGER NOT NULL,
      dia_semana  INTEGER NOT NULL,
      desde       TEXT NOT NULL,
      hasta       TEXT NOT NULL,
      FOREIGN KEY (empleado_id) REFERENCES empleados(id)
    )
  `)
  // Bloqueos puntuales ("Trámite de 10 a 11") de un profesional o de un recurso.
  await database.execute(`
    CREATE TABLE IF NOT EXISTS agenda_bloqueos (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      empleado_id  INTEGER,
      recurso_id   INTEGER,
      inicio       TEXT NOT NULL,
      fin          TEXT NOT NULL,
      motivo       TEXT,
      creado_en    TEXT NOT NULL,
      local_origen TEXT
    )
  `)
  // Lista de espera: quién quiere un turno, para qué servicio, con quién y en qué franja.
  await database.execute(`
    CREATE TABLE IF NOT EXISTS lista_espera (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      cliente_id   INTEGER,
      nombre       TEXT NOT NULL,
      telefono     TEXT,
      servicio_id  INTEGER,
      empleado_id  INTEGER,
      preferencia  TEXT,
      desde_fecha  TEXT,
      hasta_fecha  TEXT,
      franja_desde TEXT,
      franja_hasta TEXT,
      estado       TEXT NOT NULL DEFAULT 'esperando',
      cita_id      INTEGER,
      creado_en    TEXT NOT NULL,
      local_origen TEXT
    )
  `)
  // Señas de los turnos: dinero cobrado por adelantado, del turno y del cliente. estado:
  // 'pendiente' | 'esperando' | 'pagada' | 'aplicada' (descontada al cobrar) | 'devuelta' | 'saldo'
  // (pasó a saldo a favor) | 'retenida' | 'vencida'. El cobro (cobros_caja.cita_id) la pone en la caja.
  await database.execute(`
    CREATE TABLE IF NOT EXISTS senas_turno (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      cita_id           INTEGER NOT NULL,
      cliente_id        INTEGER,
      monto             INTEGER NOT NULL,
      forma             TEXT NOT NULL,
      estado            TEXT NOT NULL DEFAULT 'pendiente',
      referencia        TEXT,
      mp_preferencia_id TEXT,
      link              TEXT,
      vence_en          TEXT,
      cobro_caja_id     INTEGER,
      venta_pos_id      INTEGER,
      creado_en         TEXT NOT NULL,
      pagada_en         TEXT,
      resuelta_en       TEXT,
      FOREIGN KEY (cita_id) REFERENCES citas(id)
    )
  `)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_senas_turno ON senas_turno(cita_id)`)

  // Ficha técnica del cliente (39c): cada cambio es una fila nueva (historial: quién y cuándo);
  // la vigente es la última. Fórmula, tipo de cabello o piel, "Tener en cuenta" y "Le gusta".
  await database.execute(`
    CREATE TABLE IF NOT EXISTS fichas_tecnicas (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      cliente_id      INTEGER NOT NULL,
      formula         TEXT,
      tipo            TEXT,
      tener_en_cuenta TEXT,
      le_gusta        TEXT,
      creado_por      TEXT NOT NULL,
      creado_en       TEXT NOT NULL,
      FOREIGN KEY (cliente_id) REFERENCES clientes(id)
    )
  `)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_fichas_tecnicas ON fichas_tecnicas(cliente_id, creado_en)`)
  // Paquetes de sesiones (39c). La definición es un producto de tipo 'paquete' (se vende en el POS
  // a productos.precio) con sus condiciones acá y sus líneas (servicio y cantidad de sesiones).
  // forma_pago: 'todo' | 'mitad' (la segunda mitad a la cuenta corriente) | 'cuenta'. vence_meses
  // NULL = no vence. regla_falta: 'descontar' | 'no' | 'preguntar'. al_vencer: 'perder' | 'saldo' |
  // 'extender' (1 mes, una vez). locales: JSON con ids (NULL = todos).
  await database.execute(`
    CREATE TABLE IF NOT EXISTS paquetes (
      id                 INTEGER PRIMARY KEY AUTOINCREMENT,
      producto_id        INTEGER NOT NULL,
      modo_precio        TEXT NOT NULL DEFAULT 'pct',
      descuento_pct      REAL NOT NULL DEFAULT 0,
      forma_pago         TEXT NOT NULL DEFAULT 'todo',
      vence_meses        INTEGER,
      frecuencia_semanas INTEGER,
      regla_falta        TEXT NOT NULL DEFAULT 'descontar',
      compartible        INTEGER NOT NULL DEFAULT 0,
      al_vencer          TEXT NOT NULL DEFAULT 'perder',
      locales            TEXT,
      creado_en          TEXT NOT NULL,
      actualizado_en     TEXT NOT NULL,
      FOREIGN KEY (producto_id) REFERENCES productos(id)
    )
  `)
  await database.execute(`
    CREATE TABLE IF NOT EXISTS paquete_lineas (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      paquete_id  INTEGER NOT NULL,
      servicio_id INTEGER NOT NULL,
      cantidad    INTEGER NOT NULL,
      FOREIGN KEY (paquete_id) REFERENCES paquetes(id),
      FOREIGN KEY (servicio_id) REFERENCES productos(id)
    )
  `)
  // Lo que compró cada cliente: una copia de las condiciones al comprarlo (los cambios del paquete
  // después no lo afectan). estado: 'activo' | 'terminado' | 'vencido'.
  await database.execute(`
    CREATE TABLE IF NOT EXISTS paquetes_cliente (
      id                 INTEGER PRIMARY KEY AUTOINCREMENT,
      cliente_id         INTEGER NOT NULL,
      paquete_id         INTEGER,
      producto_id        INTEGER,
      nombre             TEXT NOT NULL,
      precio             INTEGER NOT NULL,
      sesiones           INTEGER NOT NULL,
      valor_sesion       INTEGER NOT NULL,
      forma_pago         TEXT NOT NULL,
      regla_falta        TEXT NOT NULL,
      compartible        INTEGER NOT NULL DEFAULT 0,
      al_vencer          TEXT NOT NULL,
      frecuencia_semanas INTEGER,
      comprado_en        TEXT NOT NULL,
      vence_en           TEXT,
      extendido          INTEGER NOT NULL DEFAULT 0,
      estado             TEXT NOT NULL DEFAULT 'activo',
      venta_pos_id       INTEGER,
      por_cobrar_id      INTEGER,
      local_origen       TEXT,
      FOREIGN KEY (cliente_id) REFERENCES clientes(id)
    )
  `)
  await database.execute(`
    CREATE TABLE IF NOT EXISTS paquetes_cliente_lineas (
      id                 INTEGER PRIMARY KEY AUTOINCREMENT,
      paquete_cliente_id INTEGER NOT NULL,
      servicio_id        INTEGER,
      nombre             TEXT NOT NULL,
      cantidad           INTEGER NOT NULL,
      FOREIGN KEY (paquete_cliente_id) REFERENCES paquetes_cliente(id)
    )
  `)
  // Cada sesión usada o perdida: motivo 'usada' | 'no_vino' | 'vencida', con su valor (el de la
  // sesión del paquete) para la comisión y el pasivo.
  await database.execute(`
    CREATE TABLE IF NOT EXISTS paquetes_sesiones (
      id                 INTEGER PRIMARY KEY AUTOINCREMENT,
      paquete_cliente_id INTEGER NOT NULL,
      servicio_id        INTEGER,
      cita_id            INTEGER,
      venta_pos_id       INTEGER,
      empleado_id        INTEGER,
      fecha              TEXT NOT NULL,
      valor              INTEGER NOT NULL DEFAULT 0,
      motivo             TEXT NOT NULL,
      creado_en          TEXT NOT NULL,
      FOREIGN KEY (paquete_cliente_id) REFERENCES paquetes_cliente(id)
    )
  `)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_paquetes_cliente ON paquetes_cliente(cliente_id, estado)`)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_paquetes_sesiones ON paquetes_sesiones(paquete_cliente_id)`)

  // Consentimientos firmados (39c): la fecha viaja a todas las PCs; el PDF o la foto queda en la
  // PC donde se cargó (adjuntos, entidad 'consentimiento').
  await database.execute(`
    CREATE TABLE IF NOT EXISTS consentimientos (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      cliente_id INTEGER NOT NULL,
      fecha      TEXT NOT NULL,
      nota       TEXT,
      creado_por TEXT NOT NULL,
      creado_en  TEXT NOT NULL,
      FOREIGN KEY (cliente_id) REFERENCES clientes(id)
    )
  `)

  // Registro de las fotos de la ficha (39d): viaja a todas las PCs para que se sepa que existe
  // ("Foto guardada en Local Centro"); el archivo queda en la PC donde se sacó (adjuntos).
  // adjunto_id es el adjunto de ESTA PC (no viaja: en las otras queda vacío).
  await database.execute(`
    CREATE TABLE IF NOT EXISTS fotos_cliente (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      cliente_id   INTEGER NOT NULL,
      cita_id      INTEGER,
      adjunto_id   INTEGER,
      etiqueta     TEXT,
      creado_en    TEXT NOT NULL,
      local_origen TEXT,
      FOREIGN KEY (cliente_id) REFERENCES clientes(id)
    )
  `)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_fotos_cliente ON fotos_cliente(cliente_id)`)

  // Facturación electrónica de ARCA (40). Cada comprobante que se pide a ARCA, con su estado:
  // 'pendiente' (en cola: sin internet o ARCA caído), 'autorizado' (con CAE), 'rechazado' (con el
  // motivo, para corregir y reintentar) o 'descartado'. Vinculado a la venta, el turno, la OT, el
  // cobro o la devolución. La respuesta de ARCA se guarda completa. numero_pedido: el número que se
  // pidió la última vez (si la respuesta no llegó, se consulta antes de pedir otro).
  await database.execute(`
    CREATE TABLE IF NOT EXISTS comprobantes_arca (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      entorno          TEXT NOT NULL,
      tipo_cbte        INTEGER NOT NULL,
      pto_vta          INTEGER NOT NULL,
      numero           INTEGER,
      numero_pedido    INTEGER,
      fecha            TEXT NOT NULL,
      concepto         INTEGER NOT NULL,
      doc_tipo         INTEGER NOT NULL,
      doc_nro          TEXT NOT NULL,
      condicion_iva_receptor INTEGER NOT NULL,
      receptor_nombre  TEXT,
      receptor_domicilio TEXT,
      imp_total        INTEGER NOT NULL,
      imp_neto         INTEGER NOT NULL,
      imp_iva          INTEGER NOT NULL,
      imp_op_ex        INTEGER NOT NULL DEFAULT 0,
      imp_no_gravado   INTEGER NOT NULL DEFAULT 0,
      iva_json         TEXT,
      items_json       TEXT NOT NULL,
      asociado_id      INTEGER,
      venta_pos_id     INTEGER,
      cita_id          INTEGER,
      ot_id            INTEGER,
      cobro_caja_id    INTEGER,
      devolucion_id    INTEGER,
      estado           TEXT NOT NULL DEFAULT 'pendiente',
      cae              TEXT,
      cae_vto          TEXT,
      observaciones    TEXT,
      errores          TEXT,
      respuesta        TEXT,
      intentos         INTEGER NOT NULL DEFAULT 0,
      ultimo_intento   TEXT,
      creado_en        TEXT NOT NULL,
      autorizado_en    TEXT
    )
  `)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_comprobantes_arca_venta ON comprobantes_arca(venta_pos_id)`)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_comprobantes_arca_estado ON comprobantes_arca(estado)`)
  // Qué caja usa cada punto de venta de ARCA (40): viaja a todas las PCs para que dos cajas no
  // elijan el mismo (la numeración chocaría). equipo = dispositivo_uid de la PC.
  await database.execute(`
    CREATE TABLE IF NOT EXISTS arca_puntos_venta (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      pto_vta        INTEGER NOT NULL UNIQUE,
      equipo         TEXT NOT NULL,
      nombre_caja    TEXT,
      actualizado_en TEXT NOT NULL
    )
  `)
  // Parámetros fiscales que cambian por resolución (no fijos en el código): el umbral para
  // identificar al consumidor final, el dominio del QR, etc.
  await database.execute(`
    CREATE TABLE IF NOT EXISTS parametros_fiscales (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      clave       TEXT NOT NULL UNIQUE,
      valor       TEXT NOT NULL,
      descripcion TEXT
    )
  `)
  await database.execute(`INSERT OR IGNORE INTO parametros_fiscales (clave, valor, descripcion) VALUES
    ('umbral_identificar_cf', '1000000000', 'Desde este total (centavos) se identifica al consumidor final: $ 10.000.000 (RG 5616/5700).'),
    ('qr_url', 'https://www.arca.gob.ar/fe/qr/?p=', 'Dirección del QR de los comprobantes (RG 4892).')`)

  // 42f: Tiendanube y Mercado Libre (42) se sacaron de la 4.0. Sus tablas (conectores, vinculos_online,
  // ventas_online, conectores_cola y conectores_actividad) ya no se crean en las bases nuevas; en las
  // PC que ya las tienen quedan como están (vacías: nunca se publicó una versión con conectores).
  // El código está en el historial de git (commits 405318d a 933f1b9).
  // Documentos (42b). Tablas nuevas (no tocan datos):
  //  - documentos_eventos: qué pasó con cada documento (emitido, impreso, reimpreso, enviado por
  //    WhatsApp, guardado en PDF). tipo dice de qué tabla es documento_id (ver sync/esquema).
  //  - documentos_sueltos: los que no tienen una venta, un presupuesto o una OT detrás (recibo,
  //    remito sin OT, constancia de garantía, nota de pedido, constancia de recepción), con su
  //    número propio por caja y tipo. datos: JSON con lo de cada tipo.
  await database.execute(`
    CREATE TABLE IF NOT EXISTS documentos_eventos (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      tipo         TEXT NOT NULL,
      documento_id INTEGER NOT NULL,
      evento       TEXT NOT NULL,
      detalle      TEXT,
      usuario      TEXT,
      fecha        TEXT NOT NULL
    )
  `)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_documentos_eventos_doc ON documentos_eventos(tipo, documento_id)`)
  await database.execute(`
    CREATE TABLE IF NOT EXISTS documentos_sueltos (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      tipo             TEXT NOT NULL,
      numero           INTEGER NOT NULL,
      cliente_id       INTEGER,
      cliente_nombre   TEXT,
      cliente_telefono TEXT,
      total            INTEGER NOT NULL DEFAULT 0,
      datos            TEXT,
      cobro_caja_id    INTEGER,
      anulado          INTEGER NOT NULL DEFAULT 0,
      fecha            TEXT NOT NULL,
      creado_por       TEXT,
      creado_en        TEXT NOT NULL
    )
  `)

  // 42b: "¿Te sirvió esta guía?" de Ayuda. Solo en esta PC (no se sincroniza).
  await database.execute(`
    CREATE TABLE IF NOT EXISTS ayuda_votos (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      guia      TEXT NOT NULL,
      util      INTEGER NOT NULL,
      creado_en TEXT NOT NULL
    )
  `)

  // Fidelidad (42c). Tablas nuevas (no tocan datos):
  //  - fidelidad_programas: cada premio ('sellos' | 'puntos' | 'niveles' | 'cumple') con sus
  //    opciones (config JSON), el servicio de la tarjeta de sellos y el servicio o producto de regalo.
  //  - fidelidad_movimientos: el saldo de cada clienta en cada premio es la suma de `cantidad`
  //    (+ sello, − premio usado, vencimiento, inicial, puntos, nivel, ajuste). `clave` evita
  //    contar dos veces lo mismo (la línea de la venta, la devolución, el vencimiento de un día).
  //  - visitas_importadas: el historial que entró desde un Excel. No son ventas: no tocan caja,
  //    ventas ni lo facturado.
  //  - fidelidad_importaciones: cada importación del historial (se puede deshacer 7 días).
  //  - fidelidad_metricas (solo en esta PC): visitas, ritmo y estado de cada clienta, calculados.
  await database.execute(`
    CREATE TABLE IF NOT EXISTS fidelidad_programas (
      id                 INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre             TEXT NOT NULL,
      tipo               TEXT NOT NULL,
      config             TEXT,
      servicio_id        INTEGER,
      premio_producto_id INTEGER,
      estado             TEXT NOT NULL DEFAULT 'activo',
      locales            TEXT,
      comision_modo      TEXT NOT NULL DEFAULT 'completa',
      comision_valor     INTEGER NOT NULL DEFAULT 0,
      vence_meses        INTEGER,
      acumulable         INTEGER NOT NULL DEFAULT 0,
      contar_historial   INTEGER NOT NULL DEFAULT 0,
      mostrar_ticket     INTEGER NOT NULL DEFAULT 1,
      avisar             INTEGER NOT NULL DEFAULT 1,
      creado_por         TEXT,
      creado_en          TEXT NOT NULL,
      actualizado_en     TEXT NOT NULL
    )
  `)
  await database.execute(`
    CREATE TABLE IF NOT EXISTS fidelidad_movimientos (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      programa_id     INTEGER NOT NULL,
      cliente_id      INTEGER NOT NULL,
      tipo            TEXT NOT NULL,
      cantidad        INTEGER NOT NULL,
      venta_pos_id    INTEGER,
      venta_linea_uid TEXT,
      cita_id         INTEGER,
      importacion_id  INTEGER,
      usuario         TEXT,
      motivo          TEXT,
      fecha           TEXT NOT NULL,
      creado_en       TEXT NOT NULL
    )
  `)
  await database.execute(`CREATE UNIQUE INDEX IF NOT EXISTS ux_fidelidad_mov_linea ON fidelidad_movimientos(programa_id, venta_linea_uid, tipo) WHERE venta_linea_uid IS NOT NULL`)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_fidelidad_mov_cliente ON fidelidad_movimientos(cliente_id, programa_id)`)
  await database.execute(`
    CREATE TABLE IF NOT EXISTS visitas_importadas (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      cliente_id     INTEGER NOT NULL,
      fecha          TEXT NOT NULL,
      servicio_id    INTEGER,
      servicio       TEXT,
      empleado_id    INTEGER,
      profesional    TEXT,
      importe        INTEGER NOT NULL DEFAULT 0,
      importacion_id INTEGER,
      creado_en      TEXT NOT NULL
    )
  `)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_visitas_importadas_cliente ON visitas_importadas(cliente_id, fecha)`)
  await database.execute(`
    CREATE TABLE IF NOT EXISTS fidelidad_importaciones (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      archivos       TEXT NOT NULL,
      filas          INTEGER NOT NULL DEFAULT 0,
      visitas        INTEGER NOT NULL DEFAULT 0,
      resumen        TEXT,
      estado         TEXT NOT NULL DEFAULT 'hecha',
      deshacer_hasta TEXT,
      usuario        TEXT,
      creado_en      TEXT NOT NULL,
      deshecha_en    TEXT
    )
  `)
  await database.execute(`
    CREATE TABLE IF NOT EXISTS fidelidad_metricas (
      cliente_id     INTEGER PRIMARY KEY,
      visitas        INTEGER NOT NULL DEFAULT 0,
      visitas_12m    INTEGER NOT NULL DEFAULT 0,
      importadas     INTEGER NOT NULL DEFAULT 0,
      primera        TEXT,
      ultima         TEXT,
      gastado        INTEGER NOT NULL DEFAULT 0,
      ritmo          REAL,
      desvio         REAL,
      proxima        TEXT,
      estado         TEXT,
      profesional    TEXT,
      actualizado_en TEXT NOT NULL
    )
  `)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_fidelidad_metricas_estado ON fidelidad_metricas(estado)`)

  // Listas de precios (42e). Tablas nuevas (no tocan datos). "Minorista" no se guarda: es el precio
  // de siempre (productos.precio).
  //  - listas_precio: cada lista con su ajuste en % sobre el precio de venta (ej. -15) y si está activa.
  //  - precios_lista: el precio fijo opcional de un producto en una lista (si no hay, se usa el %).
  await database.execute(`
    CREATE TABLE IF NOT EXISTS listas_precio (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre         TEXT NOT NULL,
      ajuste_pct     REAL NOT NULL DEFAULT 0,
      activa         INTEGER NOT NULL DEFAULT 1,
      creado_en      TEXT NOT NULL,
      actualizado_en TEXT NOT NULL,
      solo_estos     INTEGER DEFAULT 0,
      para_quien     TEXT
    )
  `)
  await database.execute(`
    CREATE TABLE IF NOT EXISTS precios_lista (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      lista_id       INTEGER NOT NULL,
      producto_id    INTEGER NOT NULL,
      precio         INTEGER NOT NULL,
      actualizado_en TEXT NOT NULL
    )
  `)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_precios_lista_lista ON precios_lista(lista_id, producto_id)`)
  // Catálogo online (51): las fotos de productos ya subidas a Supabase (huella de la imagen → url),
  // para no volver a subir una que no cambió. Solo de esta PC (no viaja).
  await database.execute(`
    CREATE TABLE IF NOT EXISTS fotos_online (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      producto_id INTEGER NOT NULL,
      huella      TEXT NOT NULL,
      url         TEXT NOT NULL,
      subida_en   TEXT NOT NULL
    )
  `)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_fotos_online_huella ON fotos_online(huella)`)
  // Pedidos online (52): la copia de esta PC de los pedidos del catálogo, el mayorista, WhatsApp y la
  // carta para llevar. id es el de Supabase; datos, el pedido completo (JSON, con sus ítems). Cada PC
  // trae su copia con su propio cursor (no viaja): el estado lo manda Supabase.
  await database.execute(`
    CREATE TABLE IF NOT EXISTS pedidos_online (
      id          TEXT PRIMARY KEY,
      numero      INTEGER NOT NULL,
      canal       TEXT NOT NULL,
      estado      TEXT NOT NULL,
      pago        TEXT,
      pago_estado TEXT,
      total       INTEGER NOT NULL DEFAULT 0,
      datos       TEXT NOT NULL,
      cliente_id  INTEGER,
      venta_id    INTEGER,
      visto       INTEGER DEFAULT 0,
      creado_en   TEXT NOT NULL
    )
  `)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_pedidos_online_creado ON pedidos_online(creado_en)`)
  // El salón en vivo (55): la copia de esta PC de lo que pasa en las mesas (carta-pc traer). ids de
  // Supabase; datos, la fila completa (JSON: los comensales de la sesión, los platos de la ronda).
  // Cada PC trae lo suyo con su cursor (no viaja): el estado vive en Supabase. limpia: la mesa ya se
  // limpió después de cerrar esta sesión (si no, queda "por limpiar"). impresa: ya salió la comanda.
  await database.execute(`
    CREATE TABLE IF NOT EXISTS carta_sesiones (
      id          TEXT PRIMARY KEY,
      mesa_uid    TEXT,
      estado      TEXT NOT NULL,
      datos       TEXT NOT NULL,
      limpia      INTEGER DEFAULT 0,
      abierta_en  TEXT,
      cerrada_en  TEXT
    )
  `)
  await database.execute(`
    CREATE TABLE IF NOT EXISTS carta_rondas (
      id         TEXT PRIMARY KEY,
      sesion_id  TEXT NOT NULL,
      estado     TEXT NOT NULL,
      datos      TEXT NOT NULL,
      impresa    INTEGER DEFAULT 0,
      enviada_en TEXT
    )
  `)
  await database.execute(`
    CREATE TABLE IF NOT EXISTS carta_avisos (
      id        INTEGER PRIMARY KEY,
      sesion_id TEXT,
      mesa_uid  TEXT,
      tipo      TEXT NOT NULL,
      estado    TEXT NOT NULL,
      datos     TEXT NOT NULL,
      creado_en TEXT
    )
  `)
  await database.execute(`
    CREATE TABLE IF NOT EXISTS carta_pagos (
      id        TEXT PRIMARY KEY,
      sesion_id TEXT NOT NULL,
      estado    TEXT NOT NULL,
      medio     TEXT,
      datos     TEXT NOT NULL
    )
  `)
  // 58: las comandas (una por ronda y estación, con su estado y sus horas: mesa_comandas de Supabase),
  // con el mismo cursor y el mismo manejo que carta_rondas. datos, la fila completa (JSON). No viaja.
  await database.execute(`
    CREATE TABLE IF NOT EXISTS carta_comandas (
      id        TEXT PRIMARY KEY,
      sesion_id TEXT NOT NULL,
      ronda_id  TEXT NOT NULL,
      estacion  TEXT NOT NULL,
      estado    TEXT NOT NULL,
      datos     TEXT NOT NULL,
      pedida_en TEXT
    )
  `)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_carta_comandas_sesion ON carta_comandas(sesion_id)`)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_carta_rondas_sesion ON carta_rondas(sesion_id)`)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_carta_pagos_sesion ON carta_pagos(sesion_id)`)
  // Comprobantes por pago de la mesa (56): la venta de una mesa sigue siendo una sola (stock y caja
  // igual); cada parte es un pago (Mercado Pago, en la mesa o lo cobrado en la caja) con su ticket
  // y su factura opcional. origen 'mp' | 'mesa' | 'caja'; pago_id, el de Supabase (NULL en caja);
  // modo 'todo' | 'iguales' | 'lo_suyo' | 'monto' (partes: entre cuántos, en iguales); monto y
  // propina en centavos (el monto, sin la propina); medio, cómo pagó ("Mercado Pago", "Efectivo");
  // mesa, "Mesa 7 · Salón"; items, JSON con los platos de lo_suyo; comprobante_id, su factura.
  // Tabla nueva (sin datos). Viaja con las ventas (alcance 'dispositivo').
  await database.execute(`
    CREATE TABLE IF NOT EXISTS venta_partes (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      uid               TEXT,
      venta_id          INTEGER NOT NULL,
      origen            TEXT NOT NULL,
      pago_id           TEXT,
      nombre            TEXT NOT NULL,
      modo              TEXT NOT NULL DEFAULT 'todo',
      partes            INTEGER,
      monto             INTEGER NOT NULL DEFAULT 0,
      propina           INTEGER NOT NULL DEFAULT 0,
      medio             TEXT,
      mesa              TEXT,
      items             TEXT,
      comprobante_id    INTEGER,
      ticket_impreso_en TEXT,
      creado_en         TEXT NOT NULL
    )
  `)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_venta_partes_venta ON venta_partes(venta_id)`)

  // Gastronomía (53): el plano del salón y los modificadores de los platos. Tablas nuevas (no tocan
  // datos). Salones y mesas son del local: viajan a todas las PCs (alcance 'licencia') y cada una
  // muestra las de su local (local_origen; NULL con 1 PC), como las tareas. Medidas en unidades de
  // la cuadrícula (lib/gastronomia/plano.ts). lugares: JSON [{ id, tipo, x, y, w, h, rot, texto }].
  // qr y qr_url los da Supabase al publicar el plano (carta-pc plano): el QR de la mesa no cambia.
  await database.execute(`
    CREATE TABLE IF NOT EXISTS salones (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      uid            TEXT,
      nombre         TEXT NOT NULL,
      orden          INTEGER NOT NULL DEFAULT 0,
      ancho          INTEGER NOT NULL DEFAULT 82,
      alto           INTEGER NOT NULL DEFAULT 48,
      lugares        TEXT NOT NULL DEFAULT '[]',
      local_origen   TEXT,
      creado_en      TEXT NOT NULL,
      actualizado_en TEXT NOT NULL
    )
  `)
  await database.execute(`
    CREATE TABLE IF NOT EXISTS mesas (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      uid            TEXT,
      salon_id       INTEGER NOT NULL,
      numero         TEXT NOT NULL,
      personas       INTEGER NOT NULL DEFAULT 4,
      forma          TEXT NOT NULL DEFAULT 'cuadrada',
      x              REAL NOT NULL DEFAULT 0,
      y              REAL NOT NULL DEFAULT 0,
      w              REAL NOT NULL DEFAULT 8,
      h              REAL NOT NULL DEFAULT 8,
      rot            INTEGER NOT NULL DEFAULT 0,
      nombre         TEXT,
      qr             TEXT,
      qr_url         TEXT,
      qr_impreso_en  TEXT,
      qr_formato     TEXT,
      activa         INTEGER DEFAULT 1,
      local_origen   TEXT,
      creado_en      TEXT NOT NULL,
      actualizado_en TEXT NOT NULL
    )
  `)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_mesas_salon ON mesas(salon_id)`)
  // Modificadores: un grupo ("Punto", "Guarnición", "Agregados", "Sacale") con sus opciones, que se
  // usa en muchos platos. tipo: 'elegir' | 'agregar' (suman precio) | 'sacar' (sin cargo). minimo 0 =
  // opcional. precio en centavos. Viajan como los productos.
  await database.execute(`
    CREATE TABLE IF NOT EXISTS opciones_grupos (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      uid            TEXT,
      nombre         TEXT NOT NULL,
      nombre_en      TEXT,
      tipo           TEXT NOT NULL DEFAULT 'elegir',
      minimo         INTEGER NOT NULL DEFAULT 0,
      maximo         INTEGER NOT NULL DEFAULT 1,
      orden          INTEGER NOT NULL DEFAULT 0,
      creado_en      TEXT NOT NULL,
      actualizado_en TEXT NOT NULL
    )
  `)
  await database.execute(`
    CREATE TABLE IF NOT EXISTS opciones (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      uid       TEXT,
      grupo_id  INTEGER NOT NULL,
      nombre    TEXT NOT NULL,
      nombre_en TEXT,
      precio    INTEGER NOT NULL DEFAULT 0,
      agotado   INTEGER DEFAULT 0,
      orden     INTEGER NOT NULL DEFAULT 0
    )
  `)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_opciones_grupo ON opciones(grupo_id)`)
  await database.execute(`
    CREATE TABLE IF NOT EXISTS producto_opciones_grupos (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      producto_id INTEGER NOT NULL,
      grupo_id    INTEGER NOT NULL,
      orden       INTEGER NOT NULL DEFAULT 0
    )
  `)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_producto_opciones_producto ON producto_opciones_grupos(producto_id)`)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_producto_opciones_grupo ON producto_opciones_grupos(grupo_id)`)

  // Tareas de hoy (45). Tabla nueva (no toca datos): lo que hay que hacer en el día, con responsable
  // opcional. Viaja a todas las PCs (alcance 'licencia'); local_origen dice de qué local es (NULL con
  // 1 PC: se ve en todos) y cada Inicio filtra por local en la consulta, como los turnos.
  await database.execute(`
    CREATE TABLE IF NOT EXISTS tareas (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      texto          TEXT NOT NULL,
      empleado_id    INTEGER,
      fecha          TEXT NOT NULL,
      hecha          INTEGER NOT NULL DEFAULT 0,
      hecha_por      TEXT,
      hecha_en       TEXT,
      local_origen   TEXT,
      creado_por     TEXT,
      creado_en      TEXT NOT NULL,
      actualizado_en TEXT NOT NULL
    )
  `)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_tareas_fecha ON tareas(fecha, hecha)`)

  // Qué comparte cada local (46, docs/MAPA-COMPARTIR.md). Tabla nueva (no toca datos): sin filas,
  // cada módulo vale lo de siempre. Viaja a todas las PCs (alcance 'licencia').
  await database.execute(`
    CREATE TABLE IF NOT EXISTS locales_compartir (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      local_ref      TEXT NOT NULL,
      modulo         TEXT NOT NULL,
      compartido     INTEGER NOT NULL,
      actualizado_en TEXT NOT NULL,
      valor          TEXT
    )
  `)
  await database.execute(`CREATE UNIQUE INDEX IF NOT EXISTS ux_locales_compartir ON locales_compartir(local_ref, modulo)`)
  // Para ver qué clientes ya atendió un local (cuando tiene los clientes separados).
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_ventas_pos_cliente ON ventas_pos(cliente_id)`)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_citas_cliente ON citas(cliente_id)`)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_ordenes_trabajo_cliente ON ordenes_trabajo(cliente_id)`)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_presupuestos_cliente ON presupuestos(cliente_id)`)

  // Migración: columna dni en empleados (DBs creadas antes de este cambio).
  try {
    await database.execute(`ALTER TABLE empleados ADD COLUMN dni TEXT`)
  } catch { /* la columna ya existe */ }

  // Migración: marca de contraseña por defecto (la completa 2026_12_hash_claves).
  try {
    await database.execute(`ALTER TABLE empleados ADD COLUMN debe_cambiar_clave INTEGER DEFAULT 0`)
  } catch { /* la columna ya existe */ }

  // Migración: unidad de medida en productos (DBs creadas antes de este cambio).
  // SQLite calcula el DEFAULT constante para las filas existentes sin reescribir la tabla.
  try {
    await database.execute(`ALTER TABLE productos ADD COLUMN unidad_medida TEXT NOT NULL DEFAULT 'unidad'`)
  } catch { /* la columna ya existe */ }

  // Migración: tipo del descuento por ítem en ventas POS (antes no se guardaba: el número
  // era % o $ según el tipo global del carrito). La migración 2026_12_centavos completa
  // las filas viejas; desde ahora se guarda al vender.
  try {
    await database.execute(`ALTER TABLE items_venta_pos ADD COLUMN tipo_descuento_item TEXT DEFAULT 'porcentaje'`)
  } catch { /* la columna ya existe */ }

  // Migración: borrador en productos (alta desde el punto de venta sin nombre ni precio).
  try {
    await database.execute(`ALTER TABLE productos ADD COLUMN borrador INTEGER DEFAULT 0`)
  } catch { /* la columna ya existe */ }

  // Migración: el historial de precios también registra cambios de costo (recepciones).
  // 'precio' = precio de venta (lo que muestra Lista de precios); 'costo' = costo.
  try {
    await database.execute(`ALTER TABLE historial_precios ADD COLUMN tipo TEXT DEFAULT 'precio'`)
  } catch { /* la columna ya existe */ }

  // Migración: código escaneado en los ítems vendidos ("Producto X" no tiene producto).
  try {
    await database.execute(`ALTER TABLE items_venta_pos ADD COLUMN codigo TEXT`)
  } catch { /* la columna ya existe */ }

  // Migración: lotes cargados en una recepción o un ingreso sin confirmar (JSON
  // [{ codigo, vencimiento, cantidad }]). Columna nueva y vacía: no toca datos existentes.
  try {
    await database.execute(`ALTER TABLE items_recepcion ADD COLUMN lotes TEXT`)
  } catch { /* la columna ya existe */ }
  try {
    await database.execute(`ALTER TABLE items_ingreso_stock ADD COLUMN lotes TEXT`)
  } catch { /* la columna ya existe */ }

  // Migración: plazo de pago del proveedor (días; 0 = contado). Para el vencimiento de lo que
  // queda a pagar al confirmar una recepción.
  try {
    await database.execute(`ALTER TABLE proveedores ADD COLUMN plazo_pago_dias INTEGER DEFAULT 0`)
  } catch { /* la columna ya existe */ }

  // Migración (1.9.0): cuándo se mandó (o copió, o se hizo el PDF de) el reclamo al proveedor de
  // una recepción. Las "posibles fugas" de Finanzas avisan si se cobró más de lo pactado sin reclamo.
  try {
    await database.execute(`ALTER TABLE recepciones ADD COLUMN reclamo_enviado_en TEXT`)
  } catch { /* la columna ya existe */ }

  // Migración (1.9.0): cuenta con la que se pagó un gasto de caja. NULL = la del efectivo
  // (Caja), de donde salían todos los gastos hasta 1.8.0.
  try {
    await database.execute(`ALTER TABLE gastos_operativos ADD COLUMN cuenta_id INTEGER`)
  } catch { /* la columna ya existe */ }

  // Migración (2.3.0): devoluciones con dinero, cambio y saldo a favor. Solo columnas nuevas:
  // las filas viejas quedan con NULL / el default, que significa "como antes".
  //  - devoluciones: cómo se devolvió (resolucion 'dinero'|'cambio'|'saldo'; NULL = antes de
  //    2.3.0, no movía plata), por qué medio, y si fue fuera de plazo, quién lo autorizó.
  //  - items_devolucion: si el ítem volvió al stock (dañado, abierto o vencido: no) y por qué.
  //  - cobros_caja.devolucion_id: el reintegro de una devolución (monto negativo).
  //  - ventas_pos: cliente, crédito de un cambio (devolución) y saldo a favor usado.
  for (const sql of [
    `ALTER TABLE devoluciones ADD COLUMN resolucion TEXT`,
    `ALTER TABLE devoluciones ADD COLUMN forma_devolucion TEXT`,
    `ALTER TABLE devoluciones ADD COLUMN fuera_plazo_dias INTEGER`,
    `ALTER TABLE devoluciones ADD COLUMN autorizado_por TEXT`,
    `ALTER TABLE items_devolucion ADD COLUMN vuelve_stock INTEGER DEFAULT 1`,
    `ALTER TABLE items_devolucion ADD COLUMN motivo_sin_stock TEXT`,
    `ALTER TABLE cobros_caja ADD COLUMN devolucion_id INTEGER`,
    `ALTER TABLE ventas_pos ADD COLUMN cliente_id INTEGER`,
    `ALTER TABLE ventas_pos ADD COLUMN credito INTEGER DEFAULT 0`,
    `ALTER TABLE ventas_pos ADD COLUMN credito_devolucion_id INTEGER`,
    `ALTER TABLE ventas_pos ADD COLUMN saldo_usado INTEGER DEFAULT 0`,
    // 2.4.0: DNI o CUIT del cliente (opcional; NULL en los clientes de antes).
    `ALTER TABLE clientes ADD COLUMN documento TEXT`,
    // 2.5.0: OT con fecha de entrega comprometida ('YYYY-MM-DD') y cuándo se cobró (NULL = sin cobrar).
    `ALTER TABLE ordenes_trabajo ADD COLUMN fecha_entrega TEXT`,
    `ALTER TABLE ordenes_trabajo ADD COLUMN cobrada_en TEXT`,
    // 2.8.0 (tickets): efectivo entregado (para el vuelto al reimprimir), cupón usado y serie vendida.
    `ALTER TABLE ventas_pos ADD COLUMN recibido INTEGER`,
    `ALTER TABLE ventas_pos ADD COLUMN cupon_codigo TEXT`,
    `ALTER TABLE ventas_pos ADD COLUMN cupon_pct REAL`,
    `ALTER TABLE items_venta_pos ADD COLUMN serie TEXT`,
    // 2.9.0 (cierre ciego): esperado, contado y diferencia por medio, fondo para mañana y retiro.
    `ALTER TABLE cierres_caja ADD COLUMN fondo_inicial INTEGER`,
    `ALTER TABLE cierres_caja ADD COLUMN efectivo_esperado INTEGER`,
    `ALTER TABLE cierres_caja ADD COLUMN efectivo_contado INTEGER`,
    `ALTER TABLE cierres_caja ADD COLUMN transferencia_contado INTEGER`,
    `ALTER TABLE cierres_caja ADD COLUMN tarjeta_contado INTEGER`,
    `ALTER TABLE cierres_caja ADD COLUMN mp_contado INTEGER`,
    `ALTER TABLE cierres_caja ADD COLUMN diferencia_efectivo INTEGER`,
    `ALTER TABLE cierres_caja ADD COLUMN diferencia_transferencia INTEGER`,
    `ALTER TABLE cierres_caja ADD COLUMN diferencia_tarjeta INTEGER`,
    `ALTER TABLE cierres_caja ADD COLUMN motivo_diferencia TEXT`,
    `ALTER TABLE cierres_caja ADD COLUMN fondo_manana INTEGER`,
    `ALTER TABLE cierres_caja ADD COLUMN retiro INTEGER`,
    `ALTER TABLE cierres_caja ADD COLUMN retiro_destino TEXT`,
    `ALTER TABLE cierres_caja ADD COLUMN contado_por TEXT`,
    `ALTER TABLE cierres_caja ADD COLUMN billetes TEXT`,
    // 2.9.0: nombre opcional de la venta en espera ("Señora de rojo").
    `ALTER TABLE ventas_en_espera ADD COLUMN nombre TEXT`,
    // 2.9.0 (promociones): la promo de cada ítem y la del medio de pago, para el ticket.
    `ALTER TABLE items_venta_pos ADD COLUMN promo_nombre TEXT`,
    `ALTER TABLE items_venta_pos ADD COLUMN promo_ahorro INTEGER DEFAULT 0`,
    `ALTER TABLE ventas_pos ADD COLUMN promo_medio TEXT`,
    `ALTER TABLE ventas_pos ADD COLUMN promo_medio_ahorro INTEGER DEFAULT 0`,
    // 2.9.0: meses de garantía por producto (NULL = el general de Configuración → Ticket).
    `ALTER TABLE productos ADD COLUMN garantia_meses INTEGER`,
    // 3.0.0 (Mercado Pago): pago u orden del cobro y si se verificó (1) o se registró sin verificar (0).
    `ALTER TABLE cobros_caja ADD COLUMN mp_payment_id TEXT`,
    `ALTER TABLE cobros_caja ADD COLUMN mp_order_id TEXT`,
    `ALTER TABLE cobros_caja ADD COLUMN mp_verificado INTEGER`,
    `ALTER TABLE cierres_caja ADD COLUMN mp_esperado INTEGER`,
    `ALTER TABLE cierres_caja ADD COLUMN diferencia_mp INTEGER`,
    // 3.5.0: código de producto de la balanza (PLU), sin ceros adelante. NULL = no se pesa en balanza.
    `ALTER TABLE productos ADD COLUMN plu TEXT`,
    // 3.7.0 (sincronización multi-local): la caja que generó la apertura o el cierre (NULL = esta PC).
    `ALTER TABLE cierres_caja ADD COLUMN dispositivo_uid TEXT`,
    `ALTER TABLE aperturas_caja ADD COLUMN dispositivo_uid TEXT`,
    // 3.7.0: uid (UUID) de cada fila que se sincroniza; se completa al pasar a multi-local.
    ...TABLAS_SYNC.map(t => `ALTER TABLE ${t} ADD COLUMN uid TEXT`),
    // 3.8.0 (multi-local): de qué caja y de qué local es cada fila de alcance 'dispositivo'
    // ('local' con licencia de 1 PC; con multi-local, la caja y el local de la PC que la hizo).
    // En cierres y aperturas dispositivo_uid ya existía (sin valor por defecto: 2026_12_cajas
    // completa las viejas y las nuevas lo ponen al insertar).
    ...TABLAS_DISPOSITIVO.flatMap(t => [
      `ALTER TABLE ${t} ADD COLUMN dispositivo_uid TEXT DEFAULT '${ESTA_PC}'`,
      `ALTER TABLE ${t} ADD COLUMN local_id TEXT DEFAULT '${ESTA_PC}'`,
    ]),
    // 3.8.0: movimiento de stock con la cantidad con signo que cambió el stock (stock por local =
    // suma de delta de sus movimientos) y número de caja de la venta (multi-local).
    `ALTER TABLE movimientos_stock ADD COLUMN delta REAL`,
    `ALTER TABLE ventas_pos ADD COLUMN caja INTEGER`,
    // 3.9.0 (multi-local): a qué local se imputa un gasto o un pago a proveedor. gastos_operativos:
    // NULL = el local de la caja que lo cargó (como antes), 'general' = gasto general de la licencia,
    // u otro local. por_pagar / pagos_proveedor: NULL = general (son de la licencia).
    `ALTER TABLE gastos_operativos ADD COLUMN local_gasto TEXT`,
    `ALTER TABLE por_pagar ADD COLUMN local_gasto TEXT`,
    `ALTER TABLE pagos_proveedor ADD COLUMN local_gasto TEXT`,
    // 3.9.0: alcance del cierre de mes ('todos' o el local) para no mezclar.
    `ALTER TABLE cierres_mes ADD COLUMN alcance TEXT`,
    // 39 (avisos por WhatsApp): si el cliente acepta avisos. NULL = según tenga teléfono (los de
    // antes y los importados); 0/1 = lo que se marcó en su ficha.
    `ALTER TABLE clientes ADD COLUMN acepta_avisos INTEGER`,
    // 39: el local donde se cargó la OT, el presupuesto o la cita (multi-local: cada local ve los
    // avisos de los suyos). NULL = con 1 PC o de antes: lo ven todos.
    `ALTER TABLE ordenes_trabajo ADD COLUMN local_origen TEXT`,
    `ALTER TABLE presupuestos ADD COLUMN local_origen TEXT`,
    `ALTER TABLE citas ADD COLUMN local_origen TEXT`,
    // 46: de qué local es el cliente (NULL = del grupo que comparte clientes: todos los de antes).
    `ALTER TABLE clientes ADD COLUMN local_origen TEXT`,
    // 39b (servicios): duración, limpieza después, color, recurso (desde qué minuto y cuántos lo usa;
    // NULL = el turno entero) y seña ('no' | 'pct' | 'fijo' | 'total'; valor: % o centavos).
    `ALTER TABLE productos ADD COLUMN duracion_min INTEGER`,
    `ALTER TABLE productos ADD COLUMN preparacion_min INTEGER DEFAULT 0`,
    `ALTER TABLE productos ADD COLUMN color TEXT`,
    `ALTER TABLE productos ADD COLUMN recurso_id INTEGER`,
    `ALTER TABLE productos ADD COLUMN recurso_desde_min INTEGER`,
    `ALTER TABLE productos ADD COLUMN recurso_min INTEGER`,
    `ALTER TABLE productos ADD COLUMN sena_tipo TEXT DEFAULT 'no'`,
    `ALTER TABLE productos ADD COLUMN sena_valor INTEGER DEFAULT 0`,
    // 39b (profesionales): atiende turnos, color y orden en la agenda, comisión general (%) y en qué
    // locales atiende (JSON con ids; NULL = en el de la PC donde se cargó o en todos con 1 PC).
    `ALTER TABLE empleados ADD COLUMN atiende_turnos INTEGER DEFAULT 0`,
    `ALTER TABLE empleados ADD COLUMN color_agenda TEXT`,
    `ALTER TABLE empleados ADD COLUMN orden_agenda INTEGER`,
    `ALTER TABLE empleados ADD COLUMN comision_pct REAL`,
    `ALTER TABLE empleados ADD COLUMN locales_agenda TEXT`,
    // 39b (turnos): estado ('reservado' | 'confirmado' | 'llego' | 'en_atencion' | 'cobrado' |
    // 'no_vino' | 'cancelado'), origen ('mostrador' | 'whatsapp' | 'online'), hora de llegada,
    // cancelación, sobreturno autorizado, serie (turnos repetidos), nota, recurso y cuándo lo usa,
    // limpieza después, precio de los servicios y la venta que lo cobró. Las citas de antes quedan
    // como turnos sin servicio ('reservado'), con su OT.
    `ALTER TABLE citas ADD COLUMN estado TEXT DEFAULT 'reservado'`,
    `ALTER TABLE citas ADD COLUMN origen TEXT DEFAULT 'mostrador'`,
    `ALTER TABLE citas ADD COLUMN llegada_en TEXT`,
    `ALTER TABLE citas ADD COLUMN motivo_cancelacion TEXT`,
    `ALTER TABLE citas ADD COLUMN cancelado_en TEXT`,
    `ALTER TABLE citas ADD COLUMN sobreturno INTEGER DEFAULT 0`,
    `ALTER TABLE citas ADD COLUMN serie_id TEXT`,
    `ALTER TABLE citas ADD COLUMN nota_profesional TEXT`,
    `ALTER TABLE citas ADD COLUMN recurso_id INTEGER`,
    `ALTER TABLE citas ADD COLUMN recurso_desde TEXT`,
    `ALTER TABLE citas ADD COLUMN recurso_hasta TEXT`,
    `ALTER TABLE citas ADD COLUMN preparacion_min INTEGER DEFAULT 0`,
    `ALTER TABLE citas ADD COLUMN precio INTEGER DEFAULT 0`,
    `ALTER TABLE citas ADD COLUMN venta_pos_id INTEGER`,
    // 39b: el cobro de una seña (va a "Señas" en Finanzas); la venta de un turno con la seña que
    // descontó; y en cada item de servicio, el profesional y la comisión calculada al cobrar.
    `ALTER TABLE cobros_caja ADD COLUMN cita_id INTEGER`,
    // 40 (ARCA): alícuota de IVA de cada producto ('21', '10.5', '27', '5', '2.5', '0', 'exento';
    // NULL = la de Configuración → Facturación) y datos fiscales del cliente (el número va en
    // documento: tipo 80 CUIT, 86 CUIL, 96 DNI; condición de IVA con los códigos de ARCA).
    `ALTER TABLE productos ADD COLUMN alicuota_iva TEXT`,
    `ALTER TABLE clientes ADD COLUMN tipo_doc INTEGER`,
    `ALTER TABLE clientes ADD COLUMN condicion_iva INTEGER`,
    `ALTER TABLE ventas_pos ADD COLUMN cita_id INTEGER`,
    `ALTER TABLE ventas_pos ADD COLUMN sena_aplicada INTEGER DEFAULT 0`,
    `ALTER TABLE items_venta_pos ADD COLUMN empleado_id INTEGER`,
    `ALTER TABLE items_venta_pos ADD COLUMN comision INTEGER DEFAULT 0`,
    // 39c: cumpleaños del cliente (opcional, 'YYYY-MM-DD'; el año puede ser 1900 si no se sabe),
    // nota técnica de cada turno, servicios que piden consentimiento firmado y, en las fotos de la
    // ficha (adjuntos, solo en esta PC), el turno y si es de antes o de después.
    `ALTER TABLE clientes ADD COLUMN fecha_nacimiento TEXT`,
    `ALTER TABLE citas ADD COLUMN nota_tecnica TEXT`,
    // 39c: cuándo pasó a En atención (para la puntualidad del reporte de turnos).
    `ALTER TABLE citas ADD COLUMN atencion_en TEXT`,
    `ALTER TABLE productos ADD COLUMN requiere_consentimiento INTEGER DEFAULT 0`,
    `ALTER TABLE adjuntos ADD COLUMN cita_id INTEGER`,
    `ALTER TABLE adjuntos ADD COLUMN etiqueta TEXT`,
    // 42 (conectores): canal de la venta (NULL = el local; 'tiendanube' | 'mercadolibre') y stock de
    // seguridad online propio del producto (NULL = el del conector).
    `ALTER TABLE ventas_pos ADD COLUMN canal TEXT`,
    `ALTER TABLE productos ADD COLUMN stock_seguridad_online REAL`,
    // 42c (fidelidad): el premio usado en una línea (programa y cuánto se descontó) y el turno que es
    // "el gratis" de una tarjeta de sellos.
    `ALTER TABLE items_venta_pos ADD COLUMN premio_programa_id INTEGER`,
    `ALTER TABLE items_venta_pos ADD COLUMN premio_ahorro INTEGER DEFAULT 0`,
    `ALTER TABLE citas ADD COLUMN premio_programa_id INTEGER`,
    // 42e (listas de precios): la lista por defecto del cliente y la lista con la que se vendió.
    `ALTER TABLE clientes ADD COLUMN lista_precio_id INTEGER`,
    `ALTER TABLE ventas_pos ADD COLUMN lista_precio_id INTEGER`,
    // 43: la nota de la línea en su propia columna (antes iba pegada al nombre y partía el ranking).
    `ALTER TABLE items_venta_pos ADD COLUMN nota TEXT`,
  ]) {
    try { await database.execute(sql) } catch { /* la columna ya existe */ }
  }
  for (const t of TABLAS_SYNC) await database.execute(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${t}_uid ON ${t}(uid)`)
  // Un cierre y una apertura por día y por caja (antes: por día). La de 2026_12_sync quita el
  // UNIQUE viejo de fecha en las bases que ya existían.
  await database.execute(`CREATE UNIQUE INDEX IF NOT EXISTS ux_cierres_caja_fecha ON cierres_caja(ifnull(dispositivo_uid, ''), fecha)`)
  await database.execute(`CREATE UNIQUE INDEX IF NOT EXISTS ux_aperturas_caja_fecha ON aperturas_caja(ifnull(dispositivo_uid, ''), fecha)`)
  // Sincronización (3.7.0): salida de cambios, estado y referencias que esperan su fila.
  await database.execute(`
    CREATE TABLE IF NOT EXISTS _sync_salida (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      tabla     TEXT NOT NULL,
      id_local  INTEGER NOT NULL,
      uid       TEXT,
      op        TEXT NOT NULL,
      creado_en TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    )
  `)
  await database.execute(`
    CREATE TABLE IF NOT EXISTS _sync_estado (
      id            INTEGER PRIMARY KEY CHECK (id = 1),
      aplicando     INTEGER NOT NULL DEFAULT 0,
      cursor        INTEGER NOT NULL DEFAULT 0,
      ultima_sync   TEXT,
      ultimo_error  TEXT,
      inicializado  INTEGER NOT NULL DEFAULT 0,
      usuarios_hash TEXT
    )
  `)
  // 3.8.0: esta caja y su local ('local' con 1 PC), su número de caja, las cajas y los locales de
  // la licencia (JSON, para mostrar "Caja 2 · Local Norte") y si ya se respaldó el stock inicial.
  for (const sql of [
    `ALTER TABLE _sync_estado ADD COLUMN dispositivo_uid TEXT NOT NULL DEFAULT '${ESTA_PC}'`,
    `ALTER TABLE _sync_estado ADD COLUMN local_id TEXT NOT NULL DEFAULT '${ESTA_PC}'`,
    `ALTER TABLE _sync_estado ADD COLUMN nro_caja INTEGER`,
    `ALTER TABLE _sync_estado ADD COLUMN cajas TEXT`,
    `ALTER TABLE _sync_estado ADD COLUMN locales TEXT`,
    `ALTER TABLE _sync_estado ADD COLUMN stock_inicial INTEGER NOT NULL DEFAULT 0`,
    // 39d: tablas para volver a bajar una vez (los turnos de otros locales que antes no se aplicaban).
    `ALTER TABLE _sync_estado ADD COLUMN rebajar TEXT`,
  ]) {
    try { await database.execute(sql) } catch { /* la columna ya existe */ }
  }
  await database.execute(`INSERT OR IGNORE INTO _sync_estado (id, aplicando, cursor) VALUES (1, 0, 0)`)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_ventas_pos_caja ON ventas_pos(dispositivo_uid, numero)`)
  // 3.8.0: el número de venta no se repite dentro de una caja (multi-local: caja × 1.000.000 +
  // secuencia, lib/numeracion). Si una base vieja tuviera números repetidos no se crea (no impide abrir).
  try {
    await database.execute(`CREATE UNIQUE INDEX IF NOT EXISTS ux_ventas_pos_caja_numero ON ventas_pos(ifnull(dispositivo_uid, ''), numero)`)
  } catch (e) { console.error('ux_ventas_pos_caja_numero', e) }
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_cobros_caja_caja ON cobros_caja(dispositivo_uid, fecha)`)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_movimientos_stock_local ON movimientos_stock(local_id, producto_id)`)
  await database.execute(`
    CREATE TABLE IF NOT EXISTS _sync_pendientes_fk (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      tabla         TEXT NOT NULL,
      uid           TEXT NOT NULL,
      tipo          TEXT NOT NULL,
      columna       TEXT,
      tabla_destino TEXT,
      uid_destino   TEXT,
      datos         TEXT,
      creado_en     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    )
  `)
  await database.execute(`CREATE INDEX IF NOT EXISTS ix_productos_plu ON productos(plu)`)

  // 42f: sin conectores. Los disparadores que encolaban la publicación de stock y precio, y los de
  // sincronización de sus tablas, se quitan donde existan (no borran datos).
  for (const t of ['_conectores_mov', '_conectores_stock', '_conectores_precio',
    ...['conectores', 'vinculos_online', 'ventas_online'].flatMap(x => [`_sync_${x}_ins`, `_sync_${x}_upd`, `_sync_${x}_del`])]) {
    await database.execute(`DROP TRIGGER IF EXISTS ${t}`)
  }

  // NOTA sobre productos.stock / movimientos_stock.cantidad / items_venta_pos.cantidad /
  // items_presupuesto.cantidad / items_orden_compra.cantidad / conjunto_componentes.cantidad
  // (INTEGER -> REAL): en DBs ya existentes estas columnas NO se migran con ALTER/recreación
  // de tabla, y es deliberado, no un olvido.
  // SQLite usa "type affinity", no tipado estricto: una columna declarada INTEGER que
  // recibe un valor como 2.5 lo guarda tal cual como REAL (no lo trunca ni lo redondea),
  // y SUM()/agregaciones sobre esa columna devuelven el resultado real correcto — probado
  // empíricamente antes de tomar esta decisión (ver Prompt 1: unidad de medida en productos).
  // El único efecto del tipo declarado es metadata en PRAGMA table_info, no el valor
  // almacenado ni el comportamiento en runtime. Las dos columnas agregadas en este prompt
  // (items_orden_compra.cantidad, conjunto_componentes.cantidad) son el mismo caso: mismo
  // criterio, sin necesidad de repetir la verificación empírica.
  // Reescribir estas 6 tablas (con FKs desde tablas relacionadas) para cambiar solo esa
  // metadata agregaría riesgo real de pérdida de datos sin ningún beneficio funcional.
  // El CREATE TABLE de arriba ya declara REAL para instalaciones nuevas.
}

// Índice único de DNI en empleados. Si ya hay DNI repetidos no se crea (queda la validación
// de empleadosStore) y se avisa una vez en el historial; cuando se corrigen, se crea en el
// siguiente inicio. Un fallo acá no impide abrir la app.
async function asegurarDniUnico(database: Db) {
  try {
    const existe = await database.select<{ n: number }[]>(
      `SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'index' AND name = 'ux_empleados_dni'`
    )
    if ((existe[0]?.n ?? 0) > 0) return

    const repetidos = await database.select<{ nombres: string }[]>(
      `SELECT GROUP_CONCAT(nombre, ' y ') AS nombres FROM empleados
       WHERE dni IS NOT NULL AND dni <> '' GROUP BY dni HAVING COUNT(*) > 1 ORDER BY MIN(id)`
    )
    if (repetidos.length === 0) {
      await database.execute(
        `CREATE UNIQUE INDEX IF NOT EXISTS ux_empleados_dni ON empleados(dni) WHERE dni IS NOT NULL AND dni <> ''`
      )
      return
    }
    const detalle = `${repetidos.length} DNI repetidos entre empleados: ${repetidos.map(r => r.nombres).join('; ')}. Corregilos en Configuración > Usuarios y roles.`
    const now = new Date().toISOString()
    await database.execute(
      `INSERT INTO historial_actividad (usuario, modulo, accion, detalle, fecha, creado_en)
       SELECT 'Sistema', 'Empleados', 'Encontró DNI repetidos', ?, ?, ?
       WHERE NOT EXISTS (SELECT 1 FROM historial_actividad WHERE accion = 'Encontró DNI repetidos' AND detalle = ?)`,
      [detalle, now, now, detalle]
    )
  } catch (e) {
    console.error('asegurarDniUnico', e)
  }
}

// Sólo configuración base. La app nunca carga datos de ejemplo: toda instalación
// (dev o producción) arranca vacía de datos de negocio.
// Cuentas y medios de cobro de fábrica (Finanzas). Solo agrega lo que falta: nunca pisa lo
// que el dueño cambió. efectivo → Caja; transferencia → Banco; tarjeta → Mercado Pago.
async function seedFinanzasBase(database: Db) {
  const ahora = new Date().toISOString()
  const hay = await database.select<{ n: number }[]>('SELECT COUNT(*) AS n FROM cuentas')
  if ((hay[0]?.n ?? 0) === 0) {
    await database.execute(
      `INSERT INTO cuentas (nombre, tipo, saldo_inicial, activa, orden, creado_en) VALUES
         ('Caja', 'efectivo', 0, 1, 1, ?), ('Banco', 'banco', 0, 1, 2, ?), ('Mercado Pago', 'mercadopago', 0, 1, 3, ?)`,
      [ahora, ahora, ahora])
  }
  const cuentaDe = (tipo: string) => `(SELECT id FROM cuentas WHERE tipo = '${tipo}' ORDER BY id LIMIT 1)`
  await database.execute(
    `INSERT OR IGNORE INTO medios_pago (forma_pago, cuenta_id) VALUES
       ('efectivo', ${cuentaDe('efectivo')}), ('transferencia', ${cuentaDe('banco')}), ('tarjeta', ${cuentaDe('mercadopago')}), ('qr', ${cuentaDe('mercadopago')})`)
  // Saldo a favor (2.3.0): medio sin cuenta ni comisión. No mueve dinero: usa el saldo del cliente.
  await database.execute(
    `INSERT OR IGNORE INTO medios_pago (forma_pago, cuenta_id, comision_pct, comision_fija, iva_sobre_comision)
     VALUES ('saldo_favor', NULL, 0, 0, 0)`)
}

async function seedDemoData(database: Db) {
  await seedRolesBase(database)
  await seedConfiguracionBase(database)
}

// Configuración base que necesita TODO local para funcionar (no son datos de ejemplo):
// plantillas de ticket/PDF, motivos de cancelación, categorías de gastos y tipo de
// cambio inicial. Idempotente.
async function seedConfiguracionBase(database: Db) {
  const now = new Date().toISOString()

  const bloquesTicketDefault = JSON.stringify([
    { id: 'encabezado',  tipo: 'encabezado',  activo: true,  negrita: false },
    { id: 'sep1',        tipo: 'separador',   activo: true  },
    { id: 'fecha',       tipo: 'fecha',       activo: true  },
    { id: 'numero_ot',   tipo: 'numero_ot',   activo: true  },
    { id: 'cliente',     tipo: 'cliente',     activo: true  },
    { id: 'sep2',        tipo: 'separador',   activo: true  },
    { id: 'productos',   tipo: 'productos',   activo: true  },
    { id: 'sep3',        tipo: 'separador',   activo: true  },
    { id: 'total',       tipo: 'total',       activo: true,  negrita: true },
    { id: 'forma_pago',  tipo: 'forma_pago',  activo: true  },
    { id: 'sep4',        tipo: 'separador',   activo: true  },
    { id: 'pie',         tipo: 'pie_pagina',  activo: true,  texto: '¡Gracias por su compra!' },
  ])
  await database.execute(
    `INSERT OR IGNORE INTO configuracion_ticket (id, bloques, ancho_papel, actualizado_en)
     VALUES (1, ?, '80mm', ?)`,
    [bloquesTicketDefault, now]
  )

  for (const tipo of ['presupuesto', 'remito', 'recibo']) {
    const bloquesPDFDefault = JSON.stringify([
      { id: 'encabezado', tipo: 'encabezado', activo: true },
      { id: 'datos_negocio', tipo: 'datos_negocio', activo: true },
      { id: 'sep1', tipo: 'separador', activo: true },
      { id: 'cliente', tipo: 'cliente', activo: true },
      { id: 'fecha', tipo: 'fecha', activo: true },
      { id: 'items', tipo: 'items', activo: true },
      { id: 'totales', tipo: 'totales', activo: true },
      { id: 'sep2', tipo: 'separador', activo: true },
      { id: 'pie', tipo: 'pie_pagina', activo: true, texto: 'Gracias por confiar en nosotros.' },
    ])
    await database.execute(
      `INSERT OR IGNORE INTO configuracion_pdf (tipo, bloques, actualizado_en) VALUES (?, ?, ?)`,
      [tipo, bloquesPDFDefault, now]
    )
  }

  const motivosFijos = ['Precio muy alto', 'Cliente desistió', 'Producto sin stock', 'Demora excesiva', 'Error de carga', 'Otro']
  for (const m of motivosFijos) {
    const existe = await database.select<{ n: number }[]>('SELECT COUNT(*) as n FROM motivos_cancelacion WHERE nombre = ?', [m])
    if ((existe[0]?.n ?? 0) === 0) {
      await database.execute('INSERT INTO motivos_cancelacion (nombre, fijo, creado_en) VALUES (?, 1, ?)', [m, now])
    }
  }

  // Categorías de gastos default (reusa tabla configuracion como kv)
  const catGastos = ['Servicios', 'Alquiler', 'Insumos', 'Transporte', 'Personal', 'Impuestos', 'Mantenimiento', 'Marketing', 'Otro']
  await database.execute(
    `INSERT OR IGNORE INTO configuracion (clave, valor) VALUES ('categorias_gastos', ?)`,
    [JSON.stringify(catGastos)]
  )

  // Producto centinela id 0 para las ventas de "Producto X" (código desconocido vendido
  // sin dar de alta): items_venta_pos.producto_id tiene FOREIGN KEY a productos y la
  // conexión las aplica, así que producto_id = 0 necesita esta fila. tipo 'libre' e
  // inactivo: no aparece en listados (cargarProductos excluye 'libre'), no tiene stock ni precio.
  await database.execute(
    `INSERT OR IGNORE INTO productos (id, nombre, tipo, precio, precio_costo, stock, stock_minimo, unidad_medida, activo, creado_en, actualizado_en)
     VALUES (0, 'Producto X (venta sin alta)', 'libre', 0, 0, 0, 0, 'unidad', 0, ?, ?)`,
    [now, now]
  )

  // Tipo de cambio inicial
  const tc = await database.select<{ n: number }[]>('SELECT COUNT(*) as n FROM tipos_cambio')
  if ((tc[0]?.n ?? 0) === 0) {
    await database.execute(
      `INSERT INTO tipos_cambio (valor, fecha, creado_por, creado_en) VALUES (?, ?, 'Administrador', ?)`,
      [1000, now, now]
    )
  }
}

type Db = Awaited<ReturnType<typeof Database.load>>

// Roles base — se siembran SIEMPRE (idempotente), independiente de si hay empleados.
// Toda DB nueva (incluido un local nuevo) queda con los 3 roles base desde el arranque.
async function seedRolesBase(database: Db) {
  const rolesCount = await database.select<{ count: number }[]>(
    'SELECT COUNT(*) as count FROM roles'
  )
  if (rolesCount[0].count > 0) return

  const now = new Date().toISOString()
  await database.execute(`INSERT INTO roles (nombre, es_admin, creado_en) VALUES ('Admin', 1, ?)`, [now])
  // Desde 2.7.0: Encargado, Cajero y Técnico (antes Supervisor y Operario; ver 2026_12_roles_pin).
  await database.execute(`INSERT INTO roles (nombre, es_admin, creado_en) VALUES ('Encargado', 0, ?)`, [now])
  await database.execute(`INSERT INTO roles (nombre, es_admin, creado_en) VALUES ('Cajero', 0, ?)`, [now])
  await database.execute(`INSERT INTO roles (nombre, es_admin, creado_en) VALUES ('Técnico', 0, ?)`, [now])
}
