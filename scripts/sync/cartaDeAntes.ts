// Una carta como la dejaba la versión anterior (4.0, sin editor), para probar-carta-editor.ts: los datos en la
// base y lo que mandaba esa versión a Supabase (cartaDeAntes.json, sacado corriendo `capturar` sobre el código
// de antes del 61). Con los dos se prueba que pasar al editor no pierde ni cambia nada de lo publicado.
import type { BaseNode } from './baseNode'

const FECHA = '2026-11-01T12:00:00.000Z'
export const FOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const diaCarta = () => { const d = new Date(Date.now() - 5 * 3_600_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

export async function sembrar(db: BaseNode, catalogo: boolean): Promise<void> {
  const id = async (sql: string, p: unknown[] = []) => Number((await db.execute(sql, p)).lastInsertId)
  const cat = async (nombre: string, enCatalogo: number, enCarta: number, turnos: string[] | null, estacion: string) => {
    const i = await id('INSERT INTO categorias (nombre, en_catalogo, en_carta, turnos_carta, creado_en) VALUES (?, ?, ?, ?, ?)', [nombre, enCatalogo, enCarta, turnos && JSON.stringify(turnos), FECHA])
    await db.execute('UPDATE categorias SET uid = ? WHERE id = ?', [`cat-${nombre}`.replace(/ /g, '-'), i])
    estaciones[String(i)] = estacion
    return i
  }
  const prod = async (nombre: string, categoria: number | null, extra: Record<string, unknown> = {}) => {
    const i = await id(`INSERT INTO productos (nombre, tipo, precio, precio_costo, stock, stock_minimo, creado_en, actualizado_en, unidad_medida, categoria_id)
      VALUES (?, 'simple', 100000, 0, 10, 1, ?, ?, 'unidad', ?)`, [nombre, FECHA, FECHA, categoria])
    for (const [k, v] of Object.entries({ uid: `prod-${nombre}`.replace(/ /g, '-'), ...extra })) await db.execute(`UPDATE productos SET ${k} = ? WHERE id = ?`, [v, i])
    return i
  }
  const estaciones: Record<string, string> = {}
  const platos = await cat('Platos', 0, 1, null, 'cocina')
  const bebidas = await cat('Bebidas', 1, 1, ['Noche'], 'barra')
  const entradas = await cat('entradas', 0, 1, ['Mediodía', 'Noche'], 'cocina')
  const ropa = await cat('Ropa', 1, 0, null, 'cocina')
  const mila = await prod('Milanesa', platos, { precio: 1800000, nombre_en: 'Schnitzel', descripcion: 'Con papas', descripcion_en: 'With fries', sugerido_hoy: 2, sugerido_fecha: diaCarta(), imagen: FOTO })
  const bife = await prod('Bife de chorizo', platos, { precio: 2800050, descripcion_online: 'A la parrilla', descripcion: 'interna', etiquetas_online: JSON.stringify({ sin_tacc: true, veggie: false, sin_lactosa: true }), agotado_carta: 1 })
  await prod('Asado sacado', platos, { en_carta: 0 })
  await prod('Cerveza', bebidas, { sugerido_hoy: 1, sugerido_fecha: diaCarta() })
  await prod('Agua', bebidas, { etiquetas_online: JSON.stringify({ sin_tacc: true, veggie: true, sin_lactosa: true }) })
  await prod('Empanada', entradas, { sugerido_hoy: 3, sugerido_fecha: '2020-01-01' })
  await prod('Remera', ropa)
  await prod('Suelto', null)
  const grupo = async (uid: string, nombre: string, tipo: string, min: number, max: number, orden: number, ops: [string, number, number][]) => {
    const g = await id('INSERT INTO opciones_grupos (nombre, nombre_en, tipo, minimo, maximo, orden, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [nombre, orden ? null : 'Doneness', tipo, min, max, orden, FECHA, FECHA])
    await db.execute('UPDATE opciones_grupos SET uid = ? WHERE id = ?', [uid, g])
    for (const [i, [n, precio, agotado]] of ops.entries()) {
      const o = await id('INSERT INTO opciones (grupo_id, nombre, precio, orden, agotado) VALUES (?, ?, ?, ?, ?)', [g, n, precio, i, agotado])
      await db.execute('UPDATE opciones SET uid = ? WHERE id = ?', [`${uid}-${i}`, o])
    }
    return g
  }
  const punto = await grupo('grupo-punto', 'Punto', 'elegir', 1, 1, 0, [['Jugoso', 0, 0], ['Cocido', 0, 1]])
  const extras = await grupo('grupo-extras', 'Agregados', 'agregar', 0, 2, 1, [['Huevo', 90000, 0], ['Panceta', 140000, 0], ['Queso', 80000, 0]])
  const sacar = await grupo('grupo-sacar', 'Sacale', 'sacar', 0, 5, 2, [['Sin sal', 0, 0]])
  await grupo('grupo-suelto', 'Nadie lo usa', 'elegir', 0, 1, 3, [['X', 0, 0]])
  for (const [p, g, o] of [[bife, punto, 0], [bife, extras, 1], [mila, extras, 0], [mila, sacar, 1]]) await db.execute('INSERT INTO producto_opciones_grupos (producto_id, grupo_id, orden) VALUES (?, ?, ?)', [p, g, o])
  const huella = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(FOTO))).slice(0, 16), b => b.toString(16).padStart(2, '0')).join('')
  await db.execute('INSERT INTO fotos_online (producto_id, huella, url, subida_en) VALUES (?, ?, ?, ?)', [mila, huella, 'https://ejemplo/mila.webp', FECHA])

  const poner = (clave: string, v: unknown) => db.execute('INSERT OR REPLACE INTO configuracion (clave, valor) VALUES (?, ?)', [clave, JSON.stringify(v)])
  await poner('gastronomia', { modos: ['salon'], categorias: estaciones })
  await poner('catalogo_online', { activo: catalogo })
  await poner('carta_online', {
    activa: true, porHorario: true, local: { slug: 'prueba', carta_activa: true, carta_config: { pedidos: { ingles: true } } },
    turnos: [{ nombre: 'Mediodía', dias: [1, 2, 3, 4, 5], desde: '12:00', hasta: '16:00' }, { nombre: 'Noche', dias: [5, 6], desde: '20:00', hasta: '01:00' }],
  })
}

