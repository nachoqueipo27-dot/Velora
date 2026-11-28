import { getDb } from '../../db'
import { ejecutarScript, entero, fechaSql, textoSql } from '../finanzas/sql'
import { exigirEditar } from '../permisos'
import { registrarActividad } from '../registrarActividad'
import { useClientesStore } from '../../store/clientesStore'
import { useProveedoresStore } from '../../store/proveedoresStore'
import { columnas, type Mapeo } from './campos'
import type { Tabla } from './leer'
import { ErrorValor, leerCantidad, leerCodigo, leerTexto, normalizar } from './valores'
import { LOTE, usuarioActual, type EstadoFila, type ResultadoImportacion } from './productos'

// Importar clientes y proveedores desde Excel (desde 3.4.0). Más simple que productos: solo se
// crean los que no existen (mismo DNI/CUIT o mismo nombre → se saltean). Una sola transacción,
// con su lote para deshacer.

export type TipoContacto = 'clientes' | 'proveedores'

export interface FilaContacto {
  numero: number
  estado: EstadoFila
  motivo: string
  datos: Record<string, string | number | null>
}

export interface AnalisisContactos {
  filas: FilaContacto[]
  nuevos: number
  saltea: number
  errores: number
}

const CAMPOS_TEXTO: Record<TipoContacto, string[]> = {
  clientes: ['telefono', 'email', 'direccion', 'categoria', 'notas'],
  proveedores: ['rubro', 'contacto', 'telefono', 'email', 'direccion', 'notas'],
}

const soloDigitos = (s: string) => s.replace(/\D/g, '')

export async function analizarContactos(tipo: TipoContacto, tabla: Tabla, mapeo: Mapeo): Promise<AnalisisContactos> {
  const db = await getDb()
  const col = columnas(mapeo)
  const celda = (f: Tabla['filas'][number], campo: string) => (col[campo] === undefined ? undefined : f.celdas[col[campo]])
  const existentes = tipo === 'clientes'
    ? await db.select<{ nombre: string; documento: string | null }[]>('SELECT nombre, documento FROM clientes')
    : await db.select<{ nombre: string; documento: string | null }[]>('SELECT nombre, NULL AS documento FROM proveedores')
  const nombres = new Set(existentes.map(e => normalizar(e.nombre)))
  const documentos = new Set(existentes.map(e => soloDigitos(e.documento ?? '')).filter(Boolean))

  const vistosNombre = new Map<string, number>()
  const vistosDoc = new Map<string, number>()
  const filas: FilaContacto[] = tabla.filas.map(f => {
    const fila: FilaContacto = { numero: f.numero, estado: 'nuevo', motivo: tipo === 'clientes' ? 'cliente nuevo' : 'proveedor nuevo', datos: {} }
    try {
      const apellido = tipo === 'clientes' ? leerTexto(celda(f, 'apellido'), 60) : null
      const nombre = [leerTexto(celda(f, 'nombre'), 120), apellido].filter(Boolean).join(' ').trim() || null
      fila.datos.nombre = nombre
      for (const c of CAMPOS_TEXTO[tipo]) fila.datos[c] = leerTexto(celda(f, c), c === 'notas' ? 500 : 160)
      if (tipo === 'clientes') fila.datos.documento = leerCodigo(celda(f, 'documento'))
      if (tipo === 'proveedores') {
        const plazo = leerCantidad(celda(f, 'plazo'), 'plazo')
        fila.datos.plazo = plazo === null ? 0 : Math.min(365, Math.round(plazo))
      }
      if (!nombre) throw new ErrorValor('sin nombre')
      const doc = soloDigitos(String(fila.datos.documento ?? ''))
      if (doc && vistosDoc.has(doc)) throw new ErrorValor(`DNI/CUIT ${fila.datos.documento} repetido en el archivo (fila ${vistosDoc.get(doc)})`)
      if (vistosNombre.has(normalizar(nombre)) && !doc) throw new ErrorValor(`«${nombre}» repetido en el archivo (fila ${vistosNombre.get(normalizar(nombre))})`)
      if (doc) vistosDoc.set(doc, f.numero)
      vistosNombre.set(normalizar(nombre), f.numero)
      if (doc && documentos.has(doc)) { fila.estado = 'saltea'; fila.motivo = `ya existe un cliente con el DNI/CUIT ${fila.datos.documento}` }
      else if (nombres.has(normalizar(nombre))) { fila.estado = 'saltea'; fila.motivo = `ya existe «${nombre}»` }
    } catch (e) {
      if (!(e instanceof ErrorValor)) throw e
      fila.estado = 'error'
      fila.motivo = e.message
    }
    return fila
  })
  return {
    filas,
    nuevos: filas.filter(f => f.estado === 'nuevo').length,
    saltea: filas.filter(f => f.estado === 'saltea').length,
    errores: filas.filter(f => f.estado === 'error').length,
  }
}

