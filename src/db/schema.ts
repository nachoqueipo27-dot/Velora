import { sql } from 'drizzle-orm'
import { sqliteTable, text, integer, real, uniqueIndex, index, primaryKey } from 'drizzle-orm/sqlite-core'

// Schema base — se expandirá en cada paso de módulo
// Sincronización multi-local (3.7.0 / 3.8.0): las tablas que viajan (src/sync/esquema.ts) tienen
// además uid TEXT (único); las de alcance 'dispositivo', dispositivo_uid y local_id TEXT ('local' con
// 1 PC). Las agregan initSchema y las migraciones; acá no se repiten en cada tabla.
// Montos en pesos: INTEGER en centavos desde la 1.3.0 (ver src/lib/dinero.ts y la
// migración 2026_12_centavos en src/db/migraciones.ts). Cantidades/stock/horas/% siguen REAL.
export const configuracion = sqliteTable('configuracion', {
  id:    integer('id').primaryKey(),
  clave: text('clave').notNull().unique(),
  valor: text('valor').notNull(),
})

export const clientes = sqliteTable('clientes', {
  id:            integer('id').primaryKey({ autoIncrement: true }),
  nombre:        text('nombre').notNull(),
  telefono:      text('telefono'),
  email:         text('email'),
  direccion:     text('direccion'),
  categoria:     text('categoria').default('General'),
  notas:         text('notas'),
  creadoEn:      text('creado_en').notNull(),
  actualizadoEn: text('actualizado_en').notNull(),
  // DNI o CUIT (opcional, desde 2.4.0): para buscarlo y, más adelante, facturar.
  documento:     text('documento'),
  // Avisos por WhatsApp (39): NULL = según tenga teléfono; 0/1 = lo marcado en la ficha.
  aceptaAvisos:  integer('acepta_avisos'),
  // 39c: cumpleaños (opcional, 'YYYY-MM-DD'; año 1900 = no se sabe).
  fechaNacimiento: text('fecha_nacimiento'),
  listaPrecioId: integer('lista_precio_id'), // 42e: lista de precios por defecto (NULL = Minorista)
  // 40 (ARCA): tipo de documento (80 CUIT, 86 CUIL, 96 DNI) y condición frente al IVA (códigos de ARCA).
  tipoDoc:       integer('tipo_doc'),
  condicionIva:  integer('condicion_iva'),
  // 46 (multi-local): de qué local es el cliente. NULL = del grupo de locales que comparten clientes
  // (todos los de antes); un local con los clientes separados sella los que crea con su local.
  localOrigen:   text('local_origen'),
})

// Ficha técnica del cliente (39c): una fila por cambio (la vigente es la última).
export const fichasTecnicas = sqliteTable('fichas_tecnicas', {
  id:            integer('id').primaryKey({ autoIncrement: true }),
  clienteId:     integer('cliente_id').notNull(),
  formula:       text('formula'),
  tipo:          text('tipo'),
  tenerEnCuenta: text('tener_en_cuenta'),
  leGusta:       text('le_gusta'),
  creadoPor:     text('creado_por').notNull(),
  creadoEn:      text('creado_en').notNull(),
})

// Paquetes de sesiones (39c): la definición (producto tipo 'paquete') y sus líneas.
export const paquetes = sqliteTable('paquetes', {
  id:                integer('id').primaryKey({ autoIncrement: true }),
  productoId:        integer('producto_id').notNull(),
  modoPrecio:        text('modo_precio').notNull().default('pct'), // 'pct' | 'fijo'
  descuentoPct:      real('descuento_pct').notNull().default(0),
  formaPago:         text('forma_pago').notNull().default('todo'), // 'todo' | 'mitad' | 'cuenta'
  venceMeses:        integer('vence_meses'),                       // NULL = no vence
  frecuenciaSemanas: integer('frecuencia_semanas'),                // NULL = libre
  reglaFalta:        text('regla_falta').notNull().default('descontar'), // 'descontar' | 'no' | 'preguntar'
  compartible:       integer('compartible').notNull().default(0),
  alVencer:          text('al_vencer').notNull().default('perder'), // 'perder' | 'saldo' | 'extender'
  locales:           text('locales'),                                // JSON (NULL = todos)
  creadoEn:          text('creado_en').notNull(),
  actualizadoEn:     text('actualizado_en').notNull(),
})

export const paqueteLineas = sqliteTable('paquete_lineas', {
  id:         integer('id').primaryKey({ autoIncrement: true }),
  paqueteId:  integer('paquete_id').notNull(),
  servicioId: integer('servicio_id').notNull(),
  cantidad:   integer('cantidad').notNull(),
})

// Lo que compró cada cliente, con la copia de las condiciones de ese momento.
export const paquetesCliente = sqliteTable('paquetes_cliente', {
  id:                integer('id').primaryKey({ autoIncrement: true }),
  clienteId:         integer('cliente_id').notNull(),
  paqueteId:         integer('paquete_id'),
  productoId:        integer('producto_id'),
  nombre:            text('nombre').notNull(),
  precio:            integer('precio').notNull(),
  sesiones:          integer('sesiones').notNull(),
  valorSesion:       integer('valor_sesion').notNull(),
  formaPago:         text('forma_pago').notNull(),
  reglaFalta:        text('regla_falta').notNull(),
  compartible:       integer('compartible').notNull().default(0),
  alVencer:          text('al_vencer').notNull(),
  frecuenciaSemanas: integer('frecuencia_semanas'),
  compradoEn:        text('comprado_en').notNull(),
  venceEn:           text('vence_en'),
  extendido:         integer('extendido').notNull().default(0),
  estado:            text('estado').notNull().default('activo'), // 'activo' | 'terminado' | 'vencido'
  ventaPosId:        integer('venta_pos_id'),
  porCobrarId:       integer('por_cobrar_id'),
  localOrigen:       text('local_origen'),
})

export const paquetesClienteLineas = sqliteTable('paquetes_cliente_lineas', {
  id:               integer('id').primaryKey({ autoIncrement: true }),
  paqueteClienteId: integer('paquete_cliente_id').notNull(),
  servicioId:       integer('servicio_id'),
  nombre:           text('nombre').notNull(),
  cantidad:         integer('cantidad').notNull(),
})

export const paquetesSesiones = sqliteTable('paquetes_sesiones', {
  id:               integer('id').primaryKey({ autoIncrement: true }),
  paqueteClienteId: integer('paquete_cliente_id').notNull(),
  servicioId:       integer('servicio_id'),
  citaId:           integer('cita_id'),
  ventaPosId:       integer('venta_pos_id'),
  empleadoId:       integer('empleado_id'),
  fecha:            text('fecha').notNull(),
  valor:            integer('valor').notNull().default(0),
  motivo:           text('motivo').notNull(), // 'usada' | 'no_vino' | 'vencida'
  creadoEn:         text('creado_en').notNull(),
})

// Consentimientos firmados (39c): el archivo queda en la PC (adjuntos 'consentimiento').
export const consentimientos = sqliteTable('consentimientos', {
  id:        integer('id').primaryKey({ autoIncrement: true }),
  clienteId: integer('cliente_id').notNull(),
  fecha:     text('fecha').notNull(),
  nota:      text('nota'),
  creadoPor: text('creado_por').notNull(),
  creadoEn:  text('creado_en').notNull(),
})

// Registro de las fotos de la ficha (39d): viaja; el archivo queda en la PC (adjuntos).
export const fotosCliente = sqliteTable('fotos_cliente', {
  id:          integer('id').primaryKey({ autoIncrement: true }),
  clienteId:   integer('cliente_id').notNull(),
  citaId:      integer('cita_id'),
  adjuntoId:   integer('adjunto_id'),
  etiqueta:    text('etiqueta'),
  creadoEn:    text('creado_en').notNull(),
  localOrigen: text('local_origen'),
})

export const logComunicaciones = sqliteTable('log_comunicaciones', {
  id:          integer('id').primaryKey({ autoIncrement: true }),
  clienteId:   integer('cliente_id').notNull(),
  fecha:       text('fecha').notNull(),
  responsable: text('responsable').notNull(),
  resumen:     text('resumen').notNull(),
  creadoEn:    text('creado_en').notNull(),
})

// ─── Empleados, roles y permisos ───────────────────────────────

export const roles = sqliteTable('roles', {
  id:       integer('id').primaryKey({ autoIncrement: true }),
  nombre:   text('nombre').notNull().unique(),
  esAdmin:  integer('es_admin').default(0),
  creadoEn: text('creado_en').notNull(),
})

export const permisos = sqliteTable('permisos', {
  id:     integer('id').primaryKey({ autoIncrement: true }),
  rolId:  integer('rol_id').notNull(),
  modulo: text('modulo').notNull(),
  nivel:  text('nivel').notNull(), // 'sin_acceso' | 'solo_ver' | 'editar'
})

// Acciones sensibles por rol (desde 2.7.0). Sin fila: los niveles de fábrica (lib/autorizacion.ts).
export const permisosAccion = sqliteTable('permisos_accion', {
  rolId:  integer('rol_id').notNull(),
  accion: text('accion').notNull(),
  nivel:  text('nivel').notNull(), // 'puede' | 'autorizacion' | 'no_puede'
}, t => [primaryKey({ columns: [t.rolId, t.accion] })])

export const empleados = sqliteTable('empleados', {
  id:            integer('id').primaryKey({ autoIncrement: true }),
  nombre:        text('nombre').notNull(),
  dni:           text('dni'),
  rolId:         integer('rol_id').notNull(),
  password:      text('password').notNull(), // hash bcrypt
  debeCambiarClave: integer('debe_cambiar_clave').default(0), // 1 = al ingresar tiene que elegir otra
  avatar:        text('avatar'),
  activo:        integer('activo').default(1),
  tipoHorario:   text('tipo_horario').default('fijo'), // 'fijo' | 'turno'
  creadoEn:      text('creado_en').notNull(),
  actualizadoEn: text('actualizado_en').notNull(),
  // 39b: profesional de la agenda (atiende turnos), color, orden, comisión general y locales (JSON).
  atiendeTurnos: integer('atiende_turnos').default(0),
  colorAgenda:   text('color_agenda'),
  ordenAgenda:   integer('orden_agenda'),
  comisionPct:   real('comision_pct'),
  localesAgenda: text('locales_agenda'),
  // 48: reservas online (la foto y el rol que se ven en la página, y si se muestra).
  fotoUrl:       text('foto_url'),
  rolPublico:    text('rol_publico'),
  mostrarOnline: integer('mostrar_online').default(1),
  // 53: atiende mesas (Gastronomía → General → Los mozos).
  mozo:          integer('mozo').default(0),
}, t => [
  // Solo existe si no había DNI repetidos (ver asegurarDniUnico en index.ts).
  uniqueIndex('ux_empleados_dni').on(t.dni).where(sql`dni IS NOT NULL AND dni <> ''`),
])

