import { useEffect, useState } from 'react'
import { Printer } from 'lucide-react'
import { toast } from '../../../store/toastStore'
import { useNavigationStore } from '../../../store/navigationStore'
import { Boton } from '../../../components/ui/kit'
import { useEdicion } from '../../../lib/permisos'
import { useModulo } from '../../../lib/modulos'
import {
  MODOS, guardarConfigGastronomia, leerConfigGastronomia, listarMozos, marcarMozo,
  type ConfigGastronomia, type EmpleadoMozo, type ModoGastronomia,
} from '../../../lib/gastronomia/config'
import { publicarPlanoPendiente } from '../../../lib/gastronomia/plano'
import { Fila, Interruptor, Tarjeta } from '../catalogo/comunes'

// Configuración → Gastronomía → General (53): cómo atiende el local (uno o varios modos) y quiénes
// de los empleados atienden mesas. 58: las impresoras de las comandas pasaron a Estaciones (una por
// estación); acá queda el link.

export const GastroGeneral = () => {
  const ed = useEdicion('configuracion')
  const soloVer = 'disabled' in ed
  const conComandas = useModulo('comandas')
  const [config, setConfig] = useState<ConfigGastronomia | null>(null)
  const [mozos, setMozos] = useState<EmpleadoMozo[] | null>(null)
  useEffect(() => {
    void leerConfigGastronomia().then(setConfig).catch(e => console.error('gastronomía: config', e))
    void listarMozos().then(setMozos).catch(e => console.error('gastronomía: mozos', e))
  }, [])

  const cambiarModo = async (id: ModoGastronomia, prendido: boolean) => {
    if (!config) return
    const modos = prendido ? [...config.modos, id] : config.modos.filter(m => m !== id)
    if (!modos.length) { toast.info('Dejá prendida al menos una forma de atender.'); return }
    try {
      await guardarConfigGastronomia({ modos })
      setConfig({ ...config, modos })
      // Al prender el salón, el plano que había se publica (para que las mesas tengan su QR).
      if (id === 'salon' && prendido) void publicarPlanoPendiente()
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar.') }
  }

  const cambiarMozo = async (m: EmpleadoMozo, mozo: boolean) => {
    try {
      await marcarMozo(m.id, mozo)
      setMozos(ms => ms?.map(x => (x.id === m.id ? { ...x, mozo } : x)) ?? null)
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar.') }
  }

  return (
    <div className="flex flex-col gap-[18px]" data-ayuda="gastro-general">
      <Tarjeta titulo="Cómo atendés" ayuda="Elegí una o varias. Por ahora cambian lo que se ve: sin «Salón con mesas» no aparecen el plano ni los QR de las mesas.">
        {MODOS.map((m, i) => (
          <Fila key={m.id} primera={i === 0} titulo={m.titulo} ayuda={m.ayuda}>
            <Interruptor etiqueta={m.titulo} activo={!!config?.modos.includes(m.id)} disabled={!config || soloVer}
              onCambiar={v => void cambiarModo(m.id, v)} />
          </Fila>
        ))}
      </Tarjeta>
      <div data-ayuda="gastro-mozos">
        <Tarjeta titulo="Los mozos" ayuda="Quiénes del equipo atienden mesas. Son los que se eligen al abrir una mesa y los que ven el salón en su celular.">
          {mozos === null && <p className="py-2 text-[13px] text-texto-2">Cargando…</p>}
          {mozos?.length === 0 && <p className="py-2 text-[13px] text-texto-2">Todavía no hay empleados. Cargalos en Equipo → Empleados.</p>}
          {mozos?.map((m, i) => (
            <Fila key={m.id} primera={i === 0} titulo={m.nombre} ayuda={m.mozo ? 'Atiende mesas.' : 'No atiende mesas.'}>
              <Interruptor etiqueta={`${m.nombre}: atiende mesas`} activo={m.mozo} disabled={soloVer} onCambiar={v => void cambiarMozo(m, v)} />
            </Fila>
          ))}
        </Tarjeta>
      </div>
      {conComandas && <div data-ayuda="gastro-comandas">
        <Tarjeta titulo="Comandas e impresoras" ayuda="Las impresoras de las comandas ahora se eligen por estación (Cocina, Barra y las que sumes), junto con los minutos de su cronómetro.">
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Boton onClick={() => useNavigationStore.getState().pedir({ modulo: 'configuracion', seccion: 'estaciones' })}>
              <Printer size={14} aria-hidden="true" />Ir a Comandas y estaciones
            </Boton>
            <span className="text-[12.5px] text-texto-2">Configuración → Gastronomía → Comandas y estaciones</span>
          </div>
        </Tarjeta>
      </div>}
    </div>
  )
}