export async function importarContactos(tipo: TipoContacto, analisis: AnalisisContactos, archivo: string): Promise<ResultadoImportacion> {
  exigirEditar(tipo)
  const nuevos = analisis.filas.filter(f => f.estado === 'nuevo')
  if (!nuevos.length) throw new Error('No hay filas para importar.')
  const db = await getDb()
  const ahora = new Date().toISOString()
  const t = (f: FilaContacto, c: string) => textoSql((f.datos[c] as string | null) ?? null)
  const entidad = tipo === 'clientes' ? 'cliente' : 'proveedor'
  const s: string[] = [
    `INSERT INTO importaciones (tipo, archivo, creados, actualizados, salteados, usuario, creado_en)
     VALUES ('${tipo}', ${textoSql(archivo)}, ${nuevos.length}, 0, ${analisis.filas.length - nuevos.length}, ${textoSql(usuarioActual())}, ${fechaSql(ahora)});`,
  ]
  for (const f of nuevos) {
    s.push(tipo === 'clientes'
      ? `INSERT INTO clientes (nombre, telefono, email, direccion, categoria, notas, documento, creado_en, actualizado_en)
         VALUES (${t(f, 'nombre')}, ${t(f, 'telefono')}, ${t(f, 'email')}, ${t(f, 'direccion')}, ${textoSql((f.datos.categoria as string | null) || 'General')},
           ${t(f, 'notas')}, ${t(f, 'documento')}, ${fechaSql(ahora)}, ${fechaSql(ahora)});`
      : `INSERT INTO proveedores (nombre, rubro, contacto, telefono, email, direccion, notas, plazo_pago_dias, activo, creado_en, actualizado_en)
         VALUES (${t(f, 'nombre')}, ${textoSql((f.datos.rubro as string | null) ?? '')}, ${textoSql((f.datos.contacto as string | null) ?? '')},
           ${textoSql((f.datos.telefono as string | null) ?? '')}, ${textoSql((f.datos.email as string | null) ?? '')}, ${textoSql((f.datos.direccion as string | null) ?? '')},
           ${textoSql((f.datos.notas as string | null) ?? '')}, ${entero(f.datos.plazo as number, 'plazo')}, 1, ${fechaSql(ahora)}, ${fechaSql(ahora)});`,
    `INSERT INTO importaciones_items (importacion_id, entidad, entidad_id, accion) VALUES (${LOTE}, '${entidad}', last_insert_rowid(), 'creado');`)
  }
  await ejecutarScript(db, s)
  const lote = await db.select<{ id: number }[]>('SELECT MAX(id) AS id FROM importaciones')
  const r: ResultadoImportacion = { id: lote[0]?.id ?? 0, creados: nuevos.length, actualizados: 0, salteados: analisis.filas.length - nuevos.length }
  await registrarActividad({
    modulo: tipo === 'clientes' ? 'Clientes' : 'Proveedores', accion: `Importó ${tipo} desde Excel`, entidadTipo: 'importacion', entidadId: r.id,
    detalle: `${archivo}: ${r.creados} nuevos, ${r.salteados} salteados`,
  })
  if (tipo === 'clientes') await useClientesStore.getState().cargarClientes()
  else await useProveedoresStore.getState().cargarProveedores()
  return r
}
