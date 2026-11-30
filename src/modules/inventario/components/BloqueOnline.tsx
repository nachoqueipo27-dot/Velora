import { useEffect, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { toast } from '../../../store/toastStore'
import { useEdicion } from '../../../lib/permisos'
import { guardarSeguridadProducto, leerConectores, seguridadProducto, vinculosDeProducto } from '../../../lib/conectores/datos'
import { NOMBRE_CONECTOR, type Conector, type Vinculo } from '../../../lib/conectores/tipos'
import { campo } from '../../../components/ui/kit'

// 42: en la ficha del producto, dónde está publicado online, el stock publicado, el estado y "Ver
// publicación", con el stock de seguridad propio. No se muestra si no hay conectores activos.

const fmt = (n: number) => n.toLocaleString('es-AR', { maximumFractionDigits: 2 })

export const BloqueOnline = ({ productoId, version }: { productoId: number; version?: string }) => {
  const ed = useEdicion('inventario')
  const [lista, setLista] = useState<Vinculo[]>([])
  const [conectores, setConectores] = useState<Conector[]>([])
  const [seguridad, setSeguridad] = useState('')
  const [propia, setPropia] = useState<number | null>(null)
  useEffect(() => {
    void (async () => {
      setConectores((await leerConectores()).filter(c => c.estado === 'activo'))
      setLista(await vinculosDeProducto(productoId))
      const s = await seguridadProducto(productoId)
      setPropia(s); setSeguridad(s === null ? '' : String(s))
    })().catch(e => console.error('bloque online', e))
  }, [productoId, version])
  if (!conectores.length) return null
  const guardar = async () => {
    const t = seguridad.trim()
    const v = t === '' ? null : Number(t.replace(',', '.'))
    if (v === propia) return
    try { await guardarSeguridadProducto(productoId, v); setPropia(v); toast.success('Guardado: se vuelve a publicar el stock') } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar') }
  }
  const defecto = conectores.map(c => `${NOMBRE_CONECTOR[c.tipo]}: ${fmt(c.stockSeguridad)}`).join(' · ')
  return (
    <section className="flex flex-col gap-2.5 rounded-panel border border-borde bg-superficie p-[18px] text-seccion">
      <div className="font-mono text-etiqueta uppercase text-texto-3">Online</div>
      {lista.length === 0 && <p className="text-[13px] text-texto-2">No está publicado en {conectores.map(c => NOMBRE_CONECTOR[c.tipo]).join(' ni en ')}. Se vincula desde Configuración → Ventas online.</p>}
      {lista.map(v => {
        const pausado = v.pausado || v.estadoOnline === 'pausado'
        return (
          <div key={v.id} className="flex flex-col gap-1 border-t border-borde pt-2.5 first-of-type:border-0 first-of-type:pt-0">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">{NOMBRE_CONECTOR[v.conector]}</span>
              <span className={cn('rounded-pastilla px-2 py-0.5 text-[11px] font-medium', v.esFull ? 'bg-info/10 text-info' : pausado ? 'bg-alerta-suave text-alerta' : 'bg-ok-suave text-ok')}>
                {v.esFull ? 'Full' : pausado ? 'Pausado' : 'Activo'}
              </span>
            </div>
            <span className="truncate text-[12px] text-texto-2" title={v.nombreExterno}>{v.nombreExterno}{v.unidades > 1 ? ` · pack de ${fmt(v.unidades)}` : ''}</span>
            <div className="flex items-center justify-between gap-2 text-[12px]">
              <span className="text-texto-2">{v.esFull ? 'Stock de Mercado Libre' : <>Publicado: <span className="font-mono text-texto">{v.stockPublicado === null ? '—' : fmt(v.stockPublicado)}</span></>}</span>
              {v.url && <a href={v.url} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-texto-2 hover:text-texto"><ExternalLink size={12} />Ver publicación</a>}
            </div>
          </div>
        )
      })}
      <label className="flex items-center justify-between gap-2 border-t border-borde pt-2.5 text-[13px]">
        <span>Stock de seguridad propio</span>
        <input value={seguridad} onChange={e => setSeguridad(e.target.value)} onBlur={() => void guardar()} inputMode="decimal" placeholder="—"
          aria-label="Stock de seguridad online de este producto" className={cn(campo, 'h-8 w-20 text-right font-mono text-[13px]')} disabled={'disabled' in ed} />
      </label>
      <p className="text-[12px] text-texto-2">Vacío: el del conector ({defecto}). Online se publica el stock menos estas unidades.</p>
    </section>
  )
}
