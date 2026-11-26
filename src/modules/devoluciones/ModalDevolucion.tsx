import { useEffect, useMemo, useState } from 'react'
import { cn } from '../../lib/utils'
import { useDevolucionesStore } from '../../store/devolucionesStore'
import { usePDF } from '../../hooks/usePDF'
import { useNegocio } from '../../hooks/useNegocio'
import { PDFDevolucion } from '../../lib/pdf/documentos/PDFDevolucion'
import { MOTIVOS_DEVOLUCION, type Devolucion, type OrigenDevolucion, type TipoDevolucion } from '../../types/devoluciones'
import { Search, Minus, Plus, CheckCircle2, Download } from 'lucide-react'
import { format } from 'date-fns'
import { formatearPesos, porCantidad } from '../../lib/dinero'
import { useEdicion } from '../../lib/permisos'
import { Boton, Dialogo, Segmentado, campo, etiqueta } from '../../components/ui/kit'

// Nueva devolución (Devoluciones.dc.html): buscar la venta del POS o la OT, elegir qué se
// devuelve y cuánto, el motivo, y confirmar. Cada ítem se identifica por su itemId (dos
// "Producto X" de la misma venta tienen productoId 0).

const money = formatearPesos

interface ModalDevolucionProps {
  open: boolean
  onClose: () => void
  otNumeroInicial?: number
  onDevolucion?: (d: Devolucion) => void
}

