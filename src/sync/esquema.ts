// Mapa de la sincronización multi-local (desde 3.7.0): la única fuente de verdad de qué tabla
// viaja, a quién llega y cómo se traducen sus referencias. Puro: sin base de datos.
//
//  alcance  'licencia'    la comparten todas las PCs (catálogo, clientes, empleados…)
//           'dispositivo' la genera una caja y la ven todas (ventas, cobros, cierres…); sube con
//                         el local de la PC que la generó. Desde 3.8.0 cada fila guarda de qué caja
//                         (dispositivo_uid) y de qué local (local_id) es: 'local' con licencia de 1 PC.
//           'local_solo'  nunca sale de la PC
//  fks      columna entera → tabla a la que apunta (viaja como uid). `segun`: referencia que
//           depende de otra columna (origen, entidad_tipo…); lo que no está en el mapa viaja vacío.
//  excluir  columnas que no viajan (saldos calculados como el stock: viajan los movimientos).
//  natural  clave única natural: si llega una fila con otro uid pero la misma clave, se adopta
//           la que ya existe (evita duplicar "Admin", "efectivo" o un código de barras).
//  filtro   condición SQL de las filas que viajan (ej. sin el "Producto X" centinela); recibe el
//           prefijo de las columnas ('' o 'NEW.').
//  Los turnos (39d) viajan a todas las PCs: cada pantalla filtra por local en la consulta
//  (lib/agenda/localTurnos). En 39b llegaban solo a las de su local.
//
// Un test (scripts/sync/probar-esquema.ts) falla si una tabla de schema.ts no está acá.

export type Alcance = 'licencia' | 'dispositivo' | 'local_solo'

export interface FkSegun {
  segun: string
  /** valor de la columna `segun` → tabla. */
  mapa: Record<string, string>
  /** Si `segun` es un texto que empieza con la clave (ej. motivo 'Ingreso #0001'). */
  prefijo?: boolean
}

export interface DefTabla {
  alcance: Alcance
  fks?: Record<string, string | FkSegun>
  excluir?: string[]
  natural?: string[]
  filtro?: (prefijo: string) => string
}

const EMPLEADO = 'empleados'

