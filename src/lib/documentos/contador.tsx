import * as XLSX from 'xlsx'
import { getDb } from '../../db'
import { formatearPesos } from '../dinero'
import { armarZip, type ArchivoZip } from '../zip'
import { mapComprobante } from '../arca/emitir'
import { libroIvaVentas } from '../arca/libroIva'
import { tipoCbte } from '../arca/tipos'
import { PDFTabla } from '../pdf/documentos/PDFTabla'
import { ETIQUETA_FORMA } from '../../types/pos'
import { armarDocumento, bytesDe, negocioPDF } from './generar'
import { nombreSeguro } from './archivos'

// Para el contador (42b): todo el mes en un ZIP con carpetas y un LEEME.txt. Se puede armar con
// todos los locales juntos, una carpeta por local o un solo local.

export interface QueIncluir { facturas: boolean; libroIva: boolean; ventas: boolean; gastos: boolean; cierres: boolean; recibos: boolean }
export const INCLUIR_FABRICA: QueIncluir = { facturas: true, libroIva: true, ventas: true, gastos: true, cierres: false, recibos: false }
export type ModoLocales = 'todos' | 'por_local' | string

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
export const nombreMes = (mes: string) => `${MESES[Number(mes.slice(5, 7)) - 1]} ${mes.slice(0, 4)}`
export const nombreZip = (mes: string) => `${['velora', MESES[Number(mes.slice(5, 7)) - 1], mes.slice(0, 4)].join('-')}.zip`
const $ = (c: number) => formatearPesos(c)

function xlsx(hojas: { nombre: string; filas: (string | number)[][] }[]): Uint8Array {
  const wb = XLSX.utils.book_new()
  for (const h of hojas) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(h.filas), h.nombre.slice(0, 31))
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer)
}

