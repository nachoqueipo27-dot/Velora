import { useEffect, useState } from 'react'
import { Copy, KeyRound } from 'lucide-react'
import { create } from 'zustand'
import { useEmpleadosStore } from '../../store/empleadosStore'
import { toast } from '../../store/toastStore'
import { usePermiso } from '../../lib/permisos'
import { Boton, Dialogo } from '../../components/ui/kit'

// Código temporal para crear el PIN (desde 2.8.0): se muestra UNA sola vez a quien restablece
// (o crea el empleado). Solo se guarda su hash; vale 24 horas.

interface CodigoMostrado { nombre: string; codigo: string }

const useCodigosPinStore = create<{ codigos: CodigoMostrado[] | null }>(() => ({ codigos: null }))
export const mostrarCodigosPin = (codigos: CodigoMostrado[]) => { if (codigos.length) useCodigosPinStore.setState({ codigos }) }

const conEspacio = (c: string) => `${c.slice(0, 3)} ${c.slice(3)}`

/** Se monta una vez en Layout. */
export const DialogoCodigosPin = () => {
  const codigos = useCodigosPinStore(s => s.codigos)
  const cerrar = () => useCodigosPinStore.setState({ codigos: null })
  const copiar = (c: CodigoMostrado) => {
    navigator.clipboard.writeText(c.codigo).then(() => toast.success(`Código de ${c.nombre} copiado`)).catch(() => toast.error('No se pudo copiar'))
  }
  return (
    <Dialogo abierto={!!codigos} titulo={codigos && codigos.length > 1 ? 'Códigos para crear el PIN' : 'Código para crear el PIN'} onCerrar={cerrar} ancho="w-[420px]"
      acciones={<Boton principal onClick={cerrar}>Ya lo anoté</Boton>}>
      <div className="flex flex-col gap-3 pb-1 text-[13px]">
        {codigos?.map(c => (
          <div key={c.nombre + c.codigo} className="flex flex-col gap-2 rounded-tarjeta bg-superficie-suave px-4 py-3">
            <span className="text-texto-2">Dale este código a <span className="font-medium text-texto">{c.nombre}</span>. Vale 24 horas.</span>
            <div className="flex items-center justify-between gap-3">
              <span className="font-mono text-[28px] font-semibold tracking-[0.12em] tabular-nums">{conEspacio(c.codigo)}</span>
              <Boton className="h-9 px-3" onClick={() => copiar(c)}><Copy size={14} />Copiar</Boton>
            </div>
          </div>
        ))}
        <p className="text-[12px] text-texto-3">
          En su primer ingreso pone su DNI y este código en el teclado, y recién ahí elige su PIN. Se muestra una sola vez:
          si se pierde, vence o lo ponen mal 5 veces, restablecé el PIN de nuevo.
        </p>
      </div>
    </Dialogo>
  )
}

/** Empleados: "N empleados todavía no tienen PIN · Generar códigos" (solo dueño o encargado). */
export const AvisoSinPin = () => {
  const { empleados, puedoRestablecerPin, empleadosSinCodigoPin, generarCodigosPin } = useEmpleadosStore()
  const puedeEditar = usePermiso('empleados') === 'editar'
  const [pendientes, setPendientes] = useState<{ id: number; nombre: string }[]>([])
  const [generando, setGenerando] = useState(false)

  useEffect(() => {
    if (!puedeEditar) return
    let vivo = true
    void (async () => {
      if (!(await puedoRestablecerPin())) return
      const p = await empleadosSinCodigoPin()
      if (vivo) setPendientes(p)
    })().catch(e => console.error('empleados sin PIN', e))
    return () => { vivo = false }
  }, [empleados, puedeEditar, puedoRestablecerPin, empleadosSinCodigoPin])

  if (pendientes.length === 0) return null
  const generar = async () => {
    setGenerando(true)
    try {
      mostrarCodigosPin(await generarCodigosPin(pendientes.map(p => p.id)))
      setPendientes([])
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudieron generar los códigos')
    } finally { setGenerando(false) }
  }
  const n = pendientes.length
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-tarjeta border border-alerta/30 bg-alerta-suave px-4 py-2.5 text-[13px]">
      <KeyRound size={15} className="shrink-0 text-alerta" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="font-medium">{n} empleado{n === 1 ? '' : 's'} todavía no tiene{n === 1 ? '' : 'n'} PIN</span>
        <span className="text-texto-2"> · {pendientes.map(p => p.nombre).join(', ')}. Sin un código no pueden crear su PIN ni entrar.</span>
      </span>
      <Boton principal className="h-8 px-3" onClick={() => void generar()} disabled={generando}>{generando ? 'Generando…' : 'Generar códigos'}</Boton>
    </div>
  )
}