export const ESQUEMA: Record<string, DefTabla> = {
  // ── Solo en esta PC ────────────────────────────────────────────────────────
  configuracion: { alcance: 'local_solo' },
  _migraciones: { alcance: 'local_solo' },
  backups: { alcance: 'local_solo' },
  ventas_en_espera: { alcance: 'local_solo' },
  avisos_ignorados: { alcance: 'local_solo' },
  cambios_pendientes: { alcance: 'local_solo' },
  importaciones: { alcance: 'local_solo' },
  importaciones_items: { alcance: 'local_solo' },
  cotizaciones: { alcance: 'local_solo' },
  ipc: { alcance: 'local_solo' },
  tipos_cambio: { alcance: 'local_solo' },
  configuracion_ticket: { alcance: 'local_solo' },
  configuracion_pdf: { alcance: 'local_solo' },
  adjuntos: { alcance: 'local_solo' },
  // Resumen calculado del mes en cada PC (lo rehace Finanzas): por ahora no viaja.
  cierres_mes: { alcance: 'local_solo' },
  // Stock de cada local sumado de los movimientos (37): se rehace en cada PC, no viaja.
  stock_locales: { alcance: 'local_solo' },
  // Fidelidad (42c): visitas, ritmo y estado de cada clienta, calculados en cada PC.
  fidelidad_metricas: { alcance: 'local_solo' },
  ayuda_votos: { alcance: 'local_solo' },
  // 51: fotos del catálogo online ya subidas desde esta PC (cada PC publica las suyas).
  fotos_online: { alcance: 'local_solo' },
  // 52: pedidos online. Cada PC trae su copia de Supabase con su cursor; el estado vive en Supabase.
  pedidos_online: { alcance: 'local_solo' },
  // 55: el salón en vivo. Cada PC trae su copia de Supabase con su cursor; el estado vive en Supabase.
  carta_sesiones: { alcance: 'local_solo' },
  carta_rondas: { alcance: 'local_solo' },
  carta_avisos: { alcance: 'local_solo' },
  carta_pagos: { alcance: 'local_solo' },
  carta_comandas: { alcance: 'local_solo' },

  // ── Catálogo y precios ─────────────────────────────────────────────────────
  categorias: { alcance: 'licencia', natural: ['nombre'] },
  productos: {
    alcance: 'licencia', fks: { categoria_id: 'categorias', recurso_id: 'recursos_agenda' },
    // El stock es la suma de los movimientos (37); codigo_barras ya no se usa (1.4.0).
    excluir: ['stock', 'codigo_barras'],
    filtro: p => `${p}tipo <> 'libre'`,
  },
  productos_codigos: { alcance: 'licencia', fks: { producto_id: 'productos' }, natural: ['codigo'] },
  conjunto_componentes: { alcance: 'licencia', fks: { conjunto_id: 'productos', componente_id: 'productos' } },
  historial_precios: { alcance: 'licencia', fks: { producto_id: 'productos' } },
  listas_precios_snapshot: { alcance: 'licencia' },
  promociones: { alcance: 'licencia' },
  cupones: { alcance: 'licencia', fks: { venta_origen_id: 'ventas_pos', usado_venta_id: 'ventas_pos' }, natural: ['codigo'] },

  // ── Proveedores y compras ──────────────────────────────────────────────────
  proveedores: { alcance: 'licencia' },
  ordenes_compra: { alcance: 'licencia', fks: { proveedor_id: 'proveedores' } },
  items_orden_compra: { alcance: 'licencia', fks: { orden_id: 'ordenes_compra', producto_id: 'productos' } },
  por_pagar: { alcance: 'licencia', fks: { proveedor_id: 'proveedores', origen_id: { segun: 'origen', mapa: { recepcion: 'recepciones', orden: 'ordenes_compra' } } } },
  pagos_proveedor: { alcance: 'licencia', fks: { por_pagar_id: 'por_pagar', cuenta_id: 'cuentas' } },

  // ── Clientes ───────────────────────────────────────────────────────────────
  clientes: { alcance: 'licencia', fks: { lista_precio_id: 'listas_precio' } },
  log_comunicaciones: { alcance: 'licencia', fks: { cliente_id: 'clientes' } },
  saldo_clientes: {
    alcance: 'licencia',
    fks: { cliente_id: 'clientes', empleado_id: EMPLEADO, origen_id: { segun: 'origen', mapa: { devolucion: 'devoluciones', venta: 'ventas_pos', ot: 'ordenes_trabajo', sena: 'senas_turno', paquete: 'paquetes_cliente' } } },
  },
  por_cobrar: {
    alcance: 'licencia',
    fks: { cliente_id: 'clientes', origen_id: { segun: 'origen', mapa: { presupuesto: 'presupuestos', ot: 'ordenes_trabajo', venta: 'ventas_pos' } } },
  },
  cobros_deuda: { alcance: 'licencia', fks: { por_cobrar_id: 'por_cobrar', cobro_caja_id: 'cobros_caja' } },

  // ── Empleados, roles y turnos ──────────────────────────────────────────────
  roles: { alcance: 'licencia', natural: ['nombre'] },
  permisos: { alcance: 'licencia', fks: { rol_id: 'roles' }, natural: ['rol_id', 'modulo'] },
  permisos_accion: { alcance: 'licencia', fks: { rol_id: 'roles' }, natural: ['rol_id', 'accion'] },
  empleados: { alcance: 'licencia', fks: { rol_id: 'roles' }, natural: ['dni'] },
  turnos: { alcance: 'licencia' },
  horarios_fijos: { alcance: 'licencia', fks: { empleado_id: EMPLEADO } },
  asignacion_turnos: { alcance: 'licencia', fks: { empleado_id: EMPLEADO, turno_id: 'turnos' } },
  ausencias: { alcance: 'licencia', fks: { empleado_id: EMPLEADO } },
  horas_extras: { alcance: 'licencia', fks: { empleado_id: EMPLEADO } },

  // ── Dinero ─────────────────────────────────────────────────────────────────
  cuentas: { alcance: 'licencia' },
  medios_pago: { alcance: 'licencia', fks: { cuenta_id: 'cuentas' }, natural: ['forma_pago'] },
  // Desde 3.8.0 es de cada caja: el gasto pagado con la plata de la caja sale del cierre de esa caja.
  gastos_operativos: { alcance: 'dispositivo', fks: { empleado_id: EMPLEADO, cuenta_id: 'cuentas' } },
  motivos_cancelacion: { alcance: 'licencia', natural: ['nombre'] },

  // ── Órdenes de trabajo, presupuestos y agenda ──────────────────────────────
  etiquetas_ot: { alcance: 'licencia' },
  plantillas_ot: { alcance: 'licencia', fks: { producto_id: 'productos' } },
  presupuestos: { alcance: 'licencia', fks: { cliente_id: 'clientes', ot_id: 'ordenes_trabajo' } },
  items_presupuesto: { alcance: 'licencia', fks: { presupuesto_id: 'presupuestos', producto_id: 'productos' } },
  ordenes_trabajo: { alcance: 'licencia', fks: { cliente_id: 'clientes', empleado_id: EMPLEADO, producto_id: 'productos', presupuesto_id: 'presupuestos' } },
  ot_etiquetas: { alcance: 'licencia', fks: { ot_id: 'ordenes_trabajo', etiqueta_id: 'etiquetas_ot' } },
  ot_notas: { alcance: 'licencia', fks: { ot_id: 'ordenes_trabajo' } },
  garantias: { alcance: 'licencia', fks: { ot_id: 'ordenes_trabajo', cliente_id: 'clientes', producto_id: 'productos' } },
  // Parámetros fiscales (40): el umbral del consumidor final, el dominio del QR…
  parametros_fiscales: { alcance: 'licencia', natural: ['clave'] },
  // Qué caja usa cada punto de venta de ARCA (40): dos cajas no pueden usar el mismo.
  arca_puntos_venta: { alcance: 'licencia', natural: ['pto_vta'] },
  // 39b: una cita es un turno. 39d: los turnos (y lo que cuelga de ellos) llegan a todas las PCs;
  // local_origen dice de qué local son.
  citas: {
    alcance: 'licencia',
    fks: { cliente_id: 'clientes', empleado_id: EMPLEADO, ot_id: 'ordenes_trabajo', recurso_id: 'recursos_agenda', venta_pos_id: 'ventas_pos', premio_programa_id: 'fidelidad_programas' },
  },
  // Ficha del cliente (39c): ficha técnica (historial) y consentimientos; las fotos y los archivos
  // de los consentimientos están en adjuntos (solo en la PC).
  fichas_tecnicas: { alcance: 'licencia', fks: { cliente_id: 'clientes' } },
  consentimientos: { alcance: 'licencia', fks: { cliente_id: 'clientes' } },
  // 39d: el registro de cada foto viaja ("Foto guardada en Local Centro"); el archivo, no.
  fotos_cliente: { alcance: 'licencia', fks: { cliente_id: 'clientes', cita_id: 'citas' }, excluir: ['adjunto_id'] },
  // Paquetes de sesiones (39c): la definición, lo que compró cada cliente y cada sesión usada (viajan
  // a todas las PCs, como el turno de la sesión).
  paquetes: { alcance: 'licencia', fks: { producto_id: 'productos' } },
  paquete_lineas: { alcance: 'licencia', fks: { paquete_id: 'paquetes', servicio_id: 'productos' } },
  paquetes_cliente: { alcance: 'licencia', fks: { cliente_id: 'clientes', paquete_id: 'paquetes', producto_id: 'productos', venta_pos_id: 'ventas_pos', por_cobrar_id: 'por_cobrar' } },
  paquetes_cliente_lineas: { alcance: 'licencia', fks: { paquete_cliente_id: 'paquetes_cliente', servicio_id: 'productos' } },
  paquetes_sesiones: { alcance: 'licencia', fks: { paquete_cliente_id: 'paquetes_cliente', servicio_id: 'productos', cita_id: 'citas', venta_pos_id: 'ventas_pos', empleado_id: EMPLEADO } },
  // Agenda de turnos (39b): servicios (productos), recursos y quién hace cada servicio.
  recursos_agenda: { alcance: 'licencia' },
  servicio_insumos: { alcance: 'licencia', fks: { servicio_id: 'productos', producto_id: 'productos' } },
  servicio_profesionales: { alcance: 'licencia', fks: { servicio_id: 'productos', empleado_id: EMPLEADO }, natural: ['servicio_id', 'empleado_id'] },
  cita_servicios: { alcance: 'licencia', fks: { cita_id: 'citas', servicio_id: 'productos', empleado_id: EMPLEADO } },
  agenda_descansos: { alcance: 'licencia', fks: { empleado_id: EMPLEADO } },
  agenda_bloqueos: { alcance: 'licencia', fks: { empleado_id: EMPLEADO, recurso_id: 'recursos_agenda' } },
  lista_espera: { alcance: 'licencia', fks: { cliente_id: 'clientes', servicio_id: 'productos', empleado_id: EMPLEADO, cita_id: 'citas' } },
  // Avisos por WhatsApp (39): lo enviado en una caja sale de la bandeja de las demás. Si dos PCs
  // mandan el mismo aviso (mismo tipo, referencia y período), queda uno.
  avisos_whatsapp: {
    alcance: 'licencia', natural: ['tipo', 'ref_id', 'periodo'],
    fks: {
      cliente_id: 'clientes', proveedor_id: 'proveedores',
      ref_id: { segun: 'tipo', mapa: {
        ot_lista: 'ordenes_trabajo', ot_estado: 'ordenes_trabajo', presupuesto: 'presupuestos', presupuesto_vence: 'presupuestos',
        turno: 'citas', saldo: 'clientes', garantia: 'garantias', pedido_proveedor: 'ordenes_compra',
        // 39c
        turno_nuevo: 'citas', cumpleanos: 'clientes', te_extranamos: 'clientes', lugar_libre: 'lista_espera', paquete_vence: 'paquetes_cliente',
        // 42c
        fid_ritmo: 'clientes', fid_falta_uno: 'clientes', fid_premio: 'clientes', fid_extranamos: 'clientes', fid_cumple: 'clientes', fid_nivel: 'clientes',
      } },
    },
  },

  // Tareas de hoy (45): viajan a todas las PCs; el Inicio filtra por local_origen en la consulta.
  // (No usan local_id: esa columna es de la sincronización y no viaja.)
  tareas: { alcance: 'licencia', fks: { empleado_id: EMPLEADO } },
  // Qué comparte cada local (46): lo cambia el dueño en una PC y vale en todas. Si dos PCs guardan el
  // mismo local y módulo, queda una fila (gana la última).
  locales_compartir: { alcance: 'licencia', natural: ['local_ref', 'modulo'] },

  // Fidelidad (42c): los premios, el historial importado y cada importación viajan a todas las PCs.
  fidelidad_programas: { alcance: 'licencia', fks: { servicio_id: 'productos', premio_producto_id: 'productos' } },
  // 42e: listas de precios y el precio fijo de un producto en una lista.
  listas_precio: { alcance: 'licencia' },
  precios_lista: { alcance: 'licencia', fks: { lista_id: 'listas_precio', producto_id: 'productos' }, natural: ['lista_id', 'producto_id'] },
  fidelidad_importaciones: { alcance: 'licencia' },
  // Gastronomía (53). Salones y mesas son del local: viajan a todas las PCs y cada una muestra las
  // de su local (local_origen, como las tareas). Los modificadores viajan como los productos.
  salones: { alcance: 'licencia' },
  mesas: { alcance: 'licencia', fks: { salon_id: 'salones' } },
  opciones_grupos: { alcance: 'licencia' },
  opciones: { alcance: 'licencia', fks: { grupo_id: 'opciones_grupos' } },
  producto_opciones_grupos: { alcance: 'licencia', fks: { producto_id: 'productos', grupo_id: 'opciones_grupos' }, natural: ['producto_id', 'grupo_id'] },
  visitas_importadas: { alcance: 'licencia', fks: { cliente_id: 'clientes', servicio_id: 'productos', empleado_id: EMPLEADO, importacion_id: 'fidelidad_importaciones' } },

  // ── Lo que genera cada caja ────────────────────────────────────────────────
  // Movimientos de fidelidad (42c): el saldo de cada premio es la suma de los de todas las cajas.
  // Si dos PCs registran lo mismo (el vencimiento de un día, la línea de una venta), queda uno.
  fidelidad_movimientos: {
    alcance: 'dispositivo', natural: ['programa_id', 'venta_linea_uid', 'tipo'],
    fks: { programa_id: 'fidelidad_programas', cliente_id: 'clientes', venta_pos_id: 'ventas_pos', cita_id: 'citas', importacion_id: 'fidelidad_importaciones' },
  },
  // Documentos (42b): el historial de cada documento y los documentos sueltos (con número propio
  // de la caja que los emitió).
  documentos_eventos: {
    alcance: 'dispositivo',
    fks: { documento_id: { segun: 'tipo', mapa: {
      factura: 'comprobantes_arca', presupuesto: 'presupuestos', ot: 'ordenes_trabajo', remito: 'ordenes_trabajo',
      recibo: 'cobros_caja', consentimiento: 'consentimientos', ticket: 'ventas_pos', suelto: 'documentos_sueltos',
    } } },
  },
  documentos_sueltos: { alcance: 'dispositivo', fks: { cliente_id: 'clientes', cobro_caja_id: 'cobros_caja' } },
  // cita_id (39b) no viaja: lo une citas.venta_pos_id (si viajara, citas y ventas se apuntarían entre sí).
  ventas_pos: { alcance: 'dispositivo', fks: { empleado_id: EMPLEADO, cliente_id: 'clientes', credito_devolucion_id: 'devoluciones', lista_precio_id: 'listas_precio' }, excluir: ['cita_id'] },
  items_venta_pos: { alcance: 'dispositivo', fks: { venta_id: 'ventas_pos', producto_id: 'productos', empleado_id: EMPLEADO, premio_programa_id: 'fidelidad_programas' } },
  venta_promociones: { alcance: 'dispositivo', fks: { venta_id: 'ventas_pos', promocion_id: 'promociones' } },
  cobros_caja: {
    alcance: 'dispositivo',
    fks: { ot_id: 'ordenes_trabajo', venta_pos_id: 'ventas_pos', empleado_id: EMPLEADO, devolucion_id: 'devoluciones' },
    // La seña (39b) la une senas_turno.cobro_caja_id.
    excluir: ['cita_id'],
  },
  // Facturación de ARCA (40): cada caja emite con su punto de venta. El certificado nunca viaja.
  comprobantes_arca: {
    alcance: 'dispositivo',
    fks: { asociado_id: 'comprobantes_arca', venta_pos_id: 'ventas_pos', ot_id: 'ordenes_trabajo', cobro_caja_id: 'cobros_caja', devolucion_id: 'devoluciones', cita_id: 'citas' },
  },
  // 56: las partes de la venta de una mesa (su ticket y su factura) viajan con la venta.
  venta_partes: { alcance: 'dispositivo', fks: { venta_id: 'ventas_pos', comprobante_id: 'comprobantes_arca' } },
  // Señas de los turnos (39b): las cobra una caja; llegan a todas las PCs (39d).
  senas_turno: { alcance: 'dispositivo', fks: { cita_id: 'citas', cliente_id: 'clientes', cobro_caja_id: 'cobros_caja', venta_pos_id: 'ventas_pos' } },
  devoluciones: { alcance: 'dispositivo', fks: { ot_id: 'ordenes_trabajo', venta_pos_id: 'ventas_pos', cliente_id: 'clientes' } },
  items_devolucion: { alcance: 'dispositivo', fks: { devolucion_id: 'devoluciones', producto_id: 'productos' } },
  aperturas_caja: { alcance: 'dispositivo', fks: { empleado_id: EMPLEADO, cierre_id: 'cierres_caja' } },
  cierres_caja: { alcance: 'dispositivo' },
  fichajes: { alcance: 'dispositivo', fks: { empleado_id: EMPLEADO } },
  movimientos_stock: {
    alcance: 'dispositivo',
    fks: { producto_id: 'productos', referencia_id: { segun: 'motivo', prefijo: true, mapa: { 'Ingreso': 'ingresos_stock', 'Recepción': 'recepciones', 'Vencido · Lote': 'lotes', 'Traspaso': 'traspasos_stock', 'Faltante de traspaso': 'traspasos_stock' } } },
  },
  // Mercadería entre locales (37): la crea el origen y la confirma el destino.
  traspasos_stock: { alcance: 'licencia', fks: { producto_id: 'productos' } },
  ingresos_stock: { alcance: 'dispositivo', fks: { empleado_id: EMPLEADO } },
  items_ingreso_stock: { alcance: 'dispositivo', fks: { ingreso_id: 'ingresos_stock', producto_id: 'productos' } },
  recepciones: { alcance: 'dispositivo', fks: { orden_id: 'ordenes_compra', proveedor_id: 'proveedores', empleado_id: EMPLEADO } },
  items_recepcion: { alcance: 'dispositivo', fks: { recepcion_id: 'recepciones', producto_id: 'productos' } },
  // Cantidad que queda de cada lote: es un saldo (baja con cada venta), no viaja.
  lotes: { alcance: 'dispositivo', fks: { producto_id: 'productos', recepcion_id: 'recepciones' }, excluir: ['cantidad_actual'] },
  historial_actividad: {
    alcance: 'dispositivo',
    fks: { entidad_id: { segun: 'entidad_tipo', mapa: { producto: 'productos', cliente: 'clientes', proveedor: 'proveedores', empleado: EMPLEADO, ot: 'ordenes_trabajo', devolucion: 'devoluciones', recepcion: 'recepciones', ingreso_stock: 'ingresos_stock', fichaje: 'fichajes', rol: 'roles' } } },
  },
  movimientos_fin: {
    alcance: 'dispositivo',
    fks: {
      cuenta_id: 'cuentas', empleado_id: EMPLEADO,
      origen_id: { segun: 'origen', mapa: { cobro: 'cobros_caja', cobro_deuda: 'cobros_deuda', gasto: 'gastos_operativos', pago_proveedor: 'pagos_proveedor', devolucion: 'devoluciones' } },
    },
  },
}

