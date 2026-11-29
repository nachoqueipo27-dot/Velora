import { esMultilocal, useAlcanceStore } from '../../../lib/alcance'
import { useEffect, useState } from 'react'
import { useCajaStore } from '../../../store/cajaStore'
import { CATEGORIAS_GASTO, type GastoOperativo } from '../../../types/caja'
import { Paperclip } from 'lucide-react'
import { aCentavos, aPesos, formatearPesos } from '../../../lib/dinero'
import { aperturaDelDia } from '../../../lib/caja/apertura'
import { cuentaPorDefectoDelGasto, efectivoDeEstaCaja } from '../../../lib/finanzas/gastoSinCaja'
import { useEdicion } from '../../../lib/permisos'
import { useCuentas } from '../../../components/finanzas/Dialogos'
import { cn } from '../../../lib/utils'
import { Boton, Dialogo, campo, etiqueta } from '../ui'

interface ModalGastoProps {
  open: boolean
  onClose: () => void
  gasto?: GastoOperativo | null
}

const hoy = () => new Date().toISOString().split('T')[0]

/** Nuevo gasto / editar gasto (también con F4 desde cualquier pantalla). */
export const ModalGasto = ({ open, onClose, gasto }: ModalGastoProps) => {
  const { agregarGasto, editarGasto } = useCajaStore()
  const ed = useEdicion('caja-diaria')
  const [categoria, setCategoria] = useState<string>(CATEGORIAS_GASTO[0])
  const [descripcion, setDescripcion] = useState('')
  const [monto, setMonto] = useState('')
  const [fecha, setFecha] = useState(hoy())
  const [comprobante, setComprobante] = useState<string>('')
  const [guardando, setGuardando] = useState(false)
  // "Pagado con": cuentas activas de Finanzas; por defecto Caja (la del efectivo). Sin la caja
  // abierta en esta PC (38b: la de la casa, o antes de abrir), Banco o Mercado Pago: ahí no hay
  // efectivo físico.
  const cuentas = useCuentas()
  const caja = cuentas.find(c => c.tipo === 'efectivo') ?? cuentas[0]
  const [cuentaId, setCuentaId] = useState<number | null>(null)
  const [cajaAbierta, setCajaAbierta] = useState<boolean | null>(null)
  const sugerida = cajaAbierta === false && !gasto ? cuentaPorDefectoDelGasto(cuentas, false) : caja?.id ?? null
  const cuentaElegida = cuentaId ?? sugerida
  // "El efectivo de esta caja quedaría en -$ X": se confirma antes de guardar.
  const [negativo, setNegativo] = useState<number | null>(null)
  // Multi-local (3.9.0): de qué local es el gasto (por defecto, el de esta caja) o si es general.
  const info = useAlcanceStore(s => s.info)
  useEffect(() => { if (!info) void useAlcanceStore.getState().cargar() }, [info])
  const multi = esMultilocal(info)
  const [localGasto, setLocalGasto] = useState<string>('')

  useEffect(() => {
    if (!open) return
    setNegativo(null)
    void aperturaDelDia().then(a => setCajaAbierta(!!a && a.cierreId === null)).catch(() => setCajaAbierta(null))
    if (gasto) {
      setCategoria(gasto.categoria)
      setDescripcion(gasto.descripcion ?? '')
      setMonto(String(aPesos(gasto.monto))) // el input muestra pesos
      setFecha(gasto.fecha.split('T')[0])
      setComprobante(gasto.comprobante ?? '')
      setCuentaId(gasto.cuentaId)
      setLocalGasto(gasto.localGasto ?? '')
    } else {
      setCategoria(CATEGORIAS_GASTO[0]); setDescripcion(''); setMonto(''); setFecha(hoy()); setComprobante(''); setCuentaId(null); setLocalGasto('')
    }
  }, [open, gasto])

  const montoNum = aCentavos(Number(monto) || 0) // centavos
  const valido = montoNum > 0 && categoria

  const guardar = async (aunqueQuedeNegativo = false) => {
    if (!valido || guardando) return
    setGuardando(true)
    // Nunca dejar el efectivo de una caja en negativo sin avisar.
    const elegida = cuentas.find(c => c.id === cuentaElegida)
    if (!aunqueQuedeNegativo && elegida?.tipo === 'efectivo') {
      const antes = gasto && (gasto.cuentaId ?? caja?.id) === elegida.id ? gasto.monto : 0
      const quedaria = await efectivoDeEstaCaja(elegida.id).catch(() => 0) - (montoNum - antes)
      if (quedaria < 0) { setNegativo(quedaria); setGuardando(false); return }
    }
    const data = { monto: montoNum, categoria, descripcion, fecha, comprobante, cuentaId: cuentaElegida, localGasto: localGasto || null }
    if (gasto) await editarGasto(gasto.id, data)
    else await agregarGasto(data)
    setGuardando(false)
    onClose()
  }

  return (
    <Dialogo abierto={open} titulo={gasto ? 'Editar gasto' : 'Nuevo gasto'} onCerrar={onClose}
      acciones={<>
        <Boton onClick={onClose} disabled={guardando}>Cancelar</Boton>
        <Boton principal onClick={() => void guardar()} disabled={!valido || guardando} {...ed}>{guardando ? 'Guardando…' : 'Guardar'}</Boton>
      </>}>
      {negativo !== null && (
        <div role="alertdialog" aria-label="El efectivo quedaría en negativo" className="mb-3 flex flex-col gap-2 rounded-[12px] border border-alerta/30 bg-alerta-suave px-3.5 py-3 text-[13px]">
          <p className="font-medium">El efectivo de esta caja quedaría en {formatearPesos(negativo)}</p>
          <p className="text-texto-2">En esta caja no hay tanto efectivo. Elegí otra cuenta en «Pagado con» o guardalo igual si de verdad salió de acá.</p>
          <div className="flex gap-2">
            <Boton className="h-8 px-3" onClick={() => setNegativo(null)}>Elegir otra cuenta</Boton>
            <Boton className="h-8 px-3" onClick={() => void guardar(true)}>Guardar igual</Boton>
          </div>
        </div>
      )}
      <div className="flex flex-col gap-3 pb-1">
        <label className={etiqueta}>Categoría
          <select value={categoria} onChange={e => setCategoria(e.target.value)} className={campo}>
            {CATEGORIAS_GASTO.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label className={etiqueta}>Descripción (opcional)
          <textarea value={descripcion} onChange={e => setDescripcion(e.target.value)} rows={2}
            className={cn(campo, 'h-auto resize-none py-2')} />
        </label>
        <div className="flex gap-3">
          <label className={cn(etiqueta, 'flex-1')}>Monto
            <input type="number" min={0} value={monto} onChange={e => setMonto(e.target.value)} placeholder="0" autoFocus
              className={cn(campo, 'text-right font-mono')} />
          </label>
          <label className={cn(etiqueta, 'flex-1')}>Fecha
            <input type="date" value={fecha} onChange={e => setFecha(e.target.value)} className={campo} />
          </label>
        </div>
        {cuentas.length > 0 && (
          <div className="flex flex-col gap-1">
            <label className={etiqueta}>Pagado con
              <select value={cuentaElegida ?? ''} onChange={e => { setCuentaId(Number(e.target.value)); setNegativo(null) }} className={campo}>
                {cuentas.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                {gasto?.cuentaId && !cuentas.some(c => c.id === gasto.cuentaId) && <option value={gasto.cuentaId}>Cuenta desactivada</option>}
              </select>
            </label>
            <p className="text-[12px] text-texto-3">
              De qué cuenta salió la plata. Finanzas la descuenta de ese saldo.
              {cajaAbierta === false && !gasto && ' Esta PC no tiene la caja abierta: por defecto no sale del efectivo.'}
            </p>
          </div>
        )}
        {multi && info && (
          <div className="flex flex-col gap-1">
            <label className={etiqueta}>De qué local
              <select value={localGasto} onChange={e => setLocalGasto(e.target.value)} className={campo}>
                <option value="">Este local ({info.locales.find(l => l.id === info.localId)?.nombre ?? 'el de esta caja'})</option>
                {info.locales.filter(l => l.id !== info.localId).map(l => <option key={l.id} value={l.id}>{l.nombre}</option>)}
                <option value="general">General (de todo el negocio)</option>
              </select>
            </label>
            <p className="text-[12px] text-texto-3">En Finanzas cuenta para el resultado de ese local. «General» (contador, sistema…) no se reparte: se ve aparte y suma en «Todos».</p>
          </div>
        )}
        <div className="flex flex-col gap-1.5">
          <span className="text-[12px] text-texto-2">Comprobante (opcional)</span>
          <label className="flex cursor-pointer items-center gap-2 rounded-control border border-dashed border-borde-fuerte px-3 py-2 text-[13px] text-texto-2 transition-colors hover:border-texto-3">
            <Paperclip size={14} />
            <span className="truncate">{comprobante || 'Adjuntar archivo'}</span>
            <input type="file" className="hidden" onChange={e => setComprobante(e.target.files?.[0]?.name ?? '')} />
          </label>
        </div>
      </div>
    </Dialogo>
  )
}
