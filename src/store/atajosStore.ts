import { create } from 'zustand'

// Atajos globales (Layout → useAtajosGlobales): Ctrl+K abre el buscador, F2 cobra en el punto de
// venta y F4 abre el formulario de gasto de Caja. Este store solo lleva lo que abren.

interface AtajosStore {
  buscadorAbierto: boolean
  abrirBuscador: () => void
  cerrarBuscador: () => void
  gastoAbierto: boolean
  abrirGasto: () => void
  cerrarGasto: () => void
  /** Sube cada vez que se pide cobrar con F2; el punto de venta abre la confirmación. */
  pedidoCobro: number
  pedirCobro: () => void
  /** Sube con F8: el punto de venta pone la venta en espera. */
  pedidoEspera: number
  pedirEspera: () => void
}

export const useAtajosStore = create<AtajosStore>(set => ({
  buscadorAbierto: false,
  abrirBuscador: () => set({ buscadorAbierto: true }),
  cerrarBuscador: () => set({ buscadorAbierto: false }),
  gastoAbierto: false,
  abrirGasto: () => set({ gastoAbierto: true }),
  cerrarGasto: () => set({ gastoAbierto: false }),
  pedidoCobro: 0,
  pedirCobro: () => set(s => ({ pedidoCobro: s.pedidoCobro + 1 })),
  pedidoEspera: 0,
  pedirEspera: () => set(s => ({ pedidoEspera: s.pedidoEspera + 1 })),
}))
