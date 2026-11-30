import { useSessionStore } from '../../store/sessionStore'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { useNavigationStore, MODULES } from '../../store/navigationStore'
import { realizarBackup } from '../../lib/backup'
import { toast } from '../../store/toastStore'
import { Logo } from '../marca/Logo'
import { Save, LogOut } from 'lucide-react'
import { useActualizacion } from '../../lib/actualizador'

export const StatusBar = () => {
  const { usuario } = useSessionStore()
  const { logout: logoutGlobal, usuario: usuarioGlobal } = useAuthGlobalStore()
  const { activeModule } = useNavigationStore()

  const activeIndex = MODULES.findIndex(m => m.id === activeModule) + 1
  // 41: aviso discreto de la versión ya descargada (lleva a Configuración → Actualizar sistema).
  const act = useActualizacion()
  const cuandoSeInstala = act.modo === 'noche' ? 'se instala a la noche' : act.modo === 'preguntar' ? 'tocá para instalarla' : 'se instala al cerrar'
  const iniciales = usuario?.nombre
    ? usuario.nombre.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()
    : 'VL'

  const handleBackup = async () => {
    const ok = await realizarBackup('manual')
    if (ok) toast.success('Backup creado correctamente')
    else toast.info('Backup cancelado')
  }

  return (
    <footer className="flex h-8 shrink-0 select-none items-center justify-between border-t border-borde bg-fondo px-4 text-[11px] text-texto-3">
      {/* Izquierda — usuario */}
      <div className="flex items-center gap-2">
        <div className="relative">
          <div className="flex h-5 w-5 items-center justify-center rounded-full bg-superficie-suave text-[9px] font-semibold text-texto-2">
            {iniciales}
          </div>
          {/* Punto verde: sesión abierta */}
          <span className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border border-fondo bg-ok" />
        </div>

        {usuario ? (
          <span className="font-medium">{usuario.nombre} — {usuario.rol}</span>
        ) : (
          <Logo variante="icono" tamano={14} />
        )}

        <button onClick={() => logoutGlobal()} title="Cerrar sesión" aria-label="Cerrar sesión"
          className="rounded-control p-1 transition-colors hover:bg-error/10 hover:text-error">
          <LogOut size={12} />
        </button>
      </div>

      {/* Derecha — versión lista, backup y posición */}
      <div className="flex items-center gap-3">
        {act.fase === 'lista' && act.proxima && (
          <button type="button" onClick={() => useNavigationStore.getState().pedir({ modulo: 'configuracion', seccion: 'actualizar' })}
            title="Ver en Configuración → Actualizar sistema"
            className="flex items-center gap-1.5 rounded-pastilla border border-acento/40 bg-acento-suave px-2.5 py-0.5 text-acento-texto">
            <span className="h-1.5 w-1.5 rounded-full bg-acento" aria-hidden="true" />
            Versión {act.proxima.version} lista · {cuandoSeInstala}
          </button>
        )}
        {usuarioGlobal?.esAdminGeneral && (
          <button onClick={handleBackup} title="Backup inmediato"
            className="flex items-center gap-1.5 rounded-control px-1.5 py-0.5 transition-colors hover:bg-superficie hover:text-texto">
            <Save size={12} />
            <span>Backup</span>
          </button>
        )}
        <span className="font-mono tabular-nums">{activeIndex} / {MODULES.length}</span>
      </div>
    </footer>
  )
}
