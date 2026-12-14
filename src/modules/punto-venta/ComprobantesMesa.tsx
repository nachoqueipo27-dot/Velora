import { useCallback, useEffect, useState } from 'react'
import { FileText, Printer, ReceiptText, Split } from 'lucide-react'
import { cn } from '../../lib/utils'
import { toast } from '../../store/toastStore'
import { getDb } from '../../db'
import { aCentavos, formatearPesos } from '../../lib/dinero'
import { factura, tipoPorDefecto, useArca } from '../../lib/arca/config'
import { comprobanteDeVenta, leerComprobante, type Comprobante } from '../../lib/arca/emitir'
import { acreditadoDe, imprimirComprobante } from '../../lib/arca/facturar'
import { nombreComprobante } from '../../lib/arca/ticket'
import { pdfComprobante } from '../../lib/arca/pdf'
import {
  TEXTO_ORIGEN, controlFacturaParte, dividirCaja, dividirIguales, facturadoPorPartes, facturarParte, imprimirTicketParte, imprimirTodosLosTickets,
  partesDeVenta, tienePartes, tituloParte, validarMontos, type ParteVenta,
} from '../../lib/gastronomia/partes'
import { Boton, Dialogo, campo, etiqueta } from '../../components/ui/kit'
import { ComprobanteCobro, type EleccionComprobante } from './ComprobanteCobro'
import { BotonesNota } from './NotaManual'
import { DialogoNotasMesa } from './NotasCreditoMesa'

// Comprobantes de la mesa (56): la venta de una mesa es una sola, pero cada pago (Mercado Pago, en
// la mesa o lo cobrado en la caja) se lleva su ticket de Velora y, si la pide, su factura de ARCA.
// Lo muestra el cartel de venta lista (CobroListo) y, más tarde, el detalle de la venta.

interface Estado {
  partes: ParteVenta[]
  facturas: Map<number, Comprobante>
  /** La factura de la venta entera (elegida en el punto de venta o con "Emitir factura"). */
  total: Comprobante | null
  facturado: number
  totalVenta: number
  forma: string
  /** 57: alguna factura autorizada de una parte tiene saldo sin acreditar. */
  conSaldo: boolean
}

