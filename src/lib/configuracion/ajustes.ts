import { puntaje, tokens } from '../ayuda/buscar'
import { seVe, type ModuloId } from '../rubros'

// Configuración ordenada (42d, ConfigNueva.dc.html): 34 ajustes en 9 grupos y la franja Sistema. 59: los
// ajustes de un módulo (Salón y mesas, Agenda, Tienda online…) se ven solo con su módulo prendido.
// Este archivo es PURO (lo usan las pruebas): qué ajustes hay, en qué grupo, quién los ve por
// defecto, las palabras para el buscador y cómo se traducen los ids de sección de antes.
// Las pantallas de cada ajuste están en modules/configuracion/index.tsx.

export type AjusteId =
  | 'negocio' | 'tu-negocio' | 'mas-funciones' | 'locales' | 'pantalla-sonido'
  | 'punto-venta' | 'cobro' | 'facturacion' | 'ticket' | 'pantalla-cliente'
  | 'agenda' | 'fidelidad' | 'avisos'
  | 'catalogo' | 'mayorista' | 'reservas'
  | 'categorias' | 'stock' | 'balanza' | 'online'
  | 'dolar' | 'cat-gastos'
  | 'usuarios' | 'fichaje' | 'historial'
  | 'ot'
  | 'gastronomia' | 'estaciones' | 'plano' | 'carta-online'
  | 'backup' | 'actualizar' | 'licencia'

export type GrupoId = 'negocio' | 'vender' | 'gastronomia' | 'clientes' | 'online' | 'productos' | 'plata' | 'equipo' | 'ot' | 'sistema'

export interface Ajuste {
  id: AjusteId
  grupo: GrupoId
  titulo: string
  /** La línea de la pantalla de inicio. */
  descripcion: string
  /** La línea debajo del título al abrirlo. */
  ayuda: string
  /** Palabras para el buscador (además del título y la descripción). */
  palabras: string
  /** De fábrica, solo el dueño (se puede cambiar por rol en Usuarios y permisos). */
  soloDueno: boolean
  /** Solo con alguno de estos módulos prendido (59, Más funciones). Sin esto, siempre. */
  modulos?: ModuloId[]
}

export const GRUPOS: { id: GrupoId; titulo: string }[] = [
  { id: 'negocio', titulo: 'Mi negocio' },
  { id: 'vender', titulo: 'Vender y cobrar' },
  { id: 'gastronomia', titulo: 'Gastronomía' },
  { id: 'clientes', titulo: 'Clientes y turnos' },
  { id: 'online', titulo: 'Online' },
  { id: 'productos', titulo: 'Productos y stock' },
  { id: 'plata', titulo: 'Plata' },
  { id: 'equipo', titulo: 'Equipo' },
  { id: 'ot', titulo: 'Órdenes de trabajo' },
  { id: 'sistema', titulo: 'Sistema' },
]

