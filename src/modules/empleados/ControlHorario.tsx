import { useEffect, useMemo, useState } from 'react'
import { Clock, Plus } from 'lucide-react'
import { cn } from '../../lib/utils'
import { useEmpleadosStore } from '../../store/empleadosStore'
import { formatMinutos } from '../../lib/time'
import { useEdicion } from '../../lib/permisos'
import { Boton, Pastilla, Segmentado, cabeceraTabla, panel } from '../../components/ui/kit'
import { fichajesSinSalida, salidaSinRegistrar, type FichajeDelDia } from '../../lib/empleados/fichaje'
import { DialogoCorregirFichaje, useContextoSalida, type FichajeACorregir } from './Fichajes'
import { ModalHoraExtra } from './ModalHoraExtra'
import { SelectorMes } from './comun'

const TIPO_LABEL: Record<string, string> = { comun: 'Común', nocturna: 'Nocturna', feriado: 'Feriado' }
// Una fecha sola ('YYYY-MM-DD') se lee como mediodía local: si no, en Argentina mostraría el día anterior.
const fecha = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('es-AR')

/** Fichajes y horas extra del mes. */
export const ControlHorario = () => {
  const { empleados, fichajes, horasExtras, cargarEmpleados, cargarFichajes, cargarHorasExtras } = useEmpleadosStore()
  const ed = useEdicion('empleados')
  const [tab, setTab] = useState<'extras' | 'fichajes'>('extras')
  const now = new Date()
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth() + 1)
  const [empleadoId, setEmpleadoId] = useState<number | ''>('')
  const [modalExtra, setModalExtra] = useState(false)
  const contexto = useContextoSalida()
  const [corregir, setCorregir] = useState<FichajeACorregir | null>(null)
  const [sinSalida, setSinSalida] = useState<(FichajeDelDia & { fecha: string })[]>([])
  const [recargar, setRecargar] = useState(0)
  useEffect(() => { if (tab === 'fichajes') fichajesSinSalida().then(setSinSalida).catch(e => console.error('fichajes sin salida', e)) }, [tab, recargar])
  const pendientes = sinSalida.filter(f => salidaSinRegistrar(f, contexto))

  useEffect(() => { void cargarEmpleados() }, [cargarEmpleados])
  useEffect(() => { void cargarHorasExtras(year, month) }, [year, month, cargarHorasExtras, modalExtra])
  useEffect(() => { if (empleadoId !== '') void cargarFichajes(Number(empleadoId), year, month) }, [empleadoId, year, month, cargarFichajes, recargar])

  const nombreEmp = (id: number) => empleados.find(e => e.id === id)?.nombre ?? `#${id}`
  const totales = useMemo(() => {
    const acc: Record<string, number> = { comun: 0, nocturna: 0, feriado: 0 }
    horasExtras.forEach(h => { acc[h.tipo] = (acc[h.tipo] ?? 0) + h.minutosExtra })
    return acc
  }, [horasExtras])

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmentado etiqueta="Control horario" valor={tab} onCambiar={setTab} opciones={[{ id: 'extras', label: 'Horas extra' }, { id: 'fichajes', label: 'Fichajes' }]} />
        <div className="flex flex-wrap items-center gap-2">
          {tab === 'fichajes' && (
            <select value={empleadoId} onChange={e => setEmpleadoId(e.target.value === '' ? '' : Number(e.target.value))} aria-label="Empleado"
              className="h-[38px] rounded-control border border-borde-fuerte bg-superficie px-2.5 text-[13px] text-texto outline-none focus:border-texto">
              <option value="">Elegí un empleado…</option>
              {empleados.map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}
            </select>
          )}
          <SelectorMes year={year} month={month} onCambiar={(y, m) => { setYear(y); setMonth(m) }} />
          {tab === 'extras' && <Boton principal onClick={() => setModalExtra(true)} {...ed}><Plus size={14} />Registrar hora extra</Boton>}
        </div>
      </div>

      <section className={cn(panel, 'overflow-hidden')}>
        {tab === 'extras' ? (horasExtras.length === 0 ? <Vacio texto="No hay horas extra registradas este mes." /> : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-[13px] tabular-nums">
                <thead>
                  <tr className={cabeceraTabla}>
                    <th className="px-[18px] py-3 font-normal">Empleado</th>
                    <th className="px-2 py-3 font-normal">Fecha</th>
                    <th className="px-2 py-3 font-normal">Horario</th>
                    <th className="px-2 py-3 font-normal">Salió</th>
                    <th className="px-2 py-3 text-right font-normal">Extra</th>
                    <th className="px-[18px] py-3 font-normal">Tipo</th>
                  </tr>
                </thead>
                <tbody>
                  {horasExtras.map(h => (
                    <tr key={h.id} className="border-b border-borde last:border-0">
                      <td className="px-[18px] py-2.5 font-medium">{nombreEmp(h.empleadoId)}</td>
                      <td className="px-2 py-2.5 font-mono text-texto-2">{fecha(h.fecha)}</td>
                      <td className="px-2 py-2.5 font-mono text-texto-2">{h.horarioVigente}</td>
                      <td className="px-2 py-2.5 font-mono text-texto-2">{h.horaSalidaReal}</td>
                      <td className="px-2 py-2.5 text-right font-mono font-medium text-ok">+{formatMinutos(h.minutosExtra)}</td>
                      <td className="px-[18px] py-2.5 text-texto-2">{TIPO_LABEL[h.tipo]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap gap-6 border-t border-borde px-[18px] py-3">
              {Object.entries(totales).map(([tipo, min]) => (
                <div key={tipo}><div className="font-mono text-etiqueta uppercase text-texto-3">{TIPO_LABEL[tipo]}</div><div className="font-mono text-seccion font-semibold">{formatMinutos(min)}</div></div>
              ))}
            </div>
          </>
        )) : empleadoId === '' ? (pendientes.length === 0 ? <Vacio texto="Elegí un empleado para ver sus fichajes. No hay salidas sin registrar." /> : (
          <>
            <div className="border-b border-borde px-[18px] py-3 text-[13px] text-texto-2">Salidas sin registrar: corregilas con la hora en que se fue cada uno.</div>
            <table className="w-full border-collapse text-[13px] tabular-nums">
              <tbody>
                {pendientes.map(f => (
                  <tr key={f.id} className="border-b border-borde last:border-0">
                    <td className="px-[18px] py-2.5 font-medium">{f.nombre}</td>
                    <td className="px-2 py-2.5 font-mono text-texto-2">{fecha(f.fecha.slice(0, 10))}</td>
                    <td className="px-2 py-2.5 font-mono text-texto-2">Entró {f.entrada}</td>
                    <td className="px-[18px] py-2.5 text-right"><Boton className="h-8 px-3" onClick={() => setCorregir(f)} {...ed}>Corregir</Boton></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )) : fichajes.length === 0 ? <Vacio texto="Sin fichajes este mes." /> : (
          <table className="w-full border-collapse text-[13px] tabular-nums">
            <thead>
              <tr className={cabeceraTabla}>
                <th className="px-[18px] py-3 font-normal">Fecha</th>
                <th className="px-2 py-3 font-normal">Entrada</th>
                <th className="px-2 py-3 font-normal">Salida</th>
                <th className="px-2 py-3 text-right font-normal">Horas</th>
                <th className="px-[18px] py-3 font-normal"><span className="sr-only">Estado</span></th>
              </tr>
            </thead>
            <tbody>
              {fichajes.map(f => (
                <tr key={f.id} className="border-b border-borde last:border-0">
                  <td className="px-[18px] py-2.5 font-mono">{fecha(f.fecha)}</td>
                  <td className="px-2 py-2.5 font-mono text-texto-2">{f.entrada ?? '—'}</td>
                  <td className="px-2 py-2.5 font-mono text-texto-2">{f.salida ?? '—'}</td>
                  <td className="px-2 py-2.5 text-right font-mono">{f.horasTrabajadas != null ? `${f.horasTrabajadas} h` : '—'}</td>
                  <td className="px-[18px] py-2.5">
                    <span className="flex items-center justify-end gap-2">
                      {salidaSinRegistrar(f, contexto) ? <Pastilla tono="alerta">Salida sin registrar</Pastilla> : f.editadoPor ? <span className="text-[12px] text-texto-3">Corregido por {f.editadoPor}</span> : null}
                      <Boton className="h-8 px-3" onClick={() => setCorregir({ id: f.id, nombre: nombreEmp(f.empleadoId), fecha: f.fecha, entrada: f.entrada, salida: f.salida })} {...ed}>Corregir</Boton>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <ModalHoraExtra open={modalExtra} onClose={() => setModalExtra(false)} />
      <DialogoCorregirFichaje fichaje={corregir} onCerrar={() => setCorregir(null)} onListo={() => { setCorregir(null); setRecargar(n => n + 1) }} />
    </div>
  )
}

const Vacio = ({ texto }: { texto: string }) => (
  <div className="flex flex-col items-center justify-center gap-2 py-16 text-texto-3"><Clock size={22} aria-hidden="true" /><p className="text-[13px]">{texto}</p></div>
)
