import { registrarEventoDoc } from '../../lib/documentos/eventos'
import { conCaja } from '../../lib/numeracion'
import { useEffect, useState } from 'react'
import { ArrowLeft, Check, Copy, Download, MessageCircle, Pencil, RefreshCw, Send, Trash2, Wrench, X } from 'lucide-react'
import { usePresupuestosStore } from '../../store/presupuestosStore'
import { useNavigationStore } from '../../store/navigationStore'
import { toast } from '../../store/toastStore'
import { getDb } from '../../db'
import type { Presupuesto } from '../../types/presupuestos'
import { UNIDADES_MEDIDA } from '../../types/inventario'
import { usePDF } from '../../hooks/usePDF'
import { useNegocio } from '../../hooks/useNegocio'
import { PDFPresupuesto } from '../../lib/pdf/documentos/PDFPresupuesto'
import { formatearPesos } from '../../lib/dinero'
import { useEdicion } from '../../lib/permisos'
import { cn } from '../../lib/utils'
import { DejarACobrar } from '../../components/finanzas/DejarACobrar'
import { Boton, Dialogo, cabeceraTabla, panel } from '../../components/ui/kit'
import {
  BarraVigencia, DialogoConvertir, DialogoEnviar, DialogoRechazo, PastillaPresupuesto, duplicarPresupuesto, estadoVisible,
  numeroPresupuesto, renovarConPreciosDeHoy, telefonoDeCliente,
} from './acciones'

interface DetallePresupuestoProps {
  onVolver: () => void
  onEditar: (p: Presupuesto) => void
}

const money = formatearPesos
const LABEL_UNIDAD: Record<string, string> = Object.fromEntries(UNIDADES_MEDIDA.map(u => [u.value, u.label]))
const fecha = (iso: string) => new Date(iso).toLocaleDateString('es-AR')

const Fila = ({ label, valor, fuerte }: { label: string; valor: React.ReactNode; fuerte?: boolean }) => (
  <div className={cn('flex items-baseline justify-between gap-3', fuerte ? 'border-t border-borde pt-2.5' : 'text-[13px]')}>
    <span className={fuerte ? 'text-seccion font-medium' : 'text-texto-2'}>{label}</span>
    <span className={cn('font-mono tabular-nums', fuerte && 'text-[22px] font-semibold')}>{valor}</span>
  </div>
)

