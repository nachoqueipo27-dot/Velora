import { useEffect, useState } from 'react'
import { cn } from '../../lib/utils'
import { toast } from '../../store/toastStore'
import { aCentavos, formatearPesos } from '../../lib/dinero'
import { usePermiso } from '../../lib/permisos'
import { acreditadoDe, imprimirComprobante, notaManual } from '../../lib/arca/facturar'
import { nombreComprobante } from '../../lib/arca/ticket'
import type { Comprobante } from '../../lib/arca/emitir'
import { Boton, Dialogo, campo, etiqueta } from '../../components/ui/kit'

// Nota de crédito o de débito manual (40b), desde el detalle de un comprobante emitido: por un
// monto o por ítems, asociada a ese comprobante. Con el permiso de devoluciones.

export const BotonesNota = ({ c, onListo }: { c: Comprobante; onListo?: () => void }) => {
  const puede = usePermiso('devoluciones') === 'editar'
  const [clase, setClase] = useState<'nc' | 'nd' | null>(null)
  if (!puede || c.estado !== 'autorizado' || c.asociadoId) return null
  return (
    <>
      <Boton className="h-8 px-3 text-[12px]" onClick={() => setClase('nc')}>Hacer nota de crédito</Boton>
      <Boton className="h-8 px-3 text-[12px]" onClick={() => setClase('nd')}>Hacer nota de débito</Boton>
      {clase && <DialogoNota c={c} clase={clase} onCerrar={() => setClase(null)} onListo={() => { setClase(null); onListo?.() }} />}
    </>
  )
}

const DialogoNota = ({ c, clase, onCerrar, onListo }: { c: Comprobante; clase: 'nc' | 'nd'; onCerrar: () => void; onListo: () => void }) => {
  const [modo, setModo] = useState<'monto' | 'items'>(clase === 'nc' ? 'items' : 'monto')
  const [monto, setMonto] = useState('')
  const [concepto, setConcepto] = useState(clase === 'nc' ? 'Bonificación' : 'Recargo')
  const [cant, setCant] = useState<Record<number, string>>({})
  const [queda, setQueda] = useState<number | null>(null)
  const [ocupado, setOcupado] = useState(false)
  useEffect(() => { if (clase === 'nc') void acreditadoDe(c.id).then(a => setQueda(c.impTotal - a)) }, [c.id, c.impTotal, clase])
  const totalItems = c.items.reduce((t, i, k) => t + Math.round((i.total * Math.min(Number(cant[k]?.replace(',', '.') || 0), i.cantidad)) / i.cantidad), 0)
  const total = modo === 'monto' ? aCentavos(Number(monto.replace(',', '.')) || 0) : totalItems
  const hacer = async () => {
    setOcupado(true)
    try {
      const n = await notaManual(c.id, clase, modo === 'monto' ? { concepto, monto: total } : { concepto, items: Object.entries(cant).map(([k, v]) => ({ indice: Number(k), cantidad: Number(v.replace(',', '.')) || 0 })) })
      if (n.estado === 'autorizado') { toast.success(`${nombreComprobante(n)} autorizada`); await imprimirComprobante(n) }
      else if (n.estado === 'pendiente') toast.info('Quedó en cola: sale sola al volver la conexión con ARCA.')
      else toast.error('ARCA la rechazó: corregila en Configuración → Facturación.')
      onListo()
    } catch (e) { toast.error(e instanceof Error ? e.message : String(e)) } finally { setOcupado(false) }
  }
  return (
    <Dialogo abierto titulo={clase === 'nc' ? 'Nota de crédito' : 'Nota de débito'} onCerrar={onCerrar} ancho="w-[520px]"
      acciones={<><Boton onClick={onCerrar}>Cancelar</Boton><Boton principal disabled={ocupado || total <= 0 || (queda !== null && total > queda)} onClick={() => void hacer()}>Hacer la nota por {formatearPesos(total)}</Boton></>}>
      <div className="flex flex-col gap-3 pb-2">
        <p className="text-[13px] text-texto-2">Asociada a {nombreComprobante(c)} · {formatearPesos(c.impTotal)}{queda !== null ? ` · queda sin acreditar ${formatearPesos(queda)}` : ''}</p>
        <label className={etiqueta}>Por
          <select value={modo} onChange={e => setModo(e.target.value as 'monto' | 'items')} className={campo}>
            <option value="items">Ítems de la factura</option>
            <option value="monto">Un monto</option>
          </select>
        </label>
        {modo === 'monto' ? (
          <div className="grid grid-cols-[1fr_140px] gap-2">
            <label className={etiqueta}>Concepto<input value={concepto} onChange={e => setConcepto(e.target.value)} className={campo} /></label>
            <label className={etiqueta}>Monto ($)<input value={monto} onChange={e => setMonto(e.target.value)} inputMode="decimal" className={cn(campo, 'font-mono')} /></label>
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            {c.items.map((i, k) => (
              <label key={k} className="flex items-center justify-between gap-3 text-[13px]">
                <span className="min-w-0 truncate">{i.nombre} · {i.cantidad.toLocaleString('es-AR')} × {formatearPesos(Math.round(i.total / i.cantidad))}</span>
                <input value={cant[k] ?? ''} onChange={e => setCant({ ...cant, [k]: e.target.value })} inputMode="decimal" placeholder="0" aria-label={`Cantidad de ${i.nombre}`} className={cn(campo, 'h-8 w-20 font-mono')} />
              </label>
            ))}
          </div>
        )}
        {queda !== null && total > queda && <span className="text-[12.5px] text-error">Pasa lo que queda sin acreditar de la factura.</span>}
      </div>
    </Dialogo>
  )
}