export const horariosFijos = sqliteTable('horarios_fijos', {
  id:         integer('id').primaryKey({ autoIncrement: true }),
  empleadoId: integer('empleado_id').notNull(),
  diaSemana:  integer('dia_semana').notNull(), // 0=Dom, 1=Lun...6=Sab
  entrada:    text('entrada'),   // '09:00' o null si no trabaja
  salida:     text('salida'),
  laborable:  integer('laborable').default(1),
})

export const turnos = sqliteTable('turnos', {
  id:       integer('id').primaryKey({ autoIncrement: true }),
  nombre:   text('nombre').notNull(),
  entrada:  text('entrada').notNull(),
  salida:   text('salida').notNull(),
  creadoEn: text('creado_en').notNull(),
})

export const asignacionTurnos = sqliteTable('asignacion_turnos', {
  id:         integer('id').primaryKey({ autoIncrement: true }),
  empleadoId: integer('empleado_id').notNull(),
  turnoId:    integer('turno_id').notNull(),
  desde:      text('desde').notNull(),
  hasta:      text('hasta'),
})

export const fichajes = sqliteTable('fichajes', {
  id:              integer('id').primaryKey({ autoIncrement: true }),
  empleadoId:      integer('empleado_id').notNull(),
  fecha:           text('fecha').notNull(),
  entrada:         text('entrada'),
  salida:          text('salida'),
  horasTrabajadas: real('horas_trabajadas'),
  editadoPor:      text('editado_por'),
  creadoEn:        text('creado_en').notNull(),
})

export const horasExtras = sqliteTable('horas_extras', {
  id:             integer('id').primaryKey({ autoIncrement: true }),
  empleadoId:     integer('empleado_id').notNull(),
  fecha:          text('fecha').notNull(),
  horarioVigente: text('horario_vigente').notNull(),
  horaSalidaReal: text('hora_salida_real').notNull(),
  minutosExtra:   integer('minutos_extra').notNull(),
  tipo:           text('tipo').notNull(), // 'comun' | 'nocturna' | 'feriado'
  observacion:    text('observacion'),
  registradoPor:  text('registrado_por').notNull(),
  creadoEn:       text('creado_en').notNull(),
})

export const ausencias = sqliteTable('ausencias', {
  id:              integer('id').primaryKey({ autoIncrement: true }),
  empleadoId:      integer('empleado_id').notNull(),
  tipo:            text('tipo').notNull(),
  fechaInicio:     text('fecha_inicio').notNull(),
  fechaFin:        text('fecha_fin').notNull(),
  horarioAfectado: text('horario_afectado').notNull(),
  observacion:     text('observacion').notNull(),
  comprobante:     text('comprobante'),
  creadoEn:        text('creado_en').notNull(),
})

// ─── Inventario ────────────────────────────────────────────────

export const categorias = sqliteTable('categorias', {
  id:       integer('id').primaryKey({ autoIncrement: true }),
  nombre:   text('nombre').notNull().unique(),
  creadoEn: text('creado_en').notNull(),
  enCatalogo: integer('en_catalogo').default(1), // 51: se publica en el catálogo online
  // 54: carta online: si está en la carta (de fábrica, no) y en qué turnos (JSON con los nombres; vacío = siempre).
  enCarta:     integer('en_carta').default(0),
  turnosCarta: text('turnos_carta'),
  // 61: el orden en la carta (NULL = sin ordenar: alfabético) y el nombre en inglés.
  ordenCarta:  integer('orden_carta'),
  nombreEn:    text('nombre_en'),
})

export const productos = sqliteTable('productos', {
  id:            integer('id').primaryKey({ autoIncrement: true }),
  nombre:        text('nombre').notNull(),
  tipo:          text('tipo').notNull(), // 'simple' | 'conjunto'
  descripcion:   text('descripcion'),
  categoriaId:   integer('categoria_id'),
  precio:        integer('precio').notNull().default(0),
  precioCosto:   integer('precio_costo').default(0),
  monedaCosto:   text('moneda_costo').default('ARS'),
  codigoSku:     text('codigo_sku'),
  codigoBarras:  text('codigo_barras'),
  stock:         real('stock').default(0), // real: admite fracciones (metro/kg/litro)
  stockMinimo:   integer('stock_minimo').default(5),
  imagen:        text('imagen'),
  trazabilidad:  text('trazabilidad').default('ninguna'), // 'ninguna'|'serie'|'lote'
  garantiaMeses: integer('garantia_meses'), // 2.9.0: null = el general de Configuración → Ticket
  plu:           text('plu'), // 3.5.0: código de producto de la balanza, sin ceros adelante
  // 'unidad'|'metro'|'kilogramo'|'litro'|'caja' — ver UNIDADES_MEDIDA en types/inventario.ts.
  // Determina si `stock`/cantidades vendidas de este producto aceptan decimales.
  unidadMedida:  text('unidad_medida').notNull().default('unidad'),
  borrador:      integer('borrador').default(0), // 1 = alta rápida sin completar (nombre/precio)
  activo:        integer('activo').default(1),
  creadoEn:      text('creado_en').notNull(),
  actualizadoEn: text('actualizado_en').notNull(),
  // 39b: servicios (tipo 'servicio'): duración, limpieza después, color, recurso y seña.
  duracionMin:     integer('duracion_min'),
  preparacionMin:  integer('preparacion_min').default(0),
  color:           text('color'),
  recursoId:       integer('recurso_id'),
  recursoDesdeMin: integer('recurso_desde_min'), // NULL = usa el recurso todo el turno
  recursoMin:      integer('recurso_min'),
  senaTipo:        text('sena_tipo').default('no'), // 'no' | 'pct' | 'fijo' | 'total'
  senaValor:       integer('sena_valor').default(0), // % o centavos
  // 40 (ARCA): '21' | '10.5' | '27' | '5' | '2.5' | '0' | 'exento'; NULL = la de Configuración.
  alicuotaIva:     text('alicuota_iva'),
  requiereConsentimiento: integer('requiere_consentimiento').default(0), // 39c
  // 42: stock de seguridad online propio (NULL = el del conector).
  stockSeguridadOnline: real('stock_seguridad_online'),
  // 48: reservas online (servicios): descripción para la web, si se reserva online y "Lo más pedido".
  descripcionOnline: text('descripcion_online'),
  reservaOnline:     integer('reserva_online').default(1),
  popularOnline:     integer('popular_online').default(0),
  // 51: catálogo online: si se muestra (de fábrica, sí) y su lugar en el carrusel de destacados (NULL = no).
  enCatalogo:        integer('en_catalogo').default(1),
  destacadoOnline:   integer('destacado_online'),
  // 53: gastronomía: sector ('cocina' | 'barra'; NULL = cocina) y etiquetas de dieta (JSON
  // { sin_tacc, veggie, sin_lactosa }).
  sector:            text('sector'),
  etiquetasOnline:   text('etiquetas_online'),
  // 54: carta online: si está en la carta (dentro de una categoría que está), nombre y descripción
  // en inglés, orden en "Sugerencias del día" (NULL = no) con su fecha, y si está agotado.
  enCarta:           integer('en_carta').default(1),
  nombreEn:          text('nombre_en'),
  descripcionEn:     text('descripcion_en'),
  sugeridoHoy:       integer('sugerido_hoy'),
  sugeridoFecha:     text('sugerido_fecha'),
  agotadoCarta:      integer('agotado_carta').default(0),
  // 61: el orden dentro de su categoría en la carta (NULL = sin ordenar: alfabético) y si descuenta
  // stock (0: no descuenta, no se bloquea en el punto de venta ni cuenta como stock bajo).
  ordenCarta:        integer('orden_carta'),
  controlaStock:     integer('controla_stock').default(1),
})

// Códigos de barras por producto (desde 1.4.0). productos.codigo_barras ya no se usa.
export const productosCodigos = sqliteTable('productos_codigos', {
  id:              integer('id').primaryKey({ autoIncrement: true }),
  productoId:      integer('producto_id').notNull(),
  codigo:          text('codigo').notNull().unique(),
  tipo:            text('tipo').notNull().default('unidad'), // 'unidad' | 'pack'
  unidadesPorPack: real('unidades_por_pack').default(1),
  creadoEn:        text('creado_en').notNull(),
})

export const conjuntoComponentes = sqliteTable('conjunto_componentes', {
  id:           integer('id').primaryKey({ autoIncrement: true }),
  conjuntoId:   integer('conjunto_id').notNull(),
  componenteId: integer('componente_id').notNull(),
  cantidad:     real('cantidad').notNull().default(1), // real: componente puede ser fraccionable
})

// Ingresos de stock por escaneo (desde 1.4.1). estado: 'abierto' | 'confirmado' | 'descartado'.
export const ingresosStock = sqliteTable('ingresos_stock', {
  id:             integer('id').primaryKey({ autoIncrement: true }),
  numero:         integer('numero').notNull(), // correlativo propio: "Ingreso #0001"
  estado:         text('estado').notNull().default('abierto'),
  empleadoId:     integer('empleado_id'),       // null = el dueño
  empleadoNombre: text('empleado_nombre'),
  notas:          text('notas'),
  creadoEn:       text('creado_en').notNull(),
  confirmadoEn:   text('confirmado_en'),
})

export const itemsIngresoStock = sqliteTable('items_ingreso_stock', {
  id:         integer('id').primaryKey({ autoIncrement: true }),
  ingresoId:  integer('ingreso_id').notNull(),
  productoId: integer('producto_id').notNull(),
  cantidad:   real('cantidad').notNull(),  // admite kg / metros
  stockAntes: real('stock_antes'),         // se guarda al confirmar
  lotes:      text('lotes'),               // JSON [{ codigo, vencimiento, cantidad }] (productos por lote)
})

// Lotes con vencimiento (desde 1.7.0). Al vender se descuenta del que vence primero.
export const lotes = sqliteTable('lotes', {
  id:              integer('id').primaryKey({ autoIncrement: true }),
  productoId:      integer('producto_id').notNull(),
  codigo:          text('codigo'),
  vencimiento:     text('vencimiento'),      // 'YYYY-MM-DD' o null
  cantidadInicial: real('cantidad_inicial').notNull().default(0),
  cantidadActual:  real('cantidad_actual').notNull().default(0),
  recepcionId:     integer('recepcion_id'),  // null = ingreso de stock
  creadoEn:        text('creado_en').notNull(),
})

export const movimientosStock = sqliteTable('movimientos_stock', {
  id:           integer('id').primaryKey({ autoIncrement: true }),
  productoId:   integer('producto_id').notNull(),
  tipo:         text('tipo').notNull(), // 'entrada'|'salida'|'ajuste'
  cantidad:     real('cantidad').notNull(), // real: producto puede ser fraccionable
  motivo:       text('motivo'),
  referenciaId: integer('referencia_id'),
  lote:         text('lote'),
  serie:        text('serie'),
  fecha:        text('fecha').notNull(),
  creadoEn:     text('creado_en').notNull(),
  // 3.8.0: cuánto cambió el stock (con signo). Stock de un local = suma de delta de sus movimientos.
  delta:        real('delta'),
})

