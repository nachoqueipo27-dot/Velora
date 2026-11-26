import { useEffect, useMemo, useState } from 'react'
import { CalendarOff } from 'lucide-react'
import { cn } from '../../lib/utils'
import { useEmpleadosStore } from '../../store/empleadosStore'
import { TIPOS_AUSENCIA, type TipoAusencia } from '../../types/empleados'
import { Pastilla, Segmentado, cabeceraTabla, panel } from '../../components/ui/kit'
import { SelectorMes } from './comun'

const tipoLabel = (t: TipoAusencia) => TIPOS_AUSENCIA.find(x => x.value === t)?.label ?? t
const TONO: Partial<Record<TipoAusencia, 'error' | 'info' | 'ok' | 'alerta'>> = { injustificada: 'error', justificada: 'info', vacaciones: 'ok' }
const fecha = (iso: string) => new Date(iso).toLocaleDateString('es-AR')

/** Faltas, vacaciones y licencias del mes: el registro y el resumen por persona. */
export const AusenciasVacaciones = ({ recargar }: { recargar: number }) => {
  const { empleados, ausencias, cargarEmpleados, cargarAusencias } = useEmpleadosStore()
  const [tab, setTab] = useState<'registro' | 'resumen'>('registro')
  const now = new Date()
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth() + 1)
  const [filtroEmp, setFiltroEmp] = useState<number | ''>('')
  const [filtroTipo, setFiltroTipo] = useState('')

  useEffect(() => { void cargarEmpleados() }, [cargarEmpleados])
  useEffect(() => {
    void cargarAusencias({ year, month, empleadoId: filtroEmp === '' ? null : Number(filtroEmp), tipo: filtroTipo || null })
  }, [year, month, filtroEmp, filtroTipo, cargarAusencias, recargar])

  const nombreEmp = (id: number) => empleados.find(e => e.id === id)?.nombre ?? `#${id}`
  const grupo = (t: TipoAusencia) => (t === 'injustificada' || t === 'justificada' || t === 'vacaciones' ? t : 'licencias')
  const contadores = useMemo(() => {
    const c = { injustificada: 0, justificada: 0, vacaciones: 0, licencias: 0 }
    ausencias.forEach(a => { c[grupo(a.tipo)]++ })
    return c
  }, [ausencias])
  const porEmpleado = useMemo(() => {
    const map = new Map<number, typeof contadores & { total: number }>()
    ausencias.forEach(a => {
      const cur = map.get(a.empleadoId) ?? { injustificada: 0, justificada: 0, vacaciones: 0, licencias: 0, total: 0 }
      cur[grupo(a.tipo)]++; cur.total++
      map.set(a.empleadoId, cur)
    })
    return Array.from(map.entries())
  }, [ausencias])

  const select = 'h-[38px] rounded-control border border-borde-fuerte bg-superficie px-2.5 text-[13px] text-texto outline-none focus:border-texto'

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmentado etiqueta="Ausencias" valor={tab} onCambiar={setTab} opciones={[{ id: 'registro', label: 'Registro' }, { id: 'resumen', label: 'Resumen del mes' }]} />
        <div className="flex flex-wrap items-center gap-2">
          {tab === 'registro' && <>
            <select value={filtroEmp} onChange={e => setFiltroEmp(e.target.value === '' ? '' : Number(e.target.value))} aria-label="Empleado" className={select}>
              <option value="">Todos los empleados</option>
              {empleados.map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}
            </select>
            <select value={filtroTipo} onChange={e => setFiltroTipo(e.target.value)} aria-label="Tipo" className={select}>
              <option value="">Todos los tipos</option>
              {TIPOS_AUSENCIA.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </>}
          <SelectorMes year={year} month={month} onCambiar={(y, m) => { setYear(y); setMonth(m) }} />
        </div>
      </div>

      {tab === 'resumen' && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {([['Injustificadas', contadores.injustificada, 'text-error'], ['Justificadas', contadores.justificada, 'text-info'],
            ['Vacaciones', contadores.vacaciones, 'text-ok'], ['Licencias', contadores.licencias, 'text-alerta']] as const).map(([l, v, c]) => (
            <div key={l} className="rounded-tarjeta border border-borde bg-superficie p-4">
              <div className="font-mono text-etiqueta uppercase text-texto-3">{l}</div>
              <div className={cn('mt-2 font-mono text-[24px] font-semibold', c)}>{v}</div>
            </div>
          ))}
        </div>
      )}

      <section className={cn(panel, 'overflow-hidden')}>
        {tab === 'registro' ? (ausencias.length === 0 ? <Vacio texto="No hay ausencias con estos filtros." /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-[13px] tabular-nums">
              <thead>
                <tr className={cabeceraTabla}>
                  <th className="px-[18px] py-3 font-normal">Empleado</th>
                  <th className="px-2 py-3 font-normal">Tipo</th>
                  <th className="px-2 py-3 font-normal">Desde</th>
                  <th className="px-2 py-3 font-normal">Hasta</th>
                  <th className="px-2 py-3 font-normal">Horario</th>
                  <th className="px-[18px] py-3 font-normal">Observación</th>
                </tr>
              </thead>
              <tbody>
                {ausencias.map(a => (
                  <tr key={a.id} className="border-b border-borde last:border-0">
                    <td className="px-[18px] py-2.5 font-medium">{nombreEmp(a.empleadoId)}</td>
                    <td className="px-2 py-2.5"><Pastilla tono={TONO[a.tipo] ?? 'alerta'}>{tipoLabel(a.tipo)}</Pastilla></td>
                    <td className="px-2 py-2.5 font-mono text-texto-2">{fecha(a.fechaInicio)}</td>
                    <td className="px-2 py-2.5 font-mono text-texto-2">{fecha(a.fechaFin)}</td>
                    <td className="px-2 py-2.5 text-texto-2">{a.horarioAfectado}</td>
                    <td className="max-w-[240px] truncate px-[18px] py-2.5 text-texto-2">{a.observacion}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )) : porEmpleado.length === 0 ? <Vacio texto="Sin ausencias este mes." /> : (
          <table className="w-full border-collapse text-[13px] tabular-nums">
            <thead>
              <tr className={cabeceraTabla}>
                <th className="px-[18px] py-3 font-normal">Empleado</th>
                <th className="px-2 py-3 text-right font-normal">Injustificadas</th>
                <th className="px-2 py-3 text-right font-normal">Justificadas</th>
                <th className="px-2 py-3 text-right font-normal">Vacaciones</th>
                <th className="px-2 py-3 text-right font-normal">Licencias</th>
                <th className="px-[18px] py-3 text-right font-normal">Total</th>
              </tr>
            </thead>
            <tbody>
              {porEmpleado.map(([id, c]) => (
                <tr key={id} className="border-b border-borde last:border-0">
                  <td className="px-[18px] py-2.5 font-medium">{nombreEmp(id)}</td>
                  <td className="px-2 py-2.5 text-right font-mono">{c.injustificada}</td>
                  <td className="px-2 py-2.5 text-right font-mono">{c.justificada}</td>
                  <td className="px-2 py-2.5 text-right font-mono">{c.vacaciones}</td>
                  <td className="px-2 py-2.5 text-right font-mono">{c.licencias}</td>
                  <td className="px-[18px] py-2.5 text-right font-mono font-semibold">{c.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}

const Vacio = ({ texto }: { texto: string }) => (
  <div className="flex flex-col items-center justify-center gap-2 py-16 text-texto-3"><CalendarOff size={22} aria-hidden="true" /><p className="text-[13px]">{texto}</p></div>
)
