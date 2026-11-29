import { useEffect, useState } from 'react'
import { format } from 'date-fns'
import { openUrl } from '@tauri-apps/plugin-opener'
import { ArrowLeft, Info } from 'lucide-react'
import { cn } from '../../lib/utils'
import { formatearPesos } from '../../lib/dinero'
import { usePermiso } from '../../lib/permisos'
import { abrirWhatsApp, linkWhatsApp } from '../../lib/whatsapp'
import { estadisticasProveedor, textoDemora, type EstadisticasProveedor } from '../../lib/proveedores/ficha'
import { useProveedoresStore } from '../../store/proveedoresStore'
import { useRecepcionStore, numeroOrden, numeroRecepcion, type RecepcionHistorial } from '../../store/recepcionStore'
import { toast } from '../../store/toastStore'
import { ESTADO_ORDEN_LABEL, type OrdenCompra, type Proveedor } from '../../types/proveedores'
import { DetalleRecepcion } from './recepcion/HistorialRecepciones'
import { DeudasProveedor } from '../../components/finanzas/DeudasProveedor'

const ESTADO_ORDEN_CLASE: Record<OrdenCompra['estado'], string> = {
  borrador: 'bg-superficie-suave text-texto-2', enviada: 'bg-info/10 text-info',
  parcial: 'bg-alerta-suave text-alerta', recibida: 'bg-ok-suave text-ok',
}
const pct = (n: number) => `${n > 0 ? '+' : ''}${n.toLocaleString('es-AR', { maximumFractionDigits: 1 })}%`
const num = (n: number) => n.toLocaleString('es-AR', { maximumFractionDigits: 3 })

/**
 * Ficha del proveedor: contacto, cómo entrega (completas, demora, faltantes y dañados), cuánto
 * subieron sus costos en el año y sus últimas órdenes y recepciones. Costos y aumentos solo con
 * editar en Proveedores.
 */
