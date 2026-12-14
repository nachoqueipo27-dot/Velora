import { create } from 'zustand'
import { getDb } from '../../db'
import { llamarConLicencia } from '../licencia'
import { exigirEditar } from '../permisos'
import { registrarActividad } from '../registrarActividad'
import { uidsDe } from '../uids'
import { cuitValido, soloDigitos } from '../arca/cuit'
import { normalizarTelefono } from '../whatsapp/telefono'
import { ErrorReservas } from '../agenda/reservasOnline'

// Catálogo online y Catálogo mayorista (51): los clientes del comercio ven sus productos y piden
// solos en https://catalogo.velorasistema.com.ar/<dirección>; los comercios que compran por mayor
// entran en …/<dirección>/mayorista con su CUIT y una clave. Esas páginas son otro proyecto.
// Todo pasa por la función `catalogo-pc` de Supabase (llamarConLicencia: token de la licencia + id
// de esta PC). La ficha del local (dirección, logo, portada, color, WhatsApp) es la misma de
// Reservas online y se guarda con reservasOnline.ts (reservas-pc → guardar_local).
// Sin internet o sin respuesta de la licencia, todo sigue andando en la PC y se reintenta después.
// Los errores se ven solo en Configuración → Catálogo online (mensajeError de Reservas).
// Lo que se publica (productos, promos, cupones y listas) lo arma ./publicar.ts.

export const CLAVE_CATALOGO = 'catalogo_online'
export const SITIO_CATALOGO = 'catalogo.velorasistema.com.ar'

// ── Configuración (con los nombres que usa Supabase) ─────────────────────────

export interface Zona {
  uid: string
  nombre: string
  /** Centavos. */
  costo: number
  /** Texto libre: "24 a 48 h". */
  demora: string | null
  /** Centavos; null = nunca es gratis. */
  gratis_desde: number | null
}

export type ModoCatalogo = 'mostrar' | 'whatsapp' | 'carrito'
export type StockCatalogo = 'cantidad' | 'estado' | 'ocultar'

export interface ConfigCatalogo {
  modo: ModoCatalogo
  retiro: boolean
  /** Minutos desde que entra el pedido hasta que está listo (null = no se dice). */
  retiro_listo_min: number | null
  envio: boolean
  zonas: Zona[]
  pagos: { mp: boolean; transferencia: boolean; al_retirar: boolean }
  transferencia: { alias: string | null; cbu: string | null; titular: string | null }
  stock: StockCatalogo
  reserva_horas: number
  minutos_pago: number
  avisame: boolean
  cupones: boolean
  whatsapp: string | null
}

export const CATALOGO_FABRICA: ConfigCatalogo = {
  modo: 'carrito', retiro: true, retiro_listo_min: 60, envio: false, zonas: [],
  pagos: { mp: true, transferencia: false, al_retirar: true }, transferencia: { alias: null, cbu: null, titular: null },
  stock: 'estado', reserva_horas: 24, minutos_pago: 30, avisame: true, cupones: true, whatsapp: null,
}

export interface ConfigMayorista {
  precios: 'pct' | 'lista'
  pct: number
  lista_uid: string | null
  mas_iva: boolean
  iva_pct: number
  minimo_tipo: 'monto' | 'unidades' | null
  /** Centavos (monto) o unidades. */
  minimo_valor: number
  retiro: boolean
  flete: boolean
  pagos: { transferencia: boolean; al_retirar: boolean }
}

export const MAYORISTA_FABRICA: ConfigMayorista = {
  precios: 'pct', pct: 20, lista_uid: null, mas_iva: true, iva_pct: 21, minimo_tipo: null, minimo_valor: 0,
  retiro: true, flete: true, pagos: { transferencia: true, al_retirar: true },
}

