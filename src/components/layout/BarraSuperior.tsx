import { Moon, Search, Sun } from 'lucide-react'
import { useAtajosStore } from '../../store/atajosStore'
import { useNavigationStore, MODULES, conGastronomia } from '../../store/navigationStore'
import { useThemeStore } from '../../store/themeStore'
import { BotonRefrescar } from './BotonRefrescar'
import { AvisoVersionLista, BotonBackup } from './BotonesBarra'
import { AvisoLicencia } from './AvisoLicencia'
import { AvisoReimprimir } from './AvisoReimprimir'
import { IndicadorSync } from '../sync/IndicadorSync'
import { useMenuSimple } from '../../lib/permisos'
import { modulosVisiblesDe, useRubros } from '../../lib/modulos'
import { BotonAyudaPantalla } from '../../modules/ayuda/PanelPantalla'

/**
 * Barra superior: título de la pantalla, el buscador global (Ctrl+K) y, a la derecha, los avisos,
 * la versión nueva lista (41), el backup inmediato (dueño), "Actualizar datos" (↻, F5), el tema y el ?
 * de Ayuda de esta pantalla (42b, también F1).
 * Ya no hay barra de abajo: el usuario y "Cerrar sesión" están en el menú lateral.
 */
export const BarraSuperior = ({ onRemontar }: { onRemontar: () => void }) => {
  const activeModule = useNavigationStore(s => s.activeModule)
  const { theme, toggleTheme } = useThemeStore()
  const simple = useMenuSimple()
  // 42d: con el menú simple, la Caja es "Mi caja".
  // 52 y 59: los pedidos por internet son una sección del Punto de venta: "Pedidos online" en gastronomía, "Tienda online" en el resto.
  const modulos = modulosVisiblesDe(useRubros())
  const enPedidos = useNavigationStore(s => s.activeModule === 'punto-venta' && s.subseccion === 'pedidos')
  const titulo = simple && activeModule === 'caja-diaria' ? 'Mi caja' : enPedidos ? (conGastronomia(modulos) ? 'Pedidos online' : 'Tienda online')
    : activeModule === 'inventario' && !modulos.includes('stock') && modulos.includes('agenda') ? 'Servicios' : MODULES.find(m => m.id === activeModule)?.label
  const abrirBuscador = useAtajosStore(s => s.abrirBuscador)

  return (
    <header className="flex h-[52px] shrink-0 select-none items-center justify-between gap-4 border-b border-borde bg-fondo px-5">
      <h1 className="max-w-[40%] shrink-0 truncate text-[17px] font-semibold tracking-[-0.01em] text-texto">{titulo}</h1>
      <button type="button" onClick={abrirBuscador} aria-label="Buscar (Ctrl+K)"
        className="flex h-9 min-w-[160px] max-w-[360px] flex-1 items-center gap-2 rounded-control border border-borde bg-superficie px-3 text-left text-[13px] text-texto-3 transition-colors hover:border-borde-fuerte">
        <Search size={15} aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">Buscar productos, clientes, ventas…</span>
        <kbd className="shrink-0 rounded-[5px] border border-borde-fuerte bg-fondo px-1.5 py-px font-mono text-[11px] text-texto-2">Ctrl K</kbd>
      </button>
      <div className="flex shrink-0 items-center gap-2">
        <IndicadorSync />
        <AvisoLicencia />
        <AvisoReimprimir />
        <AvisoVersionLista />
        <BotonBackup />
        <BotonRefrescar onRemontar={onRemontar} />
        <button type="button" onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
          title={theme === 'dark' ? 'Tema claro' : 'Tema oscuro'}
          className="ml-1 rounded-control p-2 text-texto-3 transition-colors hover:bg-superficie hover:text-texto">
          {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
        </button>
        <BotonAyudaPantalla />
      </div>
    </header>
  )
}
