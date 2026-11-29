import { useCallback, useEffect, useState } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import { ChevronDown, IdCard, Mail, MapPin, MessageCircle, MessageSquare, Pencil, Phone, Printer, Trash2 } from 'lucide-react'
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { cn } from '../../lib/utils'
import { useClientesStore } from '../../store/clientesStore'
import { itemsDeVentas } from '../../store/cajaStore'
import { toast } from '../../store/toastStore'
import type { Cliente } from '../../types/clientes'
import type { ItemVentaCaja } from '../../types/caja'
import { ETIQUETA_FORMA } from '../../types/pos'
import { reimprimirVenta, whatsappDeVenta } from '../../components/ticket/BotonesVenta'
import { UNIDAD_ABREVIADA, permiteDecimales } from '../../types/inventario'
import { formatearPesos } from '../../lib/dinero'
import { useEdicion, usePermiso } from '../../lib/permisos'
import { abrirWhatsApp, linkWhatsApp } from '../../lib/whatsapp'
import { TelefonoInvalido } from '../../components/whatsapp/TelefonoInvalido'
import { DialogoAviso } from '../../components/whatsapp/DialogoAviso'
import { mensajeDeSaldo } from '../../lib/whatsapp/mensajes'
import { useAvisoActivo } from '../../lib/whatsapp/plantillas'
import { alRegistrar, ultimoEnvio } from '../../lib/whatsapp/registro'
import { fichaCliente, haceCuanto, type EntradaHistorial, type ResumenFicha, type TipoEntrada } from '../../lib/clientes/resumen'
import { DeudasCliente } from '../../components/finanzas/DeudasCliente'
import { SaldoFavorCliente } from '../../components/finanzas/SaldoFavorCliente'
import { Boton, Segmentado, campo } from '../../components/ui/kit'
import { ModalDevolucion } from '../devoluciones/ModalDevolucion'
import { iniciales } from './ListadoClientes'

// Ficha del cliente (Clientes.dc.html): contacto (WhatsApp, llamar), resumen de compras, deuda y
// saldo a favor, notas e historial (ventas que se despliegan con su detalle, presupuestos, OT,
// devoluciones y mensajes).

const money = formatearPesos
const num = (n: number | null, largo = 4) => (n == null ? '' : `#${String(n).padStart(largo, '0')}`)
const dia = (iso: string) => format(new Date(iso), 'dd/MM/yy')

type FiltroHistorial = 'todo' | 'venta' | 'presupuesto' | 'ot' | 'devolucion'

interface FichaClienteProps {
  cliente: Cliente
  /** Cambia cuando hay que volver a leer (p. ej. después de una devolución). */
  onCambio: () => void
  onEditar: () => void
  onEliminado: () => void
  onIrLog: () => void
}