/** Los pedidos a Supabase, en orden (sin la licencia ni el id de la PC). */
export function espiar(): { funcion: string; cuerpo: Record<string, any> }[] {
  const pedidos: { funcion: string; cuerpo: Record<string, any> }[] = []
  ;(globalThis as any).fetch = async (url: string, init?: { body?: string }) => {
    const cuerpo = JSON.parse(init?.body ?? '{}')
    const { token: _t, equipo: _e, id_equipo: _i, version: _v, clave: _c, ...limpio } = cuerpo
    pedidos.push({ funcion: String(url).split('/').pop()!, cuerpo: limpio })
    return { json: async () => ({ ok: true }) }
  }
  return pedidos
}

/** Lo publicado, por partes: categorías, platos, opciones y lo agotado (cada lista ordenada por uid, salvo las categorías). */
export function resumir(pedidos: { funcion: string; cuerpo: Record<string, any> }[]) {
  const ult = (campo: string) => [...pedidos].reverse().find(p => campo in p.cuerpo)?.cuerpo[campo]
  const porUid = (l: { uid: string }[]) => [...(l ?? [])].sort((a, b) => a.uid.localeCompare(b.uid))
  const ag = [...pedidos].reverse().find(p => p.cuerpo.accion === 'agotados')?.cuerpo
  return {
    categorias: ult('categorias'), productos: porUid([...pedidos].reverse().find(p => p.funcion === 'catalogo-pc' && p.cuerpo.productos)?.cuerpo.productos), mod_grupos: ult('mod_grupos'), mod_opciones: porUid(ult('mod_opciones')),
    agotados: { productos: [...(ag?.productos ?? [])].sort(), opciones: [...(ag?.opciones ?? [])].sort() },
  }
}
