import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { cn } from '../../lib/utils'
import { toast } from '../../store/toastStore'
import { aCentavos, aPesos, formatearPesos } from '../../lib/dinero'
import { nombreComprobante } from '../../lib/arca/ticket'
import {
  hacerNotasDeMesa, notasParaDevolucion, resumenNotas, type NotasDeMesa, type PlatoDevuelto, type ResultadoNotas,
} from '../../lib/gastronomia/partes'
import { Boton, Dialogo, campo } from '../../components/ui/kit'

// Notas de crédito de la mesa (57): al devolver o anular una mesa facturada por partes, una nota
// por cada factura autorizada, con el monto sugerido (editable). Nada se emite sin que el cajero
// apriete "Hacer las notas de crédito"; con "Ahora no" quedan para Comprobantes de la mesa.
// Lo usan la devolución (ModalDevolucion) y Comprobantes de la mesa ("se devuelve todo").

const aTexto = (c: number) => String(aPesos(c)).replace('.', ',')

export const DialogoNotasMesa = ({ ventaId, devuelto, todo, platos, onCerrar, onListo }: {
  ventaId: number
  /** Lo devuelto (centavos). Con `todo`, se acredita lo que le queda a cada factura. */
  devuelto: number
  todo?: boolean
  platos?: PlatoDevuelto[]
  onCerrar: () => void
  /** Se hicieron notas (para refrescar la lista de comprobantes). */
  onListo?: () => void
}) => {
  const [n, setN] = useState<NotasDeMesa | null>(null)
  const [montos, setMontos] = useState<string[]>([])
  const [emitiendo, setEmitiendo] = useState(false)
  const [resultado, setResultado] = useState<ResultadoNotas | null>(null)

  const leer = useCallback(async () => {
    const x = await notasParaDevolucion(ventaId, devuelto, { todo, platos })
    setN(x)
    return x
  }, [ventaId, devuelto, todo, platos])
  useEffect(() => {
    void leer().then(x => setMontos(x.filas.map(f => aTexto(f.sugerido)))).catch(e => { toast.error(e instanceof Error ? e.message : String(e)); onCerrar() })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const cents = montos.map(m => aCentavos(m))
  const errores = n ? n.filas.map((f, k) => (cents[k] < 0 ? 'No puede ser negativo.' : cents[k] > f.saldo ? `Le quedan ${formatearPesos(f.saldo)} sin acreditar.` : null)) : []
  const totalNotas = cents.reduce((t, c) => t + Math.max(0, c), 0)
  const puede = !!n && !emitiendo && totalNotas > 0 && errores.every(e => !e)

  const hacer = async () => {
    if (!n || !puede) return
    setEmitiendo(true)
    try {
      const filas = n.filas.map((f, k) => ({ facturaId: f.factura.id, monto: cents[k] }))
      const r = await hacerNotasDeMesa(filas, n.concepto)
      setResultado(r)
      // Las autorizadas se imprimen con "Imprimir siempre" (Configuración → Ticket).
      if (r.autorizadas.length) {
        const [{ ticketConfig }, { imprimirComprobante }] = await Promise.all([import('../../lib/ticket/config'), import('../../lib/arca/facturar')])
        if ((await ticketConfig()).alConfirmar === 'siempre') for (const c of r.autorizadas) await imprimirComprobante(c)
      }
      // Las que salieron quedan en 0: si se vuelve a apretar, no se hace otra (y la base tampoco deja pasar el saldo).
      setMontos(ms => ms.map((m, k) => (r.hechas.includes(filas[k].facturaId) ? '0' : m)))
      await leer()
      onListo?.()
    } catch (e) { toast.error(e instanceof Error ? e.message : String(e)) } finally { setEmitiendo(false) }
  }

  const hechoAlgo = !!resultado && resultado.hechas.length > 0
  return (
    <Dialogo abierto titulo="Notas de crédito de la mesa" ancho="w-[600px]" onCerrar={onCerrar}
      acciones={<>
        <Boton onClick={onCerrar} disabled={emitiendo}>{hechoAlgo ? 'Cerrar' : 'Ahora no'}</Boton>
        {(!n || n.filas.length > 0) && <Boton principal disabled={!puede} onClick={() => void hacer()}>{emitiendo ? 'Haciendo las notas…' : 'Hacer las notas de crédito'}</Boton>}
      </>}>
      {!n ? <p className="pb-3 text-[13px] text-texto-2">Cargando…</p> : (
        <div data-ayuda="notas-credito-mesa" className="flex flex-col gap-3 pb-2">
          <p className="text-[13px] text-texto-2">
            La mesa se facturó por partes: una nota de crédito por cada factura. {n.todo ? 'Se devuelve todo: cada factura se acredita por lo que le queda.' : 'El monto sugerido se puede cambiar.'}
            {' '}Con «Ahora no» quedan para hacer desde Comprobantes de la mesa.
          </p>
          {n.filas.length === 0 ? (
            <p className="rounded-tarjeta border border-borde bg-fondo px-3.5 py-3 text-[13px] text-texto-2">Ninguna factura de las partes está autorizada por ARCA todavía: no hay notas para hacer.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-borde rounded-tarjeta border border-borde">
              {n.filas.map((f, k) => (
                <li key={f.factura.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                  <span className="min-w-0 text-[13px]">
                    <span className="block truncate"><span className="font-mono">{nombreComprobante(f.factura)}</span> · {f.parte.nombre} · <span className="font-mono">{formatearPesos(f.factura.impTotal)}</span></span>
                    {f.acreditado > 0 && <span className="block text-[12px] text-texto-2">ya acreditado <span className="font-mono">{formatearPesos(f.acreditado)}</span></span>}
                    {errores[k] && <span className="block text-[12px] text-error">{errores[k]}</span>}
                  </span>
                  <input value={montos[k] ?? ''} disabled={emitiendo || f.saldo <= 0} inputMode="decimal" aria-label={`Nota de crédito de ${nombreComprobante(f.factura)}`}
                    onChange={e => setMontos(ms => ms.map((m, i) => (i === k ? e.target.value : m)))}
                    className={cn(campo, 'h-9 w-36 shrink-0 text-right font-mono', errores[k] && 'border-error')} />
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-col gap-1 text-[13px]">
            <span>Total de las notas: <b className="font-mono">{formatearPesos(totalNotas)}</b> de <span className="font-mono">{formatearPesos(n.devuelto)}</span> devueltos</span>
            {n.sinFactura > 0 && <span className="text-texto-2"><span className="font-mono">{formatearPesos(n.sinFactura)}</span> de la devolución no estaba facturado.</span>}
            {n.facturasEnCola > 0 && <span className="text-texto-2">{n.facturasEnCola === 1 ? 'Una factura sigue' : `${n.facturasEnCola} facturas siguen`} en cola de ARCA: su nota se hace desde Comprobantes de la mesa cuando ARCA la autorice.</span>}
          </div>
          {n.filas.length > 0 && !resultado && totalNotas !== n.aAcreditar && (
            <div role="status" className="flex items-start gap-2 rounded-tarjeta border border-alerta/40 bg-alerta-suave px-3 py-2 text-[12.5px]">
              <AlertTriangle size={15} className="mt-0.5 shrink-0 text-alerta" aria-hidden="true" />Lo facturado no coincide con lo devuelto.
            </div>
          )}
          {resultado && (
            <div role="status" className="flex flex-col gap-0.5 rounded-tarjeta border border-borde bg-fondo px-3.5 py-2.5 text-[13px]">
              <b className="font-semibold">{resumenNotas(resultado)}</b>
              {resultado.enCola > 0 && <span className="text-texto-2">Las que quedaron en cola salen solas al volver la conexión con ARCA.</span>}
              {resultado.rechazadas > 0 && <span className="text-error">ARCA rechazó alguna: corregila en Configuración → Facturación.</span>}
              {resultado.errores.map((e, k) => <span key={k} className="text-error">{e}</span>)}
            </div>
          )}
        </div>
      )}
    </Dialogo>
  )
}