export const ListaComprobantesMesa = ({ ventaId, onCambio, titulo = true }: { ventaId: number; onCambio?: () => void; titulo?: boolean }) => {
  const { listo, cargar, conexion, facturacion } = useArca()
  const [e, setE] = useState<Estado | null>(null)
  const [facturar, setFacturar] = useState<ParteVenta | null>(null)
  const [dividir, setDividir] = useState(false)
  const [imprimiendo, setImprimiendo] = useState<number | 'todos' | null>(null)
  const [notas, setNotas] = useState(false)

  const leer = useCallback(async () => {
    const partes = await partesDeVenta(ventaId)
    const facturas = new Map<number, Comprobante>()
    for (const p of partes) if (p.comprobanteId) { const c = await leerComprobante(p.comprobanteId); if (c && c.estado !== 'descartado') facturas.set(p.id, c) }
    const [total, f, [v]] = await Promise.all([comprobanteDeVenta(ventaId), facturadoPorPartes(ventaId),
      getDb().then(db => db.select<{ forma_pago: string }[]>('SELECT forma_pago FROM ventas_pos WHERE id = ?', [ventaId]))])
    let conSaldo = false
    for (const c of facturas.values()) if (c.estado === 'autorizado' && c.impTotal - await acreditadoDe(c.id) > 0) { conSaldo = true; break }
    setE({ partes, facturas, total, facturado: f.facturado, totalVenta: f.total, forma: v?.forma_pago ?? 'efectivo', conSaldo })
  }, [ventaId])
  useEffect(() => { if (!listo) void cargar(); void leer().catch(() => setE(null)) }, [listo, cargar, leer])
  // Mientras alguna factura está en cola, se vuelve a mirar (la cola corre sola cada minuto).
  const enCola = !!e && [...e.facturas.values()].some(c => c.estado === 'pendiente')
  useEffect(() => { if (!enCola) return; const t = setInterval(() => void leer(), 15000); return () => clearInterval(t) }, [enCola, leer])

  const listoCambio = () => { void leer(); onCambio?.() }
  const ticket = async (p: ParteVenta) => {
    setImprimiendo(p.id)
    const r = await imprimirTicketParte(p.id)
    setImprimiendo(null)
    if (r.ok) toast.success(`Ticket de ${p.origen === 'caja' ? p.nombre.toLowerCase() : p.nombre} impreso`); else toast.error(r.mensaje)
    void leer()
  }
  const todos = async () => {
    setImprimiendo('todos')
    const r = await imprimirTodosLosTickets(ventaId)
    setImprimiendo(null)
    if (r.ok) toast.success('Tickets impresos'); else toast.error(r.mensaje)
    void leer()
  }

  if (!e) return <p className="text-[13px] text-texto-2">Cargando…</p>
  const arca = listo && factura(conexion, facturacion)
  const cajaConFactura = e.partes.some(p => p.origen === 'caja' && e.facturas.has(p.id))
  const totalCaja = e.partes.filter(p => p.origen === 'caja').reduce((t, p) => t + p.monto, 0)

  return (
    <div data-ayuda="comprobantes-mesa" className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        {titulo ? <h3 className="text-[14px] font-semibold">Comprobantes de la mesa</h3> : <span />}
        {arca && e.facturas.size > 0 && <span className="text-[12px] text-texto-2">Facturado {formatearPesos(e.facturado)} de {formatearPesos(e.totalVenta)}</span>}
      </div>
      {arca && e.total && <p className="text-[12.5px] text-texto-2">La mesa ya tiene factura por el total: cada parte se lleva su ticket.</p>}
      {arca && e.conSaldo && (
        <div className="flex justify-start">
          <Boton className="h-8 px-3 text-[12px]" onClick={() => setNotas(true)}><ReceiptText size={13} />Notas de crédito de toda la mesa</Boton>
        </div>
      )}
      <ul className="flex flex-col divide-y divide-borde rounded-tarjeta border border-borde">
        {e.partes.map(p => {
          const c = e.facturas.get(p.id) ?? null
          const vigente = c && c.estado !== 'rechazado' ? c : null
          return (
            <li key={p.id} className="flex flex-col gap-2 px-3.5 py-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0">
                  <b className="font-semibold">{tituloParte(p)}</b>
                  <span className="block text-[12px] text-texto-2">
                    {TEXTO_ORIGEN[p.origen]}{p.origen !== 'mp' && p.medio ? ` · ${p.medio}` : ''}{p.propina > 0 ? ` · + ${formatearPesos(p.propina)} de propina` : ''}
                  </span>
                </span>
                <span className="shrink-0 font-mono text-[14px] font-semibold tabular-nums">{formatearPesos(p.monto)}</span>
              </div>
              {c && (
                <span className={cn('text-[12px]', c.estado === 'rechazado' ? 'text-error' : 'text-texto-2')}>
                  {nombreComprobante(c)} · {c.estado === 'autorizado' ? `CAE ${c.cae}` : c.estado === 'pendiente' ? 'en cola de ARCA' : 'rechazada por ARCA'}
                </span>
              )}
              <div className="flex flex-wrap items-center gap-1.5">
                <Boton className="h-8 px-3 text-[12px]" disabled={imprimiendo !== null} onClick={() => void ticket(p)}>
                  <Printer size={13} />{imprimiendo === p.id ? 'Imprimiendo…' : p.ticketImpresoEn ? 'Reimprimir ticket' : 'Imprimir ticket'}
                </Boton>
                {arca && (vigente ? (
                  <>
                    <Boton className="h-8 px-3 text-[12px]" onClick={() => void imprimirComprobante(vigente, { reimpresion: true }).then(r => { if (!r.ok) toast.error(r.mensaje) })}>Reimprimir factura</Boton>
                    {vigente.estado === 'autorizado' && <Boton className="h-8 px-3 text-[12px]" onClick={() => void pdfComprobante(vigente).catch(x => toast.error(String(x)))}><FileText size={13} />PDF</Boton>}
                    <BotonesNota c={vigente} onListo={listoCambio} />
                  </>
                ) : (
                  <Boton className="h-8 px-3 text-[12px]" disabled={!!e.total || p.monto <= 0} title={e.total ? 'La mesa ya tiene factura por el total' : undefined} onClick={() => setFacturar(p)}>
                    <FileText size={13} />Hacer factura
                  </Boton>
                ))}
                {p.origen === 'caja' && (
                  <Boton className="h-8 px-3 text-[12px]" disabled={cajaConFactura || totalCaja < 2} title={cajaConFactura ? 'La parte de caja ya tiene factura' : undefined} onClick={() => setDividir(true)}>
                    <Split size={13} />Dividir
                  </Boton>
                )}
              </div>
            </li>
          )
        })}
      </ul>
      <div className="flex justify-end">
        <Boton className="h-9 px-3.5 text-[13px]" disabled={imprimiendo !== null} onClick={() => void todos()}>
          <Printer size={14} />{imprimiendo === 'todos' ? 'Imprimiendo…' : 'Imprimir todos los tickets'}
        </Boton>
      </div>
      {facturar && <DialogoFacturaParte parte={facturar} estado={e} onCerrar={() => setFacturar(null)} onListo={() => { setFacturar(null); listoCambio() }} />}
      {notas && <DialogoNotasMesa ventaId={ventaId} devuelto={e.totalVenta} todo onCerrar={() => setNotas(false)} onListo={listoCambio} />}
      {dividir && <DialogoDividir ventaId={ventaId} monto={totalCaja} onCerrar={() => setDividir(false)} onListo={() => { setDividir(false); listoCambio() }} />}
    </div>
  )
}

