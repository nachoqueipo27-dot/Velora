import { create } from 'zustand'
import { join } from '@tauri-apps/api/path'
import { MODULES, useNavigationStore, type ModuleId } from '../../store/navigationStore'
import { capturarVentana, carpetaVelora } from '../../lib/documentos/archivos'

// Ayuda (42b): el panel del ? de cada pantalla (también F1) y el tour "Mostrarme cómo".

interface AyudaStore {
  panel: boolean
  abrirPanel: () => void
  cerrarPanel: () => void
  alternarPanel: () => void
  /** Tour en curso: la guía y el paso (desde 0). `volver`: abrir la guía al salir. */
  tour: { guia: string; paso: number; volver: boolean } | null
  empezarTour: (guia: string, volver?: boolean) => void
  irAlPaso: (paso: number) => void
  salirTour: (terminado?: boolean) => void
  /** Captura de la pantalla donde estaba antes de ir a Soporte (en Documentos\Velora\Soporte). */
  captura: { ruta: string; pantalla: string } | null
}

export const useAyudaStore = create<AyudaStore>((set, get) => ({
  panel: false,
  abrirPanel: () => set({ panel: true }),
  cerrarPanel: () => set({ panel: false }),
  alternarPanel: () => set(s => ({ panel: !s.panel })),
  tour: null,
  captura: null,
  empezarTour: (guia, volver = false) => set({ tour: { guia, paso: 0, volver }, panel: false }),
  irAlPaso: (paso) => set(s => (s.tour ? { tour: { ...s.tour, paso } } : {})),
  salirTour: (terminado = false) => {
    const t = get().tour
    set({ tour: null })
    // "Salir (Esc)" vuelve a la guía si el tour se abrió desde ahí; "Terminar" deja la pantalla.
    if (t?.volver && !terminado) abrirAyuda('guia', t.guia)
  },
}))

const dosCuadros = () => new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r())))
const marca = () => new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-')

/** Saca la captura de la pantalla actual (sin el panel del ?) para adjuntarla en Soporte. */
async function capturarAntesDeSoporte(): Promise<void> {
  const modulo = useNavigationStore.getState().activeModule
  if (modulo === 'ayuda') return
  try {
    await dosCuadros()
    const ruta = await join(await carpetaVelora('Soporte'), `captura-${marca()}.png`)
    await capturarVentana(ruta)
    useAyudaStore.setState({ captura: { ruta, pantalla: MODULES.find(m => m.id === modulo)?.label ?? modulo } })
  } catch (e) { console.error('ayuda: captura', e) }
}

/** Va a Ayuda: a una vista (inicio, buscar, pasos, guias, guia, problemas, glosario, atajos, soporte, tema) con un dato opcional. */
export function abrirAyuda(seccion: string, nombre?: string): void {
  useAyudaStore.getState().cerrarPanel()
  const ir = () => useNavigationStore.getState().pedir({ modulo: 'ayuda', seccion, nombre })
  // A Soporte desde otra pantalla: primero la captura de esa pantalla (lo que hay que mostrar).
  if (seccion === 'soporte') void capturarAntesDeSoporte().finally(ir)
  else ir()
}

/** "Llevarme ahí" / "Hacerlo ahora": 'modulo' o 'modulo/seccion'. */
export function irARuta(ruta: string): void {
  const [modulo, seccion] = ruta.split('/') as [ModuleId, string | undefined]
  useAyudaStore.getState().cerrarPanel()
  const nav = useNavigationStore.getState()
  if (seccion) nav.pedir({ modulo, seccion }); else nav.setModule(modulo)
}
