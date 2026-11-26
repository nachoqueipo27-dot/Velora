import { useEffect, useState } from 'react'
import { DIAS_AVISO_POR_DEFECTO, guardarDiasAviso, leerDiasAviso } from '../../lib/lotes'
import { useEdicion } from '../../lib/permisos'
import { toast } from '../../store/toastStore'

/** Configuración → Inventario. */
export const ConfigInventario = () => {
  const ed = useEdicion('configuracion')
  const bloqueado = 'disabled' in ed
  const [dias, setDias] = useState(String(DIAS_AVISO_POR_DEFECTO))
  const [guardado, setGuardado] = useState(String(DIAS_AVISO_POR_DEFECTO))

  useEffect(() => {
    leerDiasAviso().then(n => { setDias(String(n)); setGuardado(String(n)) }).catch(e => console.error('dias aviso', e))
  }, [])

  const guardar = async () => {
    if (dias === guardado) return
    const n = Number(dias)
    try {
      await guardarDiasAviso(n)
      setGuardado(dias)
      toast.success('Guardado')
    } catch (e) {
      setDias(guardado)
      toast.error(e instanceof Error ? e.message : 'No se pudo guardar')
    }
  }

  return (
    <div className="max-w-2xl flex flex-col gap-5 text-cuerpo text-texto">
      <header>
        <h2 className="text-lg font-semibold text-white light:text-black">Inventario</h2>
        <p className="text-[12px] text-[#606060]">Lotes y vencimientos de los productos.</p>
      </header>

      <fieldset className="m-0 flex flex-col gap-1 rounded-panel border border-borde bg-superficie px-5 py-4" disabled={bloqueado} title={ed.title}>
        <label className="flex flex-wrap items-center gap-2 text-seccion font-medium">
          Avisar vencimientos con
          <input value={dias} onChange={e => setDias(e.target.value.replace(/\D/g, '').slice(0, 3))} onBlur={() => void guardar()}
            onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
            inputMode="numeric" aria-label="Días de anticipación"
            className="h-9 w-16 rounded-control border border-borde-fuerte bg-superficie px-2 text-center font-mono text-[14px] outline-none focus:border-texto" />
          días de anticipación
        </label>
        <p className="mt-1 text-[13px] text-texto-2">
          En Inicio aparecen los lotes que vencen dentro de esos días («Por vencer») y los que ya vencieron, para venderlos primero o
          darlos de baja. Solo cuenta para los productos con trazabilidad por lote que tienen el vencimiento cargado.
        </p>
      </fieldset>
    </div>
  )
}
