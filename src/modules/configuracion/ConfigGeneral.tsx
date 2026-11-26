import { useEffect, useState } from 'react'
import { useEscaneoStore } from '../../store/escaneoStore'
import { useEdicion } from '../../lib/permisos'
import { BLOQUEO_MAXIMO, useSeguridadStore } from '../../lib/seguridad'
import { toast } from '../../store/toastStore'
import { Interruptor } from './components/Interruptor'

/** Campo de minutos con su línea de ayuda (se guarda al salir del campo o con Enter). */
const CampoMinutos = ({ antes, despues, valor, onGuardar, ayuda, etiqueta, bloqueado, title }: {
  antes: string; despues: string; valor: number; onGuardar: (n: number) => Promise<void>; ayuda: string; etiqueta: string; bloqueado: boolean; title?: string
}) => {
  const [texto, setTexto] = useState(String(valor))
  useEffect(() => setTexto(String(valor)), [valor])
  const guardar = async () => {
    if (texto === String(valor)) return
    try {
      await onGuardar(Number(texto || '0'))
      toast.success('Guardado')
    } catch (e) {
      setTexto(String(valor))
      toast.error(e instanceof Error ? e.message : 'No se pudo guardar')
    }
  }
  return (
    <fieldset className="m-0 flex flex-col gap-1 border-0 py-3.5" disabled={bloqueado} title={title}>
      <label className="flex flex-wrap items-center gap-2 text-seccion font-medium">
        {antes}
        <input value={texto} onChange={e => setTexto(e.target.value.replace(/\D/g, '').slice(0, 3))} onBlur={() => void guardar()}
          onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
          inputMode="numeric" aria-label={etiqueta}
          className="h-9 w-16 rounded-control border border-borde-fuerte bg-superficie px-2 text-center font-mono text-[14px] outline-none focus:border-texto" />
        {despues}
      </label>
      <p className="text-[13px] text-texto-2">{ayuda}</p>
    </fieldset>
  )
}

/** Configuración → General. */
export const ConfigGeneral = () => {
  const { config, guardar } = useEscaneoStore()
  const ed = useEdicion('configuracion')
  const { bloqueoMinutos, guardarBloqueo, dobleLlaveMinutos, guardarDobleLlave } = useSeguridadStore()

  const cambiarSonido = (sonido: boolean) =>
    guardar({ sonido }).catch(e => toast.error(e instanceof Error ? e.message : 'No se pudo guardar'))

  return (
    <div className="max-w-2xl flex flex-col gap-5 text-cuerpo text-texto">
      <header>
        <h2 className="text-lg font-semibold text-texto">General</h2>
        <p className="text-[12px] text-texto-3">Opciones que valen para todas las pantallas.</p>
      </header>

      <section className="rounded-panel border border-borde bg-superficie px-5 py-1.5">
        <Interruptor
          titulo="Sonido al escanear"
          ayuda="Un pitido corto cuando el código está en el inventario y uno doble y grave cuando no está."
          activo={config.sonido}
          onChange={cambiarSonido}
          {...ed}
        />
      </section>

      <section className="divide-y divide-borde rounded-panel border border-borde bg-superficie px-5 py-1.5">
        <CampoMinutos antes="Bloquear Velora después de" despues="minutos sin uso" etiqueta="Minutos sin uso para bloquear"
          valor={bloqueoMinutos} onGuardar={guardarBloqueo} bloqueado={'disabled' in ed} title={ed.title}
          ayuda={`Sin tocar el teclado ni el mouse ese tiempo, aparece la pantalla de bloqueo y hay que volver a poner el PIN. La venta en curso no se pierde. 0 = nunca (hasta ${BLOQUEO_MAXIMO}).`} />
        <CampoMinutos antes="Pedir la contraseña en Finanzas y Reportes después de" despues="minutos sin usarlos" etiqueta="Minutos para volver a pedir la contraseña"
          valor={dobleLlaveMinutos} onGuardar={guardarDobleLlave} bloqueado={'disabled' in ed} title={ed.title}
          ayuda="Doble llave: aunque la persona ya entró con su PIN, para ver Finanzas y Reportes vuelve a poner su contraseña si pasó ese tiempo sin usarlos. 0 = cada vez que se entra." />
      </section>
    </div>
  )
}