export const FichaProveedor = ({ proveedor, onVolver, onVerOrden }: {
  proveedor: Proveedor; onVolver: () => void; onVerOrden: (o: OrdenCompra) => void
}) => {
  const verCostos = usePermiso('proveedores') === 'editar'
  const { ordenes, cargarOrdenes } = useProveedoresStore()
  const listarHistorial = useRecepcionStore(s => s.listarHistorial)
  const [datos, setDatos] = useState<EstadisticasProveedor | null>(null)
  const [recepciones, setRecepciones] = useState<RecepcionHistorial[]>([])
  const [abierta, setAbierta] = useState<RecepcionHistorial | null>(null)

  useEffect(() => {
    void cargarOrdenes()
    estadisticasProveedor(proveedor.id).then(setDatos).catch(e => { console.error('ficha proveedor', e); toast.error('No se pudieron calcular los números') })
    listarHistorial(proveedor.id, 5).then(setRecepciones).catch(e => console.error('recepciones del proveedor', e))
  }, [proveedor.id, cargarOrdenes, listarHistorial])

  const ultimasOrdenes = ordenes.filter(o => o.proveedorId === proveedor.id).sort((a, b) => b.numero - a.numero).slice(0, 5)
  const telefono = proveedor.telefono.trim()
  const whatsapp = telefono ? linkWhatsApp(telefono, `Hola${proveedor.contacto ? ` ${proveedor.contacto}` : ''}, te escribo de parte del comercio.`) : null
  const digitos = telefono.replace(/[^\d+]/g, '')

  const copiar = async () => {
    try { await navigator.clipboard.writeText(telefono); toast.success('Teléfono copiado') } catch { toast.error('No se pudo copiar') }
  }

  const boton = 'h-9 rounded-pastilla border border-borde-fuerte bg-superficie px-3.5 text-cuerpo hover:bg-superficie-suave disabled:opacity-40'
  const contacto: [string, string][] = ([
    ['Contacto', proveedor.contacto], ['Teléfono', telefono], ['Email', proveedor.email],
    ['Dirección', proveedor.direccion], ['Notas', proveedor.notas],
  ] as [string, string][]).filter(([, v]) => v.trim())

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto pr-1 text-cuerpo text-texto">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex items-center gap-3">
          <button type="button" onClick={onVolver} aria-label="Volver a proveedores"
            className="flex h-9 w-9 items-center justify-center rounded-pastilla border border-borde-fuerte text-texto-2 hover:text-texto"><ArrowLeft size={16} /></button>
          <div>
            <div className="font-mono text-etiqueta uppercase text-texto-3">Proveedor{proveedor.activo ? '' : ' · inactivo'}</div>
            <h2 className="mt-0.5 text-[22px] font-semibold tracking-[-0.02em]">{proveedor.nombre}</h2>
            {proveedor.rubro && <p className="text-[13px] text-texto-2">{proveedor.rubro}</p>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={!whatsapp} onClick={() => whatsapp && abrirWhatsApp(whatsapp).catch(() => toast.error('No se pudo abrir WhatsApp'))}
            title={whatsapp ? undefined : 'Cargá un teléfono válido en el proveedor'}
            className="h-9 rounded-pastilla bg-texto px-3.5 text-cuerpo font-medium text-superficie hover:opacity-90 disabled:opacity-40">WhatsApp</button>
          <button type="button" disabled={!digitos} onClick={() => openUrl(`tel:${digitos}`).catch(() => toast.error('No se pudo iniciar la llamada'))} className={boton}>Llamar</button>
          <button type="button" disabled={!telefono} onClick={() => void copiar()} className={boton}>Copiar teléfono</button>
        </div>
      </header>

      {/* Lo que se le debe (cuentas por pagar; solo con permiso de Finanzas) */}
      <DeudasProveedor proveedorId={proveedor.id} />

      {/* Números del año */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tarjeta etiqueta="ENTREGAS COMPLETAS"
          valor={datos ? (datos.pctCompletas === null ? '—' : `${Math.round(datos.pctCompletas)}%`) : '…'}
          nota={datos ? (datos.recepciones ? `${datos.completas} de ${datos.recepciones} recepciones de ${datos.anio}` : `Sin recepciones en ${datos.anio}`) : ''}>
          {datos?.pctCompletas != null && (
            <div className="mt-2 h-1.5 rounded-pastilla bg-superficie-suave">
              <div className={cn('h-1.5 rounded-pastilla', datos.pctCompletas >= 85 ? 'bg-ok' : datos.pctCompletas >= 70 ? 'bg-alerta' : 'bg-error')}
                style={{ width: `${Math.max(2, datos.pctCompletas)}%` }} />
            </div>
          )}
        </Tarjeta>
        <Tarjeta etiqueta="DEMORA PROMEDIO" valor={datos ? textoDemora(datos.demoraDias) : '…'}
          nota={datos?.ordenesConDemora ? `Del envío de la orden a la recepción completa · ${datos.ordenesConDemora} orden${datos.ordenesConDemora === 1 ? '' : 'es'}` : 'Del envío de la orden a la recepción completa'} />
        <Tarjeta etiqueta="FALTANTES Y DAÑADOS" valor={datos ? `${num(datos.faltantes)} · ${num(datos.danados)}` : '…'}
          nota="Faltantes: pendientes en órdenes parciales. Dañados o vencidos: en las recepciones del año." />
        {verCostos && (
          <Tarjeta etiqueta={`AUMENTO EN ${datos?.anio ?? new Date().getFullYear()}`}
            valor={datos ? (datos.aumentoPromedio === null ? 'Sin datos todavía' : pct(datos.aumentoPromedio)) : '…'}
            nota={datos?.aumentos.length ? `Promedio de ${datos.aumentos.length} producto${datos.aumentos.length === 1 ? '' : 's'}: primer costo del año contra el último` : 'Sale de los cambios de costo en sus recepciones'}
            claseValor={datos?.aumentoPromedio != null && datos.aumentoPromedio > 0 ? 'text-error' : undefined} />
        )}
      </div>

      <div className="flex flex-wrap gap-4">
        {/* Contacto */}
        <section className="flex min-w-0 flex-[1_1_300px] flex-col gap-1 rounded-panel border border-borde bg-superficie p-5">
          <h3 className="mb-1 text-seccion font-semibold">Datos de contacto</h3>
          {contacto.length === 0 ? <p className="text-texto-2">Sin datos de contacto cargados.</p> : contacto.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3 border-t border-borde py-2 first:border-0">
              <span className="text-texto-2">{k}</span><span className="text-right font-medium">{v}</span>
            </div>
          ))}
        </section>

        {/* Aumentos por producto */}
        {verCostos && (
          <section className="flex min-w-0 flex-[2_1_420px] flex-col gap-2 rounded-panel border border-borde bg-superficie p-5">
            <h3 className="text-seccion font-semibold">Aumentos de costo del año</h3>
            {!datos || datos.aumentos.length === 0 ? <p className="text-texto-2">Sin cambios de costo en {datos?.anio ?? 'este año'}.</p> : (
              <table className="w-full border-collapse tabular-nums">
                <thead><tr className="border-b border-borde text-left font-mono text-[11px] uppercase text-texto-3">
                  <th className="py-2 font-normal">Producto</th><th className="px-2 py-2 text-right font-normal">Primer costo</th>
                  <th className="px-2 py-2 text-right font-normal">Último</th><th className="py-2 text-right font-normal">Aumento</th>
                </tr></thead>
                <tbody>
                  {datos.aumentos.map(x => (
                    <tr key={x.productoId} className="border-b border-borde last:border-0">
                      <td className="py-2 font-medium">{x.nombre}</td>
                      <td className="px-2 py-2 text-right text-texto-2">{formatearPesos(x.primero)}</td>
                      <td className="px-2 py-2 text-right">{formatearPesos(x.ultimo)}</td>
                      <td className={cn('py-2 text-right font-medium', x.pct > 0 ? 'text-error' : x.pct < 0 ? 'text-ok' : 'text-texto-2')}>{pct(x.pct)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        )}
      </div>

      <div className="flex flex-wrap gap-4">
        <section className="flex min-w-0 flex-[1_1_360px] flex-col gap-1 rounded-panel border border-borde bg-superficie p-5">
          <h3 className="mb-1 text-seccion font-semibold">Últimas órdenes</h3>
          {ultimasOrdenes.length === 0 ? <p className="text-texto-2">Todavía no hay órdenes.</p> : ultimasOrdenes.map(o => (
            <button key={o.id} type="button" onClick={() => onVerOrden(o)}
              className="flex items-center justify-between gap-3 rounded-control px-2 py-2 text-left hover:bg-superficie-suave">
              <span><span className="font-mono font-medium">{numeroOrden(o.numero)}</span>
                <span className="ml-2 text-texto-2">{format(new Date(o.fechaEnvio ?? o.creadoEn), 'dd/MM/yyyy')}</span></span>
              <span className="flex items-center gap-2">
                {verCostos && <span className="font-medium">{formatearPesos(o.total)}</span>}
                <span className={cn('rounded-pastilla px-2.5 py-0.5 text-[12px] font-medium', ESTADO_ORDEN_CLASE[o.estado])}>{ESTADO_ORDEN_LABEL[o.estado]}</span>
              </span>
            </button>
          ))}
        </section>
        <section className="flex min-w-0 flex-[1_1_360px] flex-col gap-1 rounded-panel border border-borde bg-superficie p-5">
          <h3 className="mb-1 text-seccion font-semibold">Últimas recepciones</h3>
          {recepciones.length === 0 ? <p className="text-texto-2">Todavía no hay recepciones.</p> : recepciones.map(r => (
            <button key={r.id} type="button" onClick={() => setAbierta(r)}
              className="flex items-center justify-between gap-3 rounded-control px-2 py-2 text-left hover:bg-superficie-suave">
              <span><span className="font-mono font-medium">{numeroRecepcion(r.numero)}</span>
                <span className="ml-2 text-texto-2">{format(new Date(r.confirmadoEn), 'dd/MM/yyyy')} · {r.ordenNumero ? numeroOrden(r.ordenNumero) : 'Directa'}</span></span>
              {verCostos && <span className="font-medium">{formatearPesos(r.totalCobrado)}</span>}
            </button>
          ))}
        </section>
      </div>

      <div className="flex items-start gap-2 rounded-tarjeta border border-borde bg-fondo px-3.5 py-3 text-[13px] leading-relaxed text-texto-2">
        <Info size={14} className="mt-0.5 shrink-0 text-texto-3" aria-hidden="true" />
        <span>Estos números salen solos de cada recepción: cuántas entregas llegaron completas, cuántos días tardaron desde la orden y cuánto subieron los costos desde enero.</span>
      </div>

      {abierta && <DetalleRecepcion r={abierta} verCostos={verCostos} onCerrar={() => setAbierta(null)} />}
    </div>
  )
}

const Tarjeta = ({ etiqueta, valor, nota, claseValor, children }: {
  etiqueta: string; valor: string; nota: string; claseValor?: string; children?: React.ReactNode
}) => (
  <div className="rounded-tarjeta border border-borde bg-superficie p-4">
    <div className="font-mono text-etiqueta text-texto-3">{etiqueta}</div>
    <div className={cn('mt-2 text-[24px] font-semibold tracking-[-0.02em] tabular-nums', claseValor)}>{valor}</div>
    {children}
    <div className="mt-1.5 text-[12px] leading-snug text-texto-2">{nota}</div>
  </div>
)