// 3.8.0 (multi-local): stock de cada producto en cada local (caché de esta PC, no viaja).
export const stockLocales = sqliteTable('stock_locales', {
  productoId: integer('producto_id').notNull(),
  localId:    text('local_id').notNull(),
  cantidad:   real('cantidad').notNull().default(0),
})

// 3.8.0 (multi-local): mercadería que pasa de un local a otro.
export const traspasosStock = sqliteTable('traspasos_stock', {
  id:               integer('id').primaryKey({ autoIncrement: true }),
  productoId:       integer('producto_id').notNull(),
  cantidad:         real('cantidad').notNull(),
  localOrigen:      text('local_origen').notNull(),
  localDestino:     text('local_destino').notNull(),
  nota:             text('nota'),
  estado:           text('estado').notNull().default('en_camino'), // 'en_camino' | 'recibido'
  cantidadRecibida: real('cantidad_recibida'),
  enviadoPor:       text('enviado_por'),
  recibidoPor:      text('recibido_por'),
  recibidoEn:       text('recibido_en'),
  creadoEn:         text('creado_en').notNull(),
})

// ─── Proveedores y compras ─────────────────────────────────────

export const proveedores = sqliteTable('proveedores', {
  id:            integer('id').primaryKey({ autoIncrement: true }),
  nombre:        text('nombre').notNull(),
  rubro:         text('rubro'),
  contacto:      text('contacto'),
  telefono:      text('telefono'),
  email:         text('email'),
  direccion:     text('direccion'),
  notas:         text('notas'),
  activo:        integer('activo').default(1),
  plazoPagoDias: integer('plazo_pago_dias').default(0), // 0 = contado (desde 1.8.0)
  creadoEn:      text('creado_en').notNull(),
  actualizadoEn: text('actualizado_en').notNull(),
})

export const ordenesCompra = sqliteTable('ordenes_compra', {
  id:             integer('id').primaryKey({ autoIncrement: true }),
  proveedorId:    integer('proveedor_id').notNull(),
  estado:         text('estado').notNull().default('borrador'), // 'borrador'|'enviada'|'parcial'|'recibida'
  numero:         integer('numero').notNull(),
  notas:          text('notas'),
  total:          integer('total').default(0),
  fechaEnvio:     text('fecha_envio'),
  fechaRecepcion: text('fecha_recepcion'),
  creadoEn:       text('creado_en').notNull(),
  actualizadoEn:  text('actualizado_en').notNull(),
})

export const itemsOrdenCompra = sqliteTable('items_orden_compra', {
  id:          integer('id').primaryKey({ autoIncrement: true }),
  ordenId:     integer('orden_id').notNull(),
  productoId:  integer('producto_id').notNull(),
  cantidad:    real('cantidad').notNull(), // real: producto puede ser fraccionable
  precioCosto: integer('precio_costo').default(0),
  recibido:    real('recibido').default(0), // cantidad recibida acumulada (antes 0/1)
})

// ─── Lista de precios ──────────────────────────────────────────

// Recepciones de mercadería (desde 1.5.0). estado: 'abierta' | 'confirmada' | 'descartada'.
export const recepciones = sqliteTable('recepciones', {
  id:             integer('id').primaryKey({ autoIncrement: true }),
  numero:         integer('numero').notNull(), // "Recepción #0001"
  ordenId:        integer('orden_id'),         // null = recepción directa
  proveedorId:    integer('proveedor_id').notNull(),
  estado:         text('estado').notNull().default('abierta'),
  empleadoId:     integer('empleado_id'),
  empleadoNombre: text('empleado_nombre'),
  notas:          text('notas'),
  totalCobrado:   integer('total_cobrado').default(0), // centavos
  creadoEn:       text('creado_en').notNull(),
  confirmadoEn:   text('confirmado_en'),
  reclamoEnviadoEn: text('reclamo_enviado_en'), // cuándo se mandó el reclamo al proveedor. Desde 1.9.0
})

// Una fila por producto y estado ('ok' entra al stock; 'danado' / 'vencido' quedan para devolver).
export const itemsRecepcion = sqliteTable('items_recepcion', {
  id:           integer('id').primaryKey({ autoIncrement: true }),
  recepcionId:  integer('recepcion_id').notNull(),
  productoId:   integer('producto_id').notNull(),
  cantidad:     real('cantidad').notNull(),
  costoPactado: integer('costo_pactado'), // centavos; null si no estaba en la orden
  costoCobrado: integer('costo_cobrado'), // centavos, por unidad
  estado:       text('estado').notNull().default('ok'),
  nota:         text('nota'),
  lotes:        text('lotes'), // fila 'ok' de productos por lote: JSON [{ codigo, vencimiento, cantidad }]
})

// Adjuntos (desde 1.7.0): fotos o PDF del remito de una recepción. ruta: relativa a la carpeta
// de datos de la app ('adjuntos/recepciones/0001/…'). tipo: 'imagen' | 'pdf'.
export const adjuntos = sqliteTable('adjuntos', {
  id:        integer('id').primaryKey({ autoIncrement: true }),
  entidad:   text('entidad').notNull(),      // 'recepcion'
  entidadId: integer('entidad_id').notNull(),
  ruta:      text('ruta').notNull(),
  nombre:    text('nombre').notNull(),
  tipo:      text('tipo').notNull(),
  creadoEn:  text('creado_en').notNull(),
  citaId:    integer('cita_id'),  // 39c: fotos de la ficha del cliente, del turno
  etiqueta:  text('etiqueta'),    // 39c: 'antes' | 'despues' | null
})

// Catálogo online (51): fotos de productos ya subidas a Supabase (huella de la imagen → url). No viaja.
export const fotosOnline = sqliteTable('fotos_online', {
  id:         integer('id').primaryKey({ autoIncrement: true }),
  productoId: integer('producto_id').notNull(),
  huella:     text('huella').notNull(),
  url:        text('url').notNull(),
  subidaEn:   text('subida_en').notNull(),
})

// 52: pedidos online (copia de Supabase en esta PC; no viaja). Montos en centavos.
export const pedidosOnline = sqliteTable('pedidos_online', {
  id:         text('id').primaryKey(), // el de Supabase
  numero:     integer('numero').notNull(),
  canal:      text('canal').notNull(), // 'catalogo' | 'mayorista' | 'whatsapp' | 'carta_llevar'
  estado:     text('estado').notNull(), // 'nuevo' | 'en_preparacion' | 'listo' | 'entregado' | 'cancelado'
  pago:       text('pago'), // 'mp' | 'transferencia' | 'al_retirar'
  pagoEstado: text('pago_estado'), // 'pendiente' | 'informado' | 'pagado' | 'rechazado' | 'devuelto'
  total:      integer('total').notNull().default(0),
  datos:      text('datos').notNull(), // el pedido completo (JSON)
  clienteId:  integer('cliente_id'),
  ventaId:    integer('venta_id'),
  visto:      integer('visto').default(0),
  creadoEn:   text('creado_en').notNull(),
})

// 55: el salón en vivo (copia de Supabase en esta PC; no viaja). datos = la fila completa (JSON).
export const cartaSesiones = sqliteTable('carta_sesiones', {
  id:        text('id').primaryKey(), // el de Supabase
  mesaUid:   text('mesa_uid'),
  estado:    text('estado').notNull(), // 'abierta' | 'cuenta' | 'pagada' | 'cerrada'
  datos:     text('datos').notNull(),
  limpia:    integer('limpia').default(0),
  abiertaEn: text('abierta_en'),
  cerradaEn: text('cerrada_en'),
})
export const cartaRondas = sqliteTable('carta_rondas', {
  id:        text('id').primaryKey(),
  sesionId:  text('sesion_id').notNull(),
  estado:    text('estado').notNull(), // 'enviada' | 'en_cocina' | 'servida' | 'rechazada'
  datos:     text('datos').notNull(),
  impresa:   integer('impresa').default(0),
  enviadaEn: text('enviada_en'),
})
export const cartaAvisos = sqliteTable('carta_avisos', {
  id:       integer('id').primaryKey(), // el de Supabase
  sesionId: text('sesion_id'),
  mesaUid:  text('mesa_uid'),
  tipo:     text('tipo').notNull(), // 'mozo' | 'cuenta' | 'abrio' | 'llegamos' | 'pagar_en_mesa' | 'pagada'
  estado:   text('estado').notNull(), // 'nuevo' | 'avisado' | 'atendido' | 'mas_tarde'
  datos:    text('datos').notNull(),
  creadoEn: text('creado_en'),
})
// 58: las comandas (una por ronda y estación; copia de Supabase en esta PC, no viaja).
export const cartaComandas = sqliteTable('carta_comandas', {
  id:       text('id').primaryKey(), // el de Supabase
  sesionId: text('sesion_id').notNull(),
  rondaId:  text('ronda_id').notNull(),
  estacion: text('estacion').notNull(), // el uid de la estación
  estado:   text('estado').notNull(), // 'esperando' | 'en_estacion' | 'listo' | 'servido' | 'rechazada'
  datos:    text('datos').notNull(),
  pedidaEn: text('pedida_en'),
})
export const cartaPagos = sqliteTable('carta_pagos', {
  id:       text('id').primaryKey(),
  sesionId: text('sesion_id').notNull(),
  estado:   text('estado').notNull(), // 'pendiente' | 'pagado' | 'cancelado'
  medio:    text('medio'), // 'mp' | 'mesa'
  datos:    text('datos').notNull(),
})

export const historialPrecios = sqliteTable('historial_precios', {
  id:             integer('id').primaryKey({ autoIncrement: true }),
  productoId:     integer('producto_id').notNull(),
  precioAnterior: integer('precio_anterior').notNull(),
  precioNuevo:    integer('precio_nuevo').notNull(),
  porcentaje:     real('porcentaje'),
  motivo:         text('motivo'),
  tipo:           text('tipo').default('precio'), // 'precio' (venta) | 'costo'
  aplicadoPor:    text('aplicado_por').notNull(),
  fecha:          text('fecha').notNull(),
  creadoEn:       text('creado_en').notNull(),
})

export const listasPreciosSnapshot = sqliteTable('listas_precios_snapshot', {
  id:            integer('id').primaryKey({ autoIncrement: true }),
  nombre:        text('nombre').notNull(),
  descripcion:   text('descripcion'),
  snapshot:      text('snapshot').notNull(), // JSON con array de {productoId, nombre, precio}
  creadoPor:     text('creado_por').notNull(),
  vigenciaDesde: text('vigencia_desde').notNull(),
  creadoEn:      text('creado_en').notNull(),
})

// ─── Presupuestos ──────────────────────────────────────────────