export const completarCatalogo = (c: Partial<ConfigCatalogo> | null | undefined): ConfigCatalogo => ({
  ...CATALOGO_FABRICA, ...(c ?? {}),
  pagos: { ...CATALOGO_FABRICA.pagos, ...(c?.pagos ?? {}) },
  transferencia: { ...CATALOGO_FABRICA.transferencia, ...(c?.transferencia ?? {}) },
  zonas: (c?.zonas ?? []).map(z => ({ ...z, demora: z.demora ?? null, gratis_desde: z.gratis_desde ?? null })),
})
export const completarMayorista = (c: Partial<ConfigMayorista> | null | undefined): ConfigMayorista => ({
  ...MAYORISTA_FABRICA, ...(c ?? {}), pagos: { ...MAYORISTA_FABRICA.pagos, ...(c?.pagos ?? {}) },
})

/** La ficha del local y la configuración del catálogo, como las devuelve Supabase. */
export interface LocalCatalogo {
  slug: string | null
  nombre_publico: string | null
  logo_url: string | null
  portada_url: string | null
  catalogo_portada_url: string | null
  color: string | null
  catalogo_activo: boolean
  catalogo_config: ConfigCatalogo
  mayorista_activo: boolean
  mayorista_config: ConfigMayorista
  url: string | null
  url_mayorista: string | null
}

export type ParteCatalogo = 'categorias' | 'productos' | 'promos' | 'cupones' | 'listas'
export const TODO_CATALOGO: ParteCatalogo[] = ['categorias', 'productos', 'promos', 'cupones', 'listas']

/** Lo que guarda esta PC (Configuración, clave catalogo_online). */
export interface GuardadoCatalogo {
  activo: boolean
  mayorista: boolean
  local: LocalCatalogo | null
  publicadoEn: string | null
  /** Huella de lo último publicado de cada parte (para no mandar lo mismo dos veces). */
  huellas: Partial<Record<ParteCatalogo, string>>
  /** Productos que quedaron afuera por el límite de 20.000 en la última publicación. */
  recortados: number
  /** 'YYYY-MM-DD' de la última publicación completa del día (la de las 00:05). */
  dia: string | null
  /** 52: hasta qué cambio de los pedidos online trajo esta PC (`traer`). */
  cursor: number
}

const GUARDADO_FABRICA: GuardadoCatalogo = { activo: false, mayorista: false, local: null, publicadoEn: null, huellas: {}, recortados: 0, dia: null, cursor: 0 }

export async function leerGuardadoCatalogo(): Promise<GuardadoCatalogo> {
  const db = await getDb()
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE_CATALOGO])
  try {
    const c = f[0] ? JSON.parse(f[0].valor) as Partial<GuardadoCatalogo> : {}
    return { ...GUARDADO_FABRICA, ...c, huellas: c.huellas ?? {} }
  } catch { return { ...GUARDADO_FABRICA } }
}

let cola: Promise<unknown> = Promise.resolve()
/** Cambia lo guardado (una escritura a la vez). */
export function cambiarGuardadoCatalogo(f: (c: GuardadoCatalogo) => GuardadoCatalogo | void): Promise<GuardadoCatalogo> {
  const p = cola.then(async () => {
    const actual = await leerGuardadoCatalogo()
    const nueva = f(actual) ?? actual
    const db = await getDb()
    await db.execute('INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor', [CLAVE_CATALOGO, JSON.stringify(nueva)])
    useCatalogoOnline.setState({ activo: nueva.activo, mayorista: nueva.mayorista, publicadoEn: nueva.publicadoEn, recortados: nueva.recortados })
    return nueva
  })
  cola = p.catch(() => {})
  return p
}

/** Estado para la pantalla. */
export const useCatalogoOnline = create<{
  activo: boolean
  mayorista: boolean
  publicadoEn: string | null
  recortados: number
  /** El último error de la publicación en segundo plano (solo se muestra en la pantalla). */
  error: string | null
  /** Fotos que faltan subir. */
  fotosPendientes: number
}>(() => ({ activo: false, mayorista: false, publicadoEn: null, recortados: 0, error: null, fotosPendientes: 0 }))