export const AJUSTES: Ajuste[] = [
  { id: 'negocio', grupo: 'negocio', titulo: 'Datos del negocio', descripcion: 'Nombre, logo, dirección y horario', soloDueno: true,
    ayuda: 'Nombre, dirección, logo y horario del local. Salen en tickets y documentos.', palabras: 'nombre logo direccion telefono horario email reseñas google resetear' },
  { id: 'tu-negocio', grupo: 'negocio', titulo: 'Tu negocio', descripcion: 'Tu rubro y las funciones que trae', soloDueno: true,
    ayuda: 'El rubro decide qué trae Velora y en qué orden lo ves. Cambiarlo no borra nada.', palabras: 'rubro tipo de negocio principal secundario almacen restaurante peluqueria cambiar funciones menu' },
  { id: 'mas-funciones', grupo: 'negocio', titulo: 'Más funciones', descripcion: 'Sumá o sacá funciones fuera de tu rubro', soloDueno: true,
    ayuda: 'Sumá lo que necesites, aunque no sea de tu rubro. Sacar una función nunca borra lo que cargaste.', palabras: 'modulos menu agenda ordenes trabajo presupuestos gastronomia tienda prender apagar sumar sacar funciones que uso' },
  { id: 'locales', grupo: 'negocio', titulo: 'Locales y computadoras', descripcion: 'Los locales y las PC de la licencia', soloDueno: true,
    ayuda: 'Las computadoras de tu licencia multi-local: quién usa cada una, en qué local está y desvincular las que ya no uses.', palabras: 'dispositivos pc computadora caja local sucursal desvincular multi sincronizar' },
  { id: 'pantalla-sonido', grupo: 'negocio', titulo: 'Pantalla y sonido', descripcion: 'Animaciones, sonido del lector y pantalla completa', soloDueno: false,
    ayuda: 'Lo que antes estaba en General y Apariencia: el sonido del lector, las animaciones de esta computadora y la pantalla completa (F12).', palabras: 'general apariencia animaciones sonido lector pitido lento lenta pc vieja escaner f12 pantalla completa bloqueo inactividad doble llave' },

  { id: 'punto-venta', grupo: 'vender', titulo: 'Punto de venta', descripcion: 'Códigos desconocidos, cambios y motivos de cancelación', soloDueno: false,
    ayuda: 'Cómo se comporta la pantalla de venta. Incluye los motivos de cancelación, que antes estaban aparte.', palabras: 'pos venta codigo desconocido alta rapida plazo cambios devoluciones motivos cancelacion cancelar anular' },
  { id: 'cobro', grupo: 'vender', titulo: 'Formas de cobro', descripcion: 'Mercado Pago, QR y transferencias a otro banco', soloDueno: true,
    ayuda: 'La cuenta de Mercado Pago del comercio (QR y transferencias verificadas) y una segunda cuenta de otro banco para transferencias que el cajero confirma.', palabras: 'mercado pago mp qr transferencia alias cvu cbu titular sucursal cobrar link pago banco otro banco segunda cuenta' },
  { id: 'facturacion', grupo: 'vender', titulo: 'Facturación ARCA', descripcion: 'Factura electrónica y punto de venta', soloDueno: true,
    ayuda: 'Ticket de Velora o factura electrónica de ARCA: la conexión, cuándo facturar y los comprobantes en cola.', palabras: 'arca afip factura electronica cae certificado cuit punto venta monotributo iva cola' },
  { id: 'ticket', grupo: 'vender', titulo: 'Ticket e impresora', descripcion: 'La ticketera o una impresora común, el papel y qué sale en el ticket', soloDueno: false,
    ayuda: 'La impresora de tickets (térmica o común con hojas), el papel, dónde va el ticket en la hoja, el cajón y qué sale en el ticket. El diseño de presupuestos, remitos y recibos está en Documentos → Diseño.', palabras: 'impresora ticketera termica papel 58 80 mm cajon imprimir prueba logo qr reseñas hoja a4 carta oficio a5 tamaño posicion ubicar agrandar achicar' },
  { id: 'pantalla-cliente', grupo: 'vender', titulo: 'Pantalla del cliente', descripcion: 'El segundo monitor con el QR y los videos', soloDueno: false, modulos: ['doble'],
    ayuda: 'Monitores extra para mostrarle la venta al cliente (con el QR y el vuelto) o pasar videos e imágenes.', palabras: 'pantalla externa monitor segundo cliente videos imagenes qr vuelto' },

  { id: 'gastronomia', grupo: 'gastronomia', titulo: 'General', descripcion: 'Cómo atendés y quiénes son los mozos', soloDueno: true, modulos: ['salon', 'carta', 'comandas'],
    ayuda: 'Cómo atendés (salón con mesas, mostrador, para llevar y delivery) y qué empleados atienden mesas.', palabras: 'gastronomia restaurante bar cafeteria resto modos salon mesas mostrador llevar delivery mozos mozo moza camarero' },
  { id: 'estaciones', grupo: 'gastronomia', titulo: 'Comandas y estaciones', descripcion: 'Cocina, barra, sus impresoras y sus tiempos', soloDueno: false, modulos: ['comandas'],
    ayuda: 'Por dónde sale cada categoría de la carta (Cocina, Barra y las que sumes), en qué impresora de esta PC sale su comanda y a los cuántos minutos el cronómetro se pone amarillo y rojo.', palabras: 'estaciones estacion cocina barra postres pizzeria parrilla comandas comanda impresora impresoras cronometro tiempos demora amarillo rojo categorias sector' },
  { id: 'plano', grupo: 'gastronomia', titulo: 'Salón y mesas', descripcion: 'El plano: los salones, las mesas y su QR', soloDueno: false, modulos: ['salon'],
    ayuda: 'Dibujá tus salones con sus mesas, la barra, la cocina y la entrada. Cada mesa tiene su QR, que no cambia aunque la muevas.', palabras: 'plano salon salones mesas mesa qr patio terraza barra cocina dibujar mapa ubicar' },
  { id: 'carta-online', grupo: 'gastronomia', titulo: 'Carta QR', descripcion: 'La carta en el celular, los QR y la cuenta', soloDueno: false, modulos: ['carta'],
    ayuda: 'Tu carta en internet: el QR general para mirar y pedir para llevar, el QR de cada mesa para pedir, llamar al mozo y pagar, los horarios y cómo se divide la cuenta.', palabras: 'carta online menu qr mesas pedir celular llevar mozo cuenta propina dividir horarios turnos ingles sugerencias agotados imprimir cartel sticker' },

  { id: 'agenda', grupo: 'clientes', titulo: 'Agenda', descripcion: 'Horarios, sobreturnos, señas y recursos', soloDueno: false, modulos: ['agenda'],
    ayuda: 'La vista y la franja de la agenda de turnos, los sobreturnos, las señas y los recursos (camilla, sillón de lavado).', palabras: 'turnos seña senia sobreturno franja recursos camilla profesionales' },
  { id: 'fidelidad', grupo: 'clientes', titulo: 'Fidelidad', descripcion: 'Sellos, niveles y premios', soloDueno: false, modulos: ['fide'],
    ayuda: 'Premios para las clientas que vuelven (sellos, puntos, niveles, cumpleaños), cómo se calcula su estado e importar el historial desde Excel.', palabras: 'premios sellos puntos niveles cumpleaños clientas vuelven importar historial' },
  { id: 'avisos', grupo: 'clientes', titulo: 'Avisos por WhatsApp', descripcion: 'Qué se avisa y con qué texto', soloDueno: false,
    ayuda: 'Los textos que se preparan para clientes y proveedores (OT lista, turnos, saldos…) y cuáles se avisan.', palabras: 'whatsapp mensajes recordatorio plantillas textos avisar' },

  { id: 'catalogo', grupo: 'online', titulo: 'Tienda online', descripcion: 'Tu catálogo en internet, para que te pidan solos', soloDueno: false, modulos: ['tienda'],
    ayuda: 'Tu catálogo en internet para que los clientes vean tus productos y te pidan solos: la dirección, qué se publica, cómo se entrega y cómo se paga.', palabras: 'catalogo online tienda web pagina pedidos carrito whatsapp envio zonas destacados qr pdf instagram' },
  { id: 'mayorista', grupo: 'online', titulo: 'Catálogo mayorista', descripcion: 'Con su clave, para los que te compran por mayor', soloDueno: false, modulos: ['mayor'],
    ayuda: 'Tu catálogo mayorista con CUIT y clave para los comercios que te compran por mayor, con su lista de precios y el mínimo de compra.', palabras: 'catalogo mayorista mayoristas cuit clave lista precios minimo de compra iva por mayor' },
  { id: 'reservas', grupo: 'online', titulo: 'Reservas online', descripcion: 'Tu página para que los clientes reserven solos', soloDueno: true, modulos: ['reservas'],
    ayuda: 'Tu página de reservas en internet: la dirección, el logo y el color, quién aparece, qué se puede reservar y las reglas de seña y cancelación.', palabras: 'reservas online internet pagina web link qr turnos reservar solos slug portada logo color seña cancelacion' },

  { id: 'categorias', grupo: 'productos', titulo: 'Categorías', descripcion: 'Para ordenar, filtrar y aumentar por categoría', soloDueno: false,
    ayuda: 'Las categorías de productos: para ordenar el inventario, filtrar y aumentar precios por categoría.', palabras: 'categorias rubros productos ordenar' },
  { id: 'stock', grupo: 'productos', titulo: 'Stock y vencimientos', descripcion: 'Stock mínimo, alertas y lotes por vencer', soloDueno: false, modulos: ['stock'],
    ayuda: 'Lo que antes estaba en Inventario y Alertas: el stock mínimo por defecto, los avisos y con cuánta anticipación avisar los lotes por vencer.', palabras: 'inventario alertas stock minimo critico lotes vencimiento vencer codigos' },
  { id: 'balanza', grupo: 'productos', titulo: 'Balanza y venta por peso', descripcion: 'Las etiquetas que imprime tu balanza', soloDueno: false, modulos: ['peso'],
    ayuda: 'Para que Velora lea las etiquetas que imprime la balanza y sume solo el peso o el importe de cada producto.', palabras: 'balanza peso kilo kg gramos plu etiqueta codigo prefijo' },
  { id: 'online', grupo: 'productos', titulo: 'Importar y exportar con Excel', descripcion: 'Productos, clientes y proveedores desde una planilla', soloDueno: true,
    ayuda: 'Cargar muchos productos, clientes o proveedores de una vez con una planilla de Excel, y bajar lo cargado a Excel. Cada importación se puede deshacer.', palabras: 'excel planilla importar exportar xlsx csv carga masiva conectores' },

  { id: 'dolar', grupo: 'plata', titulo: 'Dólar y precios', descripcion: 'Cotización, costos en USD y redondeo', soloDueno: true,
    ayuda: 'Lo que antes estaba en Finanzas y Monedas y cotización: el dólar preferido, los costos en USD y cómo se redondea el precio sugerido.', palabras: 'dolar usd cotizacion blue oficial mep multimoneda redondeo precio sugerido finanzas' },
  { id: 'cat-gastos', grupo: 'plata', titulo: 'Categorías de gastos', descripcion: 'Las que se eligen al cargar un gasto', soloDueno: false,
    ayuda: 'Las categorías que se eligen al cargar un gasto en la Caja.', palabras: 'gastos categorias caja' },

  { id: 'usuarios', grupo: 'equipo', titulo: 'Usuarios y permisos', descripcion: 'Quién entra y qué ve cada rol', soloDueno: true,
    ayuda: 'Quién entra a Velora y qué puede ver o cambiar cada rol, incluido el menú simple y qué ajustes de configuración ve.', palabras: 'usuarios roles permisos pin dni cajero encargado menu simple contraseña' },
  { id: 'fichaje', grupo: 'equipo', titulo: 'Fichaje', descripcion: 'Entrada y salida con el PIN', soloDueno: false,
    ayuda: 'Si cada empleado ficha su entrada al entrar con el PIN (antes se llamaba Empleados).', palabras: 'empleados fichar entrada salida horas' },
  { id: 'historial', grupo: 'equipo', titulo: 'Historial de actividad', descripcion: 'Quién hizo qué y cuándo', soloDueno: false,
    ayuda: 'Quién hizo qué y cuándo: cambios de precio, cierres, devoluciones.', palabras: 'actividad auditoria registro cambios quien' },

  { id: 'ot', grupo: 'ot', titulo: 'Etiquetas y plantillas', descripcion: 'Colores para agrupar y trabajos que se repiten', soloDueno: false, modulos: ['ot'],
    ayuda: 'Las etiquetas de color para agrupar las órdenes de trabajo y las plantillas de los trabajos que se repiten.', palabras: 'ordenes trabajo ot etiquetas colores plantillas' },

  { id: 'backup', grupo: 'sistema', titulo: 'Copias de seguridad', descripcion: 'Backup automático y cómo recuperarlo', soloDueno: false,
    ayuda: 'Backup automático de tus datos, el espacio que ocupa y cómo recuperarlo.', palabras: 'backup copia seguridad respaldo restaurar recuperar' },
  { id: 'actualizar', grupo: 'sistema', titulo: 'Actualizaciones', descripcion: 'Qué trae cada versión y cuándo se instala', soloDueno: true,
    ayuda: 'Velora se actualiza sola en un momento tranquilo: qué trae cada versión, cuándo se instala y reiniciar la app.', palabras: 'actualizar version novedades instalar reiniciar' },
  { id: 'licencia', grupo: 'sistema', titulo: 'Licencia y soporte', descripcion: 'Tu licencia y el contacto de soporte', soloDueno: true,
    ayuda: 'Tu licencia, la PC vinculada y el contacto de soporte.', palabras: 'licencia soporte clave vencimiento renovar whatsapp' },
]

