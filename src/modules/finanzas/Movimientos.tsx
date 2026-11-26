import { useMemo, useState } from 'react'
import { cn } from '../../lib/utils'
import type { Conversor } from '../../lib/finanzas/conversion'
import { ETIQUETA_ORIGEN, ETIQUETA_TIPO_MOV, type Cuenta, type MovimientoFin, type OrigenMovimiento, type TipoMovimiento } from '../../lib/finanzas/cuentas'
import { AYUDA_SOLO_VER } from '../../lib/permisos'
import { campo } from '../../components/finanzas/Dialogos'
import { DetalleMovimiento, DialogoMovimientoManual } from './DialogosFinanzas'

const fecha = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/')
const entra = (m: MovimientoFin) => m.tipo === 'ingreso' || m.tipo === 'transferencia_entrada' || (m.tipo === 'ajuste' && m.monto > 0)

/** Pestaña Movimientos: el libro del mes, con filtros y buscador. Cada uno se abre. */
export const Movimientos = ({ movimientos, cuentas, conversor: cv, puedeEditar, onCambio }: {
  movimientos: MovimientoFin[]; cuentas: Cuenta[]; conversor: Conversor; puedeEditar: boolean; onCambio: () => void
}) => {
  // Montos en la vista elegida (Nominal, Real o USD), según el día de cada movimiento.
  const enVista = (centavos: number, m: MovimientoFin) => cv.convertir(centavos, m.fecha)
  const [cuenta, setCuenta] = useState<number | ''>('')
  const [tipo, setTipo] = useState<TipoMovimiento | ''>('')
  const [origen, setOrigen] = useState<OrigenMovimiento | ''>('')
  const [busqueda, setBusqueda] = useState('')
  const [abierto, setAbierto] = useState<MovimientoFin | null>(null)
  const [nuevo, setNuevo] = useState(false)

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return movimientos.filter(m =>
      (cuenta === '' || m.cuentaId === cuenta) && (tipo === '' || m.tipo === tipo) && (origen === '' || m.origen === origen)
      && (!q || `${m.descripcion} ${m.categoria} ${ETIQUETA_ORIGEN[m.origen]} ${m.cuentaNombre}`.toLowerCase().includes(q)))
  }, [movimientos, cuenta, tipo, origen, busqueda])
  const neto = filtrados.reduce((s, m) => s + (entra(m) ? enVista(Math.abs(m.monto), m) - enVista(m.comision, m) : -enVista(Math.abs(m.monto), m)), 0)

  return (
    <section className="flex flex-col gap-3 rounded-panel border border-borde bg-superficie p-4">
      <div className="flex flex-wrap items-center gap-2">
        <input value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar…" className={cn(campo, 'w-auto min-w-[180px] flex-[1_1_200px]')} />
        <select value={cuenta} onChange={e => setCuenta(e.target.value === '' ? '' : Number(e.target.value))} className={cn(campo, 'w-auto')} aria-label="Cuenta">
          <option value="">Todas las cuentas</option>
          {cuentas.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
        </select>
        <select value={tipo} onChange={e => setTipo(e.target.value as TipoMovimiento | '')} className={cn(campo, 'w-auto')} aria-label="Tipo">
          <option value="">Todos los tipos</option>
          {(Object.keys(ETIQUETA_TIPO_MOV) as TipoMovimiento[]).map(t => <option key={t} value={t}>{ETIQUETA_TIPO_MOV[t]}</option>)}
        </select>
        <select value={origen} onChange={e => setOrigen(e.target.value as OrigenMovimiento | '')} className={cn(campo, 'w-auto')} aria-label="Origen">
          <option value="">Todos los orígenes</option>
          {(Object.keys(ETIQUETA_ORIGEN) as OrigenMovimiento[]).map(o => <option key={o} value={o}>{ETIQUETA_ORIGEN[o]}</option>)}
        </select>
        <button type="button" onClick={() => setNuevo(true)} disabled={!puedeEditar} title={puedeEditar ? undefined : AYUDA_SOLO_VER}
          className="h-10 rounded-pastilla bg-texto px-4 font-medium text-superficie hover:opacity-90 disabled:opacity-40">Nuevo movimiento manual</button>
      </div>

      {filtrados.length === 0 ? <div className="p-8 text-center text-texto-2">No hay movimientos{movimientos.length ? ' con esos filtros' : ' en el mes'}.</div> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-seccion tabular-nums">
            <thead><tr className="border-b border-borde text-left font-mono text-[11px] uppercase tracking-[0.06em] text-texto-3">
              <th className="px-2 py-2.5 font-normal">Fecha</th><th className="px-2 py-2.5 font-normal">Concepto</th>
              <th className="px-2 py-2.5 font-normal">Cuenta</th><th className="px-2 py-2.5 font-normal">Origen</th>
              <th className="px-2 py-2.5 text-right font-normal">Comisión</th><th className="px-2 py-2.5 text-right font-normal">Monto</th>
            </tr></thead>
            <tbody>
              {filtrados.map(m => (
                <tr key={m.id} tabIndex={0} onClick={() => setAbierto(m)} onKeyDown={e => { if (e.key === 'Enter') setAbierto(m) }}
                  className="cursor-pointer border-b border-borde last:border-0 hover:bg-superficie-suave">
                  <td className="px-2 py-2.5 text-texto-2">{fecha(m.fecha)}</td>
                  <td className="px-2 py-2.5"><span className="font-medium">{m.descripcion || m.categoria || ETIQUETA_ORIGEN[m.origen]}</span>
                    {m.descripcion && m.categoria && <span className="ml-2 text-[12px] text-texto-3">{m.categoria}</span>}</td>
                  <td className="px-2 py-2.5 text-texto-2">{m.cuentaNombre}</td>
                  <td className="px-2 py-2.5 text-texto-2">{ETIQUETA_ORIGEN[m.origen]}</td>
                  <td className="px-2 py-2.5 text-right text-texto-2">{m.comision ? cv.formatear(enVista(m.comision, m)) : '—'}</td>
                  <td className={cn('px-2 py-2.5 text-right font-medium', entra(m) ? 'text-ok' : 'text-texto')}>{entra(m) ? '+' : '−'} {cv.formatear(enVista(Math.abs(m.monto), m))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex justify-between bg-fondo px-2 py-2.5 text-[13px] text-texto-2">
        <span>{filtrados.length} movimiento{filtrados.length === 1 ? '' : 's'}</span>
        <span>Neto (después de comisiones): <strong className={cn('tabular-nums', neto >= 0 ? 'text-ok' : 'text-error')}>{cv.formatear(neto)}</strong></span>
      </div>

      {abierto && <DetalleMovimiento m={abierto} puedeEditar={puedeEditar} onCerrar={() => setAbierto(null)} onCambio={() => { setAbierto(null); onCambio() }} />}
      {nuevo && <DialogoMovimientoManual cuentas={cuentas} onCerrar={() => setNuevo(false)} onListo={() => { setNuevo(false); onCambio() }} />}
    </section>
  )
}
