import { useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { useOTStore } from '../../store/otStore'
import { toast } from '../../store/toastStore'
import { MOTIVOS_CANCELACION_OT, type OrdenTrabajo, type ComponenteCancelacion } from '../../types/ordenesTrabajo'
import { useEdicion } from '../../lib/permisos'
import { cn } from '../../lib/utils'
import { Boton, Dialogo, campo, etiqueta } from '../../components/ui/kit'
import { numeroOT } from './comun'

interface ModalCancelacionProps {
  open: boolean
  onClose: () => void
  ot: OrdenTrabajo | null
}

/** Cancelar una OT: motivo, qué vuelve al stock y confirmación escribiendo CANCELAR. */
export const ModalCancelacion = ({ open, onClose, ot }: ModalCancelacionProps) => {
  const { cancelarOT, componentesDeConjunto } = useOTStore()
  const ed = useEdicion('ordenes-trabajo')
  const [motivo, setMotivo] = useState('')
  const [motivoOtro, setMotivoOtro] = useState('')
  const [recuperarGlobal, setRecuperarGlobal] = useState(true)
  const [componentes, setComponentes] = useState<ComponenteCancelacion[]>([])
  const [confirmText, setConfirmText] = useState('')
  const [procesando, setProcesando] = useState(false)

  useEffect(() => {
    if (!open || !ot) return
    setMotivo(''); setMotivoOtro(''); setRecuperarGlobal(true); setConfirmText('')
    if (ot.tipoItem === 'conjunto') void componentesDeConjunto(ot.productoId).then(setComponentes)
    else setComponentes([{ productoId: ot.productoId, nombre: ot.productoNombre, cantidad: 1, recuperar: true }])
  }, [open, ot, componentesDeConjunto])

  if (!ot) return null
  const esConjunto = ot.tipoItem === 'conjunto'

  // Simple: manda la opción general. Conjunto: cada componente.
  const efectivos: ComponenteCancelacion[] = esConjunto ? componentes : componentes.map(c => ({ ...c, recuperar: recuperarGlobal }))
  const motivoFinal = motivo === 'Otro' ? motivoOtro.trim() : motivo
  const puedeConfirmar = motivoFinal !== '' && confirmText === 'CANCELAR' && !procesando

  const toggleComp = (productoId: number) => setComponentes(cs => cs.map(c => c.productoId === productoId ? { ...c, recuperar: !c.recuperar } : c))

  const confirmar = async () => {
    if (!puedeConfirmar) return
    setProcesando(true)
    try { await cancelarOT(ot.id, motivoFinal, efectivos); onClose() }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo cancelar la OT') }
    finally { setProcesando(false) }
  }

  return (
    <Dialogo abierto={open} titulo={`Cancelar la OT ${numeroOT(ot.numero)}`} onCerrar={onClose} ancho="w-[520px]"
      acciones={<>
        <Boton onClick={onClose} disabled={procesando}>Volver</Boton>
        <Boton peligro onClick={() => void confirmar()} disabled={!puedeConfirmar} {...ed}>{procesando ? 'Cancelando…' : 'Cancelar la OT'}</Boton>
      </>}>
      <div className="flex flex-col gap-4 pb-1">
        <div className="flex items-start gap-2 rounded-control border border-error/30 bg-error/10 px-3 py-2.5 text-[13px] text-error">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
          No se puede deshacer.
        </div>

        <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
          <legend className="mb-1.5 p-0 text-[12px] font-medium text-texto-2">¿Por qué se cancela?</legend>
          {MOTIVOS_CANCELACION_OT.map(m => (
            <label key={m} className="flex cursor-pointer items-center gap-2 text-[13px]">
              <input type="radio" name="motivo-cancel" checked={motivo === m} onChange={() => setMotivo(m)} className="accent-acento" />{m}
            </label>
          ))}
          {motivo === 'Otro' && <input value={motivoOtro} onChange={e => setMotivoOtro(e.target.value)} placeholder="¿Cuál?" autoFocus className={campo} />}
        </fieldset>

        <fieldset className="m-0 flex flex-col gap-1.5 border-0 border-t border-borde p-0 pt-3">
          <legend className="float-left mb-1.5 p-0 text-[12px] font-medium text-texto-2">¿Qué pasa con el stock? · {esConjunto ? 'Conjunto' : 'Producto'}</legend>
          <div className="clear-both flex flex-col gap-1.5">
            {!esConjunto ? (
              [{ v: true, l: 'El producto se recupera (vuelve al stock)' }, { v: false, l: 'El producto se perdió (no vuelve)' }].map(opt => (
                <label key={String(opt.v)} className="flex cursor-pointer items-center gap-2 text-[13px]">
                  <input type="radio" name="recuperar-global" checked={recuperarGlobal === opt.v} onChange={() => setRecuperarGlobal(opt.v)} className="accent-acento" />{opt.l}
                </label>
              ))
            ) : (
              <>
                <span className="text-[12px] text-texto-3">Tildá los componentes que vuelven al stock.</span>
                {componentes.map(c => (
                  <label key={c.productoId} className="flex cursor-pointer items-center gap-2 text-[13px]">
                    <input type="checkbox" checked={c.recuperar} onChange={() => toggleComp(c.productoId)} className="accent-acento" />
                    {c.nombre} <span className="font-mono text-[12px] text-texto-3">×{c.cantidad}</span>
                  </label>
                ))}
              </>
            )}
          </div>
        </fieldset>

        <div className="flex flex-col gap-1 rounded-control border border-borde bg-fondo px-3 py-2.5">
          {efectivos.map(c => (
            <span key={c.productoId} className={cn('text-[13px]', c.recuperar ? 'text-ok' : 'text-error')}>
              {c.recuperar ? '+' : '−'} {c.nombre} ×{c.cantidad} · {c.recuperar ? 'vuelve al stock' : 'se pierde'}
            </span>
          ))}
        </div>

        <label className={etiqueta}>Para confirmar, escribí CANCELAR
          <input value={confirmText} onChange={e => setConfirmText(e.target.value)} placeholder="CANCELAR" className={cn(campo, 'font-mono')} />
        </label>
      </div>
    </Dialogo>
  )
}