/** ¿Se ve el ajuste con estos módulos prendidos? */
export const ajusteSeVe = (a: Ajuste, prendidos: ModuloId[]) => !a.modulos || a.modulos.some(m => prendidos.includes(m))

export const ajustePorId = (id: string) => AJUSTES.find(a => a.id === id) ?? null
export const SOLO_DUENO_FABRICA = new Set(AJUSTES.filter(a => a.soloDueno).map(a => a.id))
/** Lo que antes de 42d ya era solo del dueño (Licencia y Dispositivos). */
export const SOLO_DUENO_ANTES = new Set<AjusteId>(['licencia', 'locales'])

/** Ajustes que se separaron de otro (59): el rol que veía el de antes ve también el nuevo. */
export const HEREDA: Partial<Record<AjusteId, string>> = { 'tu-negocio': 'funciones', 'mas-funciones': 'funciones', mayorista: 'catalogo', balanza: 'stock' }

/** Lo que antes se configuraba acá y ahora se hace en otra pantalla ("modulo/seccion"). */
export type FueraDeAca = 'documentos/diseno' | 'gastronomia/carta'
/**
 * Ids de sección de antes (y pedidos de otras pantallas) → ajuste nuevo. `pdf` va a Documentos → Diseño y,
 * desde 61, las opciones de los platos van al editor de la carta.
 */