/** Detalle del presupuesto: ítems, descuento, total, vigencia, cliente y las acciones que siguen. */
export const DetallePresupuesto = ({ onVolver, onEditar }: DetallePresupuestoProps) => {
  const { presupuestoActivo: p, items, cargarItems, cambiarEstado, eliminarPresupuesto } = usePresupuestosStore()
  const ed = useEdicion('presupuestos')
  const edConvertir = useEdicion('presupuestos', 'ordenes-trabajo')
  const negocio = useNegocio()
  const { descargar, generando } = usePDF()
  const [enviar, setEnviar] = useState(false)
  const [rechazar, setRechazar] = useState(false)
  const [convertir, setConvertir] = useState(false)
  const [eliminar, setEliminar] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [telefono, setTelefono] = useState('')
  const [otNumero, setOtNumero] = useState<number | null>(null)

  useEffect(() => { if (p) void cargarItems(p.id) }, [p, cargarItems])
  useEffect(() => {
    if (!p) return
    telefonoDeCliente(p.clienteId).then(setTelefono).catch(() => setTelefono(''))
    if (p.otId) getDb().then(db => db.select<{ numero: number }[]>('SELECT numero FROM ordenes_trabajo WHERE id = ?', [p.otId]))
      .then(f => setOtNumero(f[0]?.numero ?? null)).catch(() => setOtNumero(null))
  }, [p])

  if (!p) return null
  const est = estadoVisible(p)

  const descargarPDF = async () => {
    try {
      if (await descargar(<PDFPresupuesto presupuesto={p} items={items} negocio={negocio} />, `Presupuesto-${conCaja(p.numero, 4)}.pdf`)) void registrarEventoDoc('presupuesto', p.id, 'guardado_pdf')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo generar el PDF') }
  }
  const correr = async (fn: () => Promise<void>, ok: string) => {
    setOcupado(true)
    try { await fn(); await cargarItems(p.id); toast.success(ok) } catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo completar") } finally { setOcupado(false) }
  }
  const descuentoMonto = Math.max(0, p.subtotal - p.totalFinal)

  return (
    <div className="flex flex-col gap-4">
      <button type="button" onClick={onVolver} className="flex w-fit items-center gap-1.5 text-[13px] text-texto-2 hover:text-texto">
        <ArrowLeft size={14} />Presupuestos
      </button>

      <header className="flex flex-wrap items-end justify-between gap-4 px-1">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-[26px] font-semibold tracking-[-0.02em]">Presupuesto <span className="font-mono">{numeroPresupuesto(p.numero)}</span></h1>
            <PastillaPresupuesto p={p} />
          </div>
          <p className="mt-1 text-seccion text-texto-2">{p.clienteNombre} · creado el {fecha(p.creadoEn)}{p.creadoPor ? ` por ${p.creadoPor}` : ''}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Boton onClick={() => void descargarPDF()} disabled={generando}><Download size={14} />{generando ? 'Generando…' : 'PDF'}</Boton>
          {est === 'borrador' && <>
            <Boton onClick={() => setEliminar(true)} {...ed}><Trash2 size={14} />Eliminar</Boton>
            <Boton onClick={() => onEditar(p)} {...ed}><Pencil size={14} />Editar</Boton>
            <Boton principal onClick={() => setEnviar(true)} {...ed}><Send size={14} />Enviar</Boton>
          </>}
          {(est === 'enviado' || est === 'vencido') && <>
            {est === 'vencido'
              ? <Boton onClick={() => void correr(() => renovarConPreciosDeHoy(p), 'Presupuesto renovado con los precios de hoy')} disabled={ocupado} {...ed}><RefreshCw size={14} />Renovar con precios de hoy</Boton>
              : <Boton onClick={() => setEnviar(true)} {...ed}><MessageCircle size={14} />Recordar</Boton>}
            <Boton onClick={() => setRechazar(true)} {...ed}><X size={14} />Rechazar</Boton>
            <Boton principal onClick={() => void correr(() => cambiarEstado(p.id, 'aprobado'), 'Presupuesto aprobado')} disabled={ocupado} {...ed}><Check size={14} />Aprobar</Boton>
          </>}
          {est === 'aprobado' && <>
            <DejarACobrar origen="presupuesto" origenId={p.id} clienteId={p.clienteId} clienteNombre={p.clienteNombre}
              descripcion={`Presupuesto ${numeroPresupuesto(p.numero)}`} monto={p.totalFinal} puedeEditar={!('disabled' in ed)} />
            <Boton principal onClick={() => setConvertir(true)} {...edConvertir}><Wrench size={14} />Pasar a orden</Boton>
          </>}
          {est === 'convertido' && p.otId && (
            <Boton principal onClick={() => useNavigationStore.getState().pedir({ modulo: 'ordenes-trabajo', seccion: 'ficha', id: p.otId! })}>
              <Wrench size={14} />Ver orden {otNumero ? `#${conCaja(otNumero, 4)}` : ''}
            </Boton>
          )}
          {est === 'rechazado' && (
            <Boton onClick={() => void correr(() => duplicarPresupuesto(p), 'Se creó un borrador nuevo con los mismos ítems')} disabled={ocupado} {...ed}><Copy size={14} />Duplicar</Boton>
          )}
        </div>
      </header>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section className={cn(panel, 'overflow-hidden')}>
          {p.descripcion && <p className="border-b border-borde px-[18px] py-3.5 text-[13px] text-texto-2">{p.descripcion}</p>}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse text-[13px] tabular-nums">
              <thead>
                <tr className={cabeceraTabla}>
                  <th className="px-[18px] py-3 font-normal">Ítem</th>
                  <th className="px-2 py-3 text-right font-normal">Cantidad</th>
                  <th className="px-2 py-3 text-right font-normal">Precio</th>
                  <th className="px-2 py-3 text-right font-normal">Descuento</th>
                  <th className="px-[18px] py-3 text-right font-normal">Subtotal</th>
                </tr>
              </thead>
              <tbody>
                {items.map(i => (
                  <tr key={i.id} className="border-b border-borde last:border-0">
                    <td className="px-[18px] py-2.5">
                      <div className="font-medium">{i.nombre}</div>
                      {i.tipoItem === 'conjunto' && <div className="text-[12px] text-texto-3">Conjunto</div>}
                    </td>
                    <td className="px-2 py-2.5 text-right font-mono">{i.cantidad.toLocaleString('es-AR', { maximumFractionDigits: 3 })} <span className="text-texto-3">{LABEL_UNIDAD[i.unidadMedida] ?? ''}</span></td>
                    <td className="px-2 py-2.5 text-right font-mono">{money(i.precioUnitario)}</td>
                    <td className="px-2 py-2.5 text-right font-mono text-texto-2">{i.descuentoItem ? `− ${money(i.descuentoItem)}` : '—'}</td>
                    <td className="px-[18px] py-2.5 text-right font-mono font-medium">{money(i.subtotal)}</td>
                  </tr>
                ))}
                {items.length === 0 && <tr><td colSpan={5} className="px-[18px] py-6 text-center text-texto-3">Sin ítems.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>

        <aside className="flex flex-col gap-4">
          <section className={cn(panel, 'flex flex-col gap-2 p-[18px]')}>
            <span className="font-mono text-etiqueta uppercase text-texto-3">Resumen</span>
            <Fila label="Subtotal" valor={money(p.subtotal)} />
            {p.descuento > 0 && <Fila label={`Descuento${p.tipoDescuento === 'porcentaje' ? ` ${p.descuento}%` : ''}`} valor={`− ${money(descuentoMonto)}`} />}
            <Fila label="Total" valor={money(p.totalFinal)} fuerte />
          </section>

          <section className={cn(panel, 'flex flex-col gap-2 p-[18px]')}>
            <span className="font-mono text-etiqueta uppercase text-texto-3">Vigencia</span>
            <BarraVigencia p={p} />
            <span className="text-[12px] text-texto-3">
              {p.vigenciaDias} día{p.vigenciaDias === 1 ? '' : 's'} desde que se envía{p.fechaVigencia && p.estado !== 'borrador' ? ` · hasta el ${fecha(p.fechaVigencia)}` : ''}
            </span>
            {p.estado === 'rechazado' && p.motivoRechazo && <span className="text-[13px] text-texto-2">Motivo del rechazo: <span className="text-texto">{p.motivoRechazo}</span></span>}
          </section>

          <section className={cn(panel, 'flex flex-col gap-1.5 p-[18px]')}>
            <span className="font-mono text-etiqueta uppercase text-texto-3">Cliente</span>
            <span className="text-seccion font-medium">{p.clienteNombre}</span>
            {telefono ? <span className="font-mono text-[13px] text-texto-2">{telefono}</span> : <span className="text-[12px] text-texto-3">Sin teléfono cargado.</span>}
            <button type="button" onClick={() => useNavigationStore.getState().pedir({ modulo: 'clientes', seccion: 'ficha', id: p.clienteId })}
              className="mt-1 w-fit text-[12px] text-acento-texto hover:underline">Ver ficha del cliente</button>
          </section>
        </aside>
      </div>

      {enviar && <DialogoEnviar presupuesto={p} onCerrar={() => setEnviar(false)} />}
      <DialogoRechazo presupuesto={rechazar ? p : null} onCerrar={() => setRechazar(false)} />
      <DialogoConvertir presupuesto={convertir ? p : null} onCerrar={() => setConvertir(false)} />
      <Dialogo abierto={eliminar} titulo={`Eliminar el presupuesto ${numeroPresupuesto(p.numero)}`} onCerrar={() => setEliminar(false)}
        acciones={<><Boton onClick={() => setEliminar(false)}>Cancelar</Boton>
          <Boton peligro onClick={() => void eliminarPresupuesto(p.id).then(() => { setEliminar(false); onVolver() })} {...ed}>Eliminar</Boton></>}>
        <p className="pb-1 text-[13px] text-texto-2">Solo se pueden eliminar los borradores. No se puede deshacer.</p>
      </Dialogo>
    </div>
  )
}
