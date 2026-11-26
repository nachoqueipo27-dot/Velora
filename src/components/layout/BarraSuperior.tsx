import { Moon, Sun } from 'lucide-react'
import { useNavigationStore, MODULES } from '../../store/navigationStore'
import { useThemeStore } from '../../store/themeStore'
import { AvisoActualizacion } from './AvisoActualizacion'
import { AvisoLicencia } from './AvisoLicencia'
import { AvisoReimprimir } from './AvisoReimprimir'

/** Barra superior: título de la pantalla y, a la derecha, los avisos y el tema. */
export const BarraSuperior = () => {
  const activeModule = useNavigationStore(s => s.activeModule)
  const { theme, toggleTheme } = useThemeStore()
  const titulo = MODULES.find(m => m.id === activeModule)?.label

  return (
    <header className="flex h-[52px] shrink-0 select-none items-center justify-between gap-4 border-b border-borde bg-fondo px-5">
      <h1 className="min-w-0 truncate text-[17px] font-semibold tracking-[-0.01em] text-texto">{titulo}</h1>
      <div className="flex shrink-0 items-center gap-2">
        <AvisoActualizacion />
        <AvisoLicencia />
        <AvisoReimprimir />
        <button type="button" onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
          title={theme === 'dark' ? 'Tema claro' : 'Tema oscuro'}
          className="ml-1 rounded-control p-2 text-texto-3 transition-colors hover:bg-superficie hover:text-texto">
          {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
        </button>
      </div>
    </header>
  )
}
