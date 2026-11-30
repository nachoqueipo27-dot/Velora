import { Save } from 'lucide-react'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { useNavigationStore } from '../../store/navigationStore'
import { realizarBackup } from '../../lib/backup'
import { toast } from '../../store/toastStore'
import { useActualizacion } from '../../lib/actualizador'

// Lo que estaba en la barra de abajo (que ya no existe) y pasó a la barra superior, al lado de ↻:
// el backup inmediato (solo el dueño) y el aviso discreto de la versión ya descargada.

/** Backup inmediato a la carpeta que elija el dueño. */
export const BotonBackup = () => {
  const esDueno = useAuthGlobalStore(s => s.usuario?.esAdminGeneral ?? false)
  if (!esDueno) return null
  const hacer = async () => {
    const ok = await realizarBackup('manual')
    if (ok) toast.success('Backup creado correctamente')
    else toast.info('Backup cancelado')
  }
  return (
    <button type="button" onClick={() => void hacer()} aria-label="Backup inmediato" title="Backup inmediato"
      className="flex h-9 w-9 items-center justify-center rounded-full border border-borde bg-superficie text-texto transition-colors hover:border-borde-fuerte">
      <Save size={16} aria-hidden="true" />
    </button>
  )
}

/** "Versión X lista · se instala al cerrar" (41): lleva a Configuración → Actualizar sistema. */
export const AvisoVersionLista = () => {
  const act = useActualizacion()
  if (act.fase !== 'lista' || !act.proxima) return null
  const cuando = act.modo === 'noche' ? 'se instala a la noche' : act.modo === 'preguntar' ? 'tocá para instalarla' : 'se instala al cerrar'
  return (
    <button type="button" onClick={() => useNavigationStore.getState().pedir({ modulo: 'configuracion', seccion: 'actualizar' })}
      title="Ver en Configuración → Actualizar sistema"
      className="flex h-8 items-center gap-1.5 whitespace-nowrap rounded-pastilla border border-acento/40 bg-acento-suave px-3 text-[12px] text-acento-texto">
      <span className="h-1.5 w-1.5 rounded-full bg-acento" aria-hidden="true" />
      Versión {act.proxima.version} lista · {cuando}
    </button>
  )
}
