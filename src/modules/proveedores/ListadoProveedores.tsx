import { useEffect, useMemo, useState } from 'react'
import { cn } from '../../lib/utils'
import { Button } from '../../components/ui/Button'
import { Badge } from '../../components/ui/Badge'
import { useProveedoresStore } from '../../store/proveedoresStore'
import type { Proveedor } from '../../types/proveedores'
import { ModalProveedor } from './ModalProveedor'
import { useEdicion } from '../../lib/permisos'
import { Search, Plus, Pencil, Power, Trash2, Truck } from 'lucide-react'

export const ListadoProveedores = ({ onAbrir }: { onAbrir: (p: Proveedor) => void }) => {
  const { proveedores, loading, cargarProveedores, toggleActivoProveedor, eliminarProveedor } = useProveedoresStore()
  const ed = useEdicion('proveedores')
  const [busqueda, setBusqueda] = useState('')
  const [modal, setModal] = useState<{ open: boolean; proveedor: Proveedor | null }>({ open: false, proveedor: null })
  const [confirmId, setConfirmId] = useState<number | null>(null)
  const [aviso, setAviso] = useState<number | null>(null)

  useEffect(() => { cargarProveedores() }, [cargarProveedores])

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return proveedores.filter(p => q === '' || p.nombre.toLowerCase().includes(q) || p.rubro.toLowerCase().includes(q))
  }, [proveedores, busqueda])

  const intentarEliminar = async (id: number) => {
    const ok = await eliminarProveedor(id)
    setConfirmId(null)
    if (!ok) { setAviso(id); setTimeout(() => setAviso(null), 3000) }
  }

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center gap-3 mb-4">
        <div className="relative flex-1 max-w-xs">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#606060]" />
          <input className={cn('w-full pl-9 pr-3 py-2 text-sm rounded-input border bg-transparent outline-none',
            'placeholder:text-[#606060] border-[#2A2A2A] text-white focus:border-white',
            'light:border-[#E4E4E4] light:text-[#0A0A0A] light:focus:border-[#0A0A0A]')}
            placeholder="Buscar por nombre o rubro..." value={busqueda} onChange={e => setBusqueda(e.target.value)} />
        </div>
        <div className="flex-1" />
        <Button size="sm" onClick={() => setModal({ open: true, proveedor: null })} {...ed}><Plus size={14} className="mr-1.5" /> Nuevo proveedor</Button>
      </div>

      <div className="flex-1 overflow-y-auto">
        {loading && proveedores.length === 0 ? (
          <div className="flex flex-col gap-2">{Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-12 rounded-input animate-shimmer" />)}</div>
        ) : filtrados.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full gap-2 py-16">
            <div className="w-12 h-12 rounded-full flex items-center justify-center bg-white/[0.04] light:bg-black/[0.03]"><Truck size={20} className="text-[#606060]" /></div>
            <p className="text-sm text-[#A0A0A0] light:text-[#404040]">No hay proveedores que coincidan</p>
          </div>
        ) : (
          <table className="w-full text-sm border-collapse">
            <thead><tr className="text-[11px] uppercase tracking-wider text-[#606060]">
              <th className="text-left font-medium px-3 py-2">Nombre</th>
              <th className="text-left font-medium px-3 py-2">Rubro</th>
              <th className="text-left font-medium px-3 py-2">Contacto</th>
              <th className="text-left font-medium px-3 py-2">Teléfono</th>
              <th className="text-left font-medium px-3 py-2">Estado</th>
              <th className="text-right font-medium px-3 py-2">Acciones</th>
            </tr></thead>
            <tbody>
              {filtrados.map(p => (
                <tr key={p.id} className={cn('border-t transition-colors', 'border-[#2A2A2A] hover:bg-white/[0.03]', 'light:border-[#E4E4E4] light:hover:bg-black/[0.02]', !p.activo && 'opacity-50')}>
                  <td className="px-3 py-2.5 font-medium text-white light:text-black">
                    <button type="button" onClick={() => onAbrir(p)} title="Ver la ficha del proveedor"
                      className="text-left underline-offset-2 hover:underline">{p.nombre}</button>
                  </td>
                  <td className="px-3 py-2.5 text-[#A0A0A0] light:text-[#404040]">{p.rubro || '—'}</td>
                  <td className="px-3 py-2.5 text-[#A0A0A0] light:text-[#404040]">{p.contacto || '—'}</td>
                  <td className="px-3 py-2.5 text-[#A0A0A0] light:text-[#404040]">{p.telefono || '—'}</td>
                  <td className="px-3 py-2.5"><Badge label={p.activo ? 'Activo' : 'Inactivo'} variant={p.activo ? 'success' : 'default'} /></td>
                  <td className="px-3 py-2.5">
                    {confirmId === p.id ? (
                      <div className="flex items-center justify-end gap-2">
                        <span className="text-[11px] text-[#A0A0A0]">¿Eliminar?</span>
                        <Button size="sm" variant="danger" onClick={() => intentarEliminar(p.id)}>Sí</Button>
                        <Button size="sm" variant="ghost" onClick={() => setConfirmId(null)}>No</Button>
                      </div>
                    ) : aviso === p.id ? (
                      <span className="text-[11px] text-[#D4921A] flex items-center justify-end">Tiene órdenes asociadas</span>
                    ) : (
                      <div className="flex items-center justify-end gap-1">
                        <IconBtn title="Editar" onClick={() => setModal({ open: true, proveedor: p })} {...ed}><Pencil size={14} /></IconBtn>
                        <IconBtn title={p.activo ? 'Desactivar' : 'Activar'} onClick={() => toggleActivoProveedor(p.id)} {...ed}><Power size={14} /></IconBtn>
                        <IconBtn title="Eliminar" danger onClick={() => setConfirmId(p.id)} {...ed}><Trash2 size={14} /></IconBtn>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <ModalProveedor open={modal.open} proveedor={modal.proveedor} onClose={() => setModal({ open: false, proveedor: null })} />
    </div>
  )
}

const IconBtn = ({ children, onClick, title, danger, disabled }: { children: React.ReactNode; onClick: () => void; title: string; danger?: boolean; disabled?: boolean }) => (
  <button title={title} onClick={onClick} disabled={disabled}
    className={cn('p-1.5 rounded-input transition-all duration-150 disabled:opacity-40 disabled:cursor-not-allowed',
      danger ? 'text-[#606060] hover:text-[#C0392B] hover:bg-[#C0392B]/10' : 'text-[#606060] hover:text-white hover:bg-white/10 light:hover:text-black light:hover:bg-black/5')}>
    {children}
  </button>
)
