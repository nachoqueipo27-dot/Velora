import { useEffect, useState } from 'react'
import { useEdicion } from '../../lib/permisos'
import { toast } from '../../store/toastStore'
import { QUE_PEDIR_POR_DEFECTO, guardarConfigQuePedir, leerConfigQuePedir, type ConfigQuePedir as Config } from '../../lib/quePedir'

// Configuración → Inventario → Qué pedir (desde 3.5.0).

const numero = 'h-9 w-16 rounded-control border border-borde-fuerte bg-superficie px-2 text-center font-mono text-[14px] outline-none focus:border-texto'

export const ConfigQuePedir = () => {
  const ed = useEdicion('configuracion')
  const [c, setC] = useState<Config>(QUE_PEDIR_POR_DEFECTO)
  const [texto, setTexto] = useState({ diasCubrir: String(QUE_PEDIR_POR_DEFECTO.diasCubrir), seguridad: String(QUE_PEDIR_POR_DEFECTO.seguridad) })
  useEffect(() => {
    leerConfigQuePedir().then(x => { setC(x); setTexto({ diasCubrir: String(x.diasCubrir), seguridad: String(x.seguridad) }) }).catch(e => console.error('qué pedir', e))
  }, [])

  const guardar = async (nuevo: Config) => {
    try {
      await guardarConfigQuePedir(nuevo)
      const x = await leerConfigQuePedir()
      setC(x); setTexto({ diasCubrir: String(x.diasCubrir), seguridad: String(x.seguridad) })
      toast.success('Guardado')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar') }
  }
  const alSalir = (campo: 'diasCubrir' | 'seguridad') => {
    const n = Number(texto[campo])
    if (texto[campo] === '' || n === c[campo]) { setTexto(t => ({ ...t, [campo]: String(c[campo]) })); return }
    void guardar({ ...c, [campo]: n })
  }

  return (
    <fieldset className="m-0 flex flex-col gap-3 rounded-panel border border-borde bg-superficie px-5 py-4" disabled={'disabled' in ed} title={ed.title}>
      <legend className="sr-only">Qué pedir</legend>
      <div>
        <div className="text-[15px] font-semibold">Qué pedir</div>
        <p className="mt-0.5 text-[13px] text-texto-2">Inventario → Qué pedir recomienda qué reponer y cuánto, con las ventas de las últimas 8 semanas.</p>
      </div>
      <div className="flex flex-col gap-1 border-t border-borde pt-3">
        <label className="flex flex-wrap items-center gap-2 text-seccion font-medium">
          Pedir para cubrir
          <input value={texto.diasCubrir} onChange={e => setTexto(t => ({ ...t, diasCubrir: e.target.value.replace(/\D/g, '').slice(0, 3) }))}
            onBlur={() => alSalir('diasCubrir')} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} inputMode="numeric" aria-label="Días a cubrir" className={numero} />
          días
        </label>
        <p className="text-[13px] text-texto-2">La cantidad sugerida es lo que se vende en esos días menos el stock que hay (redondeado a la unidad o al pack).</p>
      </div>
      <div className="flex flex-col gap-1 border-t border-borde pt-3">
        <label className="flex flex-wrap items-center gap-2 text-seccion font-medium">
          Stock de seguridad
          <input value={texto.seguridad} onChange={e => setTexto(t => ({ ...t, seguridad: e.target.value.replace(/\D/g, '').slice(0, 2) }))}
            onBlur={() => alSalir('seguridad')} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} inputMode="numeric" aria-label="Días de seguridad" className={numero} />
          días
        </label>
        <p className="text-[13px] text-texto-2">
          Margen por si el pedido se atrasa o se vende más. Se recomienda pedir cuando el stock alcanza para menos días que la demora del proveedor
          (si no hay datos, 3 días) más este margen.
        </p>
      </div>
      <label className="flex cursor-pointer items-start gap-3 border-t border-borde pt-3">
        <input type="checkbox" checked={c.avisarInicio} onChange={e => void guardar({ ...c, avisarInicio: e.target.checked })} className="mt-1 accent-acento" />
        <span>
          <span className="block text-seccion font-medium">Avisar en Inicio</span>
          <span className="mt-0.5 block text-[13px] text-texto-2">En «Para hacer hoy» aparece cuántos productos se quedan sin stock en los próximos días, con un acceso a Qué pedir.</span>
        </span>
      </label>
    </fieldset>
  )
}