export const presupuestos = sqliteTable('presupuestos', {
  id:            integer('id').primaryKey({ autoIncrement: true }),
  numero:        integer('numero').notNull(),
  clienteId:     integer('cliente_id').notNull(),
  estado:        text('estado').notNull().default('borrador'),
  // 'borrador' | 'enviado' | 'aprobado' | 'rechazado' | 'convertido'
  descripcion:   text('descripcion'),
  descuento:     integer('descuento').default(0), // centavos si tipo_descuento = 'monto'; % si 'porcentaje'
  tipoDescuento: text('tipo_descuento').default('porcentaje'), // 'porcentaje' | 'monto'
  subtotal:      integer('subtotal').default(0),
  totalFinal:    integer('total_final').default(0),
  motivoRechazo: text('motivo_rechazo'),
  vigenciaDias:  integer('vigencia_dias').default(7),
  fechaVigencia: text('fecha_vigencia'),
  otId:          integer('ot_id'),
  creadoPor:     text('creado_por').notNull(),
  creadoEn:      text('creado_en').notNull(),
  actualizadoEn: text('actualizado_en').notNull(),
  // 39: local donde se cargó (NULL con 1 PC o de antes).
  localOrigen:   text('local_origen'),
})

export const itemsPresupuesto = sqliteTable('items_presupuesto', {
  id:             integer('id').primaryKey({ autoIncrement: true }),
  presupuestoId:  integer('presupuesto_id').notNull(),
  productoId:     integer('producto_id').notNull(),
  tipoItem:       text('tipo_item').notNull(), // 'simple' | 'conjunto'
  nombre:         text('nombre').notNull(),
  cantidad:       real('cantidad').notNull().default(1), // real: producto puede ser fraccionable
  precioUnitario: integer('precio_unitario').notNull(),
  descuentoItem:  integer('descuento_item').default(0),
  subtotal:       integer('subtotal').notNull(),
})

// ─── Órdenes de trabajo ────────────────────────────────────────

export const etiquetasOT = sqliteTable('etiquetas_ot', {
  id:       integer('id').primaryKey({ autoIncrement: true }),
  nombre:   text('nombre').notNull(),
  color:    text('color').notNull().default('#4A7FA5'),
  creadoEn: text('creado_en').notNull(),
})

export const plantillasOT = sqliteTable('plantillas_ot', {
  id:          integer('id').primaryKey({ autoIncrement: true }),
  nombre:      text('nombre').notNull(),
  descripcion: text('descripcion'),
  productoId:  integer('producto_id'),
  tipoItem:    text('tipo_item'), // 'simple' | 'conjunto'
  creadoEn:    text('creado_en').notNull(),
})

export const ordenesTrabajo = sqliteTable('ordenes_trabajo', {
  // 2.5.0: entrega comprometida ('YYYY-MM-DD') y cuándo se cobró con "Cobrar".
  fechaEntrega:      text('fecha_entrega'),
  cobradaEn:         text('cobrada_en'),
  id:                integer('id').primaryKey({ autoIncrement: true }),
  numero:            integer('numero').notNull(),
  clienteId:         integer('cliente_id').notNull(),
  empleadoId:        integer('empleado_id'),
  productoId:        integer('producto_id').notNull(),
  tipoItem:          text('tipo_item').notNull(),
  productoNombre:    text('producto_nombre').notNull(),
  descripcion:       text('descripcion'),
  estado:            text('estado').notNull().default('recepcion'),
  descuento:         integer('descuento').default(0), // centavos si tipo_descuento = 'monto'; % si 'porcentaje'
  tipoDescuento:     text('tipo_descuento').default('porcentaje'),
  precio:            integer('precio').notNull(),
  totalFinal:        integer('total_final').notNull(),
  motivoCancelacion: text('motivo_cancelacion'),
  notas:             text('notas'),
  presupuestoId:     integer('presupuesto_id'),
  esRecurrente:      integer('es_recurrente').default(0),
  frecuencia:        text('frecuencia'),
  proximaFecha:      text('proxima_fecha'),
  garantiaDias:      integer('garantia_dias').default(0),
  garantiaVence:     text('garantia_vence'),
  creadoPor:         text('creado_por').notNull(),
  creadoEn:          text('creado_en').notNull(),
  actualizadoEn:     text('actualizado_en').notNull(),
  // 39: local donde se cargó (NULL con 1 PC o de antes).
  localOrigen:       text('local_origen'),
})

export const otEtiquetas = sqliteTable('ot_etiquetas', {
  id:         integer('id').primaryKey({ autoIncrement: true }),
  otId:       integer('ot_id').notNull(),
  etiquetaId: integer('etiqueta_id').notNull(),
})

export const otNotas = sqliteTable('ot_notas', {
  id:        integer('id').primaryKey({ autoIncrement: true }),
  otId:      integer('ot_id').notNull(),
  nota:      text('nota').notNull(),
  creadoPor: text('creado_por').notNull(),
  creadoEn:  text('creado_en').notNull(),
})

export const garantias = sqliteTable('garantias', {
  id:           integer('id').primaryKey({ autoIncrement: true }),
  otId:         integer('ot_id').notNull(),
  clienteId:    integer('cliente_id').notNull(),
  productoId:   integer('producto_id').notNull(),
  diasGarantia: integer('dias_garantia').notNull(),
  fechaInicio:  text('fecha_inicio').notNull(),
  fechaVence:   text('fecha_vence').notNull(),
  activa:       integer('activa').default(1),
})

// ─── Agenda ────────────────────────────────────────────────────

export const citas = sqliteTable('citas', {
  id:            integer('id').primaryKey({ autoIncrement: true }),
  titulo:        text('titulo').notNull(),
  clienteId:     integer('cliente_id'),
  empleadoId:    integer('empleado_id'),
  otId:          integer('ot_id'),
  fechaInicio:   text('fecha_inicio').notNull(),
  fechaFin:      text('fecha_fin').notNull(),
  descripcion:   text('descripcion'),
  color:         text('color').default('#4A7FA5'),
  creadoPor:     text('creado_por').notNull(),
  creadoEn:      text('creado_en').notNull(),
  actualizadoEn: text('actualizado_en').notNull(),
  // 39: local donde se cargó (NULL con 1 PC o de antes).
  localOrigen:   text('local_origen'),
  // 39b: la cita es un turno (las de antes: 'reservado', sin servicios).
  estado:            text('estado').default('reservado'), // reservado|confirmado|llego|en_atencion|cobrado|no_vino|cancelado
  origen:            text('origen').default('mostrador'), // mostrador|whatsapp|online
  llegadaEn:         text('llegada_en'),
  motivoCancelacion: text('motivo_cancelacion'),
  canceladoEn:       text('cancelado_en'),
  sobreturno:        integer('sobreturno').default(0),
  serieId:           text('serie_id'),
  notaProfesional:   text('nota_profesional'),
  recursoId:         integer('recurso_id'),
  recursoDesde:      text('recurso_desde'),
  recursoHasta:      text('recurso_hasta'),
  preparacionMin:    integer('preparacion_min').default(0),
  precio:            integer('precio').default(0),
  ventaPosId:        integer('venta_pos_id'),
  notaTecnica:       text('nota_tecnica'), // 39c
  atencionEn:        text('atencion_en'),  // 39c: cuándo pasó a En atención
  premioProgramaId:  integer('premio_programa_id'), // 42c: el turno es "el gratis" de esa tarjeta
  reservaOnlineId:   text('reserva_online_id'), // 48: el id (Supabase) de la reserva online que lo creó
})

// ─── Facturación electrónica de ARCA (40) ──────────────────────
export const comprobantesArca = sqliteTable('comprobantes_arca', {
  id:                   integer('id').primaryKey({ autoIncrement: true }),
  entorno:              text('entorno').notNull(), // 'produccion' | 'homologacion'
  tipoCbte:             integer('tipo_cbte').notNull(),
  ptoVta:               integer('pto_vta').notNull(),
  numero:               integer('numero'),
  numeroPedido:         integer('numero_pedido'),
  fecha:                text('fecha').notNull(), // 'YYYYMMDD'
  concepto:             integer('concepto').notNull(),
  docTipo:              integer('doc_tipo').notNull(),
  docNro:               text('doc_nro').notNull(),
  condicionIvaReceptor: integer('condicion_iva_receptor').notNull(),
  receptorNombre:       text('receptor_nombre'),
  receptorDomicilio:    text('receptor_domicilio'),
  impTotal:             integer('imp_total').notNull(),
  impNeto:              integer('imp_neto').notNull(),
  impIva:               integer('imp_iva').notNull(),
  impOpEx:              integer('imp_op_ex').notNull().default(0),
  impNoGravado:         integer('imp_no_gravado').notNull().default(0),
  ivaJson:              text('iva_json'),
  itemsJson:            text('items_json').notNull(),
  asociadoId:           integer('asociado_id'),
  ventaPosId:           integer('venta_pos_id'),
  citaId:               integer('cita_id'),
  otId:                 integer('ot_id'),
  cobroCajaId:          integer('cobro_caja_id'),
  devolucionId:         integer('devolucion_id'),
  estado:               text('estado').notNull().default('pendiente'), // pendiente|autorizado|rechazado|descartado
  cae:                  text('cae'),
  caeVto:               text('cae_vto'),
  observaciones:        text('observaciones'),
  errores:              text('errores'),
  respuesta:            text('respuesta'),
  intentos:             integer('intentos').notNull().default(0),
  ultimoIntento:        text('ultimo_intento'),
  creadoEn:             text('creado_en').notNull(),
  autorizadoEn:         text('autorizado_en'),
})

export const arcaPuntosVenta = sqliteTable('arca_puntos_venta', {
  id:            integer('id').primaryKey({ autoIncrement: true }),
  ptoVta:        integer('pto_vta').notNull().unique(),
  equipo:        text('equipo').notNull(), // dispositivo_uid de la PC
  nombreCaja:    text('nombre_caja'),
  actualizadoEn: text('actualizado_en').notNull(),
})

export const parametrosFiscales = sqliteTable('parametros_fiscales', {
  id:          integer('id').primaryKey({ autoIncrement: true }),
  clave:       text('clave').notNull().unique(),
  valor:       text('valor').notNull(),
  descripcion: text('descripcion'),
})

// ─── Documentos (42b) ──────────────────────────────────────────

export const documentosEventos = sqliteTable('documentos_eventos', {
  id:          integer('id').primaryKey({ autoIncrement: true }),
  // 'factura' | 'presupuesto' | 'ot' | 'remito' | 'recibo' | 'consentimiento' | 'ticket' | 'suelto'
  tipo:        text('tipo').notNull(),
  documentoId: integer('documento_id').notNull(),
  // 'emitido' | 'impreso' | 'reimpreso' | 'enviado_whatsapp' | 'guardado_pdf'
  evento:      text('evento').notNull(),
  detalle:     text('detalle'),
  usuario:     text('usuario'),
  fecha:       text('fecha').notNull(),
})