// ── Supabase ─────────────────────────────────────────────────────────────────

async function pedir<T = Record<string, unknown>>(accion: string, datos: Record<string, unknown> = {}, campoError?: string): Promise<T> {
  const r = await llamarConLicencia('catalogo-pc', { accion, ...datos }, { esperaMs: 45_000 })
  if (!r.ok) throw new ErrorReservas(r.error ?? 'error', typeof r.campo === 'string' ? r.campo : campoError)
  return r as T
}

const normalizarLocal = (l: LocalCatalogo): LocalCatalogo => ({
  ...l, catalogo_config: completarCatalogo(l.catalogo_config), mayorista_config: completarMayorista(l.mayorista_config),
})

export const estadoCatalogo = async () => normalizarLocal((await pedir<{ local: LocalCatalogo }>('estado')).local)

/** Guarda lo que cambió de la configuración. Error `sin_direccion` si se activa sin dirección. */
export async function guardarCatalogoRemoto(cambio: Partial<Pick<LocalCatalogo, 'catalogo_activo' | 'catalogo_config' | 'catalogo_portada_url' | 'mayorista_activo' | 'mayorista_config'>>): Promise<void> {
  await pedir('guardar', cambio)
}

/** Reemplaza en Supabase cada lista que venga (categorias, productos, promos…). */
export const publicarRemoto = (datos: Record<string, unknown>) => pedir('publicar', datos, 'catalogo')

/** Sube una imagen (WebP) y devuelve su dirección pública. */
export async function subirImagenCatalogo(tipo: 'producto' | 'portada_catalogo', imagen: Blob): Promise<string> {
  const r = await pedir<{ subida_url: string; url: string }>('subir_imagen', { tipo, ext: 'webp' })
  let resp: Response
  try { resp = await fetch(r.subida_url, { method: 'PUT', headers: { 'Content-Type': 'image/webp' }, body: imagen }) } catch { throw new ErrorReservas('sin_conexion') }
  if (!resp.ok) throw new ErrorReservas('error')
  return r.url
}

export interface FilaEstadistica { fecha: string; tipo: string; ref: string | null; cantidad: number }
export const estadisticasCatalogo = async (desde: string, hasta: string) =>
  (await pedir<{ filas: FilaEstadistica[] }>('estadisticas', { desde, hasta })).filas

export type EstadoMayorista = 'activa' | 'sin_usar' | 'sin_clave' | 'bloqueada' | 'baja'
export interface Mayorista {
  id: string
  cuit: string
  razon_social: string
  cliente_uid: string | null
  contacto_nombre: string | null
  whatsapp: string | null
  email: string | null
  lista_uid: string | null
  minimo_tipo: 'monto' | 'unidades' | null
  minimo_valor: number | null
  activo: boolean
  ultimo_ingreso: string | null
  estado: EstadoMayorista
}
export type DatosMayorista = Pick<Mayorista, 'cuit' | 'razon_social' | 'cliente_uid' | 'contacto_nombre' | 'whatsapp' | 'email' | 'lista_uid' | 'minimo_tipo' | 'minimo_valor'>

export const listarMayoristas = async () => (await pedir<{ mayoristas: Mayorista[] }>('mayoristas')).mayoristas
export const guardarMayoristaRemoto = async (mayorista: DatosMayorista, id?: string) =>
  (await pedir<{ id: string }>('mayorista_guardar', { ...(id ? { id } : {}), mayorista }, 'mayorista')).id
/** Clave nueva (1234-AB). Se ve UNA sola vez: no se guarda en ningún lado. La anterior deja de andar. */
export const nuevaClaveMayorista = async (id: string) => (await pedir<{ clave: string }>('mayorista_clave', { id }, 'mayorista')).clave
export const bajaMayorista = async (id: string) => { await pedir('mayorista_baja', { id }, 'mayorista') }
export const desbloquearMayorista = async (id: string) => { await pedir('mayorista_desbloquear', { id }, 'mayorista') }

