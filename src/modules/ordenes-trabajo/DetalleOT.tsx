import { registrarEventoDoc } from '../../lib/documentos/eventos'
import { conCaja } from '../../lib/numeracion'
import { useEffect, useState } from 'react'
import { ArrowLeft, Banknote, Check, Copy, Download, MessageCircle, PackageCheck, Play, RotateCcw, ShieldCheck, X } from 'lucide-react'
import { useOTStore } from '../../store/otStore'
import { useNavigationStore } from '../../store/navigationStore'
import { toast } from '../../store/toastStore'
import { getDb } from '../../db'
import type { ComponenteCancelacion } from '../../types/ordenesTrabajo'
import type { Devolucion } from '../../types/devoluciones'
import { usePDF } from '../../hooks/usePDF'
import { useNegocio } from '../../hooks/useNegocio'
import { PDFOrdenTrabajo } from '../../lib/pdf/documentos/PDFOrdenTrabajo'
import { formatearPesos } from '../../lib/dinero'
import { useEdicion, usePermiso } from '../../lib/permisos'
import { cn } from '../../lib/utils'
import { DejarACobrar } from '../../components/finanzas/DejarACobrar'
import { Boton, Pastilla, cabeceraTabla, campo, panel } from '../../components/ui/kit'
import { estadoCobroOT, type EstadoCobroOT } from '../../lib/cobroOT'
import { DialogoCobrarOT } from './DialogoCobrarOT'
import { ModalDevolucion } from '../devoluciones/ModalDevolucion'
import { HistorialDevoluciones } from '../devoluciones/HistorialDevoluciones'
import { EstadoBadgeOT, TONO_ESTADO_OT } from './components/EstadoBadgeOT'
import { EtiquetaChip } from './components/EtiquetaChip'
import { ModalCancelacion } from './ModalCancelacion'
import { COLOR_TONO, entregaDe, historialEstadosOT, numeroOT, type PasoEstadoOT } from './comun'
import { DialogoAviso } from '../../components/whatsapp/DialogoAviso'
import { mensajeDeOT } from '../../lib/whatsapp/mensajes'
import { useAvisoActivo } from '../../lib/whatsapp/plantillas'
import { alRegistrar, ultimoEnvio } from '../../lib/whatsapp/registro'

interface DetalleOTProps { onVolver: () => void }

const money = formatearPesos
const fechaHora = (iso: string) => new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const PUNTO: Record<string, string> = { neutro: 'bg-texto-3', info: 'bg-info', alerta: 'bg-alerta', ok: 'bg-ok', error: 'bg-error' }

const Titulo = ({ children }: { children: React.ReactNode }) => <span className="font-mono text-etiqueta uppercase text-texto-3">{children}</span>