export const documentosSueltos = sqliteTable('documentos_sueltos', {
  id:              integer('id').primaryKey({ autoIncrement: true }),
  tipo:            text('tipo').notNull(), // 'recibo' | 'remito' | 'garantia' | 'pedido' | 'recepcion'
  numero:          integer('numero').notNull(), // propio de la caja y del tipo
  clienteId:       integer('cliente_id'),
  clienteNombre:   text('cliente_nombre'),
  clienteTelefono: text('cliente_telefono'),
  total:           integer('total').notNull().default(0), // centavos
  datos:           text('datos'), // JSON con lo de cada tipo
  cobroCajaId:     integer('cobro_caja_id'),
  anulado:         integer('anulado').notNull().default(0),
  fecha:           text('fecha').notNull(),
  creadoPor:       text('creado_por'),
  creadoEn:        text('creado_en').notNull(),
})


// Listas de precios (42e). "Minorista" (el precio de siempre) no se guarda.
export const listasPrecio = sqliteTable('listas_precio', {
  id:            integer('id').primaryKey({ autoIncrement: true }),
  nombre:        text('nombre').notNull(),
  ajustePct:     real('ajuste_pct').notNull().default(0), // % sobre el precio de venta (ej. -15)
  activa:        integer('activa').notNull().default(1),
  creadoEn:      text('creado_en').notNull(),
  actualizadoEn: text('actualizado_en').notNull(),
  soloEstos:     integer('solo_estos').default(0), // 51: los clientes con esta lista ven solo los productos con precio
  paraQuien:     text('para_quien'),               // 51: "Instaladores y electricistas" (opcional)
})

// Precio fijo de un producto en una lista (42e). Sin fila, se usa el % de la lista.
export const preciosLista = sqliteTable('precios_lista', {
  id:            integer('id').primaryKey({ autoIncrement: true }),
  listaId:       integer('lista_id').notNull(),
  productoId:    integer('producto_id').notNull(),
  precio:        integer('precio').notNull(), // centavos
  actualizadoEn: text('actualizado_en').notNull(),
})

// ─── Gastronomía (53) ───────────────────────────────────────────
// El plano: salones y mesas del local (viajan a todas las PCs; local_origen = el local, NULL con 1
// PC). Medidas en unidades de la cuadrícula. lugares: JSON [{ id, tipo, x, y, w, h, rot, texto }].
export const salones = sqliteTable('salones', {
  id:            integer('id').primaryKey({ autoIncrement: true }),
  uid:           text('uid'),
  nombre:        text('nombre').notNull(),
  orden:         integer('orden').notNull().default(0),
  ancho:         integer('ancho').notNull().default(82),
  alto:          integer('alto').notNull().default(48),
  lugares:       text('lugares').notNull().default('[]'),
  localOrigen:   text('local_origen'),
  creadoEn:      text('creado_en').notNull(),
  actualizadoEn: text('actualizado_en').notNull(),
})

export const mesas = sqliteTable('mesas', {
  id:            integer('id').primaryKey({ autoIncrement: true }),
  uid:           text('uid'),
  salonId:       integer('salon_id').notNull(),
  numero:        text('numero').notNull(),
  personas:      integer('personas').notNull().default(4),
  forma:         text('forma').notNull().default('cuadrada'), // 'cuadrada' | 'redonda' | 'rectangular' | 'banqueta'
  x:             real('x').notNull().default(0),
  y:             real('y').notNull().default(0),
  w:             real('w').notNull().default(8),
  h:             real('h').notNull().default(8),
  rot:           integer('rot').notNull().default(0), // 0 | 90 | 180 | 270 (w y h ya son los del plano)
  nombre:        text('nombre'),
  qr:            text('qr'),     // lo da Supabase: no cambia aunque la mesa se mueva
  qrUrl:         text('qr_url'),
  qrImpresoEn:   text('qr_impreso_en'), // 54: cuándo se imprimió su QR y en qué formato
  qrFormato:     text('qr_formato'),
  activa:        integer('activa').default(1),
  localOrigen:   text('local_origen'),
  creadoEn:      text('creado_en').notNull(),
  actualizadoEn: text('actualizado_en').notNull(),
}, t => [index('ix_mesas_salon').on(t.salonId)])

// Modificadores de los platos: el grupo se usa en muchos platos (producto_opciones_grupos).
export const opcionesGrupos = sqliteTable('opciones_grupos', {
  id:            integer('id').primaryKey({ autoIncrement: true }),
  uid:           text('uid'),
  nombre:        text('nombre').notNull(),
  nombreEn:      text('nombre_en'),
  tipo:          text('tipo').notNull().default('elegir'), // 'elegir' | 'agregar' | 'sacar'
  minimo:        integer('minimo').notNull().default(0),   // 0 = opcional
  maximo:        integer('maximo').notNull().default(1),
  orden:         integer('orden').notNull().default(0),
  creadoEn:      text('creado_en').notNull(),
  actualizadoEn: text('actualizado_en').notNull(),
})

export const opciones = sqliteTable('opciones', {
  id:       integer('id').primaryKey({ autoIncrement: true }),
  uid:      text('uid'),
  grupoId:  integer('grupo_id').notNull(),
  nombre:   text('nombre').notNull(),
  nombreEn: text('nombre_en'),
  precio:   integer('precio').notNull().default(0), // centavos (en 'sacar', siempre 0)
  agotado:  integer('agotado').default(0),
  orden:    integer('orden').notNull().default(0),
}, t => [index('ix_opciones_grupo').on(t.grupoId)])

export const productoOpcionesGrupos = sqliteTable('producto_opciones_grupos', {
  id:         integer('id').primaryKey({ autoIncrement: true }),
  productoId: integer('producto_id').notNull(),
  grupoId:    integer('grupo_id').notNull(),
  orden:      integer('orden').notNull().default(0),
}, t => [index('ix_producto_opciones_producto').on(t.productoId), index('ix_producto_opciones_grupo').on(t.grupoId)])

// Tareas de hoy del Inicio (45). Viajan a todas las PCs; local_origen = el local (NULL con 1 PC).
export const tareas = sqliteTable('tareas', {
  id:            integer('id').primaryKey({ autoIncrement: true }),
  texto:         text('texto').notNull(),
  empleadoId:    integer('empleado_id'), // responsable; NULL = sin responsable (todos)
  fecha:         text('fecha').notNull(), // 'YYYY-MM-DD'
  hecha:         integer('hecha').notNull().default(0),
  hechaPor:      text('hecha_por'),
  hechaEn:       text('hecha_en'),
  localOrigen:   text('local_origen'),
  creadoPor:     text('creado_por'),
  creadoEn:      text('creado_en').notNull(),
  actualizadoEn: text('actualizado_en').notNull(),
})

// Qué comparte cada local con los demás (46, docs/MAPA-COMPARTIR.md). Viaja a todas las PCs
// (alcance 'licencia', clave natural local_ref + modulo). Sin fila: el valor por defecto del módulo
// (lib/compartir). local_ref y no local_id: local_id es de la sincronización y no viaja.
export const localesCompartir = sqliteTable('locales_compartir', {
  id:            integer('id').primaryKey({ autoIncrement: true }),
  localRef:      text('local_ref').notNull(),
  modulo:        text('modulo').notNull(),
  compartido:    integer('compartido').notNull(),
  actualizadoEn: text('actualizado_en').notNull(),
  // 61: lo que el local comparte entre sus cajas además de los interruptores (JSON; módulos
  // 'carta_publicada' y 'rubro': lib/compartir.ts → guardarValorLocal).
  valor:         text('valor'),
}, t => [uniqueIndex('ux_locales_compartir').on(t.localRef, t.modulo)])

// "¿Te sirvió esta guía?" de Ayuda (42b). Solo en esta PC.
export const ayudaVotos = sqliteTable('ayuda_votos', {
  id:       integer('id').primaryKey({ autoIncrement: true }),
  guia:     text('guia').notNull(),
  util:     integer('util').notNull(), // 1 = sí, 0 = no
  creadoEn: text('creado_en').notNull(),
})

// ─── Fidelidad (42c) ───────────────────────────────────────────
// Cada premio. config (JSON) según el tipo: ver src/lib/fidelidad/programas.ts.
export const fidelidadProgramas = sqliteTable('fidelidad_programas', {
  id:               integer('id').primaryKey({ autoIncrement: true }),
  nombre:           text('nombre').notNull(),
  tipo:             text('tipo').notNull(), // 'sellos' | 'puntos' | 'niveles' | 'cumple'
  config:           text('config'),
  servicioId:       integer('servicio_id'), // sellos: el servicio de la tarjeta
  premioProductoId: integer('premio_producto_id'), // otro servicio gratis o producto de regalo
  estado:           text('estado').notNull().default('activo'), // 'activo' | 'pausado'
  locales:          text('locales'), // JSON con ids de locales; NULL = todos
  comisionModo:     text('comision_modo').notNull().default('completa'), // 'completa' | 'mitad' | 'nada' | 'fijo'
  comisionValor:    integer('comision_valor').notNull().default(0), // centavos (monto fijo)
  venceMeses:       integer('vence_meses'), // NULL = no vence
  acumulable:       integer('acumulable').notNull().default(0),
  contarHistorial:  integer('contar_historial').notNull().default(0),
  mostrarTicket:    integer('mostrar_ticket').notNull().default(1),
  avisar:           integer('avisar').notNull().default(1),
  creadoPor:        text('creado_por'),
  creadoEn:         text('creado_en').notNull(),
  actualizadoEn:    text('actualizado_en').notNull(),
})

// El saldo de cada clienta en cada premio es la suma de `cantidad`. UNIQUE parcial
// (programa_id, venta_linea_uid, tipo) cuando venta_linea_uid no es NULL (ver db/index.ts).
export const fidelidadMovimientos = sqliteTable('fidelidad_movimientos', {
  id:            integer('id').primaryKey({ autoIncrement: true }),
  programaId:    integer('programa_id').notNull(),
  clienteId:     integer('cliente_id').notNull(),
  tipo:          text('tipo').notNull(), // 'sello' | 'premio_usado' | 'ajuste' | 'vencimiento' | 'inicial' | 'puntos' | 'nivel'
  cantidad:      integer('cantidad').notNull(), // con signo
  ventaPosId:    integer('venta_pos_id'),
  ventaLineaUid: text('venta_linea_uid'), // la línea de la venta, o una clave propia ('dev:…', 'venc:…')
  citaId:        integer('cita_id'),
  importacionId: integer('importacion_id'),
  usuario:       text('usuario'),
  motivo:        text('motivo'),
  fecha:         text('fecha').notNull(),
  creadoEn:      text('creado_en').notNull(),
})

