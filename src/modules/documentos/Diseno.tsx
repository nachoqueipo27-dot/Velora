import { useEffect, useState } from 'react'
import { cn } from '../../lib/utils'
import { toast } from '../../store/toastStore'
import { useEdicion } from '../../lib/permisos'
import { useConfigStore, type BloqueConfig } from '../../store/configStore'
import { useNavigationStore } from '../../store/navigationStore'
import { useNegocioStore } from '../../store/negocioStore'
import { COLORES_DOC, DOCS_DISENO, guardarDiseno, useDisenoDocs, colorHex, type DisenoDocs, type DocDiseno } from '../../lib/documentos/diseno'
import { ejemploDe } from '../../lib/documentos/ejemplo'
import { generarYAbrirPDF } from '../../lib/pdf/generarPDF'
import { ListaBloques } from '../configuracion/components/ListaBloques'
import { Boton, campo, panel } from '../../components/ui/kit'
import { VistaPDF } from './comun'

// Documentos → Diseño (Documentos.dc.html, vista "diseno"). Reemplaza al Editor de PDFs de
// Configuración: sus partes (bloques) siguen guardadas en configuracion_pdf y se editan acá, debajo.
// La vista previa es en vivo, con el generador real y datos de ejemplo.

const TIPOS_PDF = ['encabezado', 'datos_negocio', 'cliente', 'fecha', 'items', 'totales', 'separador', 'texto_libre', 'pie_pagina', 'espacio_en_blanco']
const CON_BLOQUES: DocDiseno[] = ['presupuesto', 'remito', 'recibo']

