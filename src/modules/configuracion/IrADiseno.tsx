import { useEffect } from 'react'
import { useNavigationStore } from '../../store/navigationStore'
import { Boton, panel } from '../../components/ui/kit'
import { cn } from '../../lib/utils'

// 42b: el Editor de PDFs pasó a Documentos → Diseño. Este ítem de Configuración lleva ahí.

export const IrADiseno = () => {
  const ir = () => useNavigationStore.getState().pedir({ modulo: 'documentos', seccion: 'diseno' })
  useEffect(() => { ir() }, [])
  return (
    <section className={cn(panel, 'flex flex-col items-start gap-3 p-5')}>
      <h2 className="text-lg font-semibold">Diseño de los documentos</h2>
      <p className="text-[13px] text-texto-2">El Editor de PDFs ahora es Documentos → Diseño: logo, color, textos al pie y las partes de cada documento. Lo que ya tenías configurado sigue igual.</p>
      <Boton principal onClick={ir}>Ir a Documentos → Diseño</Boton>
    </section>
  )
}