// Historial importado desde un Excel: no son ventas.
export const visitasImportadas = sqliteTable('visitas_importadas', {
  id:            integer('id').primaryKey({ autoIncrement: true }),
  clienteId:     integer('cliente_id').notNull(),
  fecha:         text('fecha').notNull(), // 'YYYY-MM-DD'
  servicioId:    integer('servicio_id'),
  servicio:      text('servicio'),
  empleadoId:    integer('empleado_id'),
  profesional:   text('profesional'),
  importe:       integer('importe').notNull().default(0),
  importacionId: integer('importacion_id'),
  creadoEn:      text('creado_en').notNull(),
})

export const fidelidadImportaciones = sqliteTable('fidelidad_importaciones', {
  id:            integer('id').primaryKey({ autoIncrement: true }),
  archivos:      text('archivos').notNull(),
  filas:         integer('filas').notNull().default(0),
  visitas:       integer('visitas').notNull().default(0),
  resumen:       text('resumen'), // JSON
  estado:        text('estado').notNull().default('hecha'), // 'hecha' | 'deshecha'
  deshacerHasta: text('deshacer_hasta'),
  usuario:       text('usuario'),
  creadoEn:      text('creado_en').notNull(),
  deshechaEn:    text('deshecha_en'),
})

// Calculado en cada PC (no viaja): visitas, ritmo y estado de cada clienta.
export const fidelidadMetricas = sqliteTable('fidelidad_metricas', {
  clienteId:     integer('cliente_id').primaryKey(),
  visitas:       integer('visitas').notNull().default(0),
  visitas12m:    integer('visitas_12m').notNull().default(0),
  importadas:    integer('importadas').notNull().default(0),
  primera:       text('primera'),
  ultima:        text('ultima'),
  gastado:       integer('gastado').notNull().default(0),
  ritmo:         real('ritmo'),
  desvio:        real('desvio'),
  proxima:       text('proxima'),
  estado:        text('estado'), // 'nueva' | 'frecuente' | 'riesgo' | 'perdida'
  profesional:   text('profesional'),
  actualizadoEn: text('actualizado_en').notNull(),
})

// Servicios de cada turno (39b), con quién los hace y su precio y duración de ese momento.
export const citaServicios = sqliteTable('cita_servicios', {
  id:             integer('id').primaryKey({ autoIncrement: true }),
  citaId:         integer('cita_id').notNull(),
  servicioId:     integer('servicio_id'),
  empleadoId:     integer('empleado_id'),
  nombre:         text('nombre').notNull(),
  duracionMin:    integer('duracion_min').notNull(),
  preparacionMin: integer('preparacion_min').notNull().default(0),
  precio:         integer('precio').notNull().default(0),
  orden:          integer('orden').notNull().default(0),
  localOrigen:    text('local_origen'),
})

export const agendaDescansos = sqliteTable('agenda_descansos', {
  id:         integer('id').primaryKey({ autoIncrement: true }),
  empleadoId: integer('empleado_id').notNull(),
  diaSemana:  integer('dia_semana').notNull(),
  desde:      text('desde').notNull(),
  hasta:      text('hasta').notNull(),
})

export const agendaBloqueos = sqliteTable('agenda_bloqueos', {
  id:          integer('id').primaryKey({ autoIncrement: true }),
  empleadoId:  integer('empleado_id'),
  recursoId:   integer('recurso_id'),
  inicio:      text('inicio').notNull(),
  fin:         text('fin').notNull(),
  motivo:      text('motivo'),
  creadoEn:    text('creado_en').notNull(),
  localOrigen: text('local_origen'),
})

export const listaEspera = sqliteTable('lista_espera', {
  id:          integer('id').primaryKey({ autoIncrement: true }),
  clienteId:   integer('cliente_id'),
  nombre:      text('nombre').notNull(),
  telefono:    text('telefono'),
  servicioId:  integer('servicio_id'),
  empleadoId:  integer('empleado_id'),
  preferencia: text('preferencia'),
  desdeFecha:  text('desde_fecha'),
  hastaFecha:  text('hasta_fecha'),
  franjaDesde: text('franja_desde'),
  franjaHasta: text('franja_hasta'),
  estado:      text('estado').notNull().default('esperando'), // esperando|asignado|quitado
  citaId:      integer('cita_id'),
  creadoEn:    text('creado_en').notNull(),
  localOrigen: text('local_origen'),
})

// Señas de los turnos (39b): cobradas por adelantado, del turno y del cliente.
export const senasTurno = sqliteTable('senas_turno', {
  id:              integer('id').primaryKey({ autoIncrement: true }),
  citaId:          integer('cita_id').notNull(),
  clienteId:       integer('cliente_id'),
  monto:           integer('monto').notNull(),
  forma:           text('forma').notNull(), // link|qr|transferencia|efectivo|tarjeta
  estado:          text('estado').notNull().default('pendiente'), // pendiente|esperando|pagada|aplicada|devuelta|saldo|retenida|vencida
  referencia:      text('referencia'), // pago de MP o cupón del posnet
  mpPreferenciaId: text('mp_preferencia_id'),
  link:            text('link'),
  venceEn:         text('vence_en'),
  cobroCajaId:     integer('cobro_caja_id'),
  ventaPosId:      integer('venta_pos_id'),
  creadoEn:        text('creado_en').notNull(),
  pagadaEn:        text('pagada_en'),
  resueltaEn:      text('resuelta_en'),
})

// ─── Agenda de turnos (39b) ────────────────────────────────────
// Servicios = productos de tipo 'servicio' (columnas duracion_min… en productos, ver index.ts).
export const recursosAgenda = sqliteTable('recursos_agenda', {
  id:           integer('id').primaryKey({ autoIncrement: true }),
  nombre:       text('nombre').notNull(),
  tipo:         text('tipo'),
  localRecurso: text('local_recurso'), // NULL = todos los locales
  activo:       integer('activo').notNull().default(1),
  orden:        integer('orden').notNull().default(0),
  creadoEn:     text('creado_en').notNull(),
})

export const servicioInsumos = sqliteTable('servicio_insumos', {
  id:         integer('id').primaryKey({ autoIncrement: true }),
  servicioId: integer('servicio_id').notNull(),
  productoId: integer('producto_id').notNull(),
  cantidad:   real('cantidad').notNull(),
})

export const servicioProfesionales = sqliteTable('servicio_profesionales', {
  id:            integer('id').primaryKey({ autoIncrement: true }),
  servicioId:    integer('servicio_id').notNull(),
  empleadoId:    integer('empleado_id').notNull(),
  comisionTipo:  text('comision_tipo').notNull().default('general'), // 'general' | 'pct' | 'fijo'
  comisionValor: real('comision_valor').notNull().default(0),        // % o centavos
})

// Avisos por WhatsApp (39): los que se mandaron o se sacaron de la bandeja (los pendientes se
// calculan). ref_id según el tipo (OT, presupuesto, cita, cliente, garantía u orden de compra).
export const avisosWhatsapp = sqliteTable('avisos_whatsapp', {
  id:          integer('id').primaryKey({ autoIncrement: true }),
  tipo:        text('tipo').notNull(), // 'ot_lista' | 'ot_estado' | 'presupuesto' | 'presupuesto_vence' | 'turno' | 'saldo' | 'pedido_proveedor' | 'garantia'
  refId:       integer('ref_id'),
  periodo:     text('periodo').notNull().default(''),
  clienteId:   integer('cliente_id'),
  proveedorId: integer('proveedor_id'),
  estado:      text('estado').notNull(), // 'enviado' | 'descartado'
  texto:       text('texto'),
  localAviso:  text('local_aviso'),
  responsable: text('responsable').notNull(),
  fecha:       text('fecha').notNull(),
})

// ─── Punto de venta ────────────────────────────────────────────

export const ventasPOS = sqliteTable('ventas_pos', {
  id:             integer('id').primaryKey({ autoIncrement: true }),
  numero:         integer('numero').notNull(),
  empleadoId:     integer('empleado_id'),
  empleadoNombre: text('empleado_nombre'),
  subtotal:       integer('subtotal').notNull(),
  descuento:      integer('descuento').default(0),
  totalFinal:     integer('total_final').notNull(),
  formaPago:      text('forma_pago').notNull(), // 'efectivo'|'transferencia'|'tarjeta'
  fecha:          text('fecha').notNull(),
  creadoEn:       text('creado_en').notNull(),
  clienteId:      integer('cliente_id'),
  // Cambio: crédito de la devolución que se descontó del carrito (centavos).
  credito:        integer('credito').default(0),
  creditoDevolucionId: integer('credito_devolucion_id'),
  // Saldo a favor del cliente usado para pagar (centavos; no entra a la caja).
  saldoUsado:     integer('saldo_usado').default(0),
  // 2.8.0: efectivo entregado (centavos, para el vuelto del ticket) y cupón usado.
  recibido:       integer('recibido'),
  promoMedio:       text('promo_medio'), // 2.9.0: promo por medio de pago aplicada
  promoMedioAhorro: integer('promo_medio_ahorro').default(0),
  cuponCodigo:    text('cupon_codigo'),
  cuponPct:       real('cupon_pct'),
  // 3.8.0 (multi-local): número de caja que hizo la venta (1 a 4). NULL con 1 PC.
  caja:           integer('caja'),
  // 42: canal de la venta. NULL = el local; 'tiendanube' | 'mercadolibre'.
  canal:          text('canal'),
  listaPrecioId:  integer('lista_precio_id'), // 42e: lista con la que se vendió (NULL = Minorista)
  pedidoOnlineId: text('pedido_online_id'), // 52: el pedido online (id de Supabase) que se pasó a esta venta
  cartaSesionId:  text('carta_sesion_id'), // 55: la mesa de la carta (sesión de Supabase) que se cobró con esta venta
})

export const itemsVentaPOS = sqliteTable('items_venta_pos', {
  id:             integer('id').primaryKey({ autoIncrement: true }),
  ventaId:        integer('venta_id').notNull(),
  productoId:     integer('producto_id').notNull(),
  tipoItem:       text('tipo_item').notNull(), // 'simple' | 'conjunto' | 'libre' (Producto X)
  nombre:         text('nombre').notNull(),
  cantidad:       real('cantidad').notNull(), // real: producto puede ser fraccionable
  precioUnitario: integer('precio_unitario').notNull(),
  // Centavos si tipo_descuento_item = 'monto'; porcentaje (puede tener decimales) si es 'porcentaje'.
  descuentoItem:  integer('descuento_item').default(0),
  subtotal:       integer('subtotal').notNull(),
  tipoDescuentoItem: text('tipo_descuento_item').default('porcentaje'), // 'porcentaje' | 'monto'
  codigo:         text('codigo'), // código escaneado; en 'libre' (Producto X) producto_id = 0
  serie:          text('serie'), // 2.8.0: número de serie vendido (garantía impresa)
  promoNombre:    text('promo_nombre'), // 2.9.0: promoción aplicada al ítem
  promoAhorro:    integer('promo_ahorro').default(0),
  // 42c: premio de fidelidad usado en la línea (programa y cuánto se descontó, centavos).
  premioProgramaId: integer('premio_programa_id'),
  premioAhorro:     integer('premio_ahorro').default(0),
  nota:             text('nota'), // 43: nota de la línea ("bien fría"); el nombre queda el del producto
})

