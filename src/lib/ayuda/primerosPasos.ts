import { getDb } from '../../db'
import { getMasterDb } from '../../db/master'
import { ticketConfig } from '../ticket/config'
import { useMPStore } from '../mercadopago'
import { useArca } from '../arca/config'
import { CLAVE_AVISOS_WHATSAPP } from '../whatsapp/plantillas'
import { rolDeFabrica } from '../roles'
import { moduloPrendido } from '../modulos'
import { rutaSeVe } from './visibles'
import type { Rol } from './contenido'

// Primeros pasos de la Ayuda (42b): lo que hay que dejar listo, por rol. Cada paso se tilda solo
// mirando los datos; los que no se pueden detectar se tildan a mano (quedan en esta PC).

export interface PasoInicial {
  id: string; titulo: string; detalle: string; minutos: number
  /** Guía que lo explica y adónde lleva "Hacerlo ahora" (modulo/seccion). */
  guia: string | null; ruta: string | null
  /** Cómo se sabe que está hecho. Sin esto, se tilda a mano. */
  detectar?: () => Promise<boolean>
}

const contar = async (sql: string, params: unknown[] = []) => {
  const f = await (await getDb()).select<{ n: number }[]>(sql, params)
  return Number(f[0]?.n ?? 0)
}
const hayVentas = async () => (await contar('SELECT COUNT(*) AS n FROM ventas_pos')) > 0
const hayCierres = async () => (await contar('SELECT COUNT(*) AS n FROM cierres_caja')) > 0

const DETECTORES = {
  productos: async () => (await contar('SELECT COUNT(*) AS n FROM productos WHERE COALESCE(activo, 1) = 1')) > 0,
  impresora: async () => !!(await ticketConfig()).impresora,
  usuarios: async () => {
    const f = await (await getMasterDb()).select<{ n: number }[]>('SELECT COUNT(*) AS n FROM usuarios_master')
    return Number(f[0]?.n ?? 0) > 1
  },
  mp: async () => {
    const st = useMPStore.getState()
    if (!st.cargada) await st.cargar()
    return useMPStore.getState().cuenta.conectada
  },
  ventaYCierre: async () => (await hayVentas()) && (await hayCierres()),
  arca: async () => {
    if (!useArca.getState().listo) await useArca.getState().cargar()
    return useArca.getState().conexion.conectado
  },
  avisos: async () => (await contar('SELECT COUNT(*) AS n FROM configuracion WHERE clave = ?', [CLAVE_AVISOS_WHATSAPP])) > 0,
  cierre: hayCierres,
  recepcion: async () => (await contar('SELECT COUNT(*) AS n FROM recepciones')) > 0,
  devolucion: async () => (await contar('SELECT COUNT(*) AS n FROM devoluciones')) > 0,
  venta: hayVentas,
  cobroDigital: async () => (await contar("SELECT COUNT(*) AS n FROM ventas_pos WHERE forma_pago IN ('qr', 'transferencia')")) > 0,
  entro: async () => true,
}

