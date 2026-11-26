import { useEffect, useState } from 'react'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { toast } from '../../store/toastStore'
import { fichajeActivo, guardarFichajeActivo } from '../../lib/empleados/fichaje'
import { registrarActividad } from '../../lib/registrarActividad'
import { Interruptor } from './components/Interruptor'

/** Configuración → Empleados. */
export const ConfigEmpleados = () => {
  const usuario = useAuthGlobalStore(s => s.usuario)
  const soyDueno = usuario?.esAdminGeneral ?? false
  const [activo, setActivo] = useState(true)

  useEffect(() => { fichajeActivo().then(setActivo).catch(e => console.error('fichaje activo', e)) }, [])

  const cambiar = async (v: boolean) => {
    try {
      await guardarFichajeActivo(v, usuario?.dni ?? null)
      setActivo(v)
      await registrarActividad({ modulo: 'Configuración', accion: v ? 'Activó el fichaje con el PIN' : 'Desactivó el fichaje con el PIN' })
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo guardar')
    }
  }

  return (
    <div className="max-w-2xl flex flex-col gap-5 text-cuerpo text-texto">
      <header>
        <h2 className="text-lg font-semibold text-texto">Empleados</h2>
        <p className="text-[12px] text-texto-3">Fichaje de entrada y salida del equipo.</p>
      </header>

      <section className="rounded-panel border border-borde bg-superficie px-5 py-1.5">
        <Interruptor
          titulo="Fichar al entrar con el PIN"
          ayuda="La primera vez del día que cada empleado entra con su PIN se registra su entrada, y «Terminar mi turno» registra la salida. Apagado, nadie ficha (las horas se cargan a mano)."
          activo={activo}
          onChange={v => void cambiar(v)}
          disabled={!soyDueno}
          title={soyDueno ? undefined : 'Solo el dueño puede cambiarlo'}
        />
      </section>
    </div>
  )
}
