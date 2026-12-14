import { conCaja } from '../../lib/numeracion'
import { useEffect, useMemo, useState } from 'react'
import { cn } from '../../lib/utils'
import { useDevolucionesStore, numeroDevolucion } from '../../store/devolucionesStore'
import { usePosStore } from '../../store/posStore'
import { useNavigationStore } from '../../store/navigationStore'
import { toast } from '../../store/toastStore'
import { autorizar, confirmarConPinDueno } from '../../lib/autorizacion'
import { leerInfoCajas } from '../../lib/miCaja'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { usePDF } from '../../hooks/usePDF'
import { useNegocio } from '../../hooks/useNegocio'
import { PDFDevolucion } from '../../lib/pdf/documentos/PDFDevolucion'
import {
  MOTIVOS_DEVOLUCION, MOTIVOS_SIN_STOCK, type Devolucion, type OrigenDevolucion, type OrigenItem, type ResolucionDevolucion, type TipoDevolucion,
} from '../../types/devoluciones'
import { ETIQUETA_FORMA } from '../../types/pos'
import { getDb } from '../../db'
import { reintegrarMP } from '../../lib/mercadopago'
import { Search, Minus, Plus, CheckCircle2, Download, AlertTriangle } from 'lucide-react'
import { format } from 'date-fns'
import { formatearPesos, porCantidad } from '../../lib/dinero'
import { useEdicion, usePermiso } from '../../lib/permisos'
import { diasDesde, leerDiasDevolucion, DIAS_DEVOLUCION_DEFAULT } from '../../lib/plazoDevolucion'
import { Boton, Dialogo, Segmentado, campo, etiqueta } from '../../components/ui/kit'
import { ElegirCliente, type ClienteElegido } from '../../components/ui/ElegirCliente'
import { cambioDeDevolucion } from '../../lib/cambiosPendientes'
import type { PlatoDevuelto } from '../../lib/gastronomia/partes'
import { DialogoNotasMesa } from '../punto-venta/NotasCreditoMesa'

// Nueva devolución (Devoluciones.dc.html): buscar la venta del POS o la OT, elegir qué se
// devuelve y cuánto, si vuelve al stock, el motivo y cómo se le devuelve (dinero, cambio por
// otro producto o saldo a favor). Cada ítem se identifica por su itemId (dos "Producto X" de
// la misma venta tienen productoId 0). El código del ticket, cuando se imprima, va a traer
// el número de venta: la búsqueda ya funciona por número.

const money = formatearPesos
/** Lo que se pagó por `cantidad` unidades del ítem (entero: lo pagado justo, sin perder centavos). */
const pagado = (it: OrigenItem, cantidad: number) =>
  it.pagadoTotal != null && cantidad >= it.cantidadOriginal ? it.pagadoTotal : porCantidad(it.precioUnitario, cantidad)

interface ModalDevolucionProps {
  open: boolean
  onClose: () => void
  otNumeroInicial?: number
  /** Abre con esta venta del punto de venta ya buscada (desde la ficha del cliente). */
  ventaNumeroInicial?: number
  onDevolucion?: (d: Devolucion) => void
}

/** Estado de cada ítem en el origen: cuánto devuelve y si vuelve al stock. */
interface Marca { cantidad: number; vuelveStock: boolean; motivoSinStock: string }

const OPCIONES: { id: ResolucionDevolucion; titulo: string }[] = [
  { id: 'dinero', titulo: 'Dinero' },
  { id: 'cambio', titulo: 'Cambio por otro producto' },
  { id: 'saldo', titulo: 'Saldo a favor para la próxima compra' },
]

