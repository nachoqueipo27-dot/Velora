import { useEffect, useState } from 'react'
import { useEscaneoStore } from '../../store/escaneoStore'
import { useEdicion } from '../../lib/permisos'
import { BLOQUEO_MAXIMO, useSeguridadStore } from '../../lib/seguridad'
import { toast } from '../../store/toastStore'
import { Interruptor } from './components/Interruptor'
import { guardarUmbral, leerUmbral, UMBRAL_POR_DEFECTO } from '../../lib/caja/cierre'
import { aCentavos, formatearPesos } from '../../lib/dinero'

/** Diferencia de caja aceptable (cierre ciego): hasta ese monto se marca en ámbar; más, en rojo. */
const UmbralCaja = ({ bloqueado, title }: { bloqueado: boolean; title?: string }) => {
  const [valor, setValor] = useState(UMBRAL_POR_DEFECTO)
  const [texto, setTexto] = useState('')
  useEffect(() => { leerUmbral().then(n => { setValor(n); setTexto(String(n / 100)) }).catch(() => {}) }, [])
  const guardar = async () => {
    const n = aCentavos(texto)
    if (n === valor) return
    try { await guardarUmbral(n); setValor(n); toast.success('Guardado') } catch (e) { setTexto(String(valor / 100)); toast.error(e instanceof Error ? e.message : 'No se pudo guardar') }
  }
  return (
    <fieldset className="m-0 flex flex-col gap-1 border-0 py-3.5" disabled={bloqueado} title={title}>
      <label className="flex flex-wrap items-center gap-2 text-seccion font-medium">
        Diferencia de caja aceptable: hasta $
        <input value={texto} onChange={e => setTexto(e.target.value)} onBlur={() => void guardar()} inputMode="decimal" aria-label="Diferencia de caja aceptable"
          onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
          className="h-9 w-24 rounded-control border border-borde-fuerte bg-superficie px-2 text-center font-mono text-[14px] outline-none focus:border-texto" />
      </label>
      <p className="text-[13px] text-texto-2">En el cierre de caja, una diferencia de hasta {formatearPesos(valor)} se marca en ámbar (chica); una mayor, en rojo. Cualquier diferencia pide motivo.</p>
    </fieldset>
  )
}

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
  const cambiarLento = (lectorLento: boolean) =>
    guardar({ lectorLento }).catch(e => toast.error(e instanceof Error ? e.message : 'No se pudo guardar'))

  return (
    <div className="max-w-2xl flex flex-col gap-5 text-cuerpo text-texto">
      <header>
        <h2 className="font-mono text-etiqueta uppercase text-texto-3">Lector y pantallas</h2>
        <p className="text-[12px] text-texto-3">Opciones que valen para todas las pantallas.</p>
      </header>

      <section className="divide-y divide-borde rounded-panel border border-borde bg-superficie px-5 py-1.5">
        <Interruptor
          titulo="Sonido al escanear"
          ayuda="Un pitido corto cuando el código está en el inventario y uno doble y grave cuando no está."
          activo={config.sonido}
          onChange={cambiarSonido}
          {...ed}
        />
        <Interruptor
          titulo="Lector o PC lenta"
          ayuda="Prendelo si al escanear el código queda escrito en el buscador en vez de sumarse a la venta (pasa con lectores lentos o computadoras viejas). Acepta pausas más largas entre los números del código."
          activo={config.lectorLento}
          onChange={cambiarLento}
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
        <UmbralCaja bloqueado={'disabled' in ed} title={ed.title} />
      </section>
    </div>
  )
}
