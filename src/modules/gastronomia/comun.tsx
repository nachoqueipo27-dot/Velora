import { useEffect, useState } from 'react'
import { usePosStore } from '../../store/posStore'
import { useNavigationStore } from '../../store/navigationStore'
import { toast } from '../../store/toastStore'
import { puede } from '../../lib/permisos'
import { leerGuardadoCarta } from '../../lib/gastronomia/cartaOnline'
import { listaNombres, mozosDisponibles, turnoAhora, useSalon } from '../../lib/gastronomia/salon'
import { Boton, Dialogo } from '../../components/ui/kit'

// Lo que comparten El salón y Pedidos de la carta (55): la línea de arriba y cobrar una mesa.

/** "Gastronomía · turno noche · Juan y Pedro": el turno de la carta (si hay) y los mozos disponibles. */
export function useCabecera(): string {
  const version = useSalon(s => s.version)
  const [texto, setTexto] = useState('Gastronomía')
  useEffect(() => {
    let vivo = true
    void Promise.all([leerGuardadoCarta(), mozosDisponibles()]).then(([g, mozos]) => {
      if (!vivo) return
      const turno = g.porHorario ? turnoAhora(g.turnos) : null
      const nombres = listaNombres(mozos.map(m => m.nombre.split(' ')[0]))
      setTexto(['Gastronomía', turno ? `turno ${turno.nombre.toLowerCase()}` : null, nombres || null].filter(Boolean).join(' · '))
    }).catch(() => {})
    return () => { vivo = false }
  }, [version])
  return texto
}

/**
 * Cobrar la mesa (o registrar la venta de una mesa pagada online): la carga en el punto de venta
 * (posStore.cargarMesaCarta) y lo abre. Si el punto de venta tiene otra venta cargada, pregunta.
 */
export function useCobrarMesa() {
  const [reemplazar, setReemplazar] = useState<string | null>(null)
  const cobrar = async (sesionId: string, forzar = false) => {
    if (!puede('punto-venta', 'editar')) { toast.error('Cobrar la mesa necesita el permiso de vender en el Punto de venta.'); return }
    const pos = usePosStore.getState()
    if (!forzar && pos.carrito.length && pos.mesa?.sesionId !== sesionId) { setReemplazar(sesionId); return }
    try {
      await pos.cargarMesaCarta(sesionId)
      useNavigationStore.getState().pedir({ modulo: 'punto-venta', seccion: 'venta' })
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo cargar la mesa en el punto de venta.') }
  }
  const dialogo = (
    <Dialogo abierto={!!reemplazar} titulo="Hay una venta abierta" onCerrar={() => setReemplazar(null)}
      acciones={<>
        <Boton onClick={() => setReemplazar(null)}>Volver</Boton>
        <Boton principal onClick={() => { const id = reemplazar; setReemplazar(null); if (id) void cobrar(id, true) }}>Reemplazarla</Boton>
      </>}>
      <p className="pb-2 text-[13.5px] text-texto-2">El punto de venta tiene productos cargados. Si cobrás la mesa, se reemplazan. Para no perderlos, dejá esa venta en espera (F8) y volvé.</p>
    </Dialogo>
  )
  return { cobrar: (id: string) => cobrar(id), dialogo }
}

/** Las iniciales de un nombre ("Martín" → "M"). */
export const inicial = (n: string) => (n.trim()[0] ?? '?').toUpperCase()