export const FichaCliente = ({ cliente: c, onCambio, onEditar, onEliminado, onIrLog }: FichaClienteProps) => {
  const { actualizarCliente, seleccionarCliente, eliminarCliente } = useClientesStore()
  const ed = useEdicion('clientes')
  const verDevoluciones = usePermiso('devoluciones') !== 'sin_acceso'
  const puedeDevolver = usePermiso('devoluciones') === 'editar'
  const [resumen, setResumen] = useState<ResumenFicha | null>(null)
  const [historial, setHistorial] = useState<EntradaHistorial[]>([])
  const [filtro, setFiltro] = useState<FiltroHistorial>('todo')
  const [abiertas, setAbiertas] = useState<Set<number>>(new Set())
  const [items, setItems] = useState<Record<number, ItemVentaCaja[]>>({})
  const [notas, setNotas] = useState(c.notas ?? '')
  const [guardando, setGuardando] = useState(false)
  const [confirmarBorrar, setConfirmarBorrar] = useState(false)
  const [devolverVenta, setDevolverVenta] = useState<number | null>(null)
  const [recargar, setRecargar] = useState(0)
  // Saldo en cuenta corriente por WhatsApp (39): solo el total, nunca el detalle.
  const avisoSaldo = useAvisoActivo('saldo')
  const [debe, setDebe] = useState<string | null>(null)
  const [saldoAvisado, setSaldoAvisado] = useState<string | null>(null)
  const [avisarSaldo, setAvisarSaldo] = useState(false)
  useEffect(() => {
    const leer = () => {
      mensajeDeSaldo(c.id).then(m => setDebe(m?.valores.saldo ?? null)).catch(() => setDebe(null))
      ultimoEnvio('saldo', c.id).then(setSaldoAvisado).catch(() => setSaldoAvisado(null))
    }
    leer()
    return alRegistrar(leer)
  }, [c.id, recargar])

  const cargar = useCallback(() => {
    fichaCliente(c.id).then(f => { setResumen(f.resumen); setHistorial(f.historial) })
      .catch(e => { console.error('ficha del cliente', e); toast.error('No se pudo cargar la ficha del cliente') })
  }, [c.id])
  useEffect(() => { cargar(); setAbiertas(new Set()); setNotas(c.notas ?? ''); setConfirmarBorrar(false) }, [cargar, c.notas])

  const alternar = async (ventaId: number) => {
    const s = new Set(abiertas)
    if (s.has(ventaId)) s.delete(ventaId)
    else {
      s.add(ventaId)
      if (!items[ventaId]) {
        try { const r = await itemsDeVentas([ventaId]); setItems(prev => ({ ...prev, [ventaId]: r[ventaId] ?? [] })) }
        catch (e) { console.error('ítems de la venta', e) }
      }
    }
    setAbiertas(s)
  }

  const guardarNotas = async () => {
    setGuardando(true)
    try { await actualizarCliente(c.id, { notas }); seleccionarCliente({ ...c, notas }) }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudieron guardar las notas') }
    finally { setGuardando(false) }
  }

  const borrar = async () => {
    try { await eliminarCliente(c.id); toast.success(`Cliente «${c.nombre}» eliminado`); onEliminado() }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo eliminar') }
  }

  const wa = linkWhatsApp(c.telefono, '')
  const tel = c.telefono.replace(/[^\d+]/g, '')
  const abrir = (url: string, error: string) => { openUrl(url).catch(() => toast.error(error)) }

  const visibles = historial.filter(h => filtro === 'todo' || h.tipo === filtro)
  const desde = format(new Date(c.creadoEn), "MMMM yyyy", { locale: es })

  return (
    <aside className="flex min-h-0 min-w-0 flex-col gap-3.5 overflow-y-auto rounded-panel border border-borde bg-superficie p-5 text-cuerpo text-texto">
      <div className="flex items-center gap-3">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-acento-suave text-[16px] font-semibold text-acento-texto">{iniciales(c.nombre)}</span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[18px] font-semibold">{c.nombre}</div>
          <div className="text-[13px] text-texto-2">{c.categoria} · desde {desde}</div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {wa && <Boton className="h-9" onClick={() => { abrirWhatsApp(wa).catch(() => toast.error('No se pudo abrir WhatsApp')) }}><MessageCircle size={14} />WhatsApp</Boton>}
        {tel && <Boton className="h-9" onClick={() => abrir(`tel:${tel}`, 'No se pudo abrir la llamada')}><Phone size={14} />Llamar</Boton>}
        <Boton className="h-9" onClick={onEditar} {...ed}><Pencil size={14} />Editar</Boton>
        <Boton className="h-9" onClick={onIrLog}><MessageSquare size={14} />Mensajes</Boton>
      </div>

      {c.telefono.trim() && !wa && <TelefonoInvalido chico nombre={c.nombre} telefono={c.telefono} texto="" onCorregir={onEditar} />}

      {(c.telefono || c.email || c.direccion || c.documento) && (
        <div className="flex flex-col gap-1 text-[13px] text-texto-2">
          {c.telefono && <span className="flex items-center gap-2"><Phone size={13} className="text-texto-3" aria-hidden="true" /><span className="font-mono">{c.telefono}</span></span>}
          {c.email && <span className="flex items-center gap-2"><Mail size={13} className="text-texto-3" aria-hidden="true" />{c.email}</span>}
          {c.documento && <span className="flex items-center gap-2"><IdCard size={13} className="text-texto-3" aria-hidden="true" /><span className="font-mono">{c.documento}</span></span>}
          {c.direccion && <span className="flex items-center gap-2"><MapPin size={13} className="text-texto-3" aria-hidden="true" />{c.direccion}</span>}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2.5">
        <Dato valor={money(resumen?.comprado ?? 0)} nota={`Total comprado${resumen?.compradoEsteAnio ? ` · ${money(resumen.compradoEsteAnio)} en ${new Date().getFullYear()}` : ''}`} />
        <Dato valor={resumen?.ultimaCompra ? haceCuanto(resumen.ultimaCompra) : '—'} nota="Última compra" />
        <Dato valor={money(resumen?.ticketPromedio ?? 0)} nota={`Ticket promedio${resumen?.compras ? ` · ${resumen.compras} compra${resumen.compras === 1 ? '' : 's'}` : ''}`} />
        <Dato valor={resumen?.frecuenciaDias ? `cada ${resumen.frecuenciaDias} día${resumen.frecuenciaDias === 1 ? '' : 's'}` : '—'} nota="Frecuencia de compra" />
      </div>

      {/* Lo que debe y lo que tiene a favor */}
      <div className="flex flex-col gap-2 [&>section]:mb-0">
        <DeudasCliente key={`d${recargar}`} clienteId={c.id} />
        <SaldoFavorCliente clienteId={c.id} recargar={recargar} />
        {debe && avisoSaldo && (
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-texto-2">
            <Boton className="h-8 px-3 text-[12px]" onClick={() => setAvisarSaldo(true)}><MessageCircle size={13} />Recordar el saldo por WhatsApp</Boton>
            {saldoAvisado && <span>Avisado el {format(new Date(saldoAvisado), 'dd/MM/yy')}</span>}
          </div>
        )}
      </div>

      <label className="flex flex-col gap-1.5 text-[12px] text-texto-2">Notas
        <textarea value={notas} onChange={e => setNotas(e.target.value)} rows={2} placeholder="Preferencias, condiciones de pago…"
          className={cn(campo, 'h-auto resize-none py-2')} />
      </label>
      {notas !== (c.notas ?? '') && (
        <Boton principal className="h-9 self-end" onClick={() => void guardarNotas()} disabled={guardando} {...ed}>{guardando ? 'Guardando…' : 'Guardar notas'}</Boton>
      )}

      <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-[11px] tracking-[0.08em] text-texto-3">HISTORIAL</span>
        <Segmentado chico etiqueta="Qué mostrar" valor={filtro} onCambiar={setFiltro}
          opciones={[
            { id: 'todo', label: 'Todo' }, { id: 'venta', label: 'Compras' }, { id: 'presupuesto', label: 'Presupuestos' },
            { id: 'ot', label: 'OT' }, ...(verDevoluciones ? [{ id: 'devolucion' as const, label: 'Devoluciones' }] : []),
          ]} />
      </div>
      <div className="flex flex-col">
        {visibles.length === 0 && <p className="border-t border-borde py-3 text-[13px] text-texto-3">Nada para mostrar todavía.</p>}
        {visibles.filter(h => verDevoluciones || h.tipo !== 'devolucion').map(h => h.tipo === 'venta' ? (
          <Venta key={h.clave} h={h} abierta={abiertas.has(h.id)} items={items[h.id]} onAlternar={() => void alternar(h.id)}
            onDevolver={puedeDevolver && h.numero != null ? () => setDevolverVenta(h.numero) : undefined} />
        ) : (
          <div key={h.clave} className="flex items-start justify-between gap-3 border-t border-borde py-2.5 text-[13px]">
            <span className="min-w-0">
              <span className="block font-medium">{tituloEntrada(h)}</span>
              <span className="mt-0.5 block truncate text-texto-2">{dia(h.fecha)}{h.tipo !== 'mensaje' && h.detalle ? ` · ${h.detalle}` : ''}</span>
            </span>
            {h.monto != null && (
              <span className={cn('shrink-0 font-mono font-medium tabular-nums', h.tipo === 'devolucion' && 'text-error')}>
                {h.tipo === 'devolucion' ? '− ' : ''}{money(h.monto)}
              </span>
            )}
          </div>
        ))}
      </div>

      <div className="mt-auto border-t border-borde pt-3">
        {confirmarBorrar ? (
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <span className="text-texto-2">¿Eliminar a {c.nombre}? Sus ventas y OT quedan, sin cliente.</span>
            <Boton peligro className="h-8" onClick={() => void borrar()} {...ed}>Eliminar</Boton>
            <Boton className="h-8" onClick={() => setConfirmarBorrar(false)}>No</Boton>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirmarBorrar(true)} {...ed}
            className="flex items-center gap-1.5 text-[12px] text-texto-3 hover:text-error disabled:opacity-40"><Trash2 size={12} />Eliminar cliente</button>
        )}
      </div>

      <DialogoAviso abierto={avisarSaldo} cargar={() => mensajeDeSaldo(c.id)} onCerrar={() => setAvisarSaldo(false)} onEnviado={cargar} />
      <ModalDevolucion open={devolverVenta != null} ventaNumeroInicial={devolverVenta ?? undefined}
        onClose={() => { setDevolverVenta(null); cargar(); setRecargar(r => r + 1); onCambio() }} />
    </aside>
  )
}

const Dato = ({ valor, nota }: { valor: string; nota: string }) => (
  <div className="min-w-0 rounded-tarjeta bg-superficie-suave p-3">
    <div className="truncate font-mono text-[18px] font-semibold tabular-nums">{valor}</div>
    <div className="truncate text-[12px] text-texto-2">{nota}</div>
  </div>
)

const TITULO: Record<TipoEntrada, string> = { venta: 'Venta', presupuesto: 'Presupuesto', ot: 'OT', devolucion: 'Devolución', mensaje: 'Mensaje' }

function tituloEntrada(h: EntradaHistorial): string {
  if (h.tipo === 'mensaje') return h.detalle || 'Mensaje'
  const n = num(h.numero, h.tipo === 'devolucion' ? 3 : 4)
  return `${TITULO[h.tipo]} ${n}`
}

const cantidad = (it: ItemVentaCaja) => {
  const n = it.cantidad.toLocaleString('es-AR', { maximumFractionDigits: 3 })
  return permiteDecimales(it.unidadMedida) ? `${n} ${UNIDAD_ABREVIADA[it.unidadMedida]}` : n
}

/** Venta del historial: se despliega con sus ítems (regla general de las listas de ventas). */
const Venta = ({ h, abierta, items, onAlternar, onDevolver }: {
  h: EntradaHistorial; abierta: boolean; items?: ItemVentaCaja[]; onAlternar: () => void; onDevolver?: () => void
}) => {
  const forma = h.formaPago ? ETIQUETA_FORMA[h.formaPago] ?? h.formaPago : ''
  return (
    <div className="border-t border-borde">
      <button type="button" onClick={onAlternar} aria-expanded={abierta}
        className="flex w-full items-center justify-between gap-3 py-2.5 text-left text-[13px]">
        <span className="min-w-0">
          <span className="block font-medium underline decoration-borde-fuerte underline-offset-[3px]">Venta {num(h.numero)}</span>
          <span className="mt-0.5 block truncate text-texto-2">
            {dia(h.fecha)} · {h.productos ?? 0} producto{h.productos === 1 ? '' : 's'}{forma ? ` · ${forma}` : ''}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <span className="font-mono font-medium tabular-nums">{money(h.monto ?? 0)}</span>
          <ChevronDown size={14} aria-hidden="true" className={cn('text-texto-2 transition-transform', abierta && 'rotate-180')} />
        </span>
      </button>
      {abierta && (
        <div className="mb-2.5 rounded-control bg-fondo px-3 pb-3 pt-1">
          {!items ? <div className="py-2 text-[13px] text-texto-3">Cargando…</div> : items.map(it => (
            <div key={it.id} className="flex justify-between gap-2.5 border-b border-borde py-2 text-[13px] tabular-nums">
              <span className="min-w-0">{it.nombre} <span className="text-texto-2">× {cantidad(it)}</span></span>
              <span className="shrink-0 font-mono font-medium">{money(it.subtotal)}</span>
            </div>
          ))}
          {(h.credito ?? 0) > 0 && (
            <div className="flex justify-between gap-2.5 py-1.5 text-[12px] text-texto-2"><span>Cambio (crédito de una devolución)</span><span className="font-mono">− {money(h.credito ?? 0)}</span></div>
          )}
          {(h.saldoUsado ?? 0) > 0 && (
            <div className="flex justify-between gap-2.5 py-1.5 text-[12px] text-texto-2"><span>Pagado con saldo a favor</span><span className="font-mono">− {money(h.saldoUsado ?? 0)}</span></div>
          )}
          <div className="flex justify-between gap-2.5 pt-2.5 text-[13px]">
            <span className="text-texto-2">{items ? `${items.length} producto${items.length === 1 ? '' : 's'}` : ''}</span>
            <span className="font-mono font-semibold">Total {money(h.monto ?? 0)}</span>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <Boton className="h-[30px] px-3 text-[12px]" onClick={() => void reimprimirVenta(h.id)}><Printer size={13} />Reimprimir ticket</Boton>
            <Boton className="h-[30px] px-3 text-[12px]" onClick={() => void whatsappDeVenta(h.id)}><MessageCircle size={13} />WhatsApp</Boton>
            {onDevolver && <Boton className="h-[30px] px-3 text-[12px]" onClick={onDevolver}>Devolución o cambio</Boton>}
          </div>
        </div>
      )}
    </div>
  )
}