export const VIEJOS: Record<string, AjusteId | FueraDeAca> = {
  dispositivos: 'locales', general: 'pantalla-sonido', apariencia: 'pantalla-sonido', motivos: 'punto-venta',
  conectores: 'online', mercadopago: 'cobro', pantalla: 'pantalla-cliente', inventario: 'stock', alertas: 'stock',
  funciones: 'mas-funciones', finanzas: 'dolar', multimoneda: 'dolar', empleados: 'fichaje', etiquetas: 'ot', plantillas: 'ot', pdf: 'documentos/diseno',
  'opciones-platos': 'gastronomia/carta',
}
/** El ajuste que corresponde a un id de sección (nuevo o viejo), o null. */
export function resolverSeccion(id: string): AjusteId | FueraDeAca | null {
  if (ajustePorId(id)) return id as AjusteId
  return VIEJOS[id] ?? null
}

// ── Buscador ────────────────────────────────────────────────────────────────

/** Lugares fuera de Configuración que la gente busca acá. */
export interface OtraPantalla { titulo: string; donde: string; palabras: string; ruta: string }
export const OTRAS_PANTALLAS: OtraPantalla[] = [
  { titulo: 'Diseño de presupuestos, remitos y recibos', donde: 'Documentos → Diseño', palabras: 'pdf a4 imprimir logo color pie firma editor documentos presupuesto remito recibo', ruta: 'documentos/diseno' },
  { titulo: 'Imprimir etiquetas de productos', donde: 'Productos y precios → Etiquetas', palabras: 'etiquetas codigo barras precio impresora hoja', ruta: 'inventario/etiquetas' },
  { titulo: 'Aumentar o cambiar los precios', donde: 'Productos y precios → Precios', palabras: 'lista precios aumento porcentaje promociones dolar', ruta: 'inventario/precios' },
  { titulo: 'Numeración de los documentos', donde: 'Documentos → Numeración', palabras: 'numero numeracion factura recibo remito caja', ruta: 'documentos/numeracion' },
  { titulo: 'La carta: platos, categorías y opciones', donde: 'Gastronomía → Carta', palabras: 'opciones de los platos modificadores punto coccion guarnicion agregados extras sacale sin cebolla carta menu adicionales foto categorias publicar agotado sugerido ingles dieta', ruta: 'gastronomia/carta' },
  { titulo: 'Servicios y su seña', donde: 'Productos y precios → Servicios', palabras: 'servicios seña duracion profesionales turnos', ruta: 'inventario/servicios' },
  { titulo: 'Paquetes de sesiones', donde: 'Productos y precios → Paquetes', palabras: 'paquetes sesiones', ruta: 'inventario/paquetes' },
]

