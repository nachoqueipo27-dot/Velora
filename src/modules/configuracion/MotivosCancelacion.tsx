import { useState } from 'react'
import { useConfigStore } from '../../store/configStore'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { Badge } from '../../components/ui/Badge'
import { Trash2, Plus, Lock } from 'lucide-react'

export const MotivosCancelacion = () => {
  const { motivos, crearMotivo, eliminarMotivo } = useConfigStore()
  const [nuevo, setNuevo] = useState('')
  const [aEliminar, setAEliminar] = useState<{ id: number; nombre: string } | null>(null)

  const crear = async () => { if (nuevo.trim()) { await crearMotivo(nuevo.trim()); setNuevo('') } }

  return (
    <div className="max-w-xl flex flex-col gap-5">
      <header>
        <h2 className="font-mono text-etiqueta uppercase text-texto-3">Motivos de cancelación</h2>
        <p className="text-[12px] text-texto-3">Los motivos fijos no se pueden editar ni eliminar.</p>
      </header>

      <div className="flex gap-2">
        <input value={nuevo} onChange={e => setNuevo(e.target.value)} onKeyDown={e => e.key === 'Enter' && crear()} placeholder="Nuevo motivo personalizado"
          className="flex-1 px-3 py-2 text-sm rounded-control border bg-transparent outline-none border-borde text-texto focus:border-texto" />
        <Button onClick={crear} disabled={!nuevo.trim()}><Plus size={14} className="mr-1" />Agregar</Button>
      </div>
      <p className="-mt-3 text-[12px] text-texto-3">Aparecen como opciones al cancelar. Los reportes cuentan cuántas veces se usó cada motivo.</p>

      <div className="rounded-tarjeta border border-borde overflow-hidden">
        {motivos.map(m => (
          <div key={m.id} className="flex items-center justify-between px-4 py-2.5 border-b border-borde last:border-0">
            <div className="flex items-center gap-2">
              <span className="text-[13px] text-texto">{m.nombre}</span>
              {m.fijo && <Badge label="Fijo" variant="default" />}
            </div>
            {m.fijo
              ? <Lock size={13} className="text-texto-3" />
              : <button onClick={() => setAEliminar({ id: m.id, nombre: m.nombre })} className="p-1 rounded text-texto-3 hover:text-error hover:bg-error/10"><Trash2 size={13} /></button>}
          </div>
        ))}
      </div>

      <Modal open={aEliminar != null} onClose={() => setAEliminar(null)} title="Eliminar motivo" maxWidth="max-w-sm"
        footer={<><Button variant="ghost" onClick={() => setAEliminar(null)}>Cancelar</Button>
          <Button variant="danger" onClick={async () => { if (aEliminar) { await eliminarMotivo(aEliminar.id); setAEliminar(null) } }}>Eliminar</Button></>}>
        <p className="text-[13px] text-texto-2 pb-1">¿Eliminar el motivo «{aEliminar?.nombre}»?</p>
      </Modal>
    </div>
  )
}
