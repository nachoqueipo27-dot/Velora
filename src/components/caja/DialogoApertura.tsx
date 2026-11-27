import { useEffect, useState } from 'react'
import { toast } from '../../store/toastStore'
import { aCentavos, formatearPesos } from '../../lib/dinero'
import { abrirCaja, fondoSugerido, useAperturaStore } from '../../lib/caja/apertura'
import { Boton, Dialogo, campo, etiqueta } from '../ui/kit'

/** "Abrir caja": el fondo inicial en efectivo (se monta una vez en Layout). */
export const DialogoApertura = () => {
  const { pidiendo, resolver } = useAperturaStore()
  const [monto, setMonto] = useState('')
  const [sugerido, setSugerido] = useState(0)
  const [abriendo, setAbriendo] = useState(false)

  useEffect(() => {
    if (!pidiendo) return
    setAbriendo(false)
    fondoSugerido().then(f => { setSugerido(f); setMonto(f ? String(f / 100).replace('.', ',') : '') }).catch(() => setMonto(''))
  }, [pidiendo])

  const terminar = (ok: boolean) => {
    resolver?.(ok)
    useAperturaStore.setState({ pidiendo: false, resolver: null })
  }

  const abrir = async (e?: React.FormEvent) => {
    e?.preventDefault()
    setAbriendo(true)
    try {
      const a = await abrirCaja(aCentavos(monto))
      useAperturaStore.setState({ apertura: a, cargada: true })
      toast.success(`Caja abierta con ${formatearPesos(a.fondoInicial)} de fondo`)
      terminar(true)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo abrir la caja')
      setAbriendo(false)
    }
  }

  return (
    <Dialogo abierto={pidiendo} titulo="Abrir la caja" onCerrar={() => terminar(false)} ancho="w-[400px]"
      acciones={<>
        <Boton onClick={() => terminar(false)} disabled={abriendo}>Cancelar</Boton>
        <Boton principal onClick={() => void abrir()} disabled={abriendo}>{abriendo ? 'Abriendo…' : 'Abrir caja'}</Boton>
      </>}>
      <form onSubmit={e => void abrir(e)} className="flex flex-col gap-3 pb-1">
        <p className="text-[13px] text-texto-2">Antes de la primera venta del día, contá el efectivo con el que arranca la caja.</p>
        <label className={etiqueta}>Fondo inicial en efectivo
          <input value={monto} onChange={e => setMonto(e.target.value)} inputMode="decimal" autoFocus placeholder="0" className={`${campo} font-mono text-[16px]`} />
          <span className="text-[12px] text-texto-3">
            {sugerido > 0 ? `Quedaron ${formatearPesos(sugerido)} como fondo en el último cierre. ` : ''}
            Se suma al efectivo que debería haber al cerrar, pero no cuenta como venta.
          </span>
        </label>
      </form>
    </Dialogo>
  )
}
