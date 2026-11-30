import { create } from 'zustand'
import { getDb } from '../../db'
import { tokens } from '../tokens'
import { exigirEditar } from '../permisos'

// Diseño de los documentos (42b, Documentos → Diseño). Vive en `configuracion`, clave
// documentos_diseno (JSON), en cada PC (se copia con "Copiar la configuración"). Lo leen el
// encabezado y el pie de los PDF (lib/pdf/componentes). Los bloques del viejo Editor de PDFs
// (configuracion_pdf) siguen guardados y se editan en la misma pantalla.
// En la factura, lo que exige ARCA (CAE, QR, CUIT y condición de IVA) no depende de esto.

export type DocDiseno = 'presupuesto' | 'remito' | 'recibo' | 'ot' | 'factura' | 'suelto'
export const DOCS_DISENO: { id: DocDiseno; label: string }[] = [
  { id: 'presupuesto', label: 'Presupuesto' }, { id: 'remito', label: 'Remito' }, { id: 'recibo', label: 'Recibo' },
  { id: 'ot', label: 'Orden de trabajo' }, { id: 'factura', label: 'Factura (A4)' }, { id: 'suelto', label: 'Constancias y notas' },
]

export type ColorDoc = 'terracota' | 'negro' | 'azul' | 'verde'
export const COLORES_DOC: { id: ColorDoc; label: string; hex: string }[] = [
  { id: 'terracota', label: 'Terracota', hex: tokens.marca.terracota },
  { id: 'negro', label: 'Negro', hex: tokens.colores.texto },
  { id: 'azul', label: 'Azul', hex: tokens.colores.info },
  { id: 'verde', label: 'Verde', hex: tokens.colores.ok },
]

export interface DisenoDocs {
  color: ColorDoc
  /** Días de validez de los presupuestos nuevos. */
  validezDias: number
  /** Texto al pie de cada documento. */
  pie: Record<DocDiseno, string>
  /** CUIT y condición de IVA debajo del nombre del comercio (en la factura van siempre). */
  mostrarCuit: boolean
  /** QR con el link de reseñas de Google (Datos del negocio), al pie. */
  qrResenas: boolean
  /** Línea para la firma del cliente. */
  firma: boolean
}

export const DISENO_FABRICA: DisenoDocs = {
  color: 'negro', validezDias: 7,
  pie: { presupuesto: 'Precios sujetos a modificación sin previo aviso.', remito: '', recibo: '', ot: '', factura: '', suelto: '' },
  mostrarCuit: true, qrResenas: false, firma: false,
}

export const CLAVE_DISENO = 'documentos_diseno'

/** Lo que el encabezado necesita y no está en Datos del negocio: CUIT y condición (de Facturación). */
export interface FiscalEncabezado { cuit: string; condicion: string }

export const colorHex = (c: ColorDoc) => COLORES_DOC.find(x => x.id === c)?.hex ?? tokens.colores.texto

export const useDisenoDocs = create<{ diseno: DisenoDocs; fiscal: FiscalEncabezado | null; resenas: string | null; cargar: () => Promise<void> }>(set => ({
  diseno: DISENO_FABRICA,
  fiscal: null,
  resenas: null,
  cargar: async () => {
    const db = await getDb()
    const [f] = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE_DISENO])
    let d = DISENO_FABRICA
    try { if (f) { const g = JSON.parse(f.valor); d = { ...DISENO_FABRICA, ...g, pie: { ...DISENO_FABRICA.pie, ...(g.pie ?? {}) } } } } catch { /* queda el de fábrica */ }
    let fiscal: FiscalEncabezado | null = null
    try {
      const { leerFiscal } = await import('../arca/config')
      const { NOMBRE_CONDICION } = await import('../arca/tipos')
      const { formatoCuit } = await import('../arca/cuit')
      const x = await leerFiscal()
      if (x.cuit) fiscal = { cuit: formatoCuit(x.cuit), condicion: NOMBRE_CONDICION[x.condicion] ?? '' }
    } catch { /* sin datos fiscales */ }
    let resenas: string | null = null
    try {
      const { useNegocioStore } = await import('../../store/negocioStore')
      if (!useNegocioStore.getState().cargado) await useNegocioStore.getState().cargar()
      const link = useNegocioStore.getState().datos.linkResenas ?? ''
      if (link.trim()) { const { linkResenas } = await import('../ticket/resenas'); resenas = linkResenas(link) }
    } catch { /* sin link */ }
    set({ diseno: d, fiscal, resenas })
  },
}))

export const disenoActual = () => useDisenoDocs.getState().diseno

export async function guardarDiseno(d: DisenoDocs): Promise<void> {
  exigirEditar('documentos')
  if (!Number.isInteger(d.validezDias) || d.validezDias < 1 || d.validezDias > 365) throw new Error('La validez tiene que ser de 1 a 365 días.')
  const db = await getDb()
  await db.execute('INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor', [CLAVE_DISENO, JSON.stringify(d)])
  await useDisenoDocs.getState().cargar()
}
