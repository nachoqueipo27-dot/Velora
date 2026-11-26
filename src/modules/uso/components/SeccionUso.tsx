import type { ReactNode } from 'react'

interface SeccionUsoProps {
  titulo: string
  children: ReactNode
}

export const SeccionUso = ({ titulo, children }: SeccionUsoProps) => (
  <section className="animate-fade-slide-down">
    <h3 className="text-[18px] font-semibold text-texto">{titulo}</h3>
    <div className="mt-2 mb-4 h-px bg-borde" />
    <div className="flex flex-col gap-3 text-[14px] leading-relaxed text-texto-2">
      {children}
    </div>
  </section>
)
