import { useEffect, useState } from 'react'
import { cn } from '../../lib/utils'
import { toast } from '../../store/toastStore'
import { formatearPesos } from '../../lib/dinero'
import { useAlcanceStore } from '../../lib/alcance'
import { useNavigationStore } from '../../store/navigationStore'
import { armarDocumento, bytesDe, type DocArmado } from '../../lib/documentos/generar'
import { historialDoc, TEXTO_EVENTO, type EventoHistorial } from '../../lib/documentos/eventos'
import { guardarDocPDF, imprimirDoc, vaATicketera } from '../../lib/documentos/acciones'
import { completarMensaje, enviarDocumento, guardarModelo, modeloDe } from '../../lib/documentos/whatsapp'
import { mostrarEnCarpeta } from '../../lib/documentos/archivos'
import { mostrarTelefono } from '../../lib/whatsapp'
import type { DocEmitido } from '../../lib/documentos/emitidos'
import type { Comprobante } from '../../lib/arca/emitir'
import { BotonesNota } from '../punto-venta/NotaManual'
import { Boton, Dialogo, campo, panel } from '../../components/ui/kit'
import { Chip, VistaPDF } from './comun'

// Documentos → Ver un documento (Documentos.dc.html, vistas "ver" y "enviar"): la vista previa sale
// del generador real; los datos, "Imprimir en" (ticketera o A4), WhatsApp, PDF, nota de crédito
// (facturas autorizadas, con el permiso de devoluciones) y el historial (documentos_eventos).

const PLURAL: Record<string, string> = { factura: 'facturas', nc: 'notas de crédito', presupuesto: 'presupuestos', ot: 'órdenes de trabajo', remito: 'remitos', recibo: 'recibos', otros: 'documentos', ticket: 'tickets' }