export const ModalDevolucion = ({ open, onClose, otNumeroInicial, onDevolucion }: ModalDevolucionProps) => {
  const { buscarOT, buscarVentaPOS, crearDevolucion } = useDevolucionesStore()
  const ed = useEdicion('devoluciones')
  const negocio = useNegocio()
  const { descargar, generando } = usePDF()

  const [tipo, setTipo] = useState<TipoDevolucion>('pos')
  const [numeroInput, setNumeroInput] = useState('')
  const [origen, setOrigen] = useState<OrigenDevolucion | null>(null)
  const [buscando, setBuscando] = useState(false)
  const [errorBusqueda, setErrorBusqueda] = useState('')

  const [cantidades, setCantidades] = useState<Record<number, number>>({})
  const [motivo, setMotivo] = useState('')
  const [motivoOtro, setMotivoOtro] = useState('')
  const [observacion, setObservacion] = useState('')

  const [procesando, setProcesando] = useState(false)
  const [creada, setCreada] = useState<Devolucion | null>(null)

  const reset = () => {
    setTipo('pos'); setNumeroInput(''); setOrigen(null); setBuscando(false); setErrorBusqueda('')
    setCantidades({}); setMotivo(''); setMotivoOtro(''); setObservacion(''); setProcesando(false); setCreada(null)
  }

  // Pre-carga desde DetalleOT
  useEffect(() => {
    if (!open) return
    reset()
    if (otNumeroInicial != null) {
      setTipo('ot'); setNumeroInput(String(otNumeroInicial))
      ;(async () => {
        setBuscando(true)
        const o = await buscarOT(otNumeroInicial)
        setBuscando(false)
        if (o) aplicarOrigen(o)
      })()
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, otNumeroInicial])

  // Al encontrar el origen, arranca con todo marcado (como antes): se destilda lo que no vuelve.
  const aplicarOrigen = (o: OrigenDevolucion) => {
    setOrigen(o)
    setCantidades(Object.fromEntries(o.items.map(it => [it.itemId, it.cantidadOriginal])))
  }

  const buscar = async () => {
    const num = Number(numeroInput.replace(/\D/g, ''))
    if (!num) return
    setBuscando(true); setErrorBusqueda(''); setOrigen(null)
    const o = tipo === 'ot' ? await buscarOT(num) : await buscarVentaPOS(num)
    setBuscando(false)
    if (o) aplicarOrigen(o)
    else setErrorBusqueda(tipo === 'ot' ? `No se encontró la OT #${num}` : `No se encontró la venta #${num}`)
  }

  const setCantidad = (itemId: number, cant: number, max: number) =>
    setCantidades(c => ({ ...c, [itemId]: Math.max(0, Math.min(max, cant)) }))

  const totalDevuelto = useMemo(() => {
    if (!origen) return 0
    return origen.items.reduce((s, it) => s + porCantidad(it.precioUnitario, cantidades[it.itemId] ?? 0), 0)
  }, [origen, cantidades])

  const itemsADevolver = useMemo(() =>
    origen ? origen.items.filter(it => (cantidades[it.itemId] ?? 0) > 0) : [],
  [origen, cantidades])

  const motivoFinal = motivo === 'Otro' ? motivoOtro.trim() : motivo
  const puedeConfirmar = itemsADevolver.length > 0 && motivoFinal !== '' && !procesando

  const confirmar = async () => {
    if (!origen || !puedeConfirmar) return
    setProcesando(true)
    const d = await crearDevolucion({
      tipo: origen.tipo,
      otId: origen.otId,
      ventaPosId: origen.ventaPosId,
      clienteId: origen.clienteId,
      clienteNombre: origen.clienteNombre,
      motivo: motivoFinal,
      observacion: observacion.trim() || null,
      items: itemsADevolver.map(it => {
        const cd = cantidades[it.itemId] ?? 0
        return {
          itemOrigenId: it.itemId, productoId: it.productoId, nombre: it.nombre, cantidadOriginal: it.cantidadOriginal,
          cantidadDevuelta: cd, precioUnitario: it.precioUnitario, subtotalDevuelto: porCantidad(it.precioUnitario, cd),
        }
      }),
    })
    setProcesando(false)
    if (d) { setCreada(d); onDevolucion?.(d) }
  }

  // ─── Devolución registrada ───────────────────────────────────
  if (creada) {
    return (
      <Dialogo abierto={open} titulo="Devolución registrada" onCerrar={onClose} acciones={<Boton principal onClick={onClose}>Cerrar</Boton>}>
        <div className="flex flex-col items-center gap-3 py-4 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-ok-suave"><CheckCircle2 size={26} className="text-ok" /></div>
          <div>
            <div className="text-titulo font-semibold">Devolución <span className="font-mono">#{String(creada.numero).padStart(3, '0')}</span></div>
            <div className="text-[13px] text-texto-2">Stock recuperado · Total devuelto <span className="font-mono">{money(creada.totalDevuelto)}</span></div>
          </div>
          <Boton disabled={generando}
            onClick={() => descargar(<PDFDevolucion devolucion={creada} negocio={negocio} />, `Devolucion-${String(creada.numero).padStart(3, '0')}.pdf`)}>
            <Download size={14} />{generando ? 'Generando…' : 'Descargar comprobante'}
          </Boton>
        </div>
      </Dialogo>
    )
  }

  return (
    <Dialogo abierto={open} titulo="Devolución o cambio" onCerrar={onClose} ancho="w-[960px]">
      <div className="flex flex-col gap-4 pb-5">
        <p className="-mt-2 text-seccion text-texto-2">Buscá la venta del punto de venta o la orden de trabajo por su número.</p>

        {/* Búsqueda */}
        <div className="flex flex-wrap items-center gap-2">
          <Segmentado etiqueta="De dónde viene" valor={tipo} onCambiar={t => { setTipo(t); setOrigen(null); setErrorBusqueda('') }}
            opciones={[{ id: 'pos', label: 'Venta' }, { id: 'ot', label: 'Orden de trabajo' }]} />
          <label className="flex h-[52px] min-w-[260px] flex-1 items-center gap-3 rounded-tarjeta border border-borde bg-superficie px-3.5 focus-within:border-texto">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true" className="shrink-0 text-texto-3"><path d="M4 6v12M7 6v12M10 6v12M14 6v12M17 6v12M20 6v12" /></svg>
            <span className="sr-only">{tipo === 'ot' ? 'Número de OT' : 'Número de venta'}</span>
            <input value={numeroInput} onChange={e => setNumeroInput(e.target.value)} onKeyDown={e => e.key === 'Enter' && buscar()}
              inputMode="numeric" placeholder={tipo === 'ot' ? 'Número de OT, ej. 12' : 'Número de venta, ej. 142'} autoFocus
              className="min-w-0 flex-1 bg-transparent font-mono text-[15px] outline-none placeholder:font-sans placeholder:text-texto-3" />
          </label>
          <Boton className="h-[52px]" onClick={buscar} disabled={buscando || !numeroInput}><Search size={14} />{buscando ? 'Buscando…' : 'Buscar'}</Boton>
        </div>
        {errorBusqueda && <p className="text-[13px] text-error">{errorBusqueda}</p>}

        {origen && (
          <>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-tarjeta border border-borde bg-fondo px-3.5 py-3">
              <span className="font-mono text-[15px]">{origen.tipo === 'ot' ? 'OT' : 'Venta'} #{String(origen.numeroOrigen).padStart(origen.tipo === 'ot' ? 3 : 4, '0')}</span>
              <span className="text-[13px] text-texto-2">· {format(new Date(origen.fecha), 'dd/MM HH:mm')} · {origen.clienteNombre ?? 'Sin cliente'}</span>
              <span className="ml-auto text-[13px] text-texto-2">Total original <span className="font-mono font-medium text-texto">{money(origen.totalOriginal)}</span></span>
            </div>

            <div className="flex flex-wrap items-start gap-4">
              <section className="min-w-0 flex-[999_1_460px] rounded-panel border border-borde bg-superficie px-5 py-1.5">
                <h3 className="mb-1 mt-3 text-[15px] font-semibold">¿Qué devuelve?</h3>
                {origen.items.map(it => {
                  const cd = cantidades[it.itemId] ?? 0
                  return (
                    <div key={it.itemId} className="flex items-center gap-3 border-t border-borde py-3.5 text-seccion">
                      <input type="checkbox" checked={cd > 0} aria-label={`Devolver ${it.nombre}`} className="h-[18px] w-[18px] accent-texto"
                        onChange={e => setCantidad(it.itemId, e.target.checked ? it.cantidadOriginal : 0, it.cantidadOriginal)} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{it.nombre}</span>
                        <span className="mt-0.5 block text-[12px] text-texto-2">
                          <span className="font-mono">{it.cantidadOriginal}</span> en la venta · <span className="font-mono">{money(it.precioUnitario)}</span> c/u
                          {it.productoId === 0 && ' · Producto X (no vuelve al stock)'}
                        </span>
                      </span>
                      <span className="flex h-8 shrink-0 items-center rounded-pastilla border border-borde">
                        <button type="button" onClick={() => setCantidad(it.itemId, cd - 1, it.cantidadOriginal)} disabled={cd <= 0} aria-label="Restar uno"
                          className="flex h-8 w-8 items-center justify-center rounded-l-pastilla text-texto-2 hover:bg-superficie-suave disabled:opacity-30"><Minus size={12} /></button>
                        <span className="w-8 text-center font-mono text-[13px] tabular-nums">{cd}</span>
                        <button type="button" onClick={() => setCantidad(it.itemId, cd + 1, it.cantidadOriginal)} disabled={cd >= it.cantidadOriginal} aria-label="Sumar uno"
                          className="flex h-8 w-8 items-center justify-center rounded-r-pastilla text-texto-2 hover:bg-superficie-suave disabled:opacity-30"><Plus size={12} /></button>
                      </span>
                      <span className={cn('w-24 shrink-0 text-right font-mono font-medium tabular-nums', cd === 0 && 'text-texto-3')}>{money(porCantidad(it.precioUnitario, cd))}</span>
                    </div>
                  )
                })}
                <div className="flex flex-col gap-3 border-t border-borde py-3.5">
                  <label className={etiqueta}>Motivo *
                    <select value={motivo} onChange={e => setMotivo(e.target.value)} className={campo}>
                      <option value="">Elegí el motivo</option>
                      {MOTIVOS_DEVOLUCION.map(m => <option key={m} value={m}>{m}</option>)}
                    </select>
                  </label>
                  {motivo === 'Otro' && (
                    <input value={motivoOtro} onChange={e => setMotivoOtro(e.target.value)} placeholder="Especificá el motivo…" className={campo} />
                  )}
                  <label className={etiqueta}>Observación (opcional)
                    <textarea value={observacion} onChange={e => setObservacion(e.target.value)} rows={2} placeholder="Detalle adicional…"
                      className={cn(campo, 'h-auto resize-none py-2')} />
                  </label>
                </div>
              </section>

              <aside className="flex min-w-0 max-w-[420px] flex-[1_1_300px] flex-col gap-3 rounded-panel border border-borde bg-superficie px-5 py-[18px]">
                <h3 className="text-[15px] font-semibold">Resumen</h3>
                {itemsADevolver.length === 0 ? (
                  <p className="text-[13px] text-texto-3">Marcá lo que devuelve.</p>
                ) : itemsADevolver.map(it => (
                  <div key={it.itemId} className="flex items-baseline justify-between gap-2 text-[13px]">
                    <span className="min-w-0 truncate"><span className="font-mono">+{cantidades[it.itemId]}</span> {it.nombre}</span>
                    {/* "Producto X" (producto_id 0) no está en el inventario: no recupera stock. */}
                    <span className="shrink-0 text-[12px] text-texto-3">{it.productoId === 0 ? 'sin stock' : 'vuelve al stock'}</span>
                  </div>
                ))}
                <div className="flex items-baseline justify-between border-t border-borde pt-3">
                  <span className="text-seccion">A devolver</span>
                  <span className="font-mono text-[26px] font-semibold tabular-nums">{money(totalDevuelto)}</span>
                </div>
                <button type="button" onClick={confirmar} disabled={!puedeConfirmar} {...ed}
                  className="h-12 rounded-pastilla bg-texto text-[15px] font-medium text-superficie hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40">
                  {procesando ? 'Procesando…' : 'Confirmar devolución'}
                </button>
                <p className="text-center text-[12px] text-texto-3">Lo devuelto vuelve al stock y queda el comprobante para descargar.</p>
              </aside>
            </div>
          </>
        )}
      </div>
    </Dialogo>
  )
}