// ── Ayudas ───────────────────────────────────────────────────────────────────

// ── Pedidos online (52) ──────────────────────────────────────────────────────

export type CanalPedido = 'catalogo' | 'mayorista' | 'whatsapp' | 'carta_llevar'
export type EstadoPedido = 'nuevo' | 'en_preparacion' | 'listo' | 'entregado' | 'cancelado'
export type PagoPedido = 'mp' | 'transferencia' | 'al_retirar'
export type PagoEstadoPedido = 'pendiente' | 'informado' | 'pagado' | 'rechazado' | 'devuelto'

/** Un ítem del pedido. Montos en centavos (precio por unidad; total de la línea, con su promo). */
export interface ItemPedidoOnline {
  producto_uid: string
  variante_uid: string | null
  nombre: string
  variante: string | null
  cantidad: number
  precio: number
  total: number
  promo: string | null
  /** Carta para llevar: las opciones elegidas del plato. */
  opciones?: { nombre: string; grupo?: string | null; precio?: number | null }[] | null
  observacion?: string | null
}

/** Un pedido como lo trae `traer`. Montos en centavos. */
export interface PedidoOnline {
  id: string
  numero: number
  canal: CanalPedido
  estado: EstadoPedido
  cliente_nombre: string | null
  cliente_whatsapp: string | null
  cliente_email: string | null
  cliente_doc: string | null
  entrega: 'retiro' | 'envio' | 'flete'
  zona: string | null
  direccion: string | null
  pago: PagoPedido | null
  pago_estado: PagoEstadoPedido
  comprobante_path: string | null
  cupon: string | null
  subtotal: number
  descuento: number
  envio: number
  iva: number
  total: number
  promos: { nombre: string; descuento: number }[] | null
  observaciones: string | null
  reserva_hasta: string | null
  mp_payment_id: string | null
  venta_uid: string | null
  motivo: string | null
  creado_en: string
  actualizado_en: string
  cambio: number
  pedidos_online_items: ItemPedidoOnline[]
  mayoristas: { razon_social: string; cuit: string; cliente_uid: string | null } | null
}

export interface AvisameOnline { id: number; producto_uid: string; variante_uid: string | null; contacto: string; creado_en: string }

/** Los pedidos nuevos o cambiados desde `cursor` (de a 100). */
export const traerPedidosRemoto = (cursor: number) =>
  pedir<{ pedidos: PedidoOnline[]; cursor_nuevo: number; hay_mas: boolean }>('traer', { cursor }, 'pedido')
export const estadoPedidoRemoto = async (id: string, estado: EstadoPedido, motivo?: string) => {
  await pedir('pedido_estado', { id, estado, ...(motivo ? { motivo } : {}) }, 'pedido')
}
export const pagoPedidoRemoto = async (id: string, estado: 'pagado' | 'rechazado') => { await pedir('pago', { id, estado }, 'pedido') }
/** Link al comprobante de transferencia (vale 10 minutos). */
export const comprobantePedidoRemoto = async (id: string) => (await pedir<{ url: string }>('comprobante', { id }, 'pedido')).url
export const pasarAVentaRemoto = async (id: string, ventaUid: string) => { await pedir('pasar_a_venta', { id, venta_uid: ventaUid }, 'pedido') }
export const avisameRemoto = async () => (await pedir<{ avisame: AvisameOnline[] }>('avisame')).avisame
export const avisameMarcarRemoto = async (ids: number[]) => { await pedir('avisame_marcar', { ids }) }

export const TEXTO_ESTADO: Record<EstadoMayorista, string> = { activa: 'Activa', sin_usar: 'Sin usar', sin_clave: 'Sin clave', bloqueada: 'Bloqueada', baja: 'De baja' }

