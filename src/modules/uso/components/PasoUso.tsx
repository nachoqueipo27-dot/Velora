interface PasoUsoProps {
  numero: number
  titulo: string
  descripcion: string
  ultimo?: boolean
}

export const PasoUso = ({ numero, titulo, descripcion, ultimo }: PasoUsoProps) => (
  <div className="flex gap-3">
    {/* Número + línea conectora */}
    <div className="flex flex-col items-center shrink-0">
      <div className="flex h-7 w-7 items-center justify-center rounded-full bg-info/15 font-mono text-[12px] font-semibold text-info">
        {numero}
      </div>
      {!ultimo && <div className="w-px flex-1 my-1 bg-borde" />}
    </div>
    {/* Contenido */}
    <div className={ultimo ? 'pb-0' : 'pb-4'}>
      <div className="text-[14px] font-semibold text-texto">{titulo}</div>
      <p className="text-[14px] leading-relaxed text-texto-2 mt-0.5">{descripcion}</p>
    </div>
  </div>
)