export const Diseno = () => {
  const ed = useEdicion('documentos')
  const guardado = useDisenoDocs(s => s.diseno)
  const negocio = useNegocioStore(s => s.datos)
  const { pdfs, guardarPDF } = useConfigStore()
  const [doc, setDoc] = useState<DocDiseno>('presupuesto')
  const [d, setD] = useState<DisenoDocs>(guardado)
  const [bloques, setBloques] = useState<BloqueConfig[]>([])
  const [guardando, setGuardando] = useState(false)
  useEffect(() => { setD(guardado) }, [guardado])
  useEffect(() => { setBloques(pdfs[doc] ?? []) }, [doc, pdfs])
  const factura = doc === 'factura'
  const cambiar = (c: Partial<DisenoDocs>) => setD(x => ({ ...x, ...c }))
  const guardar = async () => {
    setGuardando(true)
    try {
      await guardarDiseno(d)
      if (CON_BLOQUES.includes(doc)) await guardarPDF(doc, bloques)
      toast.success('Guardado: vale para los documentos nuevos')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar') } finally { setGuardando(false) }
  }
  const prueba = async () => {
    const ok = await generarYAbrirPDF(await ejemploDe(doc, d), `prueba-${doc}.pdf`)
    if (!ok) toast.error('No se pudo abrir la prueba')
  }
  const etiqueta = 'flex flex-col gap-1.5 text-[13px] font-medium'
  return (
    <div className="flex flex-wrap items-start gap-4">
      <section aria-label="Diseño" className={cn(panel, 'flex min-w-0 max-w-[460px] flex-[1_1_380px] flex-col gap-3.5 p-5')}>
        <label className={etiqueta}>Documento
          <select value={doc} onChange={e => setDoc(e.target.value as DocDiseno)} className={cn(campo, 'font-normal')}>{DOCS_DISENO.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
        </label>
        <div className={etiqueta}>Logo
          <div className="flex items-center gap-3 rounded-tarjeta border border-dashed border-borde-fuerte px-3 py-2.5">
            <span className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-[12px] font-bold text-superficie" style={{ backgroundColor: colorHex(d.color) }}>
              {negocio.logo ? <img src={negocio.logo} alt="" className="h-full w-full object-contain bg-superficie" /> : (negocio.nombreNegocio || 'V').slice(0, 2).toUpperCase()}
            </span>
            <span className="flex-1 font-normal text-texto-2">{negocio.logo ? 'El logo de Datos del negocio' : 'Sin logo'}</span>
            <button type="button" onClick={() => useNavigationStore.getState().pedir({ modulo: 'configuracion', seccion: 'negocio' })} className="h-8 rounded-full border border-borde-fuerte px-3 text-[12.5px] font-normal">Cambiar</button>
          </div>
        </div>
        <label className={etiqueta}>Color principal
          <select value={d.color} onChange={e => cambiar({ color: e.target.value as DisenoDocs['color'] })} className={cn(campo, 'font-normal')} disabled={'disabled' in ed}>
            {COLORES_DOC.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </label>
        <label className={etiqueta}>Validez del presupuesto
          <select value={d.validezDias} onChange={e => cambiar({ validezDias: Number(e.target.value) })} className={cn(campo, 'font-normal')} disabled={'disabled' in ed}>
            {[...new Set([7, 10, 15, 30, 60, d.validezDias])].sort((a, b) => a - b).map(n => <option key={n} value={n}>{n} días</option>)}
          </select>
        </label>
        <label className={etiqueta}>Texto al pie
          <textarea rows={3} value={d.pie[doc] ?? ''} onChange={e => cambiar({ pie: { ...d.pie, [doc]: e.target.value } })} maxLength={400}
            placeholder={factura ? 'Por ejemplo: «Gracias por tu compra»' : 'Por ejemplo: «Precios sujetos a cambios sin previo aviso»'} className={cn(campo, 'h-auto resize-none py-2.5 font-normal')} disabled={'disabled' in ed} />
        </label>
        <div className="flex flex-col gap-2 text-[13.5px]">
          <label className="flex items-center gap-2.5"><input type="checkbox" className="h-4 w-4 accent-acento" checked={factura || d.mostrarCuit} disabled={factura || 'disabled' in ed} onChange={e => cambiar({ mostrarCuit: e.target.checked })} />Mostrar CUIT y condición de IVA</label>
          <label className="flex items-center gap-2.5"><input type="checkbox" className="h-4 w-4 accent-acento" checked={d.qrResenas} disabled={'disabled' in ed} onChange={e => cambiar({ qrResenas: e.target.checked })} />Mostrar QR para reseñas</label>
          <label className="flex items-center gap-2.5"><input type="checkbox" className="h-4 w-4 accent-acento" checked={d.firma} disabled={'disabled' in ed} onChange={e => cambiar({ firma: e.target.checked })} />Línea para la firma del cliente</label>
        </div>
        {d.qrResenas && !negocio.linkResenas?.trim() && <p className="text-[12px] text-alerta">Falta el link de reseñas de Google en Configuración → Datos del negocio: sin él no sale el QR.</p>}
        {factura && <p className="rounded-control bg-superficie-suave px-3 py-2 text-[12px] text-texto-2">En la factura, ARCA exige el CAE, el QR, el CUIT y la condición de IVA: van siempre y no se pueden apagar.</p>}
        <div className="flex gap-2">
          <Boton principal className="h-[42px] flex-1" onClick={() => void guardar()} disabled={guardando || 'disabled' in ed} title={ed.title}>Guardar</Boton>
          <Boton className="h-[42px]" onClick={() => void prueba()}>Imprimir una prueba</Boton>
        </div>
        <p className="text-[12px] text-texto-3">Los datos del comercio salen de Configuración. Los cambios valen para los documentos nuevos. En la factura, ARCA exige algunos datos que no se pueden sacar.</p>
        {CON_BLOQUES.includes(doc) && (
          <div className="flex flex-col gap-2 border-t border-borde pt-3">
            <span className="text-[13px] font-medium">Partes del documento</span>
            <p className="text-[12px] text-texto-3">Las del viejo Editor de PDFs: prendé o apagá cada una con el ojo y arrastrala para moverla. Se guardan con «Guardar».</p>
            <ListaBloques bloques={bloques} onChange={setBloques} tiposDisponibles={TIPOS_PDF} />
          </div>
        )}
      </section>
      <section aria-label="Vista previa" className="flex min-w-0 flex-[999_1_480px] flex-col items-center gap-2.5">
        <VistaPDF className="max-w-[560px]" espera={400} clave={JSON.stringify([doc, d])} armar={() => ejemploDe(doc, d)} />
        <span className="text-[12px] text-texto-3">Vista previa con datos de ejemplo</span>
      </section>
    </div>
  )
}
