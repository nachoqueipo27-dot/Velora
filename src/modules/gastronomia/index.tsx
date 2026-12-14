import { Carta } from './Carta'

// Gastronomía (54): el módulo del menú (con la función Gastronomía prendida). Por ahora, la Carta
// de todos los días; El salón llega en el 55.
const Gastronomia = () => (
  <div className="flex h-full flex-col gap-4 overflow-hidden bg-fondo p-5 text-cuerpo text-texto">
    <header className="flex shrink-0 flex-col gap-1 px-1">
      <span className="text-[13px] text-texto-2">Gastronomía</span>
      <h1 className="text-[26px] font-semibold leading-none tracking-[-0.02em]">Carta</h1>
    </header>
    <div className="min-h-0 flex-1 overflow-y-auto px-1 pb-4">
      <Carta />
    </div>
  </div>
)

export default Gastronomia
