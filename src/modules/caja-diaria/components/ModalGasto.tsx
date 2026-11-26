import { useEffect, useState } from 'react'
import { Modal } from '../../../components/ui/Modal'
import { Button } from '../../../components/ui/Button'
import { Input } from '../../../components/ui/Input'
import { Select } from '../../../components/ui/Select'
import { Textarea } from '../../../components/ui/Textarea'
import { useCajaStore } from '../../../store/cajaStore'
import { CATEGORIAS_GASTO, type GastoOperativo } from '../../../types/caja'
import { Paperclip } from 'lucide-react'
import { aCentavos, aPesos } from '../../../lib/dinero'
import { useEdicion } from '../../../lib/permisos'
import { useCuentas } from '../../../components/finanzas/Dialogos'

interface ModalGastoProps {
  open: boolean
  onClose: () => void
  gasto?: GastoOperativo | null
}

const hoy = () => new Date().toISOString().split('T')[0]

export const ModalGasto = ({ open, onClose, gasto }: ModalGastoProps) => {
  const { agregarGasto, editarGasto } = useCajaStore()
  const ed = useEdicion('caja-diaria')
  const [categoria, setCategoria] = useState<string>(CATEGORIAS_GASTO[0])
  const [descripcion, setDescripcion] = useState('')
  const [monto, setMonto] = useState('')
  const [fecha, setFecha] = useState(hoy())
  const [comprobante, setComprobante] = useState<string>('')
  const [guardando, setGuardando] = useState(false)
  // "Pagado con": cuentas activas de Finanzas; por defecto Caja (la del efectivo).
  const cuentas = useCuentas()
  const caja = cuentas.find(c => c.tipo === 'efectivo') ?? cuentas[0]
  const [cuentaId, setCuentaId] = useState<number | null>(null)
  const cuentaElegida = cuentaId ?? caja?.id ?? null

  useEffect(() => {
    if (!open) return
    if (gasto) {
      setCategoria(gasto.categoria)
      setDescripcion(gasto.descripcion ?? '')
      setMonto(String(aPesos(gasto.monto))) // el input muestra pesos
      setFecha(gasto.fecha.split('T')[0])
      setComprobante(gasto.comprobante ?? '')
      setCuentaId(gasto.cuentaId)
    } else {
      setCategoria(CATEGORIAS_GASTO[0]); setDescripcion(''); setMonto(''); setFecha(hoy()); setComprobante(''); setCuentaId(null)
    }
  }, [open, gasto])

  const montoNum = aCentavos(Number(monto) || 0) // centavos
  const valido = montoNum > 0 && categoria

  const guardar = async () => {
    if (!valido || guardando) return
    setGuardando(true)
    const data = { monto: montoNum, categoria, descripcion, fecha, comprobante, cuentaId: cuentaElegida }
    if (gasto) await editarGasto(gasto.id, data)
    else await agregarGasto(data)
    setGuardando(false)
    onClose()
  }

  return (
    <Modal open={open} onClose={onClose} title={gasto ? 'Editar gasto' : 'Nuevo gasto'} maxWidth="max-w-md"
      footer={<>
        <Button variant="ghost" onClick={onClose} disabled={guardando}>Cancelar</Button>
        <Button onClick={guardar} disabled={!valido || guardando} {...ed}>{guardando ? 'Guardando...' : 'Guardar'}</Button>
      </>}>
      <div className="flex flex-col gap-3 pb-1">
        <Select label="Categoría" value={categoria} onChange={e => setCategoria(e.target.value)}>
          {CATEGORIAS_GASTO.map(c => <option key={c} value={c}>{c}</option>)}
        </Select>
        <Textarea label="Descripción (opcional)" value={descripcion} onChange={e => setDescripcion(e.target.value)} rows={2} />
        <div className="flex gap-3">
          <Input label="Monto" type="number" min={0} value={monto} onChange={e => setMonto(e.target.value)} placeholder="0" className="flex-1" />
          <Input label="Fecha" type="date" value={fecha} onChange={e => setFecha(e.target.value)} className="flex-1" />
        </div>
        {cuentas.length > 0 && (
          <div className="flex flex-col gap-1">
            <Select label="Pagado con" value={cuentaElegida ?? ''} onChange={e => setCuentaId(Number(e.target.value))}>
              {cuentas.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              {gasto?.cuentaId && !cuentas.some(c => c.id === gasto.cuentaId) && <option value={gasto.cuentaId}>Cuenta desactivada</option>}
            </Select>
            <p className="text-[12px] text-texto-3">De qué cuenta salió la plata. Finanzas la descuenta de ese saldo.</p>
          </div>
        )}
        <div className="flex flex-col gap-1">
          <label className="text-xs font-medium text-[#A0A0A0] light:text-[#404040]">Comprobante (opcional)</label>
          <label className="flex items-center gap-2 px-3 py-2 text-sm rounded-input border border-dashed cursor-pointer transition-all
            border-[#2A2A2A] text-[#A0A0A0] hover:border-white/40 light:border-[#E4E4E4] light:text-[#404040] light:hover:border-black/30">
            <Paperclip size={14} />
            <span className="truncate">{comprobante || 'Adjuntar archivo'}</span>
            <input type="file" className="hidden" onChange={e => setComprobante(e.target.files?.[0]?.name ?? '')} />
          </label>
        </div>
      </div>
    </Modal>
  )
}