export const VerDocumento = ({ doc, enviarAlAbrir, onCambio }: { doc: DocEmitido; enviarAlAbrir?: boolean; onCambio?: () => void }) => {
  const info = useAlcanceStore(s => s.info)
  const [destino, setDestino] = useState<'ticketera' | 'a4'>(vaATicketera(doc) ? 'ticketera' : 'a4')
  const [impresora, setImpresora] = useState<string | null>(null)
  const [historia, setHistoria] = useState<EventoHistorial[]>([])
  const [comprobante, setComprobante] = useState<Comprobante | null>(null)
  const [enviar, setEnviar] = useState(!!enviarAlAbrir)
  const [version, setVersion] = useState(0)
  const recargar = () => { void historialDoc(doc.tipo, doc.id).then(setHistoria); setVersion(v => v + 1); onCambio?.() }
  useEffect(() => {
    void historialDoc(doc.tipo, doc.id).then(setHistoria)
    void import('../../lib/ticket/config').then(m => m.ticketConfig()).then(c => setImpresora(c.impresora || null)).catch(() => {})
    if (doc.tipo === 'factura') void import('../../lib/arca/emitir').then(m => m.leerComprobante(doc.id)).then(setComprobante)
  }, [doc.tipo, doc.id])
  const local = info?.locales.find(l => l.id === doc.localId)?.nombre
  const datos: [string, string][] = [
    ['Para', doc.para], ...(doc.cuit ? [['CUIT', doc.cuit] as [string, string]] : []), ['Fecha', new Date(doc.fecha).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })],
    ...(local ? [['Local', local] as [string, string]] : []), ...(doc.importe !== null ? [['Importe', formatearPesos(doc.importe)] as [string, string]] : []),
    ...(comprobante?.cae ? [['CAE', comprobante.cae] as [string, string]] : []),
  ]
  const imprimir = async () => {
    const r = await imprimirDoc(doc, destino)
    if (r.ok) { toast.success('Listo'); recargar() } else toast.error(r.mensaje ?? 'No se pudo imprimir')
  }
  const historiaCompleta = [{ id: 0, evento: 'emitido' as const, detalle: null, usuario: null, fecha: doc.fecha, localId: null, caja: null }, ...historia.filter(h => h.evento !== 'emitido')]
  return (
    <div className="flex flex-wrap items-start gap-4">
      <section aria-label="Vista del documento" className="flex min-w-0 flex-[999_1_480px] justify-center rounded-[18px] bg-borde p-6">
        {doc.tipo === 'consentimiento' ? (
          <div className="flex min-h-[320px] flex-col items-center justify-center gap-3 text-center text-[14px] text-texto-2">
            El consentimiento firmado está guardado en la ficha del cliente.
            {doc.clienteId && <Boton onClick={() => useNavigationStore.getState().pedir({ modulo: 'clientes', seccion: 'ficha', id: doc.clienteId! })}>Abrir la ficha</Boton>}
          </div>
        ) : <VistaPDF className="max-w-[640px] bg-superficie" clave={`${doc.clave}:${version}`} armar={async () => (await armarDocumento(doc.tipo, doc.id))?.elemento ?? null} />}
      </section>
      <aside className="flex min-w-0 max-w-[380px] flex-[1_1_320px] flex-col gap-3">
        <section className={cn(panel, 'flex flex-col gap-2.5 p-[18px]')}>
          <div className="flex items-center justify-between gap-2"><span className="text-[18px] font-semibold">{doc.nombre}</span><Chip tono={doc.tono}>{doc.estado}</Chip></div>
          <span className="font-mono text-[13px] text-texto-2">{doc.numero}</span>
          {datos.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-2.5 border-t border-borde py-1 text-[13.5px]"><span className="text-texto-3">{k}</span><span className="text-right">{v}</span></div>
          ))}
        </section>
        {doc.tipo !== 'consentimiento' && (
          <section className={cn(panel, 'flex flex-col gap-2.5 p-[18px]')}>
            <label className="flex flex-col gap-1.5 text-[12.5px] text-texto-2">Imprimir en
              <select value={destino} onChange={e => setDestino(e.target.value as 'ticketera' | 'a4')} className={campo}>
                {vaATicketera(doc) && <option value="ticketera">{impresora ? `Ticketera (${impresora})` : 'Ticketera (la de Configuración → Ticket)'}</option>}
                <option value="a4">Hoja A4 (se abre el PDF para imprimir)</option>
              </select>
            </label>
            <Boton principal className="h-[42px]" onClick={() => void imprimir()}>Imprimir</Boton>
            <button type="button" onClick={() => setEnviar(true)} className="h-[42px] rounded-full border border-ok/30 bg-ok-suave text-[14px] text-ok">Enviar por WhatsApp</button>
            <Boton className="h-[42px]" onClick={() => void guardarDocPDF(doc).then(ok => { if (ok) { toast.success('PDF guardado'); recargar() } })}>Guardar como PDF</Boton>
            {comprobante && <div className="flex flex-wrap justify-center gap-2" data-ayuda="hacer-nota-credito"><BotonesNota c={comprobante} onListo={recargar} /></div>}
          </section>
        )}
        <section className={cn(panel, 'flex flex-col gap-2 p-[18px]')}>
          <h2 className="mb-0.5 text-[14.5px] font-semibold">Qué pasó con este documento</h2>
          {historiaCompleta.map(h => (
            <div key={`${h.id}-${h.fecha}`} className="flex gap-2.5 text-[13px]">
              <span className={cn('mt-[5px] h-2 w-2 shrink-0 rounded-full', h.evento === 'enviado_whatsapp' || h.evento === 'emitido' ? 'bg-ok' : 'bg-texto-3')} aria-hidden="true" />
              <span className="flex-1"><span>{TEXTO_EVENTO[h.evento]}{h.detalle ? ` · ${h.detalle}` : ''}</span><br />
                <span className="text-texto-3">{new Date(h.fecha).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })}{h.usuario ? ` · ${h.usuario}` : ''}</span></span>
            </div>
          ))}
        </section>
      </aside>
      {enviar && <EnviarWhatsApp doc={doc} onCerrar={() => setEnviar(false)} onEnviado={recargar} />}
    </div>
  )
}

