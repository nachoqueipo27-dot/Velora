import { formatearPesos } from '../dinero'
import { TICKET_POR_DEFECTO } from '../ticket/config'
import { ESCANEO_DEFAULT } from '../../store/escaneoStore'
import { PREFERENCIAS_DEFAULT } from '../../store/etiquetasStore'
import { ALERTAS_DEFAULT, BACKUP_DEFAULT } from '../../store/configStore'
import { DATOS_NEGOCIO_VACIOS } from '../../store/negocioStore'
import { esRubro, rubroPorId, type Modulos } from '../rubros'
import { QUE_PEDIR_POR_DEFECTO } from '../quePedir'
import { CONFIG_POR_DEFECTO as PANTALLA_POR_DEFECTO } from '../pantalla/tipos'
import { PLANTILLAS, type FormatoEtiqueta } from '../etiquetas/plantillas'
import { etiquetaCasa, type Casa } from '../finanzas/conversion'
import type { ConfigBalanza } from '../balanza'
import type { OpcionesMonitor } from '../pantalla/tipos'
import { AVISOS, AVISOS_POR_DEFECTO, CLAVE_AVISOS_WHATSAPP } from '../whatsapp/plantillas'
import { CLAVE_AGENDA, CONFIG_AGENDA_FABRICA } from '../agenda/config'
import { CLAVE_RESERVAS } from '../agenda/reservasOnline'
import { CLAVE_CATALOGO } from '../catalogo/catalogoOnline'
import { CLAVE_GASTRONOMIA, CLAVE_PLANO } from '../gastronomia/config'
import { CLAVE_CARTA } from '../gastronomia/cartaOnline'
import { CLAVE_PUBLICADA } from '../gastronomia/borrador'
import { CLAVE_COMANDAS } from '../gastronomia/estaciones'
import { CLAVE_TRANSFERENCIA_BANCO, CUENTA_BANCO_VACIA } from '../transferenciaBanco'
import { CLAVE_FIDELIDAD, CONFIG_FIDELIDAD_FABRICA } from '../fidelidad/config'
import { CLAVE_ESTADO_ACTUALIZACION, CLAVE_MODO_ACTUALIZACION, MODOS as MODOS_ACTUALIZACION, MODO_FABRICA } from '../actualizadorConfig'
import { CLAVE_DISENO, DISENO_FABRICA } from '../documentos/diseno'
import { CLAVE_CONDICIONES, CLAVE_CONEXION, CLAVE_FACTURACION, CLAVE_FISCAL, CLAVE_TICKET, FACTURACION_FABRICA, FISCAL_VACIO } from '../arca/config'

// Catálogo de la configuración (38b): la ÚNICA fuente de verdad de qué se copia de una PC a otra
// (Configuración → Dispositivos → "Copiar su configuración a esta PC").
//
// Cada clave de la tabla `configuracion`, cada fila de `configuracion_pdf` / `configuracion_ticket`
// y cada clave de localStorage está acá, con su destino:
//   copiar   se copia tal cual (apariencia, ticket, umbrales…)
//   adaptar  depende del hardware o del local de esta PC: se resuelve acá (impresora, pantalla,
//            carpeta de backups, dirección del ticket con otro local…)
//   nunca    es de esta PC o es un estado (licencia, sincronización, cachés, contadores). Nunca
//            viaja: tampoco tokens, claves ni contraseñas.
// Lo que se copia va por "ajustes": un valor suelto, o un campo de una clave que guarda un JSON
// (así, de ticket_config se copia el mensaje pero se adapta la impresora). Los campos de un JSON
// que no son ajustes (`camposNunca`) quedan como están en esta PC.
//
// Un test (scripts/sync/probar-config.ts) falla si aparece una clave de configuración o un campo
// de un JSON que no está acá. Al agregar una clave nueva: declarala con una constante CLAVE_* y
// sumala a este catálogo.

export type Destino = 'copiar' | 'adaptar' | 'nunca'

export type GrupoConfig =
  | 'apariencia' | 'ticket_pdf' | 'caja_seguridad' | 'escaneo_balanza' | 'inventario' | 'finanzas' | 'pantalla' | 'impresoras' | 'backups' | 'avisos' | 'agenda' | 'facturacion' | 'fidelidad'

export const GRUPOS: { id: GrupoConfig; nombre: string }[] = [
  { id: 'apariencia', nombre: 'Apariencia' },
  { id: 'ticket_pdf', nombre: 'Ticket y PDF' },
  { id: 'caja_seguridad', nombre: 'Caja y seguridad' },
  { id: 'escaneo_balanza', nombre: 'Escaneo y balanza' },
  { id: 'inventario', nombre: 'Inventario y Qué pedir' },
  { id: 'finanzas', nombre: 'Finanzas' },
  { id: 'pantalla', nombre: 'Pantalla externa' },
  { id: 'impresoras', nombre: 'Impresoras' },
  { id: 'backups', nombre: 'Backups' },
  { id: 'avisos', nombre: 'Avisos por WhatsApp' },
  { id: 'agenda', nombre: 'Agenda' },
  { id: 'facturacion', nombre: 'Facturación' },
  { id: 'fidelidad', nombre: 'Fidelidad' },
]

export type Fuente = 'configuracion' | 'configuracion_pdf' | 'configuracion_ticket' | 'localStorage'

/** Cómo se guarda el valor: tal cual (texto) o un JSON con campos. */
export type Formato = 'texto' | 'json'