const DialogoFacturaParte = ({ parte, estado, onCerrar, onListo }: { parte: ParteVenta; estado: Estado; onCerrar: () => void; onListo: () => void }) => {
  const { fiscal, facturacion } = useArca()
  const [el, setEl] = useState<EleccionComprobante | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const previa = estado.facturas.get(parte.id)
  const control = controlFacturaParte({
    total: estado.totalVenta, monto: parte.monto, facturaTotal: !!estado.total,
    facturado: estado.facturado - (previa && previa.estado === 'rechazado' ? previa.impTotal : 0),
  })
  const emitir = async () => {
    if (!el || el.tipo === 'ticket') { onCerrar(); return }
    setOcupado(true)
    try {
      const c = await facturarParte(parte.id, el.tipo, el.receptor)
      if (c.estado === 'autorizado') { toast.success(`${nombreComprobante(c)} autorizada`); await imprimirComprobante(c) }
      else if (c.estado === 'pendiente') toast.info('Quedó en cola: sale sola al volver la conexión con ARCA.')
      else toast.error('ARCA la rechazó: corregila en Configuración → Facturación.')
      onListo()
    } catch (x) { toast.error(x instanceof Error ? x.message : String(x)) } finally { setOcupado(false) }
  }
  return (
    <Dialogo abierto titulo={`Factura · ${tituloParte(parte)}`} onCerrar={onCerrar}
      acciones={<><Boton onClick={onCerrar}>Cancelar</Boton><Boton principal disabled={ocupado || !!err || !!control || el?.tipo === 'ticket'} onClick={() => void emitir()}>{ocupado ? 'Emitiendo…' : 'Emitir'}</Boton></>}>
      <div className="flex flex-col gap-3 pb-2">
        <p className="text-[13px] text-texto-2">
          Se factura solo esta parte: <b className="font-mono text-texto">{formatearPesos(parte.monto)}</b>.{parte.propina > 0 ? ' La propina no va en la factura.' : ''}
        </p>
        <ComprobanteCobro formaPago={estado.forma} clienteId={null} total={parte.monto} inicial={tipoPorDefecto(fiscal, facturacion)} consumidorFinal
          onCambio={(x, er) => { setEl(x); setErr(er) }} />
        {(control ?? err) && <span className="text-[12.5px] text-error">{control ?? err}</span>}
      </div>
    </Dialogo>
  )
}