/** "Publicado hace 5 minutos". */
export function haceCuanto(iso: string | null, ahora = Date.now()): string {
  if (!iso) return 'Todavía no se publicó'
  const min = Math.max(0, Math.round((ahora - Date.parse(iso)) / 60_000))
  if (min < 1) return 'Publicado recién'
  if (min < 60) return `Publicado hace ${min} min`
  const h = Math.round(min / 60)
  if (h < 24) return `Publicado hace ${h} h`
  const d = Math.round(h / 24)
  return `Publicado hace ${d} día${d === 1 ? '' : 's'}`
}

/** Hoy y hace 6 días ('YYYY-MM-DD', hora de la PC). */
export function ultimaSemana(ahora = new Date()): { desde: string; hasta: string } {
  const f = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return { desde: f(new Date(ahora.getTime() - 6 * 86_400_000)), hasta: f(ahora) }
}

/** Visitas, pedidos y buscados sin stock de las filas de estadísticas. */
export function resumirSemana(filas: FilaEstadistica[]): { visitas: number; pedidos: number; sinStock: number } {
  const suma = (t: string) => filas.filter(f => f.tipo === t).reduce((a, f) => a + (Number(f.cantidad) || 0), 0)
  return { visitas: suma('visita'), pedidos: suma('pedido'), sinStock: suma('sin_stock') }
}

/** El mensaje de WhatsApp con la clave nueva. */
export const mensajeClave = (contacto: string | null, urlMayorista: string, cuit: string, clave: string) =>
  `Hola ${(contacto ?? '').trim().split(/\s+/)[0] || ''}, para entrar a nuestro catálogo mayorista: ${urlMayorista} · CUIT ${cuit} · Clave ${clave}`.replace('Hola , ', 'Hola, ')