export interface Ajuste {
  /** Único y estable: es lo que viaja en la foto. */
  id: string
  grupo: GrupoConfig
  destino: 'copiar' | 'adaptar'
  /** En lenguaje claro: lo que ve el dueño ("Mensaje del día"). */
  nombre: string
  /** Campo del JSON (si la clave guarda un JSON). */
  campo?: string
  /** El valor para mostrar ("Sí", "$ 1.000,00", "PC858"…). */
  mostrar?: (v: unknown) => string
  /** Si el valor de la otra PC sirve acá (59: una versión de antes manda el rubro como texto libre). */
  valido?: (v: unknown) => boolean
}

export interface EntradaCatalogo {
  fuente: Fuente
  /** La clave (o el tipo de configuracion_pdf). Si termina en '*', es un prefijo. */
  clave: string
  destino: Destino
  formato?: Formato
  /** Valor cuando la clave no está guardada (texto, o el objeto completo para un JSON). */
  porDefecto?: unknown
  ajustes?: Ajuste[]
  /** Campos del JSON que no viajan (estado de esta PC). */
  camposNunca?: string[]
  /** Qué es y, si no viaja, por qué. */
  nota: string
}

// ── Cómo se muestra cada valor ───────────────────────────────────────────────

const siNo = (v: unknown) => (v ? 'Sí' : 'No')
const textoLibre = (v: unknown) => (typeof v === 'string' && v.trim() ? `«${v.trim().length > 60 ? v.trim().slice(0, 57) + '…' : v.trim()}»` : 'vacío')
const conUnidad = (singular: string, plural = singular + 's') => (v: unknown) => { const n = Number(v); return `${n} ${n === 1 ? singular : plural}` }
const pesos = (v: unknown) => formatearPesos(Number(v) || 0)
const de = (mapa: Record<string, string>) => (v: unknown) => mapa[String(v)] ?? String(v)
const minutos = (cero: string) => (v: unknown) => (Number(v) === 0 ? cero : conUnidad('minuto')(v))
const lista = (v: unknown) => (Array.isArray(v) && v.length ? v.join(', ') : 'ninguna')

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const horario = (v: unknown) => {
  const h = v as { dias?: number[]; desde?: string; hasta?: string } | null
  if (!h?.dias) return 'sin horario'
  const d = [...h.dias].sort().map(x => DIAS[x]?.slice(0, 3)).join(', ')
  return `${d} · ${h.desde ?? ''} a ${h.hasta ?? ''}`
}
const balanza = (v: unknown) => {
  const b = v as ConfigBalanza | null
  if (!b?.activo) return 'Apagados'
  return `Prendidos · empiezan con ${b.prefijo} · ${b.digitosProducto} dígitos de producto · traen ${b.trae === 'precio' ? 'el precio' : 'el peso'}`
}
const bloques = (v: unknown) => {
  if (!Array.isArray(v)) return 'de fábrica'
  const activos = v.filter(b => (b as { activo?: boolean }).activo).length
  return `${activos} de ${v.length} partes visibles`
}
const monitores = (v: unknown) => {
  const m = Object.entries((v ?? {}) as Record<string, OpcionesMonitor>).filter(([, o]) => o.uso !== 'off')
  if (!m.length) return 'Ninguna pantalla en uso'
  return m.map(([k, o]) => `${k.split('|')[0] || 'Pantalla'} (${k.split('|')[1] ?? ''}): ${o.uso === 'pagos' ? 'Pagos' : 'Videos'}`).join(' · ')
}
const predeterminadas = (v: unknown) => {
  const o = v as OpcionesMonitor | null
  return o ? `Guardadas para la próxima pantalla${o.uso === 'off' ? ' (apagada)' : ''}` : 'de fábrica'
}
const carpetas = (v: unknown) => {
  const d = (Array.isArray(v) ? v : []).filter(x => typeof x === 'string' && x.trim())
  return d.length ? d.join(' · ') : 'Solo en la carpeta de Velora'
}

// ── El catálogo ──────────────────────────────────────────────────────────────

const aj = (grupo: GrupoConfig, id: string, nombre: string, extra: Partial<Ajuste> = {}): Ajuste => ({ id, grupo, nombre, destino: 'copiar', ...extra })

/** Ajustes de un JSON: cada campo, con el prefijo de su clave. */
const campos = (clave: string, grupo: GrupoConfig, defs: [campo: string, nombre: string, mostrar?: Ajuste['mostrar'], destino?: 'adaptar', grupoPropio?: GrupoConfig][]): Ajuste[] =>
  defs.map(([campo, nombre, mostrar, destino, grupoPropio]) => aj(grupoPropio ?? grupo, `${clave}.${campo}`, nombre, { campo, mostrar, destino: destino ?? 'copiar' }))

/** 59: datos_negocio que una PC con una versión de antes manda distinto (no se copian). */
const VALIDOS: Record<string, (v: unknown) => boolean> = {
  rubro: esRubro, rubroSecundario: v => v === null || esRubro(v), modulos: v => !!v && typeof v === 'object',
}

const NUNCA = (fuente: Fuente, clave: string, nota: string): EntradaCatalogo => ({ fuente, clave, destino: 'nunca', nota })