export const PASOS_INICIALES: Record<Rol, PasoInicial[]> = {
  dueno: [
    { id: 'productos', titulo: 'Cargar tus productos', detalle: 'A mano o importando un Excel', minutos: 5, guia: 'cargar-producto', ruta: 'inventario', detectar: DETECTORES.productos },
    { id: 'impresora', titulo: 'Conectar la impresora de tickets', detalle: 'Térmica de 58 u 80 mm', minutos: 2, guia: 'conectar-impresora', ruta: 'configuracion/ticket', detectar: DETECTORES.impresora },
    { id: 'usuarios', titulo: 'Crear los usuarios de tu equipo', detalle: 'Cada uno con su PIN y sus permisos', minutos: 3, guia: 'crear-usuarios', ruta: 'configuracion/usuarios', detectar: DETECTORES.usuarios },
    { id: 'mp', titulo: 'Conectar Mercado Pago', detalle: 'Para cobrar con QR y link de pago', minutos: 3, guia: 'conectar-mercado-pago', ruta: 'configuracion/cobro', detectar: DETECTORES.mp },
    { id: 'venta-cierre', titulo: 'Hacer tu primera venta y el cierre', detalle: 'Una venta de prueba y el cierre de caja', minutos: 4, guia: 'abrir-cerrar-caja', ruta: 'punto-venta', detectar: DETECTORES.ventaYCierre },
    { id: 'arca', titulo: 'Conectar con ARCA para facturar', detalle: 'Certificado y punto de venta', minutos: 8, guia: 'conectar-arca', ruta: 'configuracion/facturacion', detectar: DETECTORES.arca },
    { id: 'avisos', titulo: 'Configurar los avisos por WhatsApp', detalle: 'Recordatorios de turnos y avisos de OT', minutos: 3, guia: 'avisos-whatsapp', ruta: 'configuracion/avisos', detectar: DETECTORES.avisos },
  ],
  encargado: [
    { id: 'caja', titulo: 'Conocer la caja', detalle: 'Apertura, arqueo y cierre', minutos: 3, guia: 'abrir-cerrar-caja', ruta: 'caja-diaria', detectar: DETECTORES.cierre },
    { id: 'recepcion', titulo: 'Recibir mercadería', detalle: 'Con el escáner', minutos: 3, guia: 'recibir-mercaderia', ruta: 'proveedores/ordenes', detectar: DETECTORES.recepcion },
    { id: 'devolucion', titulo: 'Hacer una devolución', detalle: 'Y la nota de crédito si estaba facturada', minutos: 2, guia: 'devolver-venta', ruta: 'devoluciones', detectar: DETECTORES.devolucion },
    { id: 'reportes', titulo: 'Ver los reportes del día', detalle: 'Ventas, turnos y gastos', minutos: 2, guia: 'ver-reportes', ruta: 'reportes' },
    { id: 'pin', titulo: 'Autorizar con tu PIN', detalle: 'Descuentos y anulaciones de los cajeros', minutos: 1, guia: 'autorizar-pin', ruta: null },
  ],
  cajero: [
    { id: 'entrar', titulo: 'Entrar con tu DNI y PIN', detalle: '', minutos: 1, guia: 'entrar-dni-pin', ruta: null, detectar: DETECTORES.entro },
    { id: 'venta', titulo: 'Hacer una venta', detalle: 'Buscar, escanear y cobrar', minutos: 2, guia: 'hacer-venta', ruta: 'punto-venta', detectar: DETECTORES.venta },
    { id: 'cobro-digital', titulo: 'Cobrar con QR y transferencia', detalle: '', minutos: 2, guia: 'cobrar-qr', ruta: 'punto-venta', detectar: DETECTORES.cobroDigital },
    { id: 'cerrar', titulo: 'Cerrar tu caja', detalle: 'Contar la plata y cerrar', minutos: 2, guia: 'abrir-cerrar-caja', ruta: 'caja-diaria', detectar: DETECTORES.cierre },
  ],
}

/** Los pasos del rol que se pueden hacer con lo prendido en este negocio (59). */
export const pasosDelRol = (rol: Rol): PasoInicial[] => PASOS_INICIALES[rol].filter(p => !p.ruta || rutaSeVe(p.ruta, moduloPrendido))

/** El rol de Primeros pasos de quien está usando Velora. */
export function rolDeUsuario(u: { rol: string; esAdminGeneral: boolean } | null | undefined): Rol {
  if (!u || u.esAdminGeneral || u.rol === 'admin_master') return 'dueno'
  return rolDeFabrica(u.rol) === 'encargado' ? 'encargado' : 'cajero'
}

// Los tildados a mano: solo en esta PC.
const CLAVE_MANUAL = 'velora-ayuda-pasos'
export function pasosManuales(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(CLAVE_MANUAL) ?? '[]') as string[]) } catch { return new Set() }
}
export function marcarManual(id: string, hecho: boolean): void {
  const s = pasosManuales()
  if (hecho) s.add(id); else s.delete(id)
  localStorage.setItem(CLAVE_MANUAL, JSON.stringify([...s]))
}

/** Qué pasos del rol están hechos (detectados o tildados a mano). Un detector que falla cuenta como no hecho. */
export async function pasosHechos(rol: Rol): Promise<Set<string>> {
  const manual = pasosManuales()
  const hechos = new Set<string>()
  await Promise.all(pasosDelRol(rol).map(async p => {
    if (manual.has(p.id)) { hechos.add(p.id); return }
    if (!p.detectar) return
    try { if (await p.detectar()) hechos.add(p.id) } catch (e) { console.error('primeros pasos', p.id, e) }
  }))
  return hechos
}