export const ModalDevolucion = ({ open, onClose, otNumeroInicial, ventaNumeroInicial, onDevolucion }: ModalDevolucionProps) => {
  const { buscarOT, buscarVentaPOS, crearDevolucion } = useDevolucionesStore()
  const ed = useEdicion('devoluciones')
  const puedeCaja = usePermiso('caja-diaria') === 'editar'
  const negocio = useNegocio()
  const { descargar, generando } = usePDF()

  const [tipo, setTipo] = useState<TipoDevolucion>('pos')
  const [numeroInput, setNumeroInput] = useState('')
  const [origen, setOrigen] = useState<OrigenDevolucion | null>(null)
  const [buscando, setBuscando] = useState(false)
  const [errorBusqueda, setErrorBusqueda] = useState('')
  const [plazo, setPlazo] = useState(DIAS_DEVOLUCION_DEFAULT)

  const [marcas, setMarcas] = useState<Record<number, Marca>>({})
  const [motivo, setMotivo] = useState('')
  const [motivoOtro, setMotivoOtro] = useState('')
  const [observacion, setObservacion] = useState('')
  const [resolucion, setResolucion] = useState<ResolucionDevolucion>('dinero')
  const [forma, setForma] = useState('efectivo')
  const [cliente, setCliente] = useState<ClienteElegido | null>(null)

  const [procesando, setProcesando] = useState(false)
  const [creada, setCreada] = useState<Devolucion | null>(null)
  // 57: la mesa facturada por partes: el bloque con una nota de crédito por factura. alCerrar: sigue el cambio.
  const [notasMesa, setNotasMesa] = useState<{ ventaId: number; devuelto: number; platos: PlatoDevuelto[]; alCerrar?: () => void } | null>(null)

  const reset = () => {
    setTipo('pos'); setNumeroInput(''); setOrigen(null); setBuscando(false); setErrorBusqueda('')
    setMarcas({}); setMotivo(''); setMotivoOtro(''); setObservacion(''); setResolucion(puedeCaja ? 'dinero' : 'cambio')
    setForma('efectivo'); setCliente(null); setProcesando(false); setCreada(null); setNotasMesa(null)
  }

  // Pre-carga desde DetalleOT (OT) o desde la ficha del cliente (venta)
  useEffect(() => {
    if (!open) return
    reset()
    leerDiasDevolucion().then(setPlazo).catch(e => console.error('plazo de devolución', e))
    const inicial = otNumeroInicial != null ? { tipo: 'ot' as const, n: otNumeroInicial }
      : ventaNumeroInicial != null ? { tipo: 'pos' as const, n: ventaNumeroInicial } : null
    if (inicial) {
      setTipo(inicial.tipo); setNumeroInput(String(inicial.n))
      ;(async () => {
        setBuscando(true)
        const o = inicial.tipo === 'ot' ? await buscarOT(inicial.n) : await buscarVentaPOS(inicial.n)
        setBuscando(false)
        if (o) aplicarOrigen(o)
      })()
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, otNumeroInicial, ventaNumeroInicial])

  // Al encontrar el origen, arranca con todo marcado y volviendo al stock: se destilda lo que no.
  const aplicarOrigen = (o: OrigenDevolucion) => {
    setOrigen(o)
    setMarcas(Object.fromEntries(o.items.map(it => [it.itemId, { cantidad: it.cantidadOriginal, vuelveStock: it.productoId !== 0, motivoSinStock: '' }])))
    setCliente(o.clienteId && o.clienteNombre ? { id: o.clienteId, nombre: o.clienteNombre } : null)
    setForma('efectivo')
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

  const marcar = (itemId: number, cambios: Partial<Marca>) =>
    setMarcas(m => ({ ...m, [itemId]: { ...m[itemId], ...cambios } }))
  const setCantidad = (itemId: number, cant: number, max: number) =>
    marcar(itemId, { cantidad: Math.max(0, Math.min(max, cant)) })

  // "Producto defectuoso": lo devuelto no vuelve al stock (se puede volver a tildar).
  const cambiarMotivo = (m: string) => {
    setMotivo(m)
    if (!origen) return
    if (m === 'Producto defectuoso') {
      setMarcas(prev => Object.fromEntries(Object.entries(prev).map(([k, v]) => [k, { ...v, vuelveStock: false, motivoSinStock: v.motivoSinStock || 'Dañado' }])))
    }
  }

  const totalDevuelto = useMemo(() => {
    if (!origen) return 0
    return origen.items.reduce((s, it) => s + pagado(it, marcas[it.itemId]?.cantidad ?? 0), 0)
  }, [origen, marcas])

  const itemsADevolver = useMemo(() =>
    origen ? origen.items.filter(it => (marcas[it.itemId]?.cantidad ?? 0) > 0) : [],
  [origen, marcas])

  const diasPasados = origen ? diasDesde(origen.fecha) : 0
  const fueraDePlazo = origen != null && diasPasados > plazo

  const motivoFinal = motivo === 'Otro' ? motivoOtro.trim() : motivo
  const faltaMotivoStock = itemsADevolver.some(it => it.productoId !== 0 && !marcas[it.itemId]?.vuelveStock && !marcas[it.itemId]?.motivoSinStock)
  const faltaCliente = resolucion === 'saldo' && !cliente
  const sinPermisoDinero = resolucion === 'dinero' && !puedeCaja
  const puedeConfirmar = itemsADevolver.length > 0 && motivoFinal !== '' && !faltaMotivoStock && !faltaCliente && !sinPermisoDinero && !procesando

  // El medio original (si no fue efectivo) para devolver por el mismo.
  const formaOriginal = origen?.formaPago && ['transferencia', 'tarjeta'].includes(origen.formaPago) ? origen.formaPago : null
  // Cobrada con Mercado Pago (QR o transferencia verificada): se puede devolver por Mercado Pago.
  const [cobroMP, setCobroMP] = useState<{ orderId: string | null; paymentId: string | null; forma: string } | null>(null)
  useEffect(() => {
    setCobroMP(null)
    if (!origen?.ventaPosId) return
    void getDb().then(db => db.select<{ mp_order_id: string | null; mp_payment_id: string | null; forma_pago: string }[]>(
      `SELECT mp_order_id, mp_payment_id, forma_pago FROM cobros_caja WHERE venta_pos_id = ? AND mp_verificado = 1 AND monto > 0 ORDER BY id LIMIT 1`, [origen.ventaPosId]))
      .then(f => setCobroMP(f[0] ? { orderId: f[0].mp_order_id, paymentId: f[0].mp_payment_id, forma: f[0].forma_pago } : null))
      .catch(() => setCobroMP(null))
  }, [origen?.ventaPosId])

  const confirmar = async () => {
    if (!origen || !puedeConfirmar) return
    // Fuera de plazo: según el rol, puede, necesita el PIN de un superior o no puede.
    const permiso = fueraDePlazo ? await autorizar({ accion: 'devolucion_fuera_plazo', titulo: `Devolución fuera de plazo (hace ${diasPasados} días)`, resumen: [`Plazo: ${plazo} días`, `Hace ${diasPasados} días`] }) : null
    if (fueraDePlazo && !permiso) return
    setProcesando(true)
    try {
      // Por Mercado Pago: primero el reintegro en Mercado Pago; si falla, no se registra nada.
      if (resolucion === 'dinero' && forma === 'mp' && cobroMP) {
        // Multi-local (3.9.0): el reintegro lo hace una caja del local de la venta; desde otro
        // local, solo el dueño con su PIN (el servidor también lo verifica).
        let dueno: { dni: string; pin: string } | undefined
        const info = await leerInfoCajas()
        if (origen.localId && info.yo !== 'local' && origen.localId !== info.localId) {
          if (!useAuthGlobalStore.getState().usuario?.esAdminGeneral) {
            toast.error('El reintegro por Mercado Pago lo hace una caja del local de la venta (o el dueño, con su PIN). Podés devolver en efectivo.')
            return
          }
          const ok = await confirmarConPinDueno({ accion: 'reintegro_otro_local', titulo: 'Reintegro de una venta de otro local', resumen: [origen.otraCaja ?? 'Otro local', formatearPesos(totalDevuelto)] })
          if (!ok) return
          dueno = ok
        }
        await reintegrarMP({ orderId: cobroMP.orderId, paymentId: cobroMP.orderId ? null : cobroMP.paymentId, monto: totalDevuelto, dueno })
      }
      const d = await crearDevolucion({
        tipo: origen.tipo,
        otId: origen.otId,
        ventaPosId: origen.ventaPosId,
        clienteId: cliente?.id ?? origen.clienteId,
        clienteNombre: cliente?.nombre ?? origen.clienteNombre,
        motivo: motivoFinal,
        observacion: observacion.trim() || null,
        resolucion,
        formaDevolucion: resolucion === 'dinero' ? (forma === 'mp' ? (cobroMP?.forma ?? 'qr') : forma) : null,
        fueraPlazoDias: fueraDePlazo ? diasPasados : null,
        autorizadoPor: permiso?.autorizo ?? null,
        items: itemsADevolver.map(it => {
          const m = marcas[it.itemId]
          const vuelve = it.productoId !== 0 && m.vuelveStock
          return {
            itemOrigenId: it.itemId, productoId: it.productoId, nombre: it.nombre, cantidadOriginal: it.cantidadOriginal,
            cantidadDevuelta: m.cantidad, precioUnitario: it.precioUnitario, subtotalDevuelto: pagado(it, m.cantidad),
            vuelveStock: vuelve, motivoSinStock: vuelve ? null : (it.productoId === 0 ? 'Producto X' : m.motivoSinStock),
          }
        }),
      })
      onDevolucion?.(d)
      // 40 (ARCA): si la venta estaba facturada, la nota de crédito por lo devuelto (sola o preguntando).
      let porPartes = false
      if (origen.ventaPosId) {
        try {
          const { comprobanteDeVenta } = await import('../../lib/arca/emitir')
          const fac = await comprobanteDeVenta(origen.ventaPosId)
          if (fac?.estado === 'autorizado') {
            const { leerFacturacion } = await import('../../lib/arca/config')
            const f = await leerFacturacion()
            if (f.ncDevolucion === 'sola' || window.confirm(`La venta tenía factura. ¿Hacer la nota de crédito por ${money(d.totalDevuelto)}?`)) {
              const { notaDeCreditoDeDevolucion } = await import('../../lib/arca/facturar')
              const nc = await notaDeCreditoDeDevolucion(origen.ventaPosId, d.id, d.totalDevuelto)
              if (nc?.estado === 'autorizado') toast.success('Nota de crédito autorizada por ARCA')
              else if (nc?.estado === 'pendiente') toast.info('La nota de crédito quedó en cola: sale sola al volver la conexión con ARCA.')
              else if (nc) toast.error('ARCA rechazó la nota de crédito: corregila en Configuración → Facturación.')
            }
          }
          // 57: la mesa facturada por partes tiene varias facturas: se muestra el bloque con una nota por
          // factura y se hacen todas con un botón (nunca sin que el cajero lo apriete).
          const { facturadoPorPartes } = await import('../../lib/gastronomia/partes')
          porPartes = (await facturadoPorPartes(origen.ventaPosId)).cantidad > 0
        } catch (e) { toast.error(e instanceof Error ? `Nota de crédito: ${e.message}` : 'No se pudo hacer la nota de crédito') }
      }
      const notas = porPartes && origen.ventaPosId ? {
        ventaId: origen.ventaPosId, devuelto: d.totalDevuelto,
        platos: itemsADevolver.map(it => ({ productoId: it.productoId, nombre: it.nombre, cantidad: marcas[it.itemId].cantidad })),
      } : null
      if (resolucion === 'cambio') {
        // Cambio: se abre el punto de venta con el crédito, que se descuenta del carrito.
        // El crédito ya quedó guardado (cambios_pendientes): si se cierra la app, se retoma al abrir el POS.
        const pos = usePosStore.getState()
        const cambio = await cambioDeDevolucion(d.id)
        if (cambio) pos.setCredito({ cambioId: cambio.id, devolucionId: d.id, numero: d.numero, monto: cambio.monto })
        if (d.clienteId && d.clienteNombre) await pos.setCliente({ id: d.clienteId, nombre: d.clienteNombre })
        toast.success(`Crédito de ${money(d.totalDevuelto)} listo en el punto de venta`)
        const seguir = () => { onClose(); useNavigationStore.getState().setModule('punto-venta') }
        if (notas) setNotasMesa({ ...notas, alCerrar: seguir }); else seguir()
        return
      }
      setCreada(d)
      if (notas) setNotasMesa(notas)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo registrar la devolución')
    } finally {
      setProcesando(false)
    }
  }

  const dialogoNotas = open && notasMesa && (
    <DialogoNotasMesa ventaId={notasMesa.ventaId} devuelto={notasMesa.devuelto} platos={notasMesa.platos}
      onCerrar={() => { const sigue = notasMesa.alCerrar; setNotasMesa(null); sigue?.() }} />
  )

  // ─── Devolución registrada ───────────────────────────────────
  if (creada) {
    const comoSeDevolvio = creada.resolucion === 'dinero'
      ? `Salió de la caja de hoy (${(ETIQUETA_FORMA[creada.formaDevolucion ?? 'efectivo'] ?? creada.formaDevolucion ?? '').toLowerCase()})`
      : `Quedó como saldo a favor de ${creada.clienteNombre ?? 'el cliente'}`
    return (
      <>
      <Dialogo abierto={open} titulo="Devolución registrada" onCerrar={onClose} acciones={<Boton principal onClick={onClose}>Cerrar</Boton>}>
        <div className="flex flex-col items-center gap-3 py-4 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-ok-suave"><CheckCircle2 size={26} className="text-ok" /></div>
          <div>
            <div className="text-titulo font-semibold">Devolución <span className="font-mono">{numeroDevolucion(creada.numero)}</span></div>
            <div className="text-[13px] text-texto-2">Total devuelto <span className="font-mono">{money(creada.totalDevuelto)}</span> · {comoSeDevolvio}</div>
          </div>
          <Boton disabled={generando}
            onClick={() => descargar(<PDFDevolucion devolucion={creada} negocio={negocio} />, `Devolucion-${conCaja(creada.numero, 3)}.pdf`)}>
            <Download size={14} />{generando ? 'Generando…' : 'Descargar comprobante'}
          </Boton>
        </div>
      </Dialogo>
      {dialogoNotas}
      </>
    )
  }

  const pie = resolucion === 'dinero' ? 'Sale de la caja de hoy y queda el comprobante para descargar.'
    : resolucion === 'cambio' ? 'Al confirmar se abre el punto de venta con el crédito para elegir lo nuevo.'
    : 'Queda en la cuenta del cliente para su próxima compra.'

  return (
    <>
    <Dialogo abierto={open} titulo="Devolución o cambio" onCerrar={onClose} ancho="w-[960px]">
      <div className="flex flex-col gap-4 pb-5">
        <p className="-mt-2 text-seccion text-texto-2">Escribí el número de venta o de la orden de trabajo.</p>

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
              <span className="text-[13px] text-texto-2">
                · {format(new Date(origen.fecha), 'dd/MM HH:mm')} · {origen.clienteNombre ?? 'Sin cliente'}
                {origen.formaPago && ` · ${ETIQUETA_FORMA[origen.formaPago] ?? origen.formaPago}`}
                {!fueraDePlazo && ' · Dentro del plazo de cambio'}
              </span>
              {origen.otraCaja && <span className="rounded-pastilla bg-superficie-suave px-2 py-0.5 text-[12px] text-texto-2">Venta de {origen.otraCaja}</span>}
              <span className="ml-auto text-[13px] text-texto-2">Total original <span className="font-mono font-medium text-texto">{money(origen.totalOriginal)}</span></span>
            </div>

            {fueraDePlazo && (
              <div role="alert" className="flex items-start gap-2.5 rounded-tarjeta border border-alerta/40 bg-alerta-suave px-3.5 py-3 text-[13px]">
                <AlertTriangle size={16} className="mt-0.5 shrink-0 text-alerta" aria-hidden="true" />
                <span>
                  <strong className="font-semibold">Fuera del plazo de cambio (hace {diasPasados} días).</strong>{' '}
                  El plazo es de {plazo} días. Podés seguir si tu rol lo permite; si no, con el PIN de un encargado. Queda registrado quién lo autorizó.
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-start gap-4">
              <section className="min-w-0 flex-[999_1_460px] rounded-panel border border-borde bg-superficie px-5 py-1.5">
                <h3 className="mb-1 mt-3 text-[15px] font-semibold">¿Qué devuelve?</h3>
                {origen.items.map(it => {
                  const m = marcas[it.itemId] ?? { cantidad: 0, vuelveStock: false, motivoSinStock: '' }
                  const cd = m.cantidad
                  const libre = it.productoId === 0
                  return (
                    <div key={it.itemId} className="flex flex-col gap-2 border-t border-borde py-3.5 text-seccion">
                      <div className="flex items-center gap-3">
                        <input type="checkbox" checked={cd > 0} aria-label={`Devolver ${it.nombre}`} className="h-[18px] w-[18px] accent-texto"
                          onChange={e => setCantidad(it.itemId, e.target.checked ? it.cantidadOriginal : 0, it.cantidadOriginal)} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{it.nombre}</span>
                          <span className="mt-0.5 block text-[12px] text-texto-2">
                            <span className="font-mono">{it.cantidadOriginal}</span> en la venta · <span className="font-mono">{money(it.precioUnitario)}</span> c/u pagado{it.precioLista && it.precioLista !== it.precioUnitario ? <span className="text-texto-3"> (lista {money(it.precioLista)})</span> : null}
                          </span>
                        </span>
                        <span className="flex h-8 shrink-0 items-center rounded-pastilla border border-borde">
                          <button type="button" onClick={() => setCantidad(it.itemId, cd - 1, it.cantidadOriginal)} disabled={cd <= 0} aria-label="Restar uno"
                            className="flex h-8 w-8 items-center justify-center rounded-l-pastilla text-texto-2 hover:bg-superficie-suave disabled:opacity-30"><Minus size={12} /></button>
                          <span className="w-8 text-center font-mono text-[13px] tabular-nums">{cd}</span>
                          <button type="button" onClick={() => setCantidad(it.itemId, cd + 1, it.cantidadOriginal)} disabled={cd >= it.cantidadOriginal} aria-label="Sumar uno"
                            className="flex h-8 w-8 items-center justify-center rounded-r-pastilla text-texto-2 hover:bg-superficie-suave disabled:opacity-30"><Plus size={12} /></button>
                        </span>
                        <span className={cn('w-24 shrink-0 text-right font-mono font-medium tabular-nums', cd === 0 && 'text-texto-3')}>{money(pagado(it, cd))}</span>
                      </div>
                      {cd > 0 && (
                        <div className="ml-[30px] flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px]">
                          {libre ? (
                            <span className="text-texto-3">Producto X: no está en el inventario, no vuelve al stock.</span>
                          ) : (
                            <>
                              <label className="flex items-center gap-2">
                                <input type="checkbox" checked={m.vuelveStock} className="accent-acento"
                                  onChange={e => marcar(it.itemId, { vuelveStock: e.target.checked })} />
                                Vuelve al stock
                              </label>
                              {!m.vuelveStock && (
                                <select value={m.motivoSinStock} onChange={e => marcar(it.itemId, { motivoSinStock: e.target.value })}
                                  aria-label={`Por qué ${it.nombre} no vuelve al stock`}
                                  className={cn(campo, 'h-8 w-auto py-0 text-[13px]', !m.motivoSinStock && 'border-alerta')}>
                                  <option value="">¿Por qué no vuelve?</option>
                                  {MOTIVOS_SIN_STOCK.map(x => <option key={x} value={x}>{x}</option>)}
                                </select>
                              )}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
                <div className="flex flex-col gap-3 border-t border-borde py-3.5">
                  <label className={etiqueta}>Motivo *
                    <select value={motivo} onChange={e => cambiarMotivo(e.target.value)} className={campo}>
                      <option value="">Elegí el motivo</option>
                      {MOTIVOS_DEVOLUCION.map(x => <option key={x} value={x}>{x}</option>)}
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
                <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
                  <legend className="mb-1.5 p-0 text-[15px] font-semibold">¿Cómo se le devuelve?</legend>
                  {OPCIONES.map(o => {
                    const bloqueada = o.id === 'dinero' && !puedeCaja
                    const elegida = resolucion === o.id
                    return (
                      <div key={o.id} className={cn('rounded-tarjeta border px-3 py-2.5', elegida ? 'border-texto' : 'border-borde')}>
                        <label className={cn('flex items-center gap-2.5 text-seccion', bloqueada ? 'cursor-not-allowed opacity-50' : 'cursor-pointer')}
                          title={bloqueada ? 'Necesitás permiso para editar la Caja diaria' : undefined}>
                          <input type="radio" name="resolucion" checked={elegida} disabled={bloqueada} onChange={() => setResolucion(o.id)} className="accent-acento" />
                          <span className="font-medium">{o.titulo}</span>
                        </label>
                        {elegida && o.id === 'dinero' && (
                          <div className="ml-[26px] mt-2 flex flex-col gap-1.5 text-[13px]">
                            <label className="flex items-center gap-2"><input type="radio" name="forma" checked={forma === 'efectivo'} onChange={() => setForma('efectivo')} className="accent-acento" />Efectivo de la caja</label>
                            {cobroMP && (
                              <label className="flex items-center gap-2"><input type="radio" name="forma" checked={forma === 'mp'} onChange={() => setForma('mp')} className="accent-acento" />
                                Devolver por Mercado Pago (vuelve a la cuenta del cliente)</label>
                            )}
                            {formaOriginal && !cobroMP && (
                              <label className="flex items-center gap-2"><input type="radio" name="forma" checked={forma === formaOriginal} onChange={() => setForma(formaOriginal)} className="accent-acento" />
                                Por el medio original ({(ETIQUETA_FORMA[formaOriginal] ?? formaOriginal).toLowerCase()})</label>
                            )}
                          </div>
                        )}
                        {elegida && o.id === 'cambio' && (
                          <p className="ml-[26px] mt-1.5 text-[12px] text-texto-2">El crédito se descuenta del carrito. Si lo nuevo cuesta más, se cobra la diferencia; si cuesta menos, se devuelve o queda como saldo a favor.</p>
                        )}
                        {elegida && o.id === 'saldo' && (
                          <div className="ml-[26px] mt-2 flex flex-col gap-1.5">
                            <ElegirCliente valor={cliente} onCambiar={setCliente} placeholder="¿A qué cliente?" />
                            {!cliente && <p className="text-[12px] text-texto-3">Elegí o creá el cliente: el saldo queda en su cuenta.</p>}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </fieldset>

                {itemsADevolver.length > 0 && (
                  <div className="flex flex-col gap-1 border-t border-borde pt-3">
                    {itemsADevolver.map(it => {
                      const m = marcas[it.itemId]
                      return (
                        <div key={it.itemId} className="flex items-baseline justify-between gap-2 text-[13px]">
                          <span className="min-w-0 truncate"><span className="font-mono">+{m.cantidad}</span> {it.nombre}</span>
                          <span className="shrink-0 text-[12px] text-texto-3">
                            {it.productoId === 0 ? 'sin stock' : m.vuelveStock ? 'vuelve al stock' : `no vuelve${m.motivoSinStock ? ` · ${m.motivoSinStock.toLowerCase()}` : ''}`}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                )}
                <div className="flex items-baseline justify-between border-t border-borde pt-3">
                  <span className="text-seccion">{resolucion === 'cambio' ? 'Crédito para el cambio' : 'A devolver'}</span>
                  <span className="font-mono text-[26px] font-semibold tabular-nums">{money(totalDevuelto)}</span>
                </div>
                <button type="button" onClick={confirmar} disabled={!puedeConfirmar} {...ed}
                  className="h-12 rounded-pastilla bg-texto text-[15px] font-medium text-superficie hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40">
                  {procesando ? 'Procesando…' : resolucion === 'cambio' ? 'Confirmar e ir al punto de venta' : 'Confirmar devolución'}
                </button>
                <p className="text-center text-[12px] text-texto-3">
                  {faltaMotivoStock ? 'Decí por qué lo que no vuelve al stock no vuelve.' : itemsADevolver.length === 0 ? 'Marcá lo que devuelve.' : pie}
                </p>
              </aside>
            </div>
          </>
        )}
      </div>
    </Dialogo>
    {dialogoNotas}
    </>
  )
}
