import { useEffect, useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import { usePresupuestosStore } from '../../store/presupuestosStore'
import { useNavigationStore } from '../../store/navigationStore'
import type { Presupuesto } from '../../types/presupuestos'
import { useEdicion } from '../../lib/permisos'
import { Boton } from '../../components/ui/kit'
import { ListadoPresupuestos } from './ListadoPresupuestos'
import { DetallePresupuesto } from './DetallePresupuesto'
import { ModalPresupuesto } from './ModalPresupuesto'

// Presupuestos (Presupuestos.dc.html): resumen del mes, la lista con filtros y el detalle.
const Presupuestos = () => {
  const { presupuestos, presupuestoActivo, seleccionar, cargarItems, cargarPresupuestos } = usePresupuestosStore()
  const ed = useEdicion('presupuestos')
  const [modal, setModal] = useState<{ open: boolean; presupuesto: Presupuesto | null }>({ open: false, presupuesto: null })

  const ver = (p: Presupuesto) => { seleccionar(p); void cargarItems(p.id) }
  useEffect(() => () => seleccionar(null), [seleccionar])

  // Otra pantalla (una OT, un cliente) pide abrir un presupuesto.
  const pedido = useNavigationStore(s => s.pedido)
  useEffect(() => {
    const p = useNavigationStore.getState().tomarPedido('presupuestos')
    if (p?.seccion !== 'ficha' || !p.id) return
    const abrir = () => { const x = usePresupuestosStore.getState().presupuestos.find(y => y.id === p.id); if (x) ver(x) }
    if (usePresupuestosStore.getState().presupuestos.length) abrir()
    else void cargarPresupuestos().then(abrir)
  }, [pedido]) // eslint-disable-line react-hooks/exhaustive-deps

  // "Este mes": los creados este mes que se enviaron (todo lo que no es borrador) y los aprobados.
  const mes = useMemo(() => {
    const hoy = new Date()
    const delMes = presupuestos.filter(p => { const d = new Date(p.creadoEn); return d.getFullYear() === hoy.getFullYear() && d.getMonth() === hoy.getMonth() })
    const enviados = delMes.filter(p => p.estado !== 'borrador').length
    const aprobados = delMes.filter(p => p.estado === 'aprobado' || p.estado === 'convertido').length
    return { enviados, aprobados, tasa: enviados ? Math.round((aprobados / enviados) * 100) : null }
  }, [presupuestos])

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto bg-fondo p-5 text-cuerpo text-texto">
      {presupuestoActivo ? (
        <DetallePresupuesto onVolver={() => seleccionar(null)} onEditar={p => setModal({ open: true, presupuesto: p })} />
      ) : (
        <>
          <header className="flex flex-wrap items-end justify-between gap-4 px-1">
            <p className="text-seccion text-texto-2">
              Este mes: {mes.enviados} enviado{mes.enviados === 1 ? '' : 's'} · {mes.aprobados} aprobado{mes.aprobados === 1 ? '' : 's'}
              {mes.tasa !== null && <> · tasa de aprobación {mes.tasa}%</>}
            </p>
            <Boton principal onClick={() => setModal({ open: true, presupuesto: null })} {...ed}><Plus size={14} />Nuevo presupuesto</Boton>
          </header>
          <ListadoPresupuestos onVer={ver} />
        </>
      )}
      <ModalPresupuesto open={modal.open} presupuesto={modal.presupuesto} onClose={() => setModal({ open: false, presupuesto: null })} />
    </div>
  )
}

export default Presupuestos