export const cobrosCaja = sqliteTable('cobros_caja', {
  id:         integer('id').primaryKey({ autoIncrement: true }),
  fecha:      text('fecha').notNull(),
  monto:      integer('monto').notNull(),
  formaPago:  text('forma_pago').notNull(),
  concepto:   text('concepto'),
  otId:       integer('ot_id'),
  ventaPosId: integer('venta_pos_id'),
  empleadoId: integer('empleado_id'),
  creadoEn:   text('creado_en').notNull(),
  // Reintegro de una devolución: monto negativo, sale de la caja.
  devolucionId: integer('devolucion_id'),
  // 3.0.0 (Mercado Pago): pago u orden y si se verificó (1) o quedó sin verificar (0).
  mpPaymentId:  text('mp_payment_id'),
  mpOrderId:    text('mp_order_id'),
  mpVerificado: integer('mp_verificado'),
  // 39b: seña de un turno (va a "Señas" en Finanzas).
  citaId: integer('cita_id'),
  // 55: propina de una mesa (1): la cobró Mercado Pago, es del mozo o del turno, no de la venta.
  propina: integer('propina').default(0),
})

// ─── Caja diaria ───────────────────────────────────────────────

export const gastosOperativos = sqliteTable('gastos_operativos', {
  id:           integer('id').primaryKey({ autoIncrement: true }),
  fecha:        text('fecha').notNull(),
  monto:        integer('monto').notNull(),
  categoria:    text('categoria').notNull(),
  descripcion:  text('descripcion'),
  comprobante:  text('comprobante'), // nombre del archivo adjunto
  empleadoId:   integer('empleado_id'),
  cuentaId:     integer('cuenta_id'), // con qué cuenta se pagó (NULL = Caja). Desde 1.9.0
  creadoEn:     text('creado_en').notNull(),
  // 3.9.0: NULL = el local de la caja, 'general' = gasto general de la licencia, u otro local.
  localGasto: text('local_gasto'),
})

// ─── Finanzas (desde 1.8.0) ─────────────────────────────────────

export const cuentas = sqliteTable('cuentas', {
  id:                integer('id').primaryKey({ autoIncrement: true }),
  nombre:            text('nombre').notNull(),
  tipo:              text('tipo').notNull().default('otra'), // 'efectivo'|'banco'|'mercadopago'|'otra'
  saldoInicial:      integer('saldo_inicial').notNull().default(0), // centavos
  fechaSaldoInicial: text('fecha_saldo_inicial'),                  // lo anterior no suma al saldo
  activa:            integer('activa').notNull().default(1),
  orden:             integer('orden').notNull().default(0),
  creadoEn:          text('creado_en').notNull(),
})

export const mediosPago = sqliteTable('medios_pago', {
  formaPago:        text('forma_pago').primaryKey(), // los valores de cobros_caja.forma_pago
  cuentaId:         integer('cuenta_id'),
  comisionPct:      real('comision_pct').default(0),
  comisionFija:     integer('comision_fija').default(0), // centavos
  ivaSobreComision: integer('iva_sobre_comision').default(1),
})

export const movimientosFin = sqliteTable('movimientos_fin', {
  id:          integer('id').primaryKey({ autoIncrement: true }),
  fecha:       text('fecha').notNull(),
  cuentaId:    integer('cuenta_id').notNull(),
  // 'ingreso'|'egreso'|'transferencia_salida'|'transferencia_entrada'|'ajuste'
  tipo:        text('tipo').notNull(),
  monto:       integer('monto').notNull(),            // centavos, bruto y positivo (ajuste: con signo)
  comision:    integer('comision').notNull().default(0),
  // 'cobro'|'gasto'|'cobro_deuda'|'pago_proveedor'|'transferencia'|'ajuste'|'manual'
  origen:      text('origen').notNull(),
  origenId:    integer('origen_id'),
  categoria:   text('categoria'),
  descripcion: text('descripcion'),
  empleadoId:  integer('empleado_id'),
  creadoEn:    text('creado_en').notNull(),
})

// estado: 'pendiente'|'parcial'|'cobrado'|'anulado'. origen: 'presupuesto'|'ot'|'venta'|'manual'.
export const porCobrar = sqliteTable('por_cobrar', {
  id:          integer('id').primaryKey({ autoIncrement: true }),
  clienteId:   integer('cliente_id'),
  origen:      text('origen').notNull().default('manual'),
  origenId:    integer('origen_id'),
  descripcion: text('descripcion'),
  monto:       integer('monto').notNull(), // centavos
  vencimiento: text('vencimiento'),        // 'YYYY-MM-DD'
  estado:      text('estado').notNull().default('pendiente'),
  creadoEn:    text('creado_en').notNull(),
})

export const cobrosDeuda = sqliteTable('cobros_deuda', {
  id:          integer('id').primaryKey({ autoIncrement: true }),
  porCobrarId: integer('por_cobrar_id').notNull(),
  fecha:       text('fecha').notNull(),
  monto:       integer('monto').notNull(),
  formaPago:   text('forma_pago').notNull(),
  cobroCajaId: integer('cobro_caja_id'), // el cobros_caja que se creó (aparece en la caja)
})

// estado: 'pendiente'|'parcial'|'pagado'|'anulado'. origen: 'recepcion'|'orden'|'manual'.
export const porPagar = sqliteTable('por_pagar', {
  id:          integer('id').primaryKey({ autoIncrement: true }),
  proveedorId: integer('proveedor_id'),
  origen:      text('origen').notNull().default('manual'),
  origenId:    integer('origen_id'),
  descripcion: text('descripcion'),
  monto:       integer('monto').notNull(), // centavos
  vencimiento: text('vencimiento'),        // 'YYYY-MM-DD'
  estado:      text('estado').notNull().default('pendiente'),
  creadoEn:    text('creado_en').notNull(),
  localGasto: text('local_gasto'), // 3.9.0: local al que se imputa (NULL = general)
})

export const pagosProveedor = sqliteTable('pagos_proveedor', {
  id:         integer('id').primaryKey({ autoIncrement: true }),
  porPagarId: integer('por_pagar_id').notNull(),
  fecha:      text('fecha').notNull(),
  monto:      integer('monto').notNull(),
  cuentaId:   integer('cuenta_id').notNull(),
  nota:       text('nota'),
  localGasto: text('local_gasto'), // 3.9.0: local al que se imputa (NULL = general)
})

// ─── Cotizaciones del dólar e IPC (desde 1.9.0) ─────────────────
// Datos públicos (Edge Function `cotizaciones`). No son plata: decimales.

export const cotizaciones = sqliteTable('cotizaciones', {
  fecha:  text('fecha').notNull(),   // 'YYYY-MM-DD'
  casa:   text('casa').notNull(),    // 'oficial' | 'mep' | 'blue'
  compra: real('compra'),
  venta:  real('venta').notNull(),   // pesos por dólar
}, t => [primaryKey({ columns: [t.fecha, t.casa] })])

export const ipc = sqliteTable('ipc', {
  mes:    text('mes').primaryKey(),  // 'YYYY-MM'
  indice: real('indice').notNull(),  // INDEC, base dic 2016 = 100
})

// Avisos de Finanzas ignorados (reposición, posibles fugas). Desde 1.9.0
export const avisosIgnorados = sqliteTable('avisos_ignorados', {
  tipo:     text('tipo').notNull(),   // reposicion | aumento | pactado | gasto | pago
  clave:    text('clave').notNull(),  // el caso (ej. '<producto>:<cambio de costo>')
  creadoEn: text('creado_en').notNull(),
}, t => [primaryKey({ columns: [t.tipo, t.clave] })])

export const cierresCaja = sqliteTable('cierres_caja', {
  id:                 integer('id').primaryKey({ autoIncrement: true }),
  // Única por caja desde 3.7.0: índice ux_cierres_caja_fecha (dispositivo_uid, fecha).
  fecha:              text('fecha').notNull(),
  totalEfectivo:      integer('total_efectivo').default(0),
  totalTransferencia: integer('total_transferencia').default(0),
  totalTarjeta:       integer('total_tarjeta').default(0),
  totalIngresos:      integer('total_ingresos').default(0),
  totalGastos:        integer('total_gastos').default(0),
  saldoNeto:          integer('saldo_neto').default(0),
  cerradoPor:         text('cerrado_por').notNull(),
  notas:              text('notas'),
  creadoEn:           text('creado_en').notNull(),
  // 2.9.0 (cierre ciego), centavos: lo esperado, lo contado y la diferencia por medio.
  fondoInicial:            integer('fondo_inicial'),
  efectivoEsperado:        integer('efectivo_esperado'),
  efectivoContado:         integer('efectivo_contado'),
  transferenciaContado:    integer('transferencia_contado'),
  tarjetaContado:          integer('tarjeta_contado'),
  mpContado:               integer('mp_contado'),
  diferenciaEfectivo:      integer('diferencia_efectivo'),
  diferenciaTransferencia: integer('diferencia_transferencia'),
  diferenciaTarjeta:       integer('diferencia_tarjeta'),
  motivoDiferencia:        text('motivo_diferencia'),
  fondoManana:             integer('fondo_manana'),
  retiro:                  integer('retiro'),
  retiroDestino:           text('retiro_destino'), // id de cuenta de Finanzas o 'dueno'
  contadoPor:              text('contado_por'),
  billetes:                text('billetes'), // JSON { "20000": 3, … } si se contó por billete
  mpEsperado:              integer('mp_esperado'), // 3.0.0: QR + transferencias verificadas con Mercado Pago
  diferenciaMp:            integer('diferencia_mp'),
})

// Apertura de caja (desde 2.9.0): una por día, con el fondo inicial en efectivo.
export const aperturasCaja = sqliteTable('aperturas_caja', {
  id:             integer('id').primaryKey({ autoIncrement: true }),
  fecha:          text('fecha').notNull(), // YYYY-MM-DD, igual que cierres_caja; única por caja (ux_aperturas_caja_fecha)
  empleadoId:     integer('empleado_id'),
  empleadoNombre: text('empleado_nombre'),
  fondoInicial:   integer('fondo_inicial').notNull().default(0), // centavos
  abiertaEn:      text('abierta_en').notNull(),
  cierreId:       integer('cierre_id'),
})

export const cierresMes = sqliteTable('cierres_mes', {
  id:                 integer('id').primaryKey({ autoIncrement: true }),
  anio:               integer('anio').notNull(),
  mes:                integer('mes').notNull(), // 1-12
  totalIngresos:      integer('total_ingresos').default(0),
  totalGastos:        integer('total_gastos').default(0),
  margenOperativo:    integer('margen_operativo').default(0),
  otsCompletadas:     integer('ots_completadas').default(0),
  otsCanceladas:      integer('ots_canceladas').default(0),
  productoMasVendido: text('producto_mas_vendido'),
  empleadoDestacado:  text('empleado_destacado'),
  snapshot:           text('snapshot').notNull(), // JSON con detalle
  cerradoPor:         text('cerrado_por').notNull(),
  creadoEn:           text('creado_en').notNull(),
  alcance: text('alcance'), // 3.9.0: 'todos' o el local (multi-local); NULL = 1 PC
})

