import { useEffect } from 'react'
import { alcanceEfectivo, etiquetaAlcance, esMultilocal, puedeElegirAlcance, useAlcanceStore, type Alcance, type Pantalla } from '../../lib/alcance'
import { Segmentado } from './kit'

/**
 * El alcance de una pantalla (lib/alcance), recalculado cuando cambia lo elegido o lo que se sabe
 * de las cajas. `multi`: false con 1 PC (no se muestra nada ni cambia nada).
 */
export function useAlcance(p: Pantalla): { alcance: Alcance; multi: boolean; puedeElegir: boolean; etiqueta: string; clave: string } {
  const s = useAlcanceStore()
  useEffect(() => { if (!s.info) void s.cargar() }, [s.info]) // eslint-disable-line react-hooks/exhaustive-deps
  const alcance = alcanceEfectivo(p, s)
  return {
    alcance, multi: esMultilocal(s.info), puedeElegir: puedeElegirAlcance(s, p), etiqueta: etiquetaAlcance(alcance, s.info),
    clave: JSON.stringify(alcance) + (s.info ? '' : ':sin-info'),
  }
}

/**
 * "Todos los locales / Local Centro / Local Norte" y, dentro de un local, "Todas las cajas / Caja 1 /
 * Caja 2" (FinanzasLocales.dc.html). Solo lo ve el dueño con multi-local; los demás ven su local fijo.
 * `sinCajas` (Agenda, 39d): solo los locales.
 */
export const SelectorAlcance = ({ pantalla, sinCajas = false }: { pantalla: Pantalla; sinCajas?: boolean }) => {
  const s = useAlcanceStore()
  const { alcance, multi, puedeElegir, etiqueta } = useAlcance(pantalla)
  if (!multi) return null
  if (!puedeElegir) return <span className="rounded-pastilla border border-borde px-3 py-1 text-[12px] text-texto-2">{etiqueta}</span>
  const info = s.info!
  const localId = alcance.tipo === 'todos' ? 'todos' : alcance.localId
  const cajas = alcance.tipo === 'todos' || sinCajas ? [] : info.cajas.filter(c => c.localId === localId)
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Segmentado etiqueta="Local" valor={localId}
        onCambiar={v => s.elegir(pantalla, v === 'todos' ? { tipo: 'todos' } : { tipo: 'local', localId: v })}
        opciones={[{ id: 'todos', label: 'Todos los locales' }, ...info.locales.map(l => ({ id: l.id, label: l.nombre }))]} />
      {cajas.length > 1 && alcance.tipo !== 'todos' && (
        <Segmentado chico etiqueta="Caja" valor={alcance.tipo === 'caja' ? alcance.dispositivoUid : 'todas'}
          onCambiar={v => s.elegir(pantalla, v === 'todas' ? { tipo: 'local', localId } : { tipo: 'caja', dispositivoUid: v, localId })}
          opciones={[{ id: 'todas', label: 'Todas las cajas' }, ...cajas.map(c => ({ id: c.equipo, label: c.nroCaja ? `Caja ${c.nroCaja}` : c.nombre ?? 'Caja' }))]} />
      )}
    </div>
  )
}