export const CATALOGO: EntradaCatalogo[] = [
  // ── Apariencia ─────────────────────────────────────────────────────────────
  {
    fuente: 'localStorage', clave: 'velora-theme', destino: 'copiar', nota: 'Tema claro u oscuro.',
    ajustes: [aj('apariencia', 'tema', 'Tema', { mostrar: de({ light: 'Claro', dark: 'Oscuro' }) })],
  },
  {
    fuente: 'localStorage', clave: 'velora-animaciones', destino: 'copiar', nota: 'Animaciones (Configuración → Apariencia).',
    ajustes: [aj('apariencia', 'animaciones', 'Animaciones', { mostrar: de({ siempre: 'Siempre', windows: 'Según Windows', reducidas: 'Reducidas' }) })],
  },

  // ── Datos del negocio (salen en el ticket y los PDF) ───────────────────────
  {
    fuente: 'configuracion', clave: 'datos_negocio', destino: 'copiar', formato: 'json', porDefecto: DATOS_NEGOCIO_VACIOS,
    nota: 'Datos del negocio. Con PCs de locales distintos, la dirección es la del local de esta PC y el teléfono queda el de esta PC.',
    ajustes: campos('datos_negocio', 'ticket_pdf', [
      ['nombreNegocio', 'Nombre del negocio', textoLibre],
      // 59: el rubro y los módulos viajan juntos (al leerlos se acomodan los orígenes).
      ['rubro', 'Rubro principal', v => (esRubro(v) ? rubroPorId(v).nombre : 'Sin elegir')],
      ['rubroSecundario', 'Segundo rubro', v => (esRubro(v) ? rubroPorId(v).nombre : 'Ninguno')],
      ['modulos', 'Funciones prendidas', v => `${Object.values((v ?? {}) as Modulos).filter(e => e?.prendido).length} funciones`],
      ['avisoRubroVisto', 'Aviso del rubro elegido', v => (v ? 'Ya contestado' : 'Sin contestar')],
      ['direccion', 'Dirección (ticket y PDF)', textoLibre, 'adaptar'],
      ['telefono', 'Teléfono (ticket y PDF)', textoLibre, 'adaptar'],
      ['email', 'Email', textoLibre],
      ['logo', 'Logo', v => (v ? 'Con logo' : 'Sin logo')],
      ['linkResenas', 'Link de reseñas de Google (QR del ticket)', textoLibre],
      ['horario', 'Horario del local', horario],
    ]).map(a => (VALIDOS[a.campo!] ? { ...a, valido: VALIDOS[a.campo!] } : a)),
    camposNunca: ['funcionesHabilitadas', 'rubroAnterior', 'rubroEn'], // de antes de 59 (ya no se usan); 61: cuándo cambió el rubro en el local
  },

  // ── Ticket ─────────────────────────────────────────────────────────────────
  {
    fuente: 'configuracion', clave: 'ticket_config', destino: 'copiar', formato: 'json', porDefecto: TICKET_POR_DEFECTO,
    nota: 'Ticket: los textos y opciones se copian; la impresora, el papel y la página de códigos se adaptan a esta PC.',
    ajustes: campos('ticket_config', 'ticket_pdf', [
      ['alConfirmar', 'Imprimir al cobrar', de({ siempre: 'Siempre', preguntar: 'Preguntar', no: 'No' })],
      ['mensajeDia', 'Mensaje del día', textoLibre],
      ['regalo', 'Ticket de regalo', de({ no: 'No', siempre: 'Siempre', preguntar: 'Preguntar' })],
      ['garantia', 'Garantía en el ticket', siNo],
      ['garantiaMeses', 'Meses de garantía', conUnidad('mes', 'meses')],
      ['cupon', 'Cupón de descuento para la próxima compra', siNo],
      ['cuponPct', 'Descuento del cupón', v => `${v}%`],
      ['cuponDias', 'Días que vale el cupón', conUnidad('día')],
      ['resena', 'QR de reseña', siNo],
      ['resenaCada', 'QR de reseña cada', v => (Number(v) === 1 ? 'todas las ventas' : `una de cada ${v} ventas`)],
      ['cierre', 'Imprimir el cierre de caja', siNo],
      ['sistemaVelora', 'Línea «Sistema Velora» al pie', siNo],
      // Vienen con la impresora elegida (se adaptan juntos).
      ['impresora', 'Impresora de tickets', v => (v ? String(v) : 'Sin elegir'), 'adaptar', 'impresoras'],
      ['ancho', 'Ancho del papel', v => `${v} mm`, 'adaptar', 'impresoras'],
      ['pagina', 'Página de códigos', v => String(v).toUpperCase(), 'adaptar', 'impresoras'],
      ['qrNativo', 'QR', v => (v ? 'Lo dibuja la impresora' : 'Como imagen'), 'adaptar', 'impresoras'],
      ['modo', 'Forma de imprimir', de({ directa: 'Directa', ventana: 'Con la ventana de Windows' }), 'adaptar', 'impresoras'],
      ['cajon', 'Abrir el cajón al cobrar en efectivo', siNo, 'adaptar', 'impresoras'],
      // 4.0.4: el ticket en una hoja común.
      ['hoja', 'Tipo de hoja', de({ rollo: 'Rollo de térmica', a4: 'A4', carta: 'Carta', oficio: 'Oficio', a5: 'A5' }), 'adaptar', 'impresoras'],
      ['escala', 'Tamaño del ticket en la hoja', v => `${v} %`, 'adaptar', 'impresoras'],
      ['posX', 'Ticket desde la izquierda de la hoja', v => `${v} mm`, 'adaptar', 'impresoras'],
      ['posY', 'Ticket desde arriba de la hoja', v => `${v} mm`, 'adaptar', 'impresoras'],
    ]),
  },
  ...(['presupuesto', 'remito', 'recibo'] as const).map((tipo): EntradaCatalogo => ({
    fuente: 'configuracion_pdf', clave: tipo, destino: 'copiar', nota: `Diseño del PDF de ${tipo}.`,
    ajustes: [aj('ticket_pdf', `pdf.${tipo}`, `Diseño del PDF de ${tipo === 'recibo' ? 'recibo de pago' : tipo}`, { mostrar: bloques })],
  })),
  NUNCA('configuracion_ticket', '1', 'Diseño del ticket de antes de 2.8.0: ya no se usa (el ticket vive en ticket_config).'),

  // ── Caja y seguridad ───────────────────────────────────────────────────────
  {
    fuente: 'configuracion', clave: 'cierre_umbral_diferencia', destino: 'copiar', formato: 'texto', porDefecto: '100000', nota: 'Diferencia de cierre que se marca en rojo.',
    ajustes: [aj('caja_seguridad', 'cierre_umbral_diferencia', 'Diferencia de cierre que se marca en rojo', { mostrar: pesos })],
  },
  {
    fuente: 'configuracion', clave: 'descuento_autorizacion_pct', destino: 'copiar', formato: 'texto', porDefecto: '15', nota: 'Descuento que pide autorización.',
    ajustes: [aj('caja_seguridad', 'descuento_autorizacion_pct', 'Descuento que pide autorización', { mostrar: v => `más del ${v}%` })],
  },
  {
    fuente: 'configuracion', clave: 'bloqueo_minutos', destino: 'copiar', formato: 'texto', porDefecto: '10', nota: 'Minutos sin uso hasta que Velora se bloquea.',
    ajustes: [aj('caja_seguridad', 'bloqueo_minutos', 'Bloquear después de', { mostrar: minutos('Nunca') })],
  },
  {
    fuente: 'configuracion', clave: 'doble_llave_minutos', destino: 'copiar', formato: 'texto', porDefecto: '15', nota: 'Doble llave de Finanzas y Reportes.',
    ajustes: [aj('caja_seguridad', 'doble_llave_minutos', 'Volver a pedir la contraseña en Finanzas y Reportes después de', { mostrar: minutos('Cada vez') })],
  },
  {
    fuente: 'configuracion', clave: 'dias_devolucion', destino: 'copiar', formato: 'texto', porDefecto: '30', nota: 'Días para cambios y devoluciones.',
    ajustes: [aj('caja_seguridad', 'dias_devolucion', 'Días para cambios y devoluciones', { mostrar: conUnidad('día') })],
  },

  // ── Escaneo y balanza ──────────────────────────────────────────────────────
  {
    fuente: 'configuracion', clave: 'escaneo', destino: 'copiar', formato: 'json', porDefecto: ESCANEO_DEFAULT, nota: 'Lector de códigos y códigos de balanza.',
    ajustes: campos('escaneo', 'escaneo_balanza', [
      ['sonido', 'Sonido al escanear', siNo],
      ['accionDesconocido', 'Enter sobre un código desconocido', de({ opciones: 'Mostrar las opciones', alta: 'Darlo de alta', borrador: 'Guardarlo como borrador', producto_x: 'Venderlo como Producto X' })],
      ['balanza', 'Códigos de balanza', balanza],
      ['lectorLento', 'Lector o PC lenta', siNo],
    ]),
  },
  // Adaptar sin copiar nada: el id de la cámara es de cada PC, se deja la de esta.
  { fuente: 'localStorage', clave: 'velora_camara', destino: 'adaptar', nota: 'Cámara elegida como lector: el id es de cada PC, se deja la de esta.' },

  // ── Inventario y Qué pedir ─────────────────────────────────────────────────
  {
    fuente: 'configuracion', clave: 'que_pedir', destino: 'copiar', formato: 'json', porDefecto: QUE_PEDIR_POR_DEFECTO, nota: 'Qué pedir.',
    ajustes: campos('que_pedir', 'inventario', [
      ['diasCubrir', 'Qué pedir: días que cubre el pedido', conUnidad('día')],
      ['seguridad', 'Qué pedir: stock de seguridad', conUnidad('día')],
      ['avisarInicio', 'Qué pedir: avisar en Inicio', siNo],
    ]),
  },
  {
    fuente: 'configuracion', clave: 'avisar_vencimientos_dias', destino: 'copiar', formato: 'texto', porDefecto: '15', nota: 'Avisos de vencimientos.',
    ajustes: [aj('inventario', 'avisar_vencimientos_dias', 'Avisar vencimientos con', { mostrar: v => `${v} días de anticipación` })],
  },
  {
    fuente: 'configuracion', clave: 'etiquetas', destino: 'copiar', formato: 'json', porDefecto: PREFERENCIAS_DEFAULT, camposNunca: ['inicio'],
    nota: 'Etiquetas. «inicio» (dónde terminó la última hoja impresa) es de esta PC.',
    ajustes: campos('etiquetas', 'inventario', [
      ['incluirPrecio', 'Etiquetas con precio', siNo],
      ['formato', 'Formato de etiquetas', v => PLANTILLAS[v as FormatoEtiqueta]?.nombre ?? String(v)],
      ['filaNueva', 'Etiquetas: empezar en una fila nueva', siNo],
    ]),
  },
  {
    fuente: 'configuracion', clave: 'codigos_compartir', destino: 'copiar', formato: 'texto', porDefecto: '1', nota: 'Compartir códigos de barras.',
    ajustes: [aj('inventario', 'codigos_compartir', 'Compartir los códigos de barras nuevos', { mostrar: v => siNo(v !== '0') })],
  },
  {
    fuente: 'configuracion', clave: 'codigos_buscar_nombre', destino: 'copiar', formato: 'texto', porDefecto: '1', nota: 'Buscar el nombre de los códigos.',
    ajustes: [aj('inventario', 'codigos_buscar_nombre', 'Buscar el nombre de los códigos nuevos', { mostrar: v => siNo(v !== '0') })],
  },
  {
    fuente: 'configuracion', clave: 'alertas', destino: 'copiar', formato: 'json', porDefecto: ALERTAS_DEFAULT, nota: 'Alertas globales.',
    ajustes: campos('alertas', 'inventario', [
      ['diasSinMovimiento', 'Alerta: días sin movimiento', conUnidad('día')],
      ['stockMinimoDefault', 'Stock mínimo por defecto', v => String(v)],
      ['cargaLibreMax', 'Carga de trabajo: libre hasta', v => String(v)],
      ['cargaModeradoMax', 'Carga de trabajo: moderada hasta', v => String(v)],
      ['faltasMes', 'Alerta: faltas en el mes', v => String(v)],
      ['umbralVariacion', 'Alerta: variación de precio', v => `${v}%`],
    ]),
  },

  // ── Finanzas ───────────────────────────────────────────────────────────────
  {
    fuente: 'configuracion', clave: 'finanzas_redondeo_precio', destino: 'copiar', formato: 'texto', porDefecto: '10', nota: 'Redondeo del precio sugerido.',
    ajustes: [aj('finanzas', 'finanzas_redondeo_precio', 'Redondeo del precio sugerido', { mostrar: v => (Number(v) ? `a $ ${v}` : 'Sin redondeo') })],
  },
  {
    fuente: 'configuracion', clave: 'finanzas_dolar_preferido', destino: 'copiar', formato: 'texto', porDefecto: 'mep', nota: 'Dólar preferido.',
    ajustes: [aj('finanzas', 'finanzas_dolar_preferido', 'Dólar para las conversiones', { mostrar: v => etiquetaCasa(v as Casa) })],
  },
  {
    fuente: 'configuracion', clave: 'categorias_gastos', destino: 'copiar', formato: 'texto', porDefecto: '[]', nota: 'Categorías de gastos (JSON: lista).',
    ajustes: [aj('finanzas', 'categorias_gastos', 'Categorías de gastos', { mostrar: v => { try { return lista(JSON.parse(String(v))) } catch { return String(v) } } })],
  },
  {
    fuente: 'configuracion', clave: 'mp_cuenta', destino: 'copiar', formato: 'json', porDefecto: { titular: null },
    camposNunca: ['conectada', 'nickname', 'email', 'alias', 'conectadoEn', 'sucursal'],
    nota: 'Mercado Pago: se copia el titular (la cuenta es de la licencia). Lo demás lo trae Mercado Pago en cada PC; la caja de MP es de cada PC.',
    ajustes: [aj('finanzas', 'mp_cuenta.titular', 'Titular de Mercado Pago (transferencias)', { campo: 'titular', mostrar: textoLibre })],
  },
  {
    fuente: 'configuracion', clave: CLAVE_TRANSFERENCIA_BANCO, destino: 'copiar', formato: 'json', porDefecto: CUENTA_BANCO_VACIA,
    nota: 'Transferencia a otro banco (4.0.4): la segunda cuenta para transferencias, confirmadas a mano.',
    ajustes: campos(CLAVE_TRANSFERENCIA_BANCO, 'finanzas', [['banco', 'Transferencia a otro banco: banco', textoLibre], ['alias', 'Transferencia a otro banco: alias', textoLibre], ['cbu', 'Transferencia a otro banco: CBU', textoLibre], ['titular', 'Transferencia a otro banco: titular', textoLibre]]),
  },

  // ── Pantalla externa ───────────────────────────────────────────────────────
  {
    fuente: 'configuracion', clave: 'pantalla_externa', destino: 'adaptar', formato: 'json', porDefecto: PANTALLA_POR_DEFECTO, camposNunca: ['archivos'],
    nota: 'Pantalla externa: las preferencias se copian (también con o sin sonido y el volumen de cada pantalla); el monitor y la salida de audio (38c: por nombre, si no está queda la predeterminada) se adaptan a esta PC. Los videos e imágenes (archivos) están en la otra PC y no viajan.',
    ajustes: campos('pantalla_externa', 'pantalla', [
      ['monitores', 'Pantallas en uso', monitores, 'adaptar'],
      ['predeterminadas', 'Preferencias para la próxima pantalla', predeterminadas, 'adaptar'],
      ['volumen', 'Volumen', v => `${v}%`],
      ['silencio', 'Sin sonido', siNo],
      ['segundosImagen', 'Segundos de cada imagen', conUnidad('segundo')],
    ]),
  },

  // ── Backups ────────────────────────────────────────────────────────────────
  {
    fuente: 'configuracion', clave: 'backup', destino: 'copiar', formato: 'json', porDefecto: BACKUP_DEFAULT,
    nota: 'Backup automático: la frecuencia se copia; la carpeta se usa solo si existe en esta PC.',
    ajustes: campos('backup', 'backups', [
      ['frecuencia', 'Backup automático', de({ horas: 'Cada tantas horas', diario: 'Una vez por día', cierre: 'Al cerrar la caja' })],
      ['cadaHoras', 'Backup cada', conUnidad('hora')],
      ['horaDiaria', 'Hora del backup diario', v => String(v)],
      ['limite', 'Backups que se guardan', v => String(v)],
      ['umbralEspacioMB', 'Avisar con poco espacio', v => `${v} MB`],
      ['destinos', 'Carpetas de backup', carpetas, 'adaptar'],
    ]),
  },

  // ── Avisos por WhatsApp (39) ───────────────────────────────────────────────
  {
    fuente: 'configuracion', clave: CLAVE_AVISOS_WHATSAPP, destino: 'copiar', formato: 'json', porDefecto: AVISOS_POR_DEFECTO,
    nota: 'Avisos por WhatsApp: los textos de cada aviso, cuáles están activos y los días del aviso de saldo.',
    ajustes: campos(CLAVE_AVISOS_WHATSAPP, 'avisos', [
      ['textos', 'Textos de los avisos', v => { const n = Object.keys((v ?? {}) as object).length; return n ? `${n} cambiado${n === 1 ? '' : 's'}` : 'Los de fábrica' }],
      ['activos', 'Avisos activos', v => { const a = (v ?? {}) as Record<string, boolean>; return `${AVISOS.filter(x => a[x.id] ?? x.activo).length} de ${AVISOS.length}` }],
      ['diasSaldo', 'Avisar saldos de más de', conUnidad('día')],
      ['cuponCumplePct', 'Cupón de cumpleaños', v => (Number(v) ? `${v} %` : 'Sin cupón')],
    ]),
  },

  // ── Agenda de turnos (39b) ─────────────────────────────────────────────────
  {
    fuente: 'configuracion', clave: CLAVE_AGENDA, destino: 'copiar', formato: 'json', porDefecto: CONFIG_AGENDA_FABRICA,
    nota: 'Agenda: vista, franja, horario visible, sobreturnos, tolerancia de No vino y las reglas de la seña.',
    ajustes: campos(CLAVE_AGENDA, 'agenda', [
      ['vista', 'Vista por defecto', v => ({ dia: 'Día por profesional', semana: 'Semana', linea: 'Línea de tiempo', mes: 'Mes', lista: 'Lista' } as Record<string, string>)[String(v)] ?? String(v)],
      ['franja', 'Tamaño de la franja', conUnidad('minuto')],
      ['desde', 'Horario visible desde', v => `${v}:00`],
      ['hasta', 'Horario visible hasta', v => `${v}:00`],
      ['primerDia', 'Primer día de la semana', v => (Number(v) === 0 ? 'Domingo' : 'Lunes')],
      ['sobreturnos', 'Sobreturnos', v => (v ? 'Con autorización' : 'No')],
      ['toleranciaNoVino', 'Tolerancia para «No vino»', conUnidad('minuto')],
      ['venceLinkHoras', 'Vencimiento del link de seña', conUnidad('hora')],
      ['reglaCancelacion', 'Seña cuando cancelan', v => (v === 'saldo_24h' ? 'Saldo a favor con 24 h' : 'Devolverla con 24 h')],
    ]),
  },

  // ── Fidelidad (42c) ────────────────────────────────────────────────────────
  {
    fuente: 'configuracion', clave: CLAVE_FIDELIDAD, destino: 'copiar', formato: 'json', porDefecto: CONFIG_FIDELIDAD_FABRICA,
    nota: 'Fidelidad: desde cuántas visitas una clienta es frecuente, cuándo está en riesgo o perdida y cuántos avisos de fidelidad recibe. Los premios viajan con la sincronización.',
    ajustes: campos(CLAVE_FIDELIDAD, 'fidelidad', [
      ['frecuenteDesde', 'Frecuente desde', v => `${v} visitas`],
      ['riesgo', 'En riesgo si se atrasa', de({ mitad: 'La mitad de su ritmo', ritmo: 'Su ritmo completo', doble: 'El doble' })],
      ['perdida', 'Perdida después de', de({ x3: '3 veces su ritmo', '6m': '6 meses sin venir', '12m': '1 año sin venir' })],
      ['maxAvisos', 'Avisos de fidelidad', de({ semana: '1 por semana', '15d': '1 cada 15 días', mes: '1 por mes' })],
    ]),
  },

  // ── Facturación de ARCA (40) ───────────────────────────────────────────────
  {
    fuente: 'configuracion', clave: CLAVE_FISCAL, destino: 'copiar', formato: 'json', porDefecto: FISCAL_VACIO,
    nota: 'Datos fiscales del comercio (CUIT, razón social, condición de IVA, IIBB, domicilio): son los mismos en todas las cajas.',
    ajustes: campos(CLAVE_FISCAL, 'facturacion', [
      ['cuit', 'CUIT del comercio'],
      ['razonSocial', 'Razón social'],
      ['condicion', 'Condición frente al IVA', de({ mono: 'Monotributo', ri: 'Responsable inscripto', exento: 'IVA exento' })],
      ['fantasia', 'Nombre de fantasía'],
      ['iibb', 'Ingresos brutos'],
      ['inicioActividades', 'Inicio de actividades'],
      ['domicilio', 'Domicilio comercial'],
    ]),
  },
  {
    fuente: 'configuracion', clave: CLAVE_FACTURACION, destino: 'copiar', formato: 'json', porDefecto: FACTURACION_FABRICA,
    nota: 'Qué comprobante se entrega, cuándo facturar y cómo se arma cada factura.',
    ajustes: campos(CLAVE_FACTURACION, 'facturacion', [
      ['modo', 'Qué comprobante entrega Velora', de({ velora: 'Ticket de Velora', arca: 'Factura de ARCA' }), 'adaptar'],
      ['cuando', 'Cuándo facturar', de({ siempre: 'En todas las ventas', preguntar: 'Preguntar', pide: 'Cuando la pide', medios: 'Según el medio' })],
      ['ivaDefecto', 'IVA por defecto', v => `${v} %`],
      ['ncDevolucion', 'Nota de crédito al devolver', de({ sola: 'Sola', preguntar: 'Preguntar' })],
      ['porMedio', 'Qué entregar según el medio de pago', v => `${Object.keys((v ?? {}) as object).length} medios`],
      ['tipos', 'Comprobantes que aparecen al cobrar', v => `${((v ?? []) as unknown[]).length || 'Los de fábrica'}`],
      ['porDefecto', 'Comprobante por defecto', v => (v ? `Código ${v}` : 'El de fábrica')],
      ['clienteDefecto', 'Cliente por defecto', de({ cf: 'Consumidor final', datos: 'Pedir los datos' })],
      ['concepto', 'Concepto', de({ auto: 'Según la venta', productos: 'Productos', servicios: 'Servicios' })],
      ['senas', 'Señas de la agenda', de({ turno: 'Al cobrar el turno', sena: 'Al cobrar la seña' })],
      ['envio', 'Enviar la factura', de({ imprimir: 'Imprimir', imprimir_whatsapp: 'Imprimir y WhatsApp', whatsapp: 'Solo WhatsApp' })],
      ['categoriaMono', 'Categoría del Monotributo', v => (v ? `Categoría ${v}` : 'Sin elegir')],
    ]),
  },
  NUNCA('configuracion', CLAVE_CONEXION, 'Conexión de esta PC con ARCA (su certificado y su punto de venta): cada caja tiene los suyos.'),
  NUNCA('configuracion', CLAVE_TICKET, 'Autorización de ARCA de esta PC (dura 12 h).'),
  NUNCA('configuracion', 'backup_ultimo_error', 'La fecha del último backup que falló en esta PC (42d, Configuración → Cosas para completar).'),
  NUNCA('configuracion', 'monotributo_categorias', 'Topes del Monotributo bajados de internet (se vuelven a bajar).'),
  NUNCA('configuracion', CLAVE_CONDICIONES, 'Lo que ARCA respondió sobre las condiciones de IVA (se vuelve a pedir).'),

  // ── Nunca: de esta PC o estado ─────────────────────────────────────────────
  // Documentos (42b): el diseño y los modelos de mensaje se copian; el contador también (es el mismo
  // para todo el comercio), pero no el último envío.
  {
    fuente: 'configuracion', clave: CLAVE_DISENO, destino: 'copiar', formato: 'json', porDefecto: DISENO_FABRICA,
    nota: 'Diseño de los documentos (Documentos → Diseño).',
    ajustes: campos(CLAVE_DISENO, 'ticket_pdf', [
      ['color', 'Color de los documentos', v => String(v ?? '')], ['validezDias', 'Validez del presupuesto', v => `${v} días`],
      ['pie', 'Textos al pie', v => `${Object.values((v ?? {}) as Record<string, string>).filter(x => x?.trim()).length} con texto`],
      ['mostrarCuit', 'CUIT y condición de IVA en los documentos', siNo], ['qrResenas', 'QR para reseñas en los documentos', siNo], ['firma', 'Línea para la firma del cliente', siNo],
    ]),
  },
  {
    fuente: 'configuracion', clave: 'documentos_mensajes', destino: 'copiar', formato: 'texto', porDefecto: '{}', nota: 'Mensajes de WhatsApp de cada tipo de documento.',
    ajustes: [aj('ticket_pdf', 'documentos_mensajes', 'Mensajes para mandar documentos por WhatsApp', { mostrar: v => (String(v ?? '{}') === '{}' ? 'Los de fábrica' : 'Propios') })],
  },
  {
    fuente: 'configuracion', clave: 'documentos_contador', destino: 'copiar', formato: 'json', porDefecto: { nombre: '', telefono: '', ultimo: null }, camposNunca: ['ultimo'],
    nota: 'El contador (nombre y WhatsApp) para «Armar y mandar al contador». El último envío es de esta PC.',
    ajustes: campos('documentos_contador', 'ticket_pdf', [['nombre', 'Contador', textoLibre], ['telefono', 'WhatsApp del contador', textoLibre]]),
  },
  // Actualizaciones (41): la preferencia se copia; lo descargado y las novedades son de esta PC.
  {
    fuente: 'configuracion', clave: CLAVE_MODO_ACTUALIZACION, destino: 'copiar', formato: 'texto', porDefecto: MODO_FABRICA, nota: 'Cuándo se instalan las actualizaciones.',
    ajustes: [aj('backups', CLAVE_MODO_ACTUALIZACION, 'Instalar las actualizaciones', { mostrar: de(Object.fromEntries(MODOS_ACTUALIZACION.map(m => [m.id, m.texto]))) })],
  },
  NUNCA('configuracion', CLAVE_ESTADO_ACTUALIZACION, 'La versión descargada en esta PC, sus novedades y la última búsqueda.'),
  NUNCA('configuracion', 'licencia_token', 'Token de la licencia de esta PC (secreto).'),
  NUNCA('configuracion', 'licencia_clave', 'Clave de la licencia (secreto).'),
  NUNCA('configuracion', 'licencia_ultima_validacion', 'Estado de la licencia.'),
  NUNCA('configuracion', 'licencia_config_publica', 'Caché de la configuración pública de la licencia.'),
  NUNCA('configuracion', 'licencia_gracia_desde', 'Estado de la licencia.'),
  NUNCA('configuracion', 'licencia_bloqueo', 'Estado de la licencia.'),
  NUNCA('configuracion', 'licencia_ultima_vista', 'Última vez que se usó Velora en esta PC (vencimiento de la licencia mensual, 47).'),
  NUNCA('configuracion', 'dispositivos_cache', 'Caché de la lista de Dispositivos.'),
  NUNCA('configuracion', 'fichaje_activo', 'Fichaje en curso en esta PC.'),
  NUNCA('configuracion', 'ultimo_codigo_interno', 'Contador de códigos internos de esta PC.'),
  NUNCA('configuracion', 'codigos_por_aportar', 'Códigos que esta PC todavía tiene que compartir.'),
  NUNCA('configuracion', 'cotizaciones_ultima_descarga', 'Estado de la descarga de cotizaciones.'),
  NUNCA('configuracion', 'etiquetas_reimprimir', 'Productos de esta PC con etiquetas para reimprimir.'),
  NUNCA('configuracion', 'finanzas_asistente', 'Si ya se vio el asistente de Finanzas en esta PC.'),
  NUNCA('configuracion', 'mp_direccion', 'Dirección que aceptó Mercado Pago para la sucursal (la del local).'),
  NUNCA('configuracion', CLAVE_CATALOGO, 'Catálogo online de esta PC (51): lo publicado, sus huellas y por dónde va la descarga de pedidos. Lo que vale está en Supabase.'),
  NUNCA('configuracion', CLAVE_GASTRONOMIA, 'Cómo atiende el local en esta PC (53): salón con mesas, mostrador, para llevar; y (58) por qué estación sale cada categoría. Se elige en cada PC.'),
  NUNCA('configuracion', CLAVE_PLANO, 'Si el plano del salón de esta PC falta publicar en internet (53).'),
  NUNCA('configuracion', CLAVE_CARTA, 'Carta online de esta PC (54): copia de su configuración, los turnos con nombre, los motivos y propinas elegidos, cuándo se publicó y hasta dónde trajo el salón en vivo (55). Lo que vale está en Supabase.'),
  NUNCA('configuracion', CLAVE_PUBLICADA, 'Cómo quedó la carta la última vez que se publicó (61), para saber qué cambios faltan publicar. Entre las cajas del local viaja sola.'),
  NUNCA('configuracion', CLAVE_COMANDAS, 'Impresoras de las comandas de esta PC (55; 58: una por estación) y el color de cada estación.'),
  NUNCA('configuracion', CLAVE_RESERVAS, 'Reservas online de esta PC (48): copia de la ficha del local en internet, por dónde va la descarga de reservas y cuáles son nuevas. Lo que vale está en Supabase.'),
  NUNCA('configuracion', 'config_publicada', 'Cuándo y qué foto de la configuración subió esta PC (38b).'),
  NUNCA('configuracion', 'config_copia_previa', 'Copia para «Deshacer» la última configuración copiada (38b).'),
  NUNCA('configuracion', 'vinculando', 'Esta PC se está vinculando: muestra «Listo» mientras baja lo compartido (46).'),
  NUNCA('configuracion', 'compartir_pendiente', 'Lo que eligió compartir esta PC al vincularse, hasta que termina de bajar (46).'),
  NUNCA('localStorage', 'velora-auth-global', 'Sesión de esta PC.'),
  NUNCA('localStorage', 'velora-session', 'Sesión de esta PC.'),
  NUNCA('localStorage', 'velora-onboarding', 'Estado de la configuración inicial.'),
  NUNCA('localStorage', 'velora-menu-contraido', 'Menú contraído: depende del tamaño de la pantalla de esta PC.'),
  NUNCA('localStorage', 'velora-ayuda-pasos', 'Primeros pasos de Ayuda tildados a mano en esta PC (42b).'),
  NUNCA('localStorage', 'velora.alcance.*', 'Local o caja que se eligió mirar en cada pantalla.'),
]
// Lo que no está en la tabla configuracion tampoco viaja: id de equipo, local, número de caja y el
// estado y cursor de la sincronización viven en _sync_estado; los backups y su historial, en la
// tabla backups y en sus carpetas.

/** Todos los ajustes (lo que se puede copiar o adaptar). */
export const AJUSTES: Ajuste[] = CATALOGO.flatMap(e => e.ajustes ?? [])
const POR_ID = new Map(AJUSTES.map(a => [a.id, a]))
export const ajuste = (id: string) => POR_ID.get(id)
export const entradaDe = (id: string) => CATALOGO.find(e => e.ajustes?.some(a => a.id === id))

/** ¿La clave está en el catálogo? (con los prefijos '…*') */
export function enCatalogo(fuente: Fuente, clave: string): EntradaCatalogo | undefined {
  return CATALOGO.find(e => e.fuente === fuente && (e.clave.endsWith('*') ? clave.startsWith(e.clave.slice(0, -1)) : e.clave === clave))
}

/** El valor para mostrar en "antes → después". */
export function mostrarValor(a: Ajuste, v: unknown): string {
  if (v === undefined || v === null || v === '') return a.mostrar ? a.mostrar(v) : 'vacío'
  if (a.mostrar) return a.mostrar(v)
  if (typeof v === 'boolean') return siNo(v)
  return String(v)
}
