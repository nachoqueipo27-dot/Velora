import { useCallback, useEffect, useState } from 'react'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { toast } from '../../store/toastStore'
import { Boton, Dialogo, Pastilla, panel } from '../../components/ui/kit'
import { cn } from '../../lib/utils'
import { deshacerImportacion, listarImportaciones, motivoNoDeshacer, type Importacion } from '../../lib/excel/importaciones'
import type { TipoImportacion } from '../../lib/excel/campos'

// "Importaciones anteriores" (ConectorVista.dc.html, variante Excel) con "Deshacer esta importación".

const fecha = (iso: string) => {
  const d = new Date(iso)
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

const NOMBRE: Record<TipoImportacion, [string, string]> = {
  productos: ['producto', 'productos'], clientes: ['cliente', 'clientes'], proveedores: ['proveedor', 'proveedores'],
}

export function detalleImportacion(i: Importacion): string {
  const [uno, varios] = NOMBRE[i.tipo]
  const partes = [`${i.creados.toLocaleString('es-AR')} ${i.creados === 1 ? uno : varios} nuevo${i.creados === 1 ? '' : 's'}`]
  if (i.actualizados) partes.push(`${i.actualizados.toLocaleString('es-AR')} actualizado${i.actualizados === 1 ? '' : 's'}`)
  return partes.join(' · ')
}

/** Confirmación de "Deshacer esta importación" (solo el dueño). */
export const ConfirmarDeshacer = ({ imp, onCerrar, onHecho }: { imp: Importacion | null; onCerrar: () => void; onHecho: () => void }) => {
  const [motivo, setMotivo] = useState<string | null>(null)
  const [revisando, setRevisando] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  useEffect(() => {
    if (!imp) return
    setRevisando(true); setMotivo(null)
    motivoNoDeshacer(imp).then(setMotivo).catch(e => setMotivo(e instanceof Error ? e.message : 'No se pudo revisar')).finally(() => setRevisando(false))
  }, [imp])
  const deshacer = async () => {
    if (!imp) return
    setOcupado(true)
    try { await deshacerImportacion(imp); toast.success('Importación deshecha: todo quedó como antes'); onHecho() }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo deshacer') }
    finally { setOcupado(false) }
  }
  return (
    <Dialogo abierto={!!imp} titulo="Deshacer esta importación" onCerrar={onCerrar} ancho="w-[460px]"
      acciones={<>
        <Boton onClick={onCerrar}>Cancelar</Boton>
        <Boton peligro onClick={() => void deshacer()} disabled={revisando || !!motivo || ocupado}>{ocupado ? 'Deshaciendo…' : 'Deshacer'}</Boton>
      </>}>
      {imp && (
        <div className="flex flex-col gap-3 text-[13px]">
          <p><span className="font-medium">{imp.archivo}</span> · {fecha(imp.creadoEn)} · {detalleImportacion(imp)}</p>
          <p className="text-texto-2">
            Se borran {imp.tipo === 'productos' ? 'los productos nuevos (con sus códigos) y las categorías que se crearon' : `los ${NOMBRE[imp.tipo][1]} que se crearon`}
            {imp.actualizados ? ', y los productos actualizados vuelven al precio, costo y stock que tenían antes' : ''}. Queda registrado en el historial de actividad.
          </p>
          {revisando && <p className="text-texto-3">Revisando si se puede…</p>}
          {motivo && <p role="alert" className="rounded-control border border-alerta/30 bg-alerta-suave px-3 py-2 text-alerta">No se puede deshacer: {motivo}</p>}
        </div>
      )}
    </Dialogo>
  )
}

export const ImportacionesAnteriores = ({ tipo, clave = 0 }: { tipo?: TipoImportacion; clave?: number }) => {
  const [lista, setLista] = useState<Importacion[]>([])
  const [deshacer, setDeshacer] = useState<Importacion | null>(null)
  const soyDueno = useAuthGlobalStore(s => s.usuario?.esAdminGeneral ?? false)
  const cargar = useCallback(() => { listarImportaciones(tipo).then(setLista).catch(e => console.error('importaciones', e)) }, [tipo])
  useEffect(cargar, [cargar, clave])

  return (
    <section className={cn(panel, 'px-5 py-[18px]')}>
      <h2 className="mb-1.5 text-[15px] font-semibold">Importaciones anteriores</h2>
      {lista.length === 0 && <p className="border-t border-borde py-2.5 text-[13px] text-texto-3">Todavía no importaste nada.</p>}
      {lista.map(i => (
        <div key={i.id} className="flex items-center justify-between gap-2.5 border-t border-borde py-2.5 text-[13px]">
          <span className="min-w-0">
            <span className="block truncate font-medium">{i.archivo}</span>
            <span className="mt-0.5 block text-texto-2">{fecha(i.creadoEn)} · {detalleImportacion(i)}</span>
          </span>
          {i.deshechaEn ? <Pastilla>Deshecha</Pastilla>
            : soyDueno && <Boton className="h-[30px] shrink-0 px-3 text-[12px]" onClick={() => setDeshacer(i)}>Deshacer</Boton>}
        </div>
      ))}
      {!soyDueno && lista.some(i => !i.deshechaEn) && <p className="pt-1 text-[12px] text-texto-3">Solo el dueño puede deshacer una importación.</p>}
      <ConfirmarDeshacer imp={deshacer} onCerrar={() => setDeshacer(null)} onHecho={() => { setDeshacer(null); cargar() }} />
    </section>
  )
}