export type ResultadoAjuste =
  | { tipo: 'ajuste'; ajuste: Ajuste; puntos: number }
  | { tipo: 'pantalla'; pantalla: OtraPantalla; puntos: number }

/** Busca sin internet en los ajustes visibles y en las otras pantallas prendidas (acentos y errores chicos no importan). */
export function buscarAjustes(q: string, visibles: AjusteId[], prendidos?: ModuloId[]): ResultadoAjuste[] {
  const c = tokens(q)
  if (!c.length) return []
  const ajustes = AJUSTES.filter(a => visibles.includes(a.id)).map(a => ({ tipo: 'ajuste' as const, ajuste: a, puntos: puntaje(c, [
    { texto: a.titulo, peso: 3 }, { texto: a.descripcion, peso: 1.5 }, { texto: `${a.palabras} ${a.ayuda}`, peso: 1.2 },
  ]) }))
  const pantallas = OTRAS_PANTALLAS.filter(p => !prendidos || seVe(p.ruta, id => prendidos.includes(id))).map(p => ({ tipo: 'pantalla' as const, pantalla: p, puntos: puntaje(c, [{ texto: p.titulo, peso: 1 }, { texto: p.palabras, peso: 0.8 }]) })) // después de los ajustes
  return [...ajustes, ...pantallas].filter(r => r.puntos > 0).sort((a, b) => b.puntos - a.puntos)
}

// ── Cosas para completar ────────────────────────────────────────────────────

export interface EstadoParaCompletar {
  arcaElegido: boolean; arcaConectado: boolean
  avisosConfigurados: boolean
  backupConError: boolean
  /** Días que le quedan al soporte (null: sin dato). */
  diasSoporte: number | null
}
export interface Pendiente { ajuste: AjusteId; texto: string }

/** Lo que el dueño tiene para completar, en orden (se calcula, no es una lista fija). */
export function cosasParaCompletar(e: EstadoParaCompletar): Pendiente[] {
  const l: Pendiente[] = []
  if (e.arcaElegido && !e.arcaConectado) l.push({ ajuste: 'facturacion', texto: 'conectar ARCA' })
  if (!e.avisosConfigurados) l.push({ ajuste: 'avisos', texto: 'elegir los avisos de WhatsApp' })
  if (e.backupConError) l.push({ ajuste: 'backup', texto: 'revisar la última copia de seguridad, que falló' })
  if (e.diasSoporte !== null && e.diasSoporte < 15) l.push({ ajuste: 'licencia', texto: e.diasSoporte < 0 ? 'renovar el soporte, que venció' : 'renovar el soporte, que vence pronto' })
  return l
}
