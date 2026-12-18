import { getDb } from '../db'
import type { ModuloId } from './rubros'

// Qué tiene cargado cada módulo (59). Antes de sacar una función con datos se pregunta y se muestra qué
// hay; sin datos (ni otra función que dependa), se saca directo. Sacar nunca borra nada: solo oculta.
// Lo publicado en internet sigue publicado al sacar la función: el texto dice dónde apagarlo antes.

const enNumero = (n: number) => n.toLocaleString('es-AR')
const cosas = (n: number, uno: string, muchos: string) => `${enNumero(n)} ${n === 1 ? uno : muchos}`

async function contar(sql: string, p: unknown[] = []): Promise<number> {
  try { return Number((await (await getDb()).select<{ n: number }[]>(sql, p))[0]?.n ?? 0) } catch (e) { console.error('funciones: qué hay cargado', e); return 0 }
}
async function config(clave: string): Promise<Record<string, unknown>> {
  try {
    const f = await (await getDb()).select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [clave])
    return (f[0] ? JSON.parse(f[0].valor) : null) ?? {}
  } catch { return {} }
}
/** El día de hoy en la hora de esta PC ("2026-12-18"). */
const hoyLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

const SIN_ENTREGAR = "estado NOT IN ('entregado', 'cancelado')"

const DATOS: Partial<Record<ModuloId, () => Promise<(string | false)[]>>> = {
  stock: async () => {
    const n = await contar("SELECT COUNT(*) AS n FROM productos WHERE COALESCE(activo, 1) = 1 AND tipo IN ('simple', 'conjunto')")
    return [n > 0 && `Tenés ${cosas(n, 'producto cargado', 'productos cargados')}: ${n === 1 ? 'se sigue' : 'se siguen'} vendiendo en el punto de venta.`]
  },
  prov: async () => {
    const [p, o] = await Promise.all([contar('SELECT COUNT(*) AS n FROM proveedores'), contar("SELECT COUNT(*) AS n FROM ordenes_compra WHERE estado <> 'recibida'")])
    return [p > 0 && `Tenés ${cosas(p, 'proveedor', 'proveedores')}${o > 0 ? ` y ${cosas(o, 'pedido sin recibir', 'pedidos sin recibir')}` : ''}.`]
  },
  listas: async () => {
    const n = await contar('SELECT COUNT(*) AS n FROM promociones WHERE activa = 1')
    return [n > 0 && `Tenés ${cosas(n, 'promoción activa, que se sigue aplicando al vender: pausala', 'promociones activas, que se siguen aplicando al vender: pausalas')} antes si ya no va${n === 1 ? '' : 'n'}.`]
  },
  peso: async () => {
    const b = (await config('escaneo')).balanza as { activo?: boolean } | undefined
    return [!!b?.activo && 'Tenés activada la lectura de las etiquetas de la balanza: deja de andar.']
  },
  pres: async () => {
    const n = await contar("SELECT COUNT(*) AS n FROM presupuestos WHERE estado IN ('borrador', 'enviado', 'aprobado')")
    return [n > 0 && `Tenés ${cosas(n, 'presupuesto sin cerrar', 'presupuestos sin cerrar')}.`]
  },
  fide: async () => {
    const [n, p] = await Promise.all([
      contar('SELECT COUNT(DISTINCT cliente_id) AS n FROM fidelidad_movimientos'), contar("SELECT COUNT(*) AS n FROM fidelidad_programas WHERE estado = 'activo'")])
    return [n > 0 ? `Tenés ${cosas(n, 'cliente', 'clientes')} con sellos o puntos. Mientras esté sacada, no suman ni se vencen.` : p > 0 && `Tenés ${cosas(p, 'programa de premios activo', 'programas de premios activos')}.`]
  },
  doble: async () => {
    const m = (await config('pantalla_externa')).monitores as Record<string, { uso?: string }> | undefined
    const n = Object.values(m ?? {}).filter(x => x?.uso && x.uso !== 'off').length
    return [n > 0 && `Tenés ${cosas(n, 'pantalla configurada: se apaga', 'pantallas configuradas: se apagan')}.`]
  },
  ot: async () => {
    const n = await contar(`SELECT COUNT(*) AS n FROM ordenes_trabajo WHERE ${SIN_ENTREGAR}`)
    return [n > 0 && `Tenés ${cosas(n, 'trabajo sin entregar', 'trabajos sin entregar')}.`]
  },
  agenda: async () => {
    const n = await contar("SELECT COUNT(*) AS n FROM citas WHERE fecha_inicio >= ? AND COALESCE(estado, 'reservado') NOT IN ('cancelado', 'no_vino', 'cobrado')", [hoyLocal()])
    return [n > 0 && `Tenés ${cosas(n, 'turno', 'turnos')} de hoy en adelante. ${n === 1 ? 'Avisale a ese cliente' : 'Avisales a esos clientes'} antes de sacarla.`]
  },
  reservas: async () => [!!(await config('reservas_online')).activas && 'Tu página de reservas está activa y va a seguir recibiendo turnos: si no querés más, apagala antes en Configuración → Online → Reservas online.'],
  salon: async () => {
    const [s, m, abiertas] = await Promise.all([
      contar('SELECT COUNT(DISTINCT salon_id) AS n FROM mesas WHERE activa = 1'), contar('SELECT COUNT(*) AS n FROM mesas WHERE activa = 1'),
      contar("SELECT COUNT(*) AS n FROM carta_sesiones WHERE estado <> 'cerrada'")])
    return [m > 0 && `Tenés ${cosas(s, 'salón', 'salones')} y ${cosas(m, 'mesa armada', 'mesas armadas')} en el plano.`, abiertas > 0 && `Ahora hay ${cosas(abiertas, 'mesa abierta', 'mesas abiertas')}: cerrala${abiertas === 1 ? '' : 's'} antes.`]
  },
  carta: async () => {
    const n = await contar("SELECT COUNT(*) AS n FROM productos p JOIN categorias c ON c.id = p.categoria_id WHERE c.en_carta = 1 AND COALESCE(p.en_carta, 1) <> 0 AND COALESCE(p.activo, 1) = 1 AND COALESCE(p.borrador, 0) = 0 AND p.tipo <> 'servicio'")
    return [n > 0 && `Tenés la carta con ${cosas(n, 'plato', 'platos')} y los QR de las mesas.`,
      !!(await config('carta_online')).activa && 'La carta está publicada y va a seguir en internet: si no la querés más, apagala antes en Configuración → Gastronomía → Carta QR.']
  },
  tienda: async () => {
    const n = await contar(`SELECT COUNT(*) AS n FROM pedidos_online WHERE canal IN ('catalogo', 'whatsapp') AND ${SIN_ENTREGAR}`)
    return [n > 0 && `Tenés ${cosas(n, 'pedido sin entregar', 'pedidos sin entregar')}.`,
      !!(await config('catalogo_online')).activo && 'Tu catálogo está publicado y va a seguir en internet: si no lo querés más, apagalo antes en Configuración → Online → Tienda online.']
  },
  mayor: async () => {
    const n = await contar(`SELECT COUNT(*) AS n FROM pedidos_online WHERE canal = 'mayorista' AND ${SIN_ENTREGAR}`)
    return [n > 0 && `Tenés ${cosas(n, 'pedido mayorista sin entregar', 'pedidos mayoristas sin entregar')}.`,
      !!(await config('catalogo_online')).mayorista && 'Tus mayoristas van a poder seguir entrando con su clave: si no querés más, apagalo antes en Configuración → Online → Catálogo mayorista.']
  },
}

/** Lo que hay cargado en un módulo, para mostrar antes de sacarlo ('' si no hay nada). */
export async function datosDe(id: ModuloId): Promise<string> {
  const f = DATOS[id]
  if (!f) return ''
  try { return (await f()).filter(Boolean).join(' ') } catch (e) { console.error('funciones: datos de', id, e); return '' }
}

export async function datosDeVarios(ids: ModuloId[]): Promise<Partial<Record<ModuloId, string>>> {
  const res: Partial<Record<ModuloId, string>> = {}
  await Promise.all(ids.map(async id => { const t = await datosDe(id); if (t) res[id] = t }))
  return res
}