// ─── Devoluciones ──────────────────────────────────────────────

export const devoluciones = sqliteTable('devoluciones', {
  id:            integer('id').primaryKey({ autoIncrement: true }),
  numero:        integer('numero').notNull(),
  tipo:          text('tipo').notNull(), // 'ot' | 'pos'
  otId:          integer('ot_id'),
  ventaPosId:    integer('venta_pos_id'),
  clienteId:     integer('cliente_id'),
  clienteNombre: text('cliente_nombre'),
  motivo:        text('motivo').notNull(),
  observacion:   text('observacion'),
  totalDevuelto: integer('total_devuelto').default(0),
  procesadoPor:  text('procesado_por').notNull(),
  fecha:         text('fecha').notNull(),
  creadoEn:      text('creado_en').notNull(),
  resolucion:      text('resolucion'), // 'dinero' | 'cambio' | 'saldo' | null (antes de 2.3.0)
  formaDevolucion: text('forma_devolucion'), // forma de pago del reintegro (dinero)
  fueraPlazoDias:  integer('fuera_plazo_dias'),
  autorizadoPor:   text('autorizado_por'),
})

export const itemsDevolucion = sqliteTable('items_devolucion', {
  id:               integer('id').primaryKey({ autoIncrement: true }),
  devolucionId:     integer('devolucion_id').notNull(),
  productoId:       integer('producto_id').notNull(),
  nombre:           text('nombre').notNull(),
  cantidadOriginal: integer('cantidad_original').notNull(),
  cantidadDevuelta: integer('cantidad_devuelta').notNull(),
  precioUnitario:   integer('precio_unitario').notNull(),
  subtotalDevuelto: integer('subtotal_devuelto').notNull(),
  vuelveStock:      integer('vuelve_stock').default(1),
  motivoSinStock:   text('motivo_sin_stock'),
})

export const saldoClientes = sqliteTable('saldo_clientes', {
  id:         integer('id').primaryKey({ autoIncrement: true }),
  clienteId:  integer('cliente_id').notNull(),
  fecha:      text('fecha').notNull(),
  monto:      integer('monto').notNull(), // centavos: + suma, − usa
  origen:     text('origen').notNull(),   // 'devolucion' | 'venta' | 'ajuste'
  origenId:   integer('origen_id'),
  nota:       text('nota'),
  empleadoId: integer('empleado_id'),
})

// Crédito de un cambio (devolución) que todavía no se usó en una venta (desde 2.4.0).
export const cambiosPendientes = sqliteTable('cambios_pendientes', {
  id:           integer('id').primaryKey({ autoIncrement: true }),
  devolucionId: integer('devolucion_id').notNull(),
  monto:        integer('monto').notNull(), // centavos
  clienteId:    integer('cliente_id'),
  estado:       text('estado').notNull().default('pendiente'), // 'pendiente' | 'usado' | 'convertido'
  creadoEn:     text('creado_en').notNull(),
})

// Promociones automáticas (desde 2.9.0). config: JSON según el tipo (lib/promociones/motor.ts).
export const promociones = sqliteTable('promociones', {
  id:         integer('id').primaryKey({ autoIncrement: true }),
  nombre:     text('nombre').notNull(),
  tipo:       text('tipo').notNull(), // 'nxm' | 'segunda' | 'combo' | 'mayorista' | 'medio_pago'
  config:     text('config').notNull(),
  desde:      text('desde'), // YYYY-MM-DD
  hasta:      text('hasta'),
  diasSemana: text('dias_semana'), // JSON [0..6], null = todos
  activa:     integer('activa').notNull().default(1),
  creadoEn:   text('creado_en').notNull(),
})

// 56: comprobantes por pago de la mesa (cada parte: su ticket y su factura opcional).
export const ventaPartes = sqliteTable('venta_partes', {
  id:              integer('id').primaryKey({ autoIncrement: true }),
  uid:             text('uid'),
  ventaId:         integer('venta_id').notNull(),
  origen:          text('origen').notNull(), // 'mp' | 'mesa' | 'caja'
  pagoId:          text('pago_id'), // el pago de Supabase (NULL en caja)
  nombre:          text('nombre').notNull(), // quién pagó, o "Resto de la mesa"
  modo:            text('modo').notNull().default('todo'), // 'todo' | 'iguales' | 'lo_suyo' | 'monto'
  partes:          integer('partes'), // en iguales: entre cuántos
  monto:           integer('monto').notNull().default(0), // centavos, sin la propina
  propina:         integer('propina').notNull().default(0), // centavos
  medio:           text('medio'), // "Mercado Pago", "Efectivo"…
  mesa:            text('mesa'), // "Mesa 7 · Salón"
  items:           text('items'), // JSON (solo lo_suyo): [{ nombre, cantidad, precio, importe, productoId }]
  comprobanteId:   integer('comprobante_id'),
  ticketImpresoEn: text('ticket_impreso_en'),
  creadoEn:        text('creado_en').notNull(),
})

// Promoción aplicada en una venta (para los reportes).
export const ventaPromociones = sqliteTable('venta_promociones', {
  id:          integer('id').primaryKey({ autoIncrement: true }),
  ventaId:     integer('venta_id').notNull(),
  promocionId: integer('promocion_id').notNull(),
  nombre:      text('nombre').notNull(),
  vendido:     integer('vendido').notNull().default(0), // centavos, ya con la promo
  ahorro:      integer('ahorro').notNull().default(0), // centavos
  fecha:       text('fecha').notNull(),
})

// Cupón para la próxima compra (desde 2.8.0): impreso en el ticket, un solo uso.
export const cupones = sqliteTable('cupones', {
  id:            integer('id').primaryKey({ autoIncrement: true }),
  codigo:        text('codigo').notNull().unique(), // 'VLR' + 5 letras/números
  porcentaje:    real('porcentaje').notNull(),
  ventaOrigenId: integer('venta_origen_id'),
  vence:         text('vence').notNull(),
  usadoVentaId:  integer('usado_venta_id'),
  usadoEn:       text('usado_en'),
  creadoEn:      text('creado_en').notNull(),
})

// Venta sin terminar que quedó en espera al desbloquear otra persona (desde 2.7.0).
export const ventasEnEspera = sqliteTable('ventas_en_espera', {
  id:             integer('id').primaryKey({ autoIncrement: true }),
  empleadoNombre: text('empleado_nombre').notNull(),
  carrito:        text('carrito').notNull(), // JSON: ítems, descuentos, forma de pago y cliente
  nombre:         text('nombre'), // 2.9.0: nombre opcional que le pone el cajero
  creadoEn:       text('creado_en').notNull(),
})

// ─── Configuración ─────────────────────────────────────────────

export const historialActividad = sqliteTable('historial_actividad', {
  id:            integer('id').primaryKey({ autoIncrement: true }),
  usuario:       text('usuario').notNull(),
  modulo:        text('modulo').notNull(),
  accion:        text('accion').notNull(),
  detalle:       text('detalle'),
  entidadTipo:   text('entidad_tipo'),
  entidadId:     integer('entidad_id'),
  campoAnterior: text('campo_anterior'), // JSON
  campoNuevo:    text('campo_nuevo'),    // JSON
  fecha:         text('fecha').notNull(),
  creadoEn:      text('creado_en').notNull(),
})

export const backups = sqliteTable('backups', {
  id:       integer('id').primaryKey({ autoIncrement: true }),
  ruta:     text('ruta').notNull(),
  tamanio:  integer('tamanio').default(0),
  estado:   text('estado').notNull(), // 'ok' | 'corrupto' | 'pendiente'
  tipo:     text('tipo').notNull(),   // 'manual' | 'automatico' | 'pre_operacion'
  creadoEn: text('creado_en').notNull(),
})

export const configuracionTicket = sqliteTable('configuracion_ticket', {
  id:              integer('id').primaryKey(),
  bloques:         text('bloques').notNull(), // JSON array de bloques
  anchoPapel:      text('ancho_papel').default('80mm'),
  impresoraNombre: text('impresora_nombre'),
  actualizadoEn:   text('actualizado_en').notNull(),
})

export const configuracionPDF = sqliteTable('configuracion_pdf', {
  id:            integer('id').primaryKey({ autoIncrement: true }),
  tipo:          text('tipo').notNull().unique(), // 'presupuesto'|'remito'|'recibo'
  bloques:       text('bloques').notNull(), // JSON array de bloques
  actualizadoEn: text('actualizado_en').notNull(),
})

export const motivosCancelacion = sqliteTable('motivos_cancelacion', {
  id:       integer('id').primaryKey({ autoIncrement: true }),
  nombre:   text('nombre').notNull(),
  fijo:     integer('fijo').default(0), // 1 = no se puede eliminar
  creadoEn: text('creado_en').notNull(),
})

export const tiposCambio = sqliteTable('tipos_cambio', {
  id:        integer('id').primaryKey({ autoIncrement: true }),
  valor:     real('valor').notNull(),
  fecha:     text('fecha').notNull(),
  creadoPor: text('creado_por').notNull(),
  creadoEn:  text('creado_en').notNull(),
})

// Importaciones desde Excel (desde 3.4.0). Cada una es un lote que se puede deshacer.
export const importaciones = sqliteTable('importaciones', {
  id:           integer('id').primaryKey({ autoIncrement: true }),
  tipo:         text('tipo').notNull(), // 'productos' | 'clientes' | 'proveedores'
  archivo:      text('archivo').notNull(),
  creados:      integer('creados').notNull().default(0),
  actualizados: integer('actualizados').notNull().default(0),
  salteados:    integer('salteados').notNull().default(0),
  usuario:      text('usuario').notNull(),
  creadoEn:     text('creado_en').notNull(),
  deshechaEn:   text('deshecha_en'),
})

export const importacionesItems = sqliteTable('importaciones_items', {
  id:            integer('id').primaryKey({ autoIncrement: true }),
  importacionId: integer('importacion_id').notNull(),
  entidad:       text('entidad').notNull(), // 'producto' | 'categoria' | 'codigo' | 'cliente' | 'proveedor'
  entidadId:     integer('entidad_id').notNull(),
  accion:        text('accion').notNull(), // 'creado' | 'actualizado'
  antes:         text('antes'),            // JSON con los valores anteriores (actualizado)
})

// Migraciones versionadas de velora.db (ver src/db/migraciones.ts). Una fila por migración aplicada.
export const migraciones = sqliteTable('_migraciones', {
  id:         text('id').primaryKey(),
  aplicadaEn: text('aplicada_en'),
})
