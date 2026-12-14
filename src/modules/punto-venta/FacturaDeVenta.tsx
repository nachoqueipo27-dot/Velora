import { useCallback, useEffect, useState } from 'react'
import { FileText } from 'lucide-react'
import { toast } from '../../store/toastStore'
import { getDb } from '../../db'
import { formatearPesos } from '../../lib/dinero'
import { factura, useArca } from '../../lib/arca/config'
import { comprobanteDeVenta, type Comprobante } from '../../lib/arca/emitir'
import { facturarVenta, imprimirComprobante } from '../../lib/arca/facturar'
import { nombreComprobante } from '../../lib/arca/ticket'
import { pdfComprobante } from '../../lib/arca/pdf'
import { Boton, Dialogo } from '../../components/ui/kit'
import { ComprobanteCobro, type EleccionComprobante } from './ComprobanteCobro'
import { BotonesNota } from './NotaManual'

// La factura de una venta (40): su estado y, si se hizo con el ticket de Velora, "Emitir factura"
// (facturar después). Con factura: reimprimirla y el PDF A4 para mandar por WhatsApp o mail.

export const FacturaDeVenta = ({ ventaId, compacto, onCambio }: { ventaId: number; compacto?: boolean; onCambio?: () => void }) => {
  const { listo, cargar, conexion, facturacion } = useArca()
  const [c, setC] = useState<Comprobante | null | undefined>(undefined)
  const [emitir, setEmitir] = useState(false)
  // 56: la mesa facturada por partes no tiene "Emitir factura" de la venta entera.
  const [porPartes, setPorPartes] = useState<{ facturado: number; total: number } | null>(null)
  const leer = useCallback(() => Promise.all([
    import('../../lib/gastronomia/partes').then(m => m.facturadoPorPartes(ventaId)).then(x => setPorPartes(x.cantidad ? x : null)).catch(() => setPorPartes(null)),
    comprobanteDeVenta(ventaId).then(setC).catch(() => setC(null)),
  ]), [ventaId])
  useEffect(() => { if (!listo) void cargar(); void leer() }, [listo, cargar, leer])
  // Mientras está en cola, se vuelve a mirar (la cola corre sola cada minuto).
  useEffect(() => { if (c?.estado !== 'pendiente') return; const t = setInterval(() => void leer(), 15000); return () => clearInterval(t) }, [c?.estado, leer])

  if (!listo || !factura(conexion, facturacion) || c === undefined) return null
  if (porPartes && (!c || c.estado === 'descartado')) return <span className="text-[12px] text-texto-2">Facturada por partes: {formatearPesos(porPartes.facturado)} de {formatearPesos(porPartes.total)}</span>
  if (!c || c.estado === 'descartado') {
    return (
      <>
        <Boton onClick={() => setEmitir(true)} className={compacto ? 'h-[30px] px-3 text-[12px]' : undefined}><FileText size={13} />Emitir factura</Boton>
        {emitir && <DialogoEmitir ventaId={ventaId} onCerrar={() => setEmitir(false)} onListo={() => { setEmitir(false); void leer(); onCambio?.() }} />}
      </>
    )
  }
  const texto = c.estado === 'autorizado' ? `${nombreComprobante(c)} · CAE ${c.cae}` : c.estado === 'pendiente' ? `${nombreComprobante(c)} · en cola de ARCA` : `${nombreComprobante(c)} · rechazada por ARCA`
  return (
    <span className="flex flex-wrap items-center gap-2">
      <span className={`text-[12px] ${c.estado === 'rechazado' ? 'text-error' : 'text-texto-2'}`}>{texto}</span>
      {c.estado !== 'rechazado' && <Boton className="h-[30px] px-3 text-[12px]" onClick={() => void imprimirComprobante(c, { reimpresion: true }).then(r => { if (!r.ok) toast.error(r.mensaje) })}>Reimprimir factura</Boton>}
      {c.estado === 'autorizado' && <Boton className="h-[30px] px-3 text-[12px]" onClick={() => void pdfComprobante(c).catch(e => toast.error(String(e)))}><FileText size={13} />PDF</Boton>}
      {!compacto && <BotonesNota c={c} onListo={() => void leer()} />}
    </span>
  )
}

const DialogoEmitir = ({ ventaId, onCerrar, onListo }: { ventaId: number; onCerrar: () => void; onListo: () => void }) => {
  const [v, setV] = useState<{ total: number; forma: string; cliente: number | null } | null>(null)
  const [e, setE] = useState<EleccionComprobante | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  useEffect(() => {
    void getDb().then(db => db.select<{ total_final: number; forma_pago: string; cliente_id: number | null }[]>('SELECT total_final, forma_pago, cliente_id FROM ventas_pos WHERE id = ?', [ventaId]))
      .then(([x]) => x && setV({ total: x.total_final, forma: x.forma_pago, cliente: x.cliente_id }))
  }, [ventaId])
  const emitir = async () => {
    if (!e || e.tipo === 'ticket') { onCerrar(); return }
    setOcupado(true)
    try {
      const c = await facturarVenta(ventaId, e.tipo, e.receptor)
      if (c.estado === 'autorizado') { toast.success(`${nombreComprobante(c)} autorizada`); await imprimirComprobante(c) }
      else if (c.estado === 'pendiente') toast.info('Quedó en cola: sale sola al volver la conexión con ARCA.')
      else toast.error('ARCA la rechazó: corregila en Configuración → Facturación.')
      onListo()
    } catch (x) { toast.error(x instanceof Error ? x.message : String(x)) } finally { setOcupado(false) }
  }
  return (
    <Dialogo abierto titulo="Emitir factura" onCerrar={onCerrar} acciones={<><Boton onClick={onCerrar}>Cancelar</Boton><Boton principal disabled={ocupado || !!err || e?.tipo === 'ticket'} onClick={() => void emitir()}>Emitir</Boton></>}>
      <div className="flex flex-col gap-3 pb-2">
        <p className="text-[13px] text-texto-2">La venta se hizo con el ticket de Velora. Elegí el comprobante y el cliente.</p>
        {v && <ComprobanteCobro formaPago={v.forma} clienteId={v.cliente} total={v.total} onCambio={(x, er) => { setE(x); setErr(er) }} />}
        {err && <span className="text-[12.5px] text-error">{err}</span>}
      </div>
    </Dialogo>
  )
}
