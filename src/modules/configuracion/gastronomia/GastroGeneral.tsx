import { useCallback, useEffect, useState } from 'react'
import { Printer, RefreshCw } from 'lucide-react'
import { toast } from '../../../store/toastStore'
import { cn } from '../../../lib/utils'
import { listarImpresoras, mensajeDeError } from '../../../lib/ticket/impresora'
import {
  NOMBRE_SECTOR, guardarImpresorasComandas, leerImpresorasComandas, probarImpresoraComandas, type ImpresorasComandas, type Sector,
} from '../../../lib/gastronomia/comandas'
import { Boton, campo } from '../../../components/ui/kit'
import { useEdicion } from '../../../lib/permisos'
import {
  MODOS, guardarConfigGastronomia, leerConfigGastronomia, listarMozos, marcarMozo,
  type ConfigGastronomia, type EmpleadoMozo, type ModoGastronomia,
} from '../../../lib/gastronomia/config'
import { publicarPlanoPendiente } from '../../../lib/gastronomia/plano'
import { Fila, Interruptor, Tarjeta } from '../catalogo/comunes'

// Configuración → Gastronomía → General (53): cómo atiende el local (uno o varios modos) y quiénes
// de los empleados atienden mesas. 55: las impresoras de las comandas (cocina y barra), de esta PC.

export const GastroGeneral = () => {
  const ed = useEdicion('configuracion')
  const soloVer = 'disabled' in ed
  const [config, setConfig] = useState<ConfigGastronomia | null>(null)
  const [mozos, setMozos] = useState<EmpleadoMozo[] | null>(null)
  const [comandas, setComandas] = useState<ImpresorasComandas | null>(null)
  const [impresoras, setImpresoras] = useState<string[] | null>(null)
  const [probando, setProbando] = useState<Sector | null>(null)
  const buscarImpresoras = useCallback(() => {
    setImpresoras(null)
    listarImpresoras().then(setImpresoras).catch(e => { setImpresoras([]); toast.error(mensajeDeError(e)) })
  }, [])
  useEffect(() => {
    void leerImpresorasComandas().then(setComandas).catch(e => console.error('gastronomía: comandas', e))
    buscarImpresoras()
  }, [buscarImpresoras])
  const cambiarImpresora = async (sector: Sector, impresora: string | null) => {
    if (!comandas) return
    const nueva = { ...comandas, [sector]: impresora }
    try { await guardarImpresorasComandas(nueva); setComandas(nueva) } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar.') }
  }
  const probar = async (sector: Sector) => {
    const impresora = comandas?.[sector]
    if (!impresora) return
    setProbando(sector)
    const error = await probarImpresoraComandas(sector, impresora)
    setProbando(null)
    if (error) toast.error(error)
    else toast.success(`Salió la comanda de prueba de ${NOMBRE_SECTOR[sector].toLowerCase()}`)
  }

  useEffect(() => {
    void leerConfigGastronomia().then(setConfig).catch(e => console.error('gastronomía: config', e))
    void listarMozos().then(setMozos).catch(e => console.error('gastronomía: mozos', e))
  }, [])

  const cambiarModo = async (id: ModoGastronomia, prendido: boolean) => {
    if (!config) return
    const modos = prendido ? [...config.modos, id] : config.modos.filter(m => m !== id)
    if (!modos.length) { toast.info('Dejá prendida al menos una forma de atender.'); return }
    try {
      await guardarConfigGastronomia({ ...config, modos })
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
      <div data-ayuda="gastro-comandas">
        <Tarjeta titulo="Impresoras de las comandas" ayuda="Son de esta PC y opcionales. Al confirmar una ronda de la carta sale una comanda por sector, con letra grande, en el rollo del ticket. Sin impresora, la cocina ve el pedido en Gastronomía → Pedidos de la carta.">
          {(['cocina', 'barra'] as Sector[]).map((s, i) => {
            const actual = comandas?.[s] ?? null
            return (
              <Fila key={s} primera={i === 0} titulo={`Impresora de la ${s === 'cocina' ? 'cocina' : 'barra'}`}
                ayuda={s === 'cocina' ? 'Los platos de cocina de cada ronda. Puede ser la misma impresora del ticket.' : 'Las bebidas y lo que prepara la barra. Si es la misma que la de la cocina, salen dos comandas.'}>
                <div className="flex items-center gap-2">
                  <select value={actual ?? ''} onChange={e => void cambiarImpresora(s, e.target.value || null)} disabled={!comandas || soloVer}
                    aria-label={`Impresora de la ${s}`} className={cn(campo, 'w-60')}>
                    <option value="">{impresoras === null ? 'Buscando impresoras…' : 'Sin impresora'}</option>
                    {actual && impresoras && !impresoras.includes(actual) && <option value={actual}>{actual} (no conectada)</option>}
                    {impresoras?.map(n => <option key={n} value={n}>{n}</option>)}
                  </select>
                  <Boton className="h-10 px-3" onClick={() => void probar(s)} disabled={!actual || probando !== null} title={actual ? undefined : 'Primero elegí la impresora'}>
                    <Printer size={14} aria-hidden="true" />{probando === s ? 'Imprimiendo…' : 'Probar'}
                  </Boton>
                </div>
              </Fila>
            )
          })}
          <div className="flex justify-end pt-2">
            <Boton className="h-9 px-3" onClick={buscarImpresoras}><RefreshCw size={14} aria-hidden="true" />Buscar impresoras</Boton>
          </div>
        </Tarjeta>
      </div>
    </div>
  )
}