/**
 * Usuarios de la base maestra (velora_master.db): para entrar con el mismo DNI y PIN en cualquier
 * PC y para que el servidor verifique el PIN del dueño. Viajan con hash bcrypt; los intentos, los
 * bloqueos y los códigos temporales quedan en cada PC. uid fijo a partir del DNI.
 */
export const USUARIOS_MASTER = {
  tabla: 'usuarios_master',
  columnas: ['nombre', 'dni', 'password', 'rol', 'es_local', 'pin_hash', 'pin_debe_crear', 'pregunta_seguridad_id', 'respuesta_seguridad_hash'],
} as const

/** Las tablas que viajan (sin las local_solo). */
export const TABLAS_SYNC = Object.entries(ESQUEMA).filter(([, d]) => d.alcance !== 'local_solo').map(([t]) => t)

/** Las de alcance 'dispositivo': tienen dispositivo_uid y local_id (desde 3.8.0). */
export const TABLAS_DISPOSITIVO = Object.entries(ESQUEMA).filter(([, d]) => d.alcance === 'dispositivo').map(([t]) => t)

/** Valor de dispositivo_uid y local_id con licencia de 1 PC (y antes del primer contacto con el servidor). */
export const ESTA_PC = 'local'

/** Tablas a las que apunta una tabla (para ordenar: primero los padres). */
export function destinos(tabla: string): string[] {
  const fks = ESQUEMA[tabla]?.fks ?? {}
  return [...new Set(Object.values(fks).flatMap(f => (typeof f === 'string' ? [f] : Object.values(f.mapa))))]
}

/** Orden para subir y aplicar: los padres antes que los hijos (los ciclos se resuelven al final). */
export const ORDEN_SYNC: string[] = (() => {
  const orden: string[] = []
  const visitando = new Set<string>()
  const visitar = (t: string) => {
    if (orden.includes(t) || visitando.has(t)) return
    visitando.add(t)
    for (const d of destinos(t)) if (d !== t && TABLAS_SYNC.includes(d)) visitar(d)
    visitando.delete(t)
    orden.push(t)
  }
  for (const t of TABLAS_SYNC) visitar(t)
  return orden
})()

/** La tabla a la que apunta la columna en esta fila (o null si no apunta a nada que viaje). */
export function tablaDestino(tabla: string, columna: string, fila: Record<string, unknown>): string | null {
  const f = ESQUEMA[tabla]?.fks?.[columna]
  if (!f) return null
  if (typeof f === 'string') return f
  const v = fila[f.segun]
  if (typeof v !== 'string') return null
  if (f.prefijo) {
    const k = Object.keys(f.mapa).find(p => v.startsWith(p))
    return k ? f.mapa[k] : null
  }
  return f.mapa[v] ?? null
}