/** Un uid nuevo para una zona de envío. */
export const uidZona = () => `z${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

// ── Clientes comerciales ─────────────────────────────────────────────────────

export interface NuevoMayorista {
  razonSocial: string
  cuit: string
  rubro: string
  localidad: string
  contacto: string
  whatsapp: string
  email: string
  listaUid: string | null
  minimoTipo: 'monto' | 'unidades' | null
  minimoValor: number | null
  /** 56: condición frente al IVA (códigos de ARCA, como clientes.condicion_iva): va al cliente local. */
  condicionIva: number
}

/** 56: las condiciones frente al IVA que se piden al cliente comercial (los códigos de ARCA de la ficha del cliente). */
export const CONDICIONES_MAYORISTA = [1, 6, 4, 5]

/**
 * Agrega (o edita) un cliente comercial: lo busca en Clientes por CUIT y, si no está, lo crea
 * (documento = CUIT, tipo 80, categoría Mayorista; el rubro y la localidad van a las notas).
 * 56: la condición frente al IVA queda en el cliente local (con tipo 80 y el CUIT), así al pasar a
 * venta un pedido mayorista el punto de venta propone la factura que le corresponde.
 * Después lo guarda en Supabase con su cliente_uid. Devuelve el id de Supabase.
 */
export async function guardarClienteComercial(d: NuevoMayorista, id?: string): Promise<string> {
  exigirEditar('clientes')
  const cuit = soloDigitos(d.cuit)
  if (!cuitValido(cuit)) throw new Error('El CUIT no es válido: revisá los números.')
  const razon = d.razonSocial.trim()
  if (!razon) throw new Error('Poné la razón social o el nombre del comercio.')
  if (!CONDICIONES_MAYORISTA.includes(d.condicionIva)) throw new Error('Elegí la condición frente al IVA.')
  const db = await getDb()
  const buscar = () => db.select<{ id: number }[]>(
    `SELECT id FROM clientes WHERE REPLACE(REPLACE(REPLACE(COALESCE(documento, ''), '-', ''), ' ', ''), '.', '') = ? ORDER BY id LIMIT 1`, [cuit])
  let [cli] = await buscar()
  const notas = [d.rubro.trim() && `Rubro: ${d.rubro.trim()}`, d.localidad.trim() && `Localidad: ${d.localidad.trim()}`].filter(Boolean).join(' · ')
  if (!cli) {
    const { useClientesStore } = await import('../../store/clientesStore')
    await useClientesStore.getState().crearCliente({
      nombre: razon, telefono: d.whatsapp.trim(), email: d.email.trim(), direccion: '', categoria: 'Mayorista', notas,
      documento: cuit, tipoDoc: 80, condicionIva: d.condicionIva,
    })
    ;[cli] = await buscar()
  } else {
    await db.execute('UPDATE clientes SET documento = ?, tipo_doc = 80, condicion_iva = ?, actualizado_en = ? WHERE id = ?', [cuit, d.condicionIva, new Date().toISOString(), cli.id])
  }
  if (cli && notas) {
    // Ya era cliente: se suman el rubro y la localidad a sus notas (si no estaban).
    const [n] = await db.select<{ notas: string | null }[]>('SELECT notas FROM clientes WHERE id = ?', [cli.id])
    if (!(n?.notas ?? '').includes(notas)) {
      await db.execute('UPDATE clientes SET notas = ?, actualizado_en = ? WHERE id = ?', [[n?.notas?.trim(), notas].filter(Boolean).join('\n'), new Date().toISOString(), cli.id])
    }
  }
  const [clienteUid] = cli ? await uidsDe(db, 'clientes', [cli.id]) : []
  const nuevoId = await guardarMayoristaRemoto({
    cuit, razon_social: razon, cliente_uid: clienteUid ?? null, contacto_nombre: d.contacto.trim() || null,
    whatsapp: normalizarTelefono(d.whatsapp) || null, email: d.email.trim() || null, lista_uid: d.listaUid,
    minimo_tipo: d.minimoTipo, minimo_valor: d.minimoTipo ? d.minimoValor : null,
  }, id)
  await registrarActividad({ modulo: 'Configuración', accion: id ? 'Editó un cliente del catálogo mayorista' : 'Agregó un cliente al catálogo mayorista', detalle: `${razon} (CUIT ${cuit})` })
  return nuevoId
}

/** 56: la condición frente al IVA del cliente local, por uid (null = falta). */
export async function condicionesDeClientes(uids: string[]): Promise<Map<string, number | null>> {
  const lista = uids.filter(u => /^[0-9a-f-]{8,64}$/i.test(u))
  if (!lista.length) return new Map()
  const db = await getDb()
  const f = await db.select<{ uid: string; condicion_iva: number | null }[]>(`SELECT uid, condicion_iva FROM clientes WHERE uid IN (${lista.map(() => '?').join(', ')})`, lista)
  return new Map(f.map(x => [x.uid, x.condicion_iva ?? null]))
}

/** Rubro y localidad del cliente local (de sus notas), por uid. */
export async function rubrosDeClientes(uids: string[]): Promise<Map<string, string>> {
  const lista = uids.filter(u => /^[0-9a-f-]{8,64}$/i.test(u))
  if (!lista.length) return new Map()
  const db = await getDb()
  const f = await db.select<{ uid: string; notas: string | null }[]>(`SELECT uid, notas FROM clientes WHERE uid IN (${lista.map(() => '?').join(', ')})`, lista)
  const m = new Map<string, string>()
  for (const x of f) {
    const rubro = /Rubro: ([^·\n]+)/.exec(x.notas ?? '')?.[1]?.trim()
    const loc = /Localidad: ([^·\n]+)/.exec(x.notas ?? '')?.[1]?.trim()
    const t = [rubro, loc].filter(Boolean).join(' · ')
    if (t) m.set(x.uid, t)
  }
  return m
}
