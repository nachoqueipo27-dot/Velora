import { getDb } from '../../db'
import { confirmarEventos, ErrorConector, eventosPendientes } from './api'
import { procesarCola, type ResultadoCola } from './cola'
import { anotar, guardarConector, leerConectores, procesaEstaPc } from './datos'
import { registrarOrden } from './ventas'
import { NOMBRE_CONECTOR, type Conector, type FilaCatalogo, type OrdenOnline } from './tipos'

// Conectores (42): la vuelta de la PC que procesa (cada 30 s, ServicioConectores):
//  1. Lee lo que llegó por webhook o notificación (órdenes, productos, desconexión) y lo aplica.
//     Cada evento se confirma con la versión que se leyó; si falla, queda para la próxima vuelta.
//  2. Procesa la cola de salida (stock y precios).
// Solo con el conector "activo" (nada cambia online ni se registra hasta que el comercio confirma la
// vinculación) y solo en la PC que procesa.

const fallas = new Map<number, number>()
const MAX_FALLAS = 5

/** Un producto o publicación cambió online: se actualizan los datos de sus vínculos. */
async function actualizarDesdeOnline(c: Conector, externo: string, datos: { filas?: FilaCatalogo[]; borrado?: boolean }) {
  const db = await getDb()
  const ahora = new Date().toISOString()
  if (datos.borrado) {
    await db.execute(`UPDATE vinculos_online SET estado = CASE WHEN estado = 'ignorado' THEN estado ELSE 'revisar' END, motivo = 'borrado', actualizado_en = ? WHERE conector = ? AND externo = ?`, [ahora, c.tipo, externo])
    await anotar(c.tipo, 'info', `Se borró online un ${c.tipo === 'mercadolibre' ? 'aviso' : 'producto'} vinculado (${externo}): quedó para revisar.`, db)
    return
  }
  for (const f of datos.filas ?? []) {
    const r = await db.execute(`UPDATE vinculos_online SET nombre_externo = ?, sku = ?, codigo = ?, url = ?, stock_online = ?, precio_online = ?, estado_online = ?, es_full = ?, actualizado_en = ?
      WHERE conector = ? AND externo = ? AND variante = ?`,
      [f.nombre, f.sku, f.codigo, f.url, f.stock, f.precio, f.estado, f.full ? 1 : 0, ahora, c.tipo, f.externo, f.variante]) as { rowsAffected?: number }
    // Una variante o publicación nueva: queda para revisar (se vincula desde Conectores).
    if (!r?.rowsAffected) {
      await db.execute(`INSERT OR IGNORE INTO vinculos_online (conector, externo, variante, nombre_externo, sku, codigo, url, estado, motivo, es_full, stock_online, precio_online, estado_online, creado_en, actualizado_en)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'revisar', 'nuevo', ?, ?, ?, ?, ?, ?)`,
        [c.tipo, f.externo, f.variante, f.nombre, f.sku, f.codigo, f.url, f.full ? 1 : 0, f.stock, f.precio, f.estado, ahora, ahora])
    }
  }
}

export interface ResultadoVuelta { ordenes: number; productos: number; cola: ResultadoCola | null; sinConexion: boolean }

/** Lo que llegó de un conector. */
async function procesarEventos(c: Conector, res: ResultadoVuelta) {
  const db = await getDb()
  const eventos = await eventosPendientes(c.tipo)
  const confirmar: { id: number; version: string }[] = []
  for (const e of eventos) {
    try {
      if (e.recurso === 'orden') {
        if (c.opciones.ventas) {
          const r = await registrarOrden(c, e.datos as OrdenOnline)
          if (r === 'registrada' || r === 'devuelta') res.ordenes++
        }
      } else if (e.recurso === 'producto') {
        await actualizarDesdeOnline(c, e.externo, e.datos as { filas?: FilaCatalogo[]; borrado?: boolean })
        res.productos++
      } else if (e.recurso === 'cuenta' && (e.datos as { desconectado?: boolean })?.desconectado) {
        await guardarConector(c.tipo, { estado: 'desconectado' })
        await anotar(c.tipo, 'error', `Se desinstaló Velora en ${NOMBRE_CONECTOR[c.tipo]}: el conector quedó desconectado. Volvé a conectarlo para seguir sincronizando.`, db)
      }
      confirmar.push({ id: e.id, version: e.version })
      fallas.delete(e.id)
    } catch (err) {
      const n = (fallas.get(e.id) ?? 0) + 1
      fallas.set(e.id, n)
      const msj = err instanceof Error ? err.message : String(err)
      console.error('conectores: evento', e, err)
      // Uno que falla siempre no frena a los demás: después de varias vueltas se deja y se avisa.
      if (n >= MAX_FALLAS) {
        await anotar(c.tipo, 'error', `No se pudo registrar ${e.recurso === 'orden' ? `la orden #${(e.datos as OrdenOnline)?.numero ?? e.externo}` : `el cambio de ${e.externo}`}: ${msj}. Revisala a mano.`, db)
        confirmar.push({ id: e.id, version: e.version })
        fallas.delete(e.id)
      }
    }
  }
  await confirmarEventos(confirmar)
  if (eventos.length) await guardarConector(c.tipo, { ultimaSync: new Date().toISOString() })
}

let enCurso: Promise<ResultadoVuelta> | null = null

/** Una vuelta completa (no corre dos a la vez). */
export function vueltaConectores(): Promise<ResultadoVuelta> {
  enCurso ??= (async () => {
    const res: ResultadoVuelta = { ordenes: 0, productos: 0, cola: null, sinConexion: false }
    const db = await getDb()
    for (const c of await leerConectores()) {
      if (c.estado !== 'activo' || !await procesaEstaPc(c, db)) continue
      try { await procesarEventos(c, res) } catch (e) {
        if (e instanceof ErrorConector && e.codigo === 'sin_conexion') { res.sinConexion = true; break }
        console.error('conectores: eventos', c.tipo, e)
      }
    }
    if (!res.sinConexion) {
      res.cola = await procesarCola()
      res.sinConexion = res.cola.sinConexion
    }
    return res
  })().finally(() => { enCurso = null })
  return enCurso
}

/** ¿Hay algún conector activo que procese esta PC? (para no consultar de más) */
export async function hayConectorEnEstaPc(): Promise<boolean> {
  const db = await getDb()
  for (const c of await leerConectores()) if (c.estado === 'activo' && await procesaEstaPc(c, db)) return true
  return false
}