export const EnviarWhatsApp = ({ doc, onCerrar, onEnviado }: { doc: DocEmitido; onCerrar: () => void; onEnviado?: () => void }) => {
  const [a, setA] = useState<'cliente' | 'otro'>(doc.telefono ? 'cliente' : 'otro')
  const [otro, setOtro] = useState('')
  const [mensaje, setMensaje] = useState('')
  const [guardar, setGuardar] = useState(false)
  const [armado, setArmado] = useState<DocArmado | null>(null)
  const [tam, setTam] = useState<string>('')
  const [enviando, setEnviando] = useState(false)
  const [listo, setListo] = useState<{ ruta: string; copiado: boolean } | null>(null)
  useEffect(() => {
    void modeloDe(doc.clase).then(m => setMensaje(completarMensaje(m, doc)))
    void armarDocumento(doc.tipo, doc.id).then(async x => { setArmado(x); if (x) setTam(`${Math.max(1, Math.round((await bytesDe(x.elemento)).length / 1024))} KB`) })
  }, [doc])
  const mandar = async () => {
    if (!armado) return
    setEnviando(true)
    try {
      if (guardar) await guardarModelo(doc.clase, mensaje, doc)
      const r = await enviarDocumento(doc, armado, a === 'cliente' ? doc.telefono : (otro.trim() || null), mensaje)
      setListo(r)
      onEnviado?.()
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo abrir WhatsApp') } finally { setEnviando(false) }
  }
  return (
    <Dialogo abierto titulo="Enviar por WhatsApp" onCerrar={onCerrar} ancho="w-[560px]"
      acciones={listo ? <Boton principal onClick={onCerrar}>Listo</Boton> : <>
        <Boton onClick={onCerrar}>Cancelar</Boton>
        <button type="button" disabled={!armado || enviando} onClick={() => void mandar()} className="h-11 rounded-full bg-ok px-5 text-[14px] font-medium text-superficie disabled:opacity-50">{enviando ? 'Abriendo…' : 'Enviar'}</button>
      </>}>
      {listo ? (
        <div className="flex flex-col gap-3 pb-1 text-[14px]">
          <div role="status" className="rounded-tarjeta border border-ok/30 bg-ok-suave px-4 py-3 font-medium text-ok">
            {listo.copiado ? 'Pegá el PDF con Ctrl V en el chat y apretá Enviar.' : 'Arrastrá el PDF al chat (no se pudo copiar solo) y apretá Enviar.'}
          </div>
          <p className="text-[13px] text-texto-2">El PDF quedó guardado en Documentos\Velora\Enviados.</p>
          <button type="button" onClick={() => void mostrarEnCarpeta(listo.ruta)} className="self-start text-[13px] underline">Abrir la carpeta</button>
        </div>
      ) : (
        <div className="flex flex-col gap-3.5 pb-1">
          <label className="flex flex-col gap-1.5 text-[13px] font-medium">A quién
            <select value={a} onChange={e => setA(e.target.value as 'cliente' | 'otro')} className={cn(campo, 'font-normal')}>
              {doc.telefono && <option value="cliente">{doc.para} · {mostrarTelefono(doc.telefono)}</option>}
              <option value="otro">Otro número…</option>
            </select>
          </label>
          {a === 'otro' && <input value={otro} onChange={e => setOtro(e.target.value)} placeholder="11 5245-4256 (vacío: lo elegís en WhatsApp)" className={campo} aria-label="Número de WhatsApp" />}
          <label className="flex flex-col gap-1.5 text-[13px] font-medium">Mensaje
            <textarea rows={4} value={mensaje} onChange={e => setMensaje(e.target.value)} className={cn(campo, 'h-auto resize-none py-2.5 font-normal')} />
          </label>
          <div className="flex items-center gap-3 rounded-tarjeta border border-borde px-3 py-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-[9px] bg-acento-suave text-[11px] font-bold text-acento">PDF</span>
            <span className="min-w-0 flex-1 truncate font-mono text-[13px]">{armado?.archivo ?? 'Armando…'}</span>
            <span className="text-[12.5px] text-texto-3">{tam}</span>
          </div>
          <label className="flex items-center gap-2.5 text-[13.5px]"><input type="checkbox" checked={guardar} onChange={e => setGuardar(e.target.checked)} className="h-4 w-4 accent-acento" />Usar este mensaje para las próximas {PLURAL[doc.clase] ?? 'veces'}</label>
          <p className="text-[12px] text-texto-3">WhatsApp no deja adjuntar desde un link: Velora guarda el PDF, lo copia y abre el chat. Ahí lo pegás con Ctrl V.</p>
        </div>
      )}
    </Dialogo>
  )
}