const DialogoDividir = ({ ventaId, monto, onCerrar, onListo }: { ventaId: number; monto: number; onCerrar: () => void; onListo: () => void }) => {
  const [modo, setModo] = useState<'iguales' | 'monto'>('iguales')
  const [n, setN] = useState('2')
  const [montos, setMontos] = useState<string[]>(['', ''])
  const [ocupado, setOcupado] = useState(false)
  const cuantas = Math.floor(Number(n) || 0)
  let iguales: number[] = [], errIguales: string | null = null
  try { iguales = dividirIguales(monto, cuantas) } catch (x) { errIguales = (x as Error).message }
  const enCentavos = montos.map(m => aCentavos(m))
  const errMontos = validarMontos(monto, enCentavos)
  const error = modo === 'iguales' ? errIguales : errMontos
  const guardar = async () => {
    setOcupado(true)
    try {
      await dividirCaja(ventaId, modo === 'iguales' ? { modo, n: cuantas } : { modo, montos: enCentavos })
      toast.success('Parte de caja dividida')
      onListo()
    } catch (x) { toast.error(x instanceof Error ? x.message : String(x)) } finally { setOcupado(false) }
  }
  const resta = monto - enCentavos.reduce((t, m) => t + m, 0)
  return (
    <Dialogo abierto titulo="Dividir lo cobrado en la caja" onCerrar={onCerrar}
      acciones={<><Boton onClick={onCerrar}>Cancelar</Boton><Boton principal disabled={ocupado || !!error} onClick={() => void guardar()}>Dividir</Boton></>}>
      <div className="flex flex-col gap-3 pb-2">
        <p className="text-[13px] text-texto-2">Solo para los comprobantes: la plata y la caja no cambian. Total de la caja: <b className="font-mono text-texto">{formatearPesos(monto)}</b>.</p>
        <div className="flex gap-1.5">
          {(['iguales', 'monto'] as const).map(m => (
            <button key={m} type="button" onClick={() => setModo(m)} aria-pressed={modo === m}
              className={cn('h-9 rounded-pastilla border px-3.5 text-[13px]', modo === m ? 'border-texto bg-texto text-superficie' : 'border-borde-fuerte bg-superficie text-texto hover:bg-superficie-suave')}>
              {m === 'iguales' ? 'En partes iguales' : 'Por montos'}
            </button>
          ))}
        </div>
        {modo === 'iguales' ? (
          <>
            <label className={etiqueta}>¿Entre cuántos?
              <input value={n} onChange={x => setN(x.target.value.replace(/\D/g, '').slice(0, 2))} inputMode="numeric" className={cn(campo, 'h-9 w-24 font-mono')} />
            </label>
            {!errIguales && (iguales[iguales.length - 1] === iguales[0]
              ? <span className="text-[12.5px] text-texto-2">{iguales.length} partes de <b className="font-mono">{formatearPesos(iguales[0])}</b></span>
              : <span className="text-[12.5px] text-texto-2">{iguales.length - 1} de <b className="font-mono">{formatearPesos(iguales[0])}</b> y la última de <b className="font-mono">{formatearPesos(iguales[iguales.length - 1])}</b> (lleva el redondeo)</span>)}
          </>
        ) : (
          <div className="flex flex-col gap-2">
            {montos.map((m, k) => (
              <label key={k} className="flex items-center justify-between gap-3 text-[13px] text-texto-2">Parte {k + 1}
                <input value={m} onChange={x => setMontos(ms => ms.map((v, i) => (i === k ? x.target.value : v)))} inputMode="decimal" placeholder="0" aria-label={`Monto de la parte ${k + 1}`} className={cn(campo, 'h-9 w-40 text-right font-mono')} />
              </label>
            ))}
            <div className="flex items-center justify-between gap-3">
              <span className="flex gap-1.5">
                <Boton className="h-8 px-3 text-[12px]" disabled={montos.length >= 30} onClick={() => setMontos(ms => [...ms, ''])}>+ Otra parte</Boton>
                <Boton className="h-8 px-3 text-[12px]" disabled={montos.length <= 2} onClick={() => setMontos(ms => ms.slice(0, -1))}>Quitar la última</Boton>
              </span>
              <span className={cn('text-[12.5px]', resta === 0 ? 'text-ok' : 'text-texto-2')}>{resta === 0 ? 'Suma justo' : resta > 0 ? `Faltan ${formatearPesos(resta)}` : `Sobran ${formatearPesos(-resta)}`}</span>
            </div>
          </div>
        )}
        {error && modo === 'iguales' && <span className="text-[12.5px] text-error">{error}</span>}
      </div>
    </Dialogo>
  )
}

/** "Comprobantes de la mesa" en el detalle de una venta: solo si la venta tiene partes. */
export const BotonComprobantesMesa = ({ ventaId, className }: { ventaId: number; className?: string }) => {
  const [hay, setHay] = useState(false)
  const [abierto, setAbierto] = useState(false)
  useEffect(() => { let vivo = true; void tienePartes(ventaId).then(x => { if (vivo) setHay(x) }).catch(() => {}); return () => { vivo = false } }, [ventaId])
  if (!hay) return null
  return (
    <>
      <Boton className={className ?? 'h-[34px] px-3.5'} onClick={() => setAbierto(true)}><Split size={14} />Comprobantes de la mesa</Boton>
      <Dialogo abierto={abierto} titulo="Comprobantes de la mesa" ancho="w-[560px]" onCerrar={() => setAbierto(false)} acciones={<Boton onClick={() => setAbierto(false)}>Cerrar</Boton>}>
        <div className="pb-2"><ListaComprobantesMesa ventaId={ventaId} titulo={false} /></div>
      </Dialogo>
    </>
  )
}