/** Detalle de la OT: trabajo, ítems y repuestos, historial de estados, notas, precio y garantía. */
export const DetalleOT = ({ onVolver }: DetalleOTProps) => {
  const { otActiva: o, notas, cargarNotas, agregarNota, cambiarEstado, duplicarOT, componentesDeConjunto, fijarEntrega } = useOTStore()
  const ed = useEdicion('ordenes-trabajo')
  const edDev = useEdicion('devoluciones')
  const verDevoluciones = usePermiso('devoluciones') !== 'sin_acceso'
  const negocio = useNegocio()
  const { descargar, generando } = usePDF()
  const [nota, setNota] = useState('')
  const [cancelar, setCancelar] = useState(false)
  const [devolucion, setDevolucion] = useState(false)
  const [repuestos, setRepuestos] = useState<ComponenteCancelacion[]>([])
  const [pasos, setPasos] = useState<PasoEstadoOT[]>([])
  const [presNumero, setPresNumero] = useState<number | null>(null)
  const [cobro, setCobro] = useState<EstadoCobroOT | null>(null)
  const [cobrar, setCobrar] = useState(false)
  // Avisos por WhatsApp (39): OT lista al finalizarla; si no, cómo va.
  const [aviso, setAviso] = useState<'ot_lista' | 'ot_estado' | null>(null)
  const [avisada, setAvisada] = useState<string | null>(null)
  const avisoLista = useAvisoActivo('ot_lista')
  const avisoEstado = useAvisoActivo('ot_estado')
  const otId = o?.id
  useEffect(() => {
    if (!otId) return
    const leer = () => { ultimoEnvio('ot_lista', otId).then(setAvisada).catch(() => setAvisada(null)) }
    leer()
    return alRegistrar(leer)
  }, [otId])

  useEffect(() => {
    if (!o) return
    void cargarNotas(o.id)
    if (o.tipoItem === 'conjunto') componentesDeConjunto(o.productoId).then(setRepuestos).catch(() => setRepuestos([]))
    else setRepuestos([])
    historialEstadosOT(o.id, { fecha: o.creadoEn, por: o.creadoPor }).then(setPasos).catch(() => setPasos([]))
    if (o.presupuestoId) getDb().then(db => db.select<{ numero: number }[]>('SELECT numero FROM presupuestos WHERE id = ?', [o.presupuestoId]))
      .then(f => setPresNumero(f[0]?.numero ?? null)).catch(() => setPresNumero(null))
    else setPresNumero(null)
    estadoCobroOT(o.id).then(setCobro).catch(() => setCobro(null))
  }, [o, cargarNotas, componentesDeConjunto])

  if (!o) return null

  const garantiaDias = o.garantiaVence ? Math.ceil((new Date(o.garantiaVence).getTime() - Date.now()) / 86400000) : null
  const permiteDevolucion = verDevoluciones && (o.estado === 'entregado' || o.estado === 'finalizado')
  const abierta = o.estado !== 'entregado' && o.estado !== 'cancelado'
  const descuentoMonto = Math.max(0, o.precio - o.totalFinal)

  const descargarPDF = async () => {
    try {
      if (await descargar(<PDFOrdenTrabajo ot={o} negocio={negocio} fecha={new Date().toLocaleString('es-AR')} />, `OT-${conCaja(o.numero, 4)}.pdf`)) void registrarEventoDoc('ot', o.id, 'guardado_pdf')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo generar el PDF') }
  }
  // Se puede cobrar si no está cancelada, no se cobró y no quedó como deuda ("Dejar a cobrar").
  const puedeCobrar = o.estado !== 'cancelado' && cobro !== null && !cobro.cobrada && !cobro.aCobrar
  const pasar = async (estado: Parameters<typeof cambiarEstado>[1]) => {
    try {
      await cambiarEstado(o.id, estado)
      // Al entregarla, se ofrece cobrarla en el momento.
      if (estado === 'entregado' && puedeCobrar && o.totalFinal > 0) setCobrar(true)
      // Al terminarla, se ofrece avisarle al cliente que está lista.
      if (estado === 'finalizado' && avisoLista) setAviso('ot_lista')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo cambiar el estado') }
  }
  const entrega = entregaDe(o)
  const onDevolucion = (d: Devolucion) => toast.success(`Devolución #${conCaja(d.numero, 3)} registrada`)

  return (
    <div className="flex flex-col gap-4">
      <button type="button" onClick={onVolver} className="flex w-fit items-center gap-1.5 text-[13px] text-texto-2 hover:text-texto">
        <ArrowLeft size={14} />Órdenes de trabajo
      </button>

      <header className="flex flex-wrap items-end justify-between gap-4 px-1">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-[26px] font-semibold tracking-[-0.02em]">OT <span className="font-mono">{numeroOT(o.numero)}</span></h1>
            <EstadoBadgeOT estado={o.estado} />
          </div>
          <p className="mt-1 text-seccion text-texto-2">{o.clienteNombre} · {o.empleadoNombre ?? 'Sin técnico asignado'} · creada el {new Date(o.creadoEn).toLocaleDateString('es-AR')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Boton onClick={() => void descargarPDF()} disabled={generando}><Download size={14} />{generando ? 'Generando…' : 'PDF'}</Boton>
          <Boton onClick={() => void duplicarOT(o.id).then(() => toast.success('OT duplicada'))} {...ed}><Copy size={14} />Duplicar</Boton>
          {o.estado === 'finalizado' && avisada && <Pastilla tono="ok">Avisada el {new Date(avisada).toLocaleDateString('es-AR')}</Pastilla>}
          {o.estado === 'finalizado' && avisoLista && <Boton onClick={() => setAviso('ot_lista')}><MessageCircle size={14} />{avisada ? 'Avisar de nuevo' : 'Avisar por WhatsApp'}</Boton>}
          {(o.estado === 'recepcion' || o.estado === 'en_proceso') && avisoEstado && <Boton onClick={() => setAviso('ot_estado')}><MessageCircle size={14} />Avisar por WhatsApp</Boton>}
          {o.cobradaEn && <Pastilla tono="ok">Cobrada el {new Date(o.cobradaEn).toLocaleDateString('es-AR')}</Pastilla>}
          {puedeCobrar && <Boton onClick={() => setCobrar(true)} {...ed}><Banknote size={14} />Cobrar</Boton>}
          {o.estado === 'entregado' && !o.cobradaEn && (
            <DejarACobrar origen="ot" origenId={o.id} clienteId={o.clienteId} clienteNombre={o.clienteNombre}
              descripcion={`OT ${numeroOT(o.numero)}`} monto={o.totalFinal} puedeEditar={!('disabled' in ed)} />
          )}
          {permiteDevolucion && <Boton onClick={() => setDevolucion(true)} {...edDev}><RotateCcw size={14} />Registrar devolución</Boton>}
          {abierta && <Boton onClick={() => setCancelar(true)} {...ed}><X size={14} />Cancelar</Boton>}
          {o.estado === 'recepcion' && <Boton principal onClick={() => void pasar('en_proceso')} {...ed}><Play size={14} />Pasar a En proceso</Boton>}
          {o.estado === 'en_proceso' && <>
            <Boton onClick={() => void pasar('entregado')} {...ed}><PackageCheck size={14} />Entregar</Boton>
            <Boton principal onClick={() => void pasar('finalizado')} {...ed}><Check size={14} />Finalizar</Boton>
          </>}
          {o.estado === 'finalizado' && <Boton principal onClick={() => void pasar('entregado')} {...ed}><PackageCheck size={14} />Entregar</Boton>}
        </div>
      </header>

      {o.estado === 'cancelado' && o.motivoCancelacion && (
        <div className="rounded-tarjeta border border-error/30 bg-error/10 px-4 py-2.5 text-[13px] text-error">Cancelada · Motivo: {o.motivoCancelacion}</div>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-4">
          {/* Trabajo, ítems y repuestos */}
          <section className={cn(panel, 'overflow-hidden')}>
            <div className="flex flex-col gap-1.5 border-b border-borde px-[18px] py-3.5">
              <Titulo>Trabajo</Titulo>
              <span className="text-titulo font-semibold">{o.productoNombre}</span>
              {o.descripcion && <p className="text-[13px] text-texto-2">{o.descripcion}</p>}
              {o.etiquetas.length > 0 && <div className="flex flex-wrap gap-1.5">{o.etiquetas.map(e => <EtiquetaChip key={e.id} etiqueta={e} />)}</div>}
            </div>
            <table className="w-full border-collapse text-[13px] tabular-nums">
              <thead>
                <tr className={cabeceraTabla}>
                  <th className="px-[18px] py-2.5 font-normal">Ítems y repuestos</th>
                  <th className="px-2 py-2.5 text-right font-normal">Cantidad</th>
                  <th className="px-[18px] py-2.5 text-right font-normal">Precio</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-borde last:border-0">
                  <td className="px-[18px] py-2.5 font-medium">{o.productoNombre}<span className="ml-2 text-[12px] font-normal text-texto-3">{o.tipoItem === 'conjunto' ? 'Conjunto' : 'Producto'}</span></td>
                  <td className="px-2 py-2.5 text-right font-mono">1</td>
                  <td className="px-[18px] py-2.5 text-right font-mono">{money(o.precio)}</td>
                </tr>
                {repuestos.map(r => (
                  <tr key={r.productoId} className="border-b border-borde last:border-0 text-texto-2">
                    <td className="py-2 pl-9 pr-[18px]">{r.nombre}<span className="ml-2 text-[12px] text-texto-3">repuesto del conjunto</span></td>
                    <td className="px-2 py-2 text-right font-mono">{r.cantidad.toLocaleString('es-AR', { maximumFractionDigits: 3 })}</td>
                    <td className="px-[18px] py-2 text-right text-texto-3">incluido</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {/* Historial de estados */}
          <section className={cn(panel, 'flex flex-col gap-3 p-[18px]')}>
            <Titulo>Historial de estados</Titulo>
            <ol className="flex flex-col">
              {pasos.map((p, i) => (
                <li key={i} className="relative flex gap-3 pb-3 last:pb-0">
                  {i < pasos.length - 1 && <span className="absolute left-[4px] top-3 h-full w-px bg-borde" aria-hidden="true" />}
                  <span className={cn('mt-1.5 h-[9px] w-[9px] shrink-0 rounded-full', PUNTO[p.estado ? TONO_ESTADO_OT[p.estado] : 'neutro'])} aria-hidden="true" />
                  <div className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3">
                    <span className="text-[13px] font-medium">{p.texto}</span>
                    <span className="font-mono text-[12px] text-texto-3">{fechaHora(p.fecha)} · {p.usuario}</span>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          {/* Notas internas */}
          <section className={cn(panel, 'flex flex-col gap-3 p-[18px]')}>
            <Titulo>Notas internas</Titulo>
            <div className="flex gap-2">
              <input value={nota} onChange={e => setNota(e.target.value)} placeholder="Agregar una nota (solo la ve el equipo)" className={campo}
                onKeyDown={e => { if (e.key === 'Enter' && nota.trim()) { void agregarNota(o.id, nota.trim()); setNota('') } }} />
              <Boton onClick={() => { if (nota.trim()) { void agregarNota(o.id, nota.trim()); setNota('') } }} disabled={nota.trim() === ''} {...ed}>Agregar</Boton>
            </div>
            {notas.length === 0 ? <p className="text-[13px] text-texto-3">Sin notas todavía.</p> : notas.map(n => (
              <div key={n.id} className="rounded-control border border-borde px-3 py-2">
                <div className="mb-0.5 flex items-center justify-between gap-2">
                  <span className="text-[12px] font-medium">{n.creadoPor}</span>
                  <span className="font-mono text-[11px] text-texto-3">{fechaHora(n.creadoEn)}</span>
                </div>
                <p className="text-[13px] text-texto-2">{n.nota}</p>
              </div>
            ))}
          </section>

          {verDevoluciones && (
            <section className={cn(panel, 'flex flex-col gap-3 p-[18px]')}>
              <Titulo>Devoluciones</Titulo>
              <HistorialDevoluciones filtroOtId={o.id} compacto />
            </section>
          )}
        </div>

        <aside className="flex flex-col gap-4">
          <section className={cn(panel, 'flex flex-col gap-2 p-[18px]')}>
            <Titulo>Precio</Titulo>
            <div className="flex justify-between text-[13px]"><span className="text-texto-2">Precio</span><span className="font-mono">{money(o.precio)}</span></div>
            {o.descuento > 0 && <div className="flex justify-between text-[13px]"><span className="text-texto-2">Descuento{o.tipoDescuento === 'porcentaje' ? ` ${o.descuento}%` : ''}</span><span className="font-mono">− {money(descuentoMonto)}</span></div>}
            <div className="flex items-baseline justify-between border-t border-borde pt-2.5"><span className="text-seccion font-medium">Total</span><span className="font-mono text-[22px] font-semibold">{money(o.totalFinal)}</span></div>
          </section>

          <section className={cn(panel, 'flex flex-col gap-1.5 p-[18px]')}>
            <Titulo>Entrega comprometida</Titulo>
            <input type="date" value={o.fechaEntrega ?? ''} aria-label="Entrega comprometida" {...ed}
              onChange={e => void fijarEntrega(o.id, e.target.value || null).catch(err => toast.error(err instanceof Error ? err.message : 'No se pudo guardar'))}
              className={cn(campo, 'w-44')} />
            {entrega && <span className={cn('text-[12px] font-medium', COLOR_TONO[entrega.tono])}>
              {entrega.tono === 'error' ? 'Ya pasó y no se entregó.' : entrega.tono === 'alerta' ? 'Es hoy o mañana.' : entrega.texto}
            </span>}
            <span className="text-[12px] text-texto-3">¿Para cuándo se la prometiste al cliente? Si se pasa, aparece en Inicio.</span>
          </section>

          <section className={cn(panel, 'flex flex-col gap-1.5 p-[18px]')}>
            <Titulo>Garantía</Titulo>
            {o.garantiaVence ? (
              <span className={cn('flex items-center gap-2 text-[13px]', garantiaDias !== null && garantiaDias < 0 ? 'text-error' : 'text-ok')}>
                <ShieldCheck size={14} aria-hidden="true" />
                {garantiaDias !== null && garantiaDias < 0 ? 'Venció' : 'Vigente hasta'} el {new Date(o.garantiaVence).toLocaleDateString('es-AR')}
                {garantiaDias !== null && garantiaDias >= 0 && <span className="text-texto-3">({garantiaDias} días)</span>}
              </span>
            ) : o.garantiaDias > 0
              ? <span className="text-[13px] text-texto-2">{o.garantiaDias} días desde la entrega</span>
              : <span className="text-[13px] text-texto-3">Sin garantía</span>}
          </section>

          <section className={cn(panel, 'flex flex-col gap-1.5 p-[18px]')}>
            <Titulo>Cliente</Titulo>
            <span className="text-seccion font-medium">{o.clienteNombre}</span>
            <button type="button" onClick={() => useNavigationStore.getState().pedir({ modulo: 'clientes', seccion: 'ficha', id: o.clienteId })}
              className="w-fit text-[12px] text-acento-texto hover:underline">Ver ficha del cliente</button>
            {o.presupuestoId && (
              <button type="button" onClick={() => useNavigationStore.getState().pedir({ modulo: 'presupuestos', seccion: 'ficha', id: o.presupuestoId! })}
                className="w-fit text-[12px] text-acento-texto hover:underline">Desde el presupuesto {presNumero ? `#${conCaja(presNumero, 4)}` : ''}</button>
            )}
            {o.esRecurrente && <span className="text-[12px] text-texto-3">Recurrente{o.frecuencia ? ` (${o.frecuencia})` : ''}{o.proximaFecha ? ` · próxima ${new Date(o.proximaFecha).toLocaleDateString('es-AR')}` : ''}</span>}
          </section>
        </aside>
      </div>

      <ModalCancelacion open={cancelar} ot={o} onClose={() => setCancelar(false)} />
      <DialogoCobrarOT ot={cobrar ? o : null} onCerrar={() => setCobrar(false)} />
      <DialogoAviso abierto={aviso !== null} cargar={() => mensajeDeOT(o.id, aviso ?? 'ot_estado')} onCerrar={() => setAviso(null)} />
      <ModalDevolucion open={devolucion} onClose={() => setDevolucion(false)} otNumeroInicial={o.numero} onDevolucion={onDevolucion} />
    </div>
  )
}