/** Un grupo (todos juntos o un local): sus archivos, con la carpeta adelante. */
async function archivosDe(mes: string, localId: string | null, carpeta: string, inc: QueIncluir, avisar: (t: string) => void): Promise<{ archivos: ArchivoZip[]; resumen: string[] }> {
  const db = await getDb()
  const pre = carpeta ? `${carpeta}/` : ''
  const loc = (col = 'local_id') => (localId ? ` AND ${col} = '${localId.replace(/'/g, "''")}'` : '')
  const archivos: ArchivoZip[] = []
  const resumen: string[] = []

  const cs = (await db.select<any[]>(`SELECT * FROM comprobantes_arca WHERE estado = 'autorizado' AND substr(fecha, 1, 6) = ?${loc()} ORDER BY tipo_cbte, pto_vta, numero`, [mes.replace('-', '')]))
    .map(mapComprobante)
  if (inc.facturas) {
    let f = 0, n = 0
    for (const c of cs) {
      avisar(`Facturas: ${f + n + 1} de ${cs.length}`)
      const a = await armarDocumento('factura', c.id)
      if (!a) continue
      const nc = tipoCbte(c.tipoCbte)?.familia === 'nc'
      archivos.push({ ruta: `${pre}${nc ? 'notas-de-credito' : 'facturas'}/${a.archivo}`, datos: await bytesDe(a.elemento) })
      if (nc) n++; else f++
    }
    resumen.push(`${pre}facturas/: ${f} PDF`, `${pre}notas-de-credito/: ${n} PDF`)
  }
  if (inc.libroIva) {
    const l = libroIvaVentas(cs)
    const base = `LIBRO_IVA_DIGITAL_VENTAS_${mes.replace('-', '')}`
    archivos.push({ ruta: `${pre}libro-iva-digital/${base}_CBTE.txt`, datos: l.comprobantes }, { ruta: `${pre}libro-iva-digital/${base}_ALICUOTAS.txt`, datos: l.alicuotas })
    resumen.push(`${pre}libro-iva-digital/: 2 archivos TXT (${l.cantidad} comprobantes A, B o M)`)
  }
  if (inc.ventas) {
    avisar('Resumen de ventas')
    const filas = await db.select<{ dia: string; forma: string; t: number }[]>(
      `SELECT substr(fecha, 1, 10) AS dia, forma_pago AS forma, SUM(monto) AS t FROM cobros_caja WHERE substr(fecha, 1, 7) = ?${loc()} GROUP BY dia, forma ORDER BY dia`, [mes])
    const formas = [...new Set(filas.map(f => f.forma))]
    const dias = [...new Set(filas.map(f => f.dia))]
    const tabla: (string | number)[][] = [['Día', ...formas.map(f => ETIQUETA_FORMA[f] ?? f), 'Total']]
    for (const d of dias) {
      const de = filas.filter(f => f.dia === d)
      tabla.push([d.split('-').reverse().join('/'), ...formas.map(f => (de.find(x => x.forma === f)?.t ?? 0) / 100), de.reduce((t, x) => t + x.t, 0) / 100])
    }
    tabla.push(['Total', ...formas.map(f => filas.filter(x => x.forma === f).reduce((t, x) => t + x.t, 0) / 100), filas.reduce((t, x) => t + x.t, 0) / 100])
    archivos.push({ ruta: `${pre}resumen-ventas.xlsx`, datos: xlsx([{ nombre: 'Ventas por día', filas: tabla }]) })
    resumen.push(`${pre}resumen-ventas.xlsx: por día y medio de pago (en pesos)`)
  }
  if (inc.gastos) {
    const g = await db.select<any[]>(`SELECT fecha, categoria, descripcion, monto, comprobante FROM gastos_operativos WHERE substr(fecha, 1, 7) = ?${loc()} ORDER BY fecha`, [mes])
    archivos.push({ ruta: `${pre}gastos/gastos.xlsx`, datos: xlsx([{ nombre: 'Gastos', filas: [['Fecha', 'Categoría', 'Descripción', 'Importe', 'Comprobante'], ...g.map(x => [String(x.fecha).slice(0, 10).split('-').reverse().join('/'), x.categoria, x.descripcion ?? '', x.monto / 100, x.comprobante ?? ''])] }]) })
    // Las fotos de los comprobantes que estén guardadas en la PC (adjuntos de gastos).
    let fotos = 0
    try {
      const { readFile } = await import('@tauri-apps/plugin-fs')
      const { rutaAbsoluta } = await import('../adjuntos')
      for (const a of await db.select<any[]>(`SELECT a.* FROM adjuntos a JOIN gastos_operativos x ON x.id = a.entidad_id WHERE a.entidad = 'gasto' AND substr(x.fecha, 1, 7) = ?`, [mes])) {
        archivos.push({ ruta: `${pre}gastos/fotos/${a.id}-${nombreSeguro(a.nombre)}`, datos: await readFile(await rutaAbsoluta({ id: a.id, entidad: a.entidad, entidadId: a.entidad_id, ruta: a.ruta, nombre: a.nombre, tipo: a.tipo, creadoEn: a.creado_en } as never)) })
        fotos++
      }
    } catch (e) { console.error('contador: fotos de gastos', e) }
    resumen.push(`${pre}gastos/: 1 planilla (${g.length} gastos) y ${fotos} foto${fotos === 1 ? '' : 's'}`)
  }
  if (inc.cierres) {
    const c = await db.select<any[]>(`SELECT * FROM cierres_caja WHERE substr(fecha, 1, 7) = ?${loc()} ORDER BY fecha`, [mes])
    const filas = c.map(x => [String(x.fecha).split('-').reverse().join('/'), $(x.total_efectivo ?? 0), $(x.total_transferencia ?? 0), $(x.total_tarjeta ?? 0),
      $(x.total_ingresos ?? 0), $(x.total_gastos ?? 0), x.diferencia_efectivo ? $(x.diferencia_efectivo) : '—', x.contado_por ?? ''])
    const el = <PDFTabla negocio={negocioPDF()} titulo="CIERRES DE CAJA" subtitulo={nombreMes(mes)} filas={filas}
      columnas={[{ titulo: 'Día', ancho: 1 }, { titulo: 'Efectivo', ancho: 1.2, derecha: true }, { titulo: 'Transferencia', ancho: 1.2, derecha: true }, { titulo: 'Tarjeta', ancho: 1.2, derecha: true },
        { titulo: 'Ingresos', ancho: 1.2, derecha: true }, { titulo: 'Gastos', ancho: 1.2, derecha: true }, { titulo: 'Diferencia', ancho: 1.2, derecha: true }, { titulo: 'Contó', ancho: 1.4 }]} />
    archivos.push({ ruta: `${pre}cierres-de-caja.pdf`, datos: await bytesDe(el) })
    resumen.push(`${pre}cierres-de-caja.pdf: ${c.length} cierres`)
  }
  if (inc.recibos) {
    const sueltos = await db.select<{ id: number }[]>(`SELECT id FROM documentos_sueltos WHERE tipo IN ('recibo', 'remito') AND anulado = 0 AND substr(fecha, 1, 7) = ?${loc()}`, [mes])
    const deuda = await db.select<{ id: number }[]>(`SELECT cd.cobro_caja_id AS id FROM cobros_deuda cd JOIN cobros_caja c ON c.id = cd.cobro_caja_id WHERE substr(cd.fecha, 1, 7) = ?${loc('c.local_id')}`, [mes])
    let n = 0
    for (const s of sueltos) { const a = await armarDocumento('suelto', s.id); if (a) { archivos.push({ ruta: `${pre}recibos-y-remitos/${a.archivo}`, datos: await bytesDe(a.elemento) }); n++ } }
    for (const r of deuda) { const a = await armarDocumento('recibo', r.id); if (a) { archivos.push({ ruta: `${pre}recibos-y-remitos/${a.archivo}`, datos: await bytesDe(a.elemento) }); n++ } }
    resumen.push(`${pre}recibos-y-remitos/: ${n} PDF`)
  }
  return { archivos, resumen }
}

