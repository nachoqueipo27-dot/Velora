import { useState } from 'react'
import { useCajaStore } from '../../store/cajaStore'
import { ModalGasto } from './components/ModalGasto'
import { CATEGORIAS_GASTO, type GastoOperativo } from '../../types/caja'
import { Plus, Pencil, Trash2, Paperclip } from 'lucide-react'
import { formatearPesos } from '../../lib/dinero'
import { autorizar } from '../../lib/autorizacion'
import { usePuedoVerDiferencias } from '../../lib/caja/usoDiferencias'
import { useEdicion } from '../../lib/permisos'
import { useCuentas } from '../../components/finanzas/Dialogos'
import { cn } from '../../lib/utils'
import { Boton, BotonIcono, Dialogo, cabeceraTabla, campo } from './ui'

const money = formatearPesos
const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })

/** Gastos del día, con su categoría, la cuenta con que se pagaron y el comprobante. */
export const GastosOperativos = () => {
  const { gastosHoy, diaYaCerrado, eliminarGasto } = useCajaStore()
  const ed = useEdicion('caja-diaria')
  const cuentas = useCuentas()
  const [modalOpen, setModalOpen] = useState(false)
  const [editando, setEditando] = useState<GastoOperativo | null>(null)
  const [aEliminar, setAEliminar] = useState<GastoOperativo | null>(null)
  const [filtro, setFiltro] = useState<string>('')

  const visibles = filtro ? gastosHoy.filter(g => g.categoria === filtro) : gastosHoy
  const total = visibles.reduce((s, g) => s + g.monto, 0)
  // Cierre ciego: el total de gastos tampoco se muestra a quien no ve las diferencias.
  const ve = usePuedoVerDiferencias()
  const caja = cuentas.find(c => c.tipo === 'efectivo')
  const pagadoCon = (g: GastoOperativo) => (g.cuentaId === null ? caja?.nombre ?? 'Caja' : cuentas.find(c => c.id === g.cuentaId)?.nombre ?? 'Otra cuenta')

  const abrirNuevo = () => { setEditando(null); setModalOpen(true) }
  const abrirEditar = (g: GastoOperativo) => { setEditando(g); setModalOpen(true) }

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-borde bg-fondo px-[18px] py-3">
        <label className="flex items-center gap-2 text-[12px] text-texto-2">Categoría
          <select value={filtro} onChange={e => setFiltro(e.target.value)} className={cn(campo, 'h-9 w-auto')}>
            <option value="">Todas</option>
            {CATEGORIAS_GASTO.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <div className="flex items-center gap-3">
          {ve && <span className="text-[13px] text-texto-2">Total <strong className="font-mono font-semibold tabular-nums text-texto">{money(total)}</strong></span>}
          {!diaYaCerrado && <Boton principal onClick={abrirNuevo} {...ed}><Plus size={14} />Nuevo gasto</Boton>}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse text-[13px]">
          <thead>
            <tr className={cabeceraTabla}>
              <th className="px-[18px] py-2.5 font-normal">Hora</th>
              <th className="px-3 py-2.5 font-normal">Categoría</th>
              <th className="px-3 py-2.5 font-normal">Descripción</th>
              <th className="px-3 py-2.5 font-normal">Pagado con</th>
              <th className="px-3 py-2.5 font-normal">Comprobante</th>
              <th className="px-3 py-2.5 text-right font-normal">Monto</th>
              <th className="w-20 px-[18px] py-2.5"></th>
            </tr>
          </thead>
          <tbody>
            {visibles.length === 0 && (
              <tr><td colSpan={7} className="px-4 py-10 text-center text-texto-3">Sin gastos registrados</td></tr>
            )}
            {visibles.map(g => (
              <tr key={g.id} className="border-b border-borde last:border-0 hover:bg-fondo">
                <td className="px-[18px] py-3 font-mono text-[12px] text-texto-2">{hora(g.fecha)}</td>
                <td className="px-3 py-3 font-medium">{g.categoria}</td>
                <td className="px-3 py-3 text-texto-2">{g.descripcion || '—'}</td>
                <td className="px-3 py-3 text-texto-2">{pagadoCon(g)}</td>
                <td className="px-3 py-3 text-texto-3">
                  {g.comprobante ? <span className="inline-flex items-center gap-1"><Paperclip size={12} />{g.comprobante}</span> : '—'}
                </td>
                <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums">{money(g.monto)}</td>
                <td className="px-[18px] py-3">
                  {!diaYaCerrado && (
                    <div className="flex items-center justify-end gap-1">
                      <BotonIcono onClick={() => abrirEditar(g)} {...ed} aria-label="Editar gasto"><Pencil size={13} /></BotonIcono>
                      <BotonIcono onClick={() => setAEliminar(g)} {...ed} aria-label="Eliminar gasto" className="hover:bg-error/10 hover:text-error"><Trash2 size={13} /></BotonIcono>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ModalGasto open={modalOpen} onClose={() => setModalOpen(false)} gasto={editando} />

      <Dialogo abierto={aEliminar !== null} titulo="Eliminar gasto" onCerrar={() => setAEliminar(null)} ancho="w-[400px]"
        acciones={<>
          <Boton onClick={() => setAEliminar(null)}>Cancelar</Boton>
          <Boton peligro onClick={async () => {
            const g = aEliminar
            setAEliminar(null)
            if (g && await autorizar({ accion: 'borrar_gasto', titulo: `Borrar el gasto de ${money(g.monto)}`, resumen: [g.categoria, money(g.monto)] })) await eliminarGasto(g.id)
          }}>Eliminar</Boton>
        </>}>
        <p className="pb-2 text-[13px] text-texto-2">
          ¿Eliminar el gasto de {aEliminar?.categoria} por <span className="font-mono">{money(aEliminar?.monto ?? 0)}</span>?
        </p>
      </Dialogo>
    </div>
  )
}
