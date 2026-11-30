import { useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { cn } from '../../lib/utils'
import { useEdicion } from '../../lib/permisos'
import { useListasPrecio, MINORISTA, type ListaPrecio } from '../../lib/listasPrecio'
import { toast } from '../../store/toastStore'
import { Boton, Dialogo, campo, panel } from '../../components/ui/kit'

// Productos y precios → Precios → Listas (42e): Minorista (el precio de siempre) y las listas con su
// ajuste en % sobre el precio de venta. El precio fijo de un producto en una lista se pone en su ficha.
// En la venta, el desplegable "Lista" aparece cuando hay más de una lista activa.

const Ayuda = ({ children }: { children: React.ReactNode }) => <p className="text-[12.5px] leading-relaxed text-texto-2">{children}</p>

const Fila = ({ lista, ed }: { lista: ListaPrecio; ed: ReturnType<typeof useEdicion> }) => {
  const { guardarLista, borrarLista } = useListasPrecio.getState()
  const [nombre, setNombre] = useState(lista.nombre)
  const [ajuste, setAjuste] = useState(String(lista.ajustePct).replace('.', ','))
  const [borrar, setBorrar] = useState(false)
  useEffect(() => { setNombre(lista.nombre); setAjuste(String(lista.ajustePct).replace('.', ',')) }, [lista])
  const guardar = async (cambios: Partial<{ nombre: string; ajustePct: number; activa: boolean }>) => {
    try { await guardarLista({ id: lista.id, nombre: lista.nombre, ajustePct: lista.ajustePct, activa: lista.activa, ...cambios }) }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar'); setNombre(lista.nombre); setAjuste(String(lista.ajustePct)) }
  }
  const pct = Number(ajuste.replace(',', '.'))
  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-borde py-3">
      <input value={nombre} onChange={e => setNombre(e.target.value)} onBlur={() => nombre.trim() !== lista.nombre && void guardar({ nombre })} aria-label="Nombre de la lista"
        disabled={'disabled' in ed} className={cn(campo, 'h-9 w-48')} />
      <label className="flex items-center gap-1.5 text-[13px] text-texto-2">Ajuste
        <input value={ajuste} onChange={e => setAjuste(e.target.value)} inputMode="decimal" aria-label="Ajuste en %" disabled={'disabled' in ed}
          onBlur={() => Number.isFinite(pct) && pct !== lista.ajustePct && void guardar({ ajustePct: pct })} className={cn(campo, 'h-9 w-20 text-right font-mono')} />%
      </label>
      <label className="flex items-center gap-2 text-[13px]">
        <input type="checkbox" className="h-4 w-4 accent-[rgb(var(--acento))]" checked={lista.activa} disabled={'disabled' in ed} onChange={e => void guardar({ activa: e.target.checked })} />Activa
      </label>
      <span className="flex-1 text-[12.5px] text-texto-2">{lista.ajustePct === 0 ? 'Igual al precio de venta' : `${lista.ajustePct > 0 ? '+' : '−'}${Math.abs(lista.ajustePct).toLocaleString('es-AR')} % sobre el precio de venta`}</span>
      <button type="button" onClick={() => setBorrar(true)} {...ed} aria-label={`Borrar ${lista.nombre}`} className="rounded-control p-1.5 text-texto-3 hover:text-error disabled:opacity-40"><Trash2 size={15} /></button>
      <Dialogo abierto={borrar} titulo={`Borrar la lista ${lista.nombre}`} onCerrar={() => setBorrar(false)} ancho="w-[400px]"
        acciones={<><Boton onClick={() => setBorrar(false)}>Cancelar</Boton><Boton peligro onClick={() => void borrarLista(lista.id).then(() => setBorrar(false)).catch(e => toast.error(e instanceof Error ? e.message : 'No se pudo'))}>Borrar</Boton></>}>
        <p className="pb-1 text-[13px] text-texto-2">Se borran sus precios fijos y los clientes que la tenían vuelven a Minorista. Las ventas ya hechas no cambian.</p>
      </Dialogo>
    </div>
  )
}

export const ListasPrecio = () => {
  const { listas, cargar, guardarLista } = useListasPrecio()
  const ed = useEdicion('lista-precios')
  const [nueva, setNueva] = useState<{ nombre: string; ajuste: string } | null>(null)
  useEffect(() => { void cargar() }, [cargar])
  const crear = async () => {
    if (!nueva) return
    try { await guardarLista({ nombre: nueva.nombre, ajustePct: Number(nueva.ajuste.replace(',', '.')) || 0, activa: true }); setNueva(null); toast.success('Lista creada') }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo crear la lista') }
  }
  return (
    <section className={cn(panel, 'flex flex-col gap-1 px-5 py-4')}>
      <div className="flex flex-wrap items-start justify-between gap-3 pb-2">
        <div>
          <h2 className="text-[16px] font-semibold">Listas de precios</h2>
          <Ayuda>Cada lista ajusta el precio de venta en un % (por ejemplo Mayorista −15 %). Un producto puede tener un precio fijo en una lista: se pone en su ficha.
            En la venta se elige la lista (o se aplica sola la del cliente, que se elige en su ficha).</Ayuda>
        </div>
        <Boton onClick={() => setNueva({ nombre: '', ajuste: '' })} {...ed}><Plus size={14} />Nueva lista</Boton>
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t border-borde py-3">
        <span className="w-48 text-[14px] font-medium">{MINORISTA}</span>
        <span className="flex-1 text-[12.5px] text-texto-2">El precio de venta de siempre. No tiene ajuste y no se puede borrar.</span>
      </div>
      {listas.map(l => <Fila key={l.id} lista={l} ed={ed} />)}
      <Dialogo abierto={!!nueva} titulo="Nueva lista de precios" onCerrar={() => setNueva(null)} ancho="w-[400px]"
        acciones={<><Boton onClick={() => setNueva(null)}>Cancelar</Boton><Boton principal onClick={() => void crear()} disabled={!nueva?.nombre.trim()}>Crear</Boton></>}>
        {nueva && (
          <div className="flex flex-col gap-3 pb-1">
            <label className="flex flex-col gap-1.5 text-[12px] text-texto-2">Nombre
              <input autoFocus value={nueva.nombre} onChange={e => setNueva({ ...nueva, nombre: e.target.value })} placeholder="Mayorista" className={campo} />
            </label>
            <label className="flex flex-col gap-1.5 text-[12px] text-texto-2">Ajuste sobre el precio de venta (%)
              <input value={nueva.ajuste} onChange={e => setNueva({ ...nueva, ajuste: e.target.value })} inputMode="decimal" placeholder="-15" className={cn(campo, 'font-mono')} />
              <Ayuda>Negativo para bajar (−15 = 15 % menos), positivo para subir.</Ayuda>
            </label>
          </div>
        )}
      </Dialogo>
    </section>
  )
}