/** Arma el ZIP del mes. `locales`: [{ id, nombre }] de la licencia (vacío con 1 PC). */
export async function armarZipContador(mes: string, modo: ModoLocales, inc: QueIncluir, locales: { id: string; nombre: string }[], avisar: (t: string) => void = () => {}): Promise<{ bytes: Uint8Array; nombre: string; resumen: string[] }> {
  const grupos: { localId: string | null; carpeta: string }[] =
    modo === 'todos' || !locales.length ? [{ localId: null, carpeta: '' }]
    : modo === 'por_local' ? locales.map(l => ({ localId: l.id, carpeta: nombreSeguro(l.nombre) }))
    : [{ localId: modo, carpeta: '' }]
  const archivos: ArchivoZip[] = []
  const resumen: string[] = []
  for (const g of grupos) {
    const r = await archivosDe(mes, g.localId, g.carpeta, inc, avisar)
    archivos.push(...r.archivos)
    resumen.push(...r.resumen)
  }
  const negocio = negocioPDF().nombre
  const local = modo !== 'todos' && modo !== 'por_local' ? locales.find(l => l.id === modo)?.nombre : null
  const leeme = [
    `${negocio} — ${nombreMes(mes)}${local ? ` — ${local}` : ''}`,
    `Armado con Velora el ${new Date().toLocaleString('es-AR')}.`,
    '',
    'Qué hay en cada carpeta:',
    ...resumen.map(r => `  · ${r}`),
    '',
    'Los importes de las planillas están en pesos. Las facturas y notas de crédito son las autorizadas por ARCA en el mes.',
    'El Libro IVA Digital tiene los comprobantes A, B y M (los C no van en el libro).',
  ].join('\r\n')
  archivos.push({ ruta: 'LEEME.txt', datos: leeme })
  return { bytes: armarZip(archivos), nombre: nombreZip(mes), resumen }
}

// ── El contador (nombre y WhatsApp) y el último envío ─────────────────────────

const CLAVE = 'documentos_contador'
export interface Contador { nombre: string; telefono: string; ultimo: { mes: string; fecha: string } | null }

export async function leerContador(): Promise<Contador> {
  const db = await getDb()
  const [f] = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE])
  try { return { nombre: '', telefono: '', ultimo: null, ...(f ? JSON.parse(f.valor) : {}) } } catch { return { nombre: '', telefono: '', ultimo: null } }
}

export async function guardarContador(c: Contador): Promise<void> {
  const db = await getDb()
  await db.execute('INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor', [CLAVE, JSON.stringify(c)])
}
