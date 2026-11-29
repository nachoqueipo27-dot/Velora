import { useEffect, useState } from 'react'
import { usePosStore } from '../../../store/posStore'
import { listarProfesionales, type Profesional } from '../../../lib/agenda/profesionales'
import type { ItemCarrito } from '../../../types/pos'

// Venta de un servicio en el punto de venta (39b): quién lo hizo (opcional), para que su comisión
// cuente aunque no haya turno. Primero los que hacen ese servicio.

let cache: Promise<Profesional[]> | null = null
const profesionales = () => (cache ??= listarProfesionales().catch(() => { cache = null; return [] }))

export const ProfesionalDelServicio = ({ item }: { item: ItemCarrito }) => {
  const setProfesionalItem = usePosStore(s => s.setProfesionalItem)
  const [pros, setPros] = useState<Profesional[]>([])
  useEffect(() => { void profesionales().then(setPros) }, [])
  if (!pros.length) return null
  const hacen = pros.filter(p => p.servicios.includes(item.productoId))
  const otros = pros.filter(p => !p.servicios.includes(item.productoId))
  return (
    <select aria-label={`Quién hizo ${item.nombre}`} value={item.empleadoId ?? ''} onChange={e => setProfesionalItem(item.productoId, e.target.value ? Number(e.target.value) : null)}
      className="h-6 max-w-[160px] rounded-control border border-borde bg-superficie px-1.5 text-[12px] text-texto-2">
      <option value="">Profesional (opcional)</option>
      {hacen.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
      {otros.length > 0 && hacen.length > 0 && <option disabled>──────</option>}
      {otros.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
    </select>
  )
}
