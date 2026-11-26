import { useEffect, useMemo, useState } from 'react'
import { Check } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { useEmpleadosStore } from '../../../store/empleadosStore'
import { useOTStore } from '../../../store/otStore'
import { getDb } from '../../../db'
import { Pastilla } from '../../../components/ui/kit'

interface SelectorEmpleadoProps {
  value: number | null
  onChange: (id: number | null) => void
}

const carga = (n: number) =>
  n <= 2 ? <Pastilla tono="ok">Libre</Pastilla> : n <= 5 ? <Pastilla tono="alerta">Moderado</Pastilla> : <Pastilla tono="error">Saturado</Pastilla>

/** Técnico de la OT: muestra cuántas órdenes abiertas tiene cada uno y quién está ausente hoy. */
export const SelectorEmpleado = ({ value, onChange }: SelectorEmpleadoProps) => {
  const { empleados, cargarEmpleados } = useEmpleadosStore()
  const { cargaPorEmpleado } = useOTStore()
  const [abiertas, setAbiertas] = useState<Map<number, number>>(new Map())
  const [ausentes, setAusentes] = useState<Set<number>>(new Set())

  useEffect(() => {
    void cargarEmpleados()
    void cargaPorEmpleado().then(setAbiertas)
    // Empleados con una ausencia que incluye hoy.
    ;(async () => {
      try {
        const db = await getDb()
        const hoy = new Date().toISOString().slice(0, 10)
        const rows = await db.select<any[]>(
          `SELECT DISTINCT empleado_id FROM ausencias WHERE date(fecha_inicio) <= ? AND date(fecha_fin) >= ?`, [hoy, hoy])
        setAusentes(new Set(rows.map(r => r.empleado_id)))
      } catch { /* sin ausencias */ }
    })()
  }, [cargarEmpleados, cargaPorEmpleado])

  const activos = useMemo(() => empleados.filter(e => e.activo), [empleados])
  const sugerido = useMemo(() => {
    const disponibles = activos.filter(e => !ausentes.has(e.id))
    if (disponibles.length === 0) return null
    return disponibles.reduce((min, e) => ((abiertas.get(e.id) ?? 0) < (abiertas.get(min.id) ?? 0) ? e : min), disponibles[0])
  }, [activos, ausentes, abiertas])

  const opcion = (sel: boolean) => cn('flex items-center justify-between gap-2 rounded-control px-2.5 py-1.5 text-left text-[13px] transition-colors',
    sel ? 'bg-superficie-suave font-medium text-texto' : 'text-texto-2 hover:bg-superficie-suave/60')

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] text-texto-2">Técnico</span>
        {sugerido && <span className="text-[12px] text-texto-3">Sugerido: <span className="text-ok">{sugerido.nombre}</span></span>}
      </div>
      <div className="flex max-h-44 flex-col gap-0.5 overflow-y-auto rounded-control border border-borde-fuerte p-1">
        <button type="button" onClick={() => onChange(null)} className={opcion(value === null)}>
          <span className="flex items-center gap-2">{value === null && <Check size={13} className="text-ok" />}Sin asignar</span>
        </button>
        {activos.map(e => {
          const ausente = ausentes.has(e.id)
          return (
            <button key={e.id} type="button" disabled={ausente} onClick={() => onChange(e.id)}
              className={cn(opcion(value === e.id), ausente && 'cursor-not-allowed opacity-50')}>
              <span className="flex items-center gap-2">{value === e.id && <Check size={13} className="text-ok" />}{e.nombre}</span>
              {ausente ? <Pastilla>Ausente</Pastilla> : carga(abiertas.get(e.id) ?? 0)}
            </button>
          )
        })}
      </div>
      <span className="text-[12px] text-texto-3">Quién hace el trabajo. Se sugiere el que tiene menos órdenes abiertas.</span>
    </div>
  )
}
