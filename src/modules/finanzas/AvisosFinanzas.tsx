import { useState } from 'react'
import { cn } from '../../lib/utils'
import { formatearPesos } from '../../lib/dinero'
import { AYUDA_SOLO_VER, usePermiso } from '../../lib/permisos'
import { toast } from '../../store/toastStore'
import { useRecepcionStore, type RecepcionHistorial } from '../../store/recepcionStore'
import { movimientoPorId, type MovimientoFin } from '../../lib/finanzas/cuentas'
import {
  ignorarAviso, porcentaje, subirPrecioPorReposicion, type AlertaReposicion as Alerta, type Fuga,
} from '../../lib/finanzas/avisos'
import { DetalleRecepcion } from '../proveedores/recepcion/HistorialRecepciones'
import { DetalleMovimiento } from './DialogosFinanzas'

// Alerta de reposición y Posibles fugas (Finanzas.dc.html).

const pesos = (n: number) => formatearPesos(n, { sinCentavosSiCero: true })
const MAX_ALERTAS = 3

/** Alerta de reposición: productos que perdieron margen con el último aumento de costo. */
export const AlertaReposicion = ({ alertas, onCambio }: { alertas: Alerta[]; onCambio: () => void }) => {
  const puedeSubir = usePermiso('inventario') === 'editar'
  const puedeIgnorar = usePermiso('finanzas') === 'editar'
  const [ocupado, setOcupado] = useState<string | null>(null)
  if (alertas.length === 0) return null

  const subir = async (a: Alerta) => {
    if (a.sugerido === null) return
    setOcupado(a.clave)
    try {
      await subirPrecioPorReposicion(a, a.sugerido)
      toast.success(`${a.nombre}: ahora a ${pesos(a.sugerido)}`)
      onCambio()
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo cambiar el precio') }
    finally { setOcupado(null) }
  }
  const ignorar = async (a: Alerta) => {
    setOcupado(a.clave)
    try { await ignorarAviso('reposicion', a.clave); onCambio() }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo ignorar') }
    finally { setOcupado(null) }
  }

  return (
    <>
      {alertas.slice(0, MAX_ALERTAS).map(a => {
        const perdida = a.margenActual < 0
        return (
          <section key={a.clave} className={cn('flex flex-col gap-2.5 rounded-panel border bg-superficie px-5 py-[18px]', perdida ? 'border-error/40' : 'border-acento/30')}>
            <div className={cn('font-mono text-etiqueta uppercase', perdida ? 'text-error' : 'text-acento-texto')}>Alerta de reposición</div>
            <div className="text-titulo font-semibold">{a.nombre} {perdida ? 'se está vendiendo a pérdida' : 'perdió margen'}</div>
            <div className="text-seccion leading-normal text-texto-2">
              El costo pasó de <span className="text-texto-3 line-through">{pesos(a.costoAntes)}</span> a <strong className="text-texto">{pesos(a.costoNuevo)}</strong> el {a.fecha.slice(8, 10)}/{a.fecha.slice(5, 7)}.
              {' '}Vendiéndolo a {pesos(a.precio)}, {perdida
                ? <>reponerlo cuesta más de lo que cobrás (margen <strong className="text-error">{porcentaje(a.margenActual)}</strong>).</>
                : <>el margen cae de {porcentaje(a.margenAntes)} a {porcentaje(a.margenActual)}.</>}
            </div>
            <div className="mt-1 flex flex-wrap gap-2">
              {puedeSubir && a.sugerido !== null && (
                <button type="button" disabled={ocupado !== null} onClick={() => void subir(a)}
                  className="h-[38px] rounded-pastilla bg-texto px-4 text-[13px] font-medium text-superficie hover:opacity-90 disabled:opacity-50">
                  Subir a {pesos(a.sugerido)} (mantiene {porcentaje(a.margenAntes)})
                </button>
              )}
              <button type="button" disabled={ocupado !== null || !puedeIgnorar} title={puedeIgnorar ? 'No vuelve a avisar por este producto hasta que su costo cambie de nuevo' : AYUDA_SOLO_VER}
                onClick={() => void ignorar(a)}
                className="h-[38px] rounded-pastilla border border-borde-fuerte bg-superficie px-4 text-[13px] hover:bg-superficie-suave disabled:opacity-50">
                Ignorar
              </button>
            </div>
          </section>
        )
      })}
      {alertas.length > MAX_ALERTAS && (
        <p className="px-1 text-[12px] text-texto-3">
          {alertas.length - MAX_ALERTAS === 1 ? 'Hay 1 producto más' : `Hay ${alertas.length - MAX_ALERTAS} productos más`} que perdieron margen: aparecen al resolver estos.
        </p>
      )}
    </>
  )
}

/** Posibles fugas: aumentos sin aviso y gastos o pagos duplicados. */
export const PosiblesFugas = ({ fugas, onCambio }: { fugas: Fuga[]; onCambio: () => void }) => {
  const puedeIgnorar = usePermiso('finanzas') === 'editar'
  const listarHistorial = useRecepcionStore(s => s.listarHistorial)
  const [movimiento, setMovimiento] = useState<MovimientoFin | null>(null)
  const [recepcion, setRecepcion] = useState<RecepcionHistorial | null>(null)

  const ver = async (f: Fuga) => {
    try {
      if ('movimientoId' in f.ver) {
        const m = await movimientoPorId(f.ver.movimientoId)
        if (m) setMovimiento(m); else toast.info('Ese movimiento ya no está')
      } else {
        const { recepcionId } = f.ver
        const r = (await listarHistorial(f.ver.proveedorId)).find(x => x.id === recepcionId)
        if (r) setRecepcion(r); else toast.info('No se encontró la recepción')
      }
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo abrir') }
  }
  const ignorar = async (f: Fuga) => {
    try { await ignorarAviso(f.tipo, f.clave); onCambio() }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo ignorar') }
  }
  const btn = 'h-7 rounded-pastilla border border-borde-fuerte px-2.5 text-[12px] hover:bg-superficie-suave disabled:opacity-40'

  return (
    <div className="rounded-panel border border-borde bg-superficie p-[18px]">
      <div className="font-mono text-etiqueta uppercase text-texto-3">Posibles fugas</div>
      {fugas.length === 0 ? (
        <p className="mt-1 border-t border-borde py-2.5 text-[13px] text-texto-2">No encontramos aumentos sin aviso ni gastos repetidos en los últimos 60 días.</p>
      ) : fugas.map((f, i) => (
        <div key={`${f.tipo}-${f.clave}`} className={cn('border-t border-borde py-2.5 text-[13px] leading-snug', i === 0 && 'mt-1')}>
          <strong className="font-medium">{f.titulo}:</strong> {f.texto}
          <div className="mt-1.5 flex gap-1.5">
            <button type="button" className={btn} onClick={() => void ver(f)}>Ver</button>
            <button type="button" className={btn} disabled={!puedeIgnorar} title={puedeIgnorar ? 'No vuelve a avisar por este caso' : AYUDA_SOLO_VER}
              onClick={() => void ignorar(f)}>Ignorar</button>
          </div>
        </div>
      ))}
      {movimiento && <DetalleMovimiento m={movimiento} puedeEditar={false} onCerrar={() => setMovimiento(null)} onCambio={() => { setMovimiento(null); onCambio() }} />}
      {recepcion && <DetalleRecepcion r={recepcion} onCerrar={() => setRecepcion(null)} />}
    </div>
  )
}
