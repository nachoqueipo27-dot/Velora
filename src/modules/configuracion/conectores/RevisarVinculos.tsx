import { useCallback, useEffect, useMemo, useState } from 'react'
import { ExternalLink, Search } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { toast } from '../../../store/toastStore'
import { useEdicion } from '../../../lib/permisos'
import { useInventarioStore } from '../../../store/inventarioStore'
import { vinculos } from '../../../lib/conectores/datos'
import { aceptarStockDistinto, confirmarVinculacion, crearProductoDesde, ignorarVinculo, vincularManual } from '../../../lib/conectores/vincular'
import { NOMBRE_CONECTOR, type Conector, type MotivoRevisar, type Vinculo } from '../../../lib/conectores/tipos'
import { Boton, Pastilla, campo, panel } from '../../../components/ui/kit'
import { Ayuda } from './comun'

// Conectores (42) · "Para revisar" (ConectoresCarga.dc.html): lo que no se vinculó solo. Se vincula a
// mano con el buscador, se crea el producto en Velora o se ignora. "Confirmar y empezar a
// sincronizar": recién ahí se publica algo online.

const MOTIVO: Record<MotivoRevisar, string> = {
  sin_codigo: 'Sin código ni SKU', no_encontrado: 'El código no está en Velora', stock_distinto: 'Stock distinto',
  pack: 'Pack o combo', borrado: 'Se borró online', nuevo: 'Nuevo online',
}

const Fila = ({ v, onCambio }: { v: Vinculo; onCambio: () => void }) => {
  const ed = useEdicion('configuracion')
  const productos = useInventarioStore(s => s.productos)
  const [buscar, setBuscar] = useState('')
  const [elegido, setElegido] = useState<number | null>(v.productoId)
  const [unidades, setUnidades] = useState(String(v.unidades || 1))
  const [ocupado, setOcupado] = useState(false)
  const opciones = useMemo(() => {
    const q = buscar.trim().toLowerCase()
    if (q.length < 2) return []
    return productos.filter(p => p.tipo !== 'servicio' && p.tipo !== 'paquete' && (p.nombre.toLowerCase().includes(q) || (p.codigoSku ?? '').toLowerCase().includes(q))).slice(0, 8)
  }, [buscar, productos])
  const nombreElegido = productos.find(p => p.id === elegido)?.nombre ?? v.productoNombre
  const hacer = async (f: () => Promise<unknown>, ok: string) => {
    setOcupado(true)
    try { await f(); toast.success(ok); onCambio() } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo') } finally { setOcupado(false) }
  }
  const esPack = v.motivo === 'pack'
  return (
    <div className="flex flex-col gap-2.5 border-t border-borde py-3.5 first:border-0">
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-medium">{v.nombreExterno}</span>
          <span className="block text-[12px] text-texto-2">
            {v.motivo ? MOTIVO[v.motivo] : 'Para revisar'}
            {v.motivo === 'stock_distinto' && v.productoNombre ? ` · ${v.productoNombre}: ${v.stockOnline ?? 0} online` : ''}
            {v.sku || v.codigo ? ` · ${v.sku ?? v.codigo}` : ''}
            {v.esFull ? ' · Full' : ''}
          </span>
        </span>
        {v.url && <a href={v.url} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-[12px] text-texto-2 hover:text-texto"><ExternalLink size={13} />Ver</a>}
        {v.motivo && <Pastilla tono="alerta">{MOTIVO[v.motivo]}</Pastilla>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-texto-3" aria-hidden="true" />
          <input value={buscar} onChange={e => setBuscar(e.target.value)} placeholder={nombreElegido ? `Vinculado a: ${nombreElegido}` : 'Buscar el producto de Velora…'}
            aria-label={`Producto de Velora para ${v.nombreExterno}`} className={cn(campo, 'h-9 pl-8 text-[13px]')} disabled={'disabled' in ed} />
          {opciones.length > 0 && (
            <ul className="absolute left-0 right-0 top-10 z-10 max-h-60 overflow-auto rounded-control border border-borde bg-superficie shadow-lg">
              {opciones.map(p => (
                <li key={p.id}><button type="button" onClick={() => { setElegido(p.id); setBuscar('') }}
                  className="flex w-full justify-between gap-2 px-3 py-2 text-left text-[13px] hover:bg-superficie-suave">
                  <span className="truncate">{p.nombre}</span><span className="font-mono text-[12px] text-texto-3">{p.codigoSku || `stock ${p.stock}`}</span>
                </button></li>
              ))}
            </ul>
          )}
        </div>
        <label className="flex items-center gap-1.5 text-[12px] text-texto-2" title="Cuántas unidades del producto lleva cada venta online (un pack de 3 descuenta 3)">
          Unidades
          <input value={unidades} onChange={e => setUnidades(e.target.value)} inputMode="decimal" className={cn(campo, 'h-9 w-16 text-center font-mono text-[13px]', esPack && 'border-alerta')} disabled={'disabled' in ed} />
        </label>
        <Boton principal className="h-9" disabled={!elegido || ocupado || 'disabled' in ed} title={ed.title}
          onClick={() => void hacer(() => vincularManual(v.id, elegido!, Number(unidades.replace(',', '.')) || 1), 'Vinculado')}>Vincular</Boton>
        <Boton className="h-9" disabled={ocupado || 'disabled' in ed} title="Crea el producto en Velora con el nombre, el precio, el código y el stock de la publicación"
          onClick={() => void hacer(() => crearProductoDesde(v.id).then(() => useInventarioStore.getState().cargarProductos()), 'Producto creado y vinculado')}>Crear en Velora</Boton>
        <Boton className="h-9" disabled={ocupado || 'disabled' in ed} title="No se sincroniza: Velora no lo toca"
          onClick={() => void hacer(() => ignorarVinculo(v.id), 'Ignorado')}>Ignorar</Boton>
      </div>
      {esPack && <p className="text-[12px] text-texto-2">Si es un pack de un producto (por ejemplo, x12), elegí el producto suelto y poné las unidades. Si es un combo de varios productos, armalo como conjunto en Inventario y vinculalo.</p>}
    </div>
  )
}

export const RevisarVinculos = ({ c, onListo, onLeerDeNuevo }: { c: Conector; onListo: () => void; onLeerDeNuevo: () => void }) => {
  const ed = useEdicion('configuracion')
  const [lista, setLista] = useState<Vinculo[] | null>(null)
  const [vinculadosN, setVinculadosN] = useState(0)
  const [confirmando, setConfirmando] = useState(false)
  const nombre = NOMBRE_CONECTOR[c.tipo]
  const recargar = useCallback(async () => {
    setLista(await vinculos(c.tipo, 'revisar'))
    setVinculadosN((await vinculos(c.tipo, 'vinculado')).length)
  }, [c.tipo])
  useEffect(() => { void recargar(); void useInventarioStore.getState().cargarProductos().catch(() => {}) }, [recargar])
  if (!lista) return null
  const distintos = lista.filter(v => v.motivo === 'stock_distinto' && v.productoId).length
  const activo = c.estado === 'activo'
  const confirmar = async () => {
    setConfirmando(true)
    try { await confirmarVinculacion(c.tipo); toast.success(`${nombre}: empezó la sincronización`); onListo() } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo') } finally { setConfirmando(false) }
  }
  return (
    <div className="flex flex-wrap items-start gap-4">
      <section className={cn(panel, 'flex min-w-0 flex-[999_1_520px] flex-col gap-3 p-5')}>
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <h3 className="text-[17px] font-semibold">Para revisar</h3>
            <p className="text-[13px] text-texto-2">{vinculadosN} vinculado{vinculadosN === 1 ? '' : 's'} · {lista.length} para revisar</p>
          </div>
          {distintos > 0 && (
            <Boton disabled={'disabled' in ed} title="Se vinculan igual: al confirmar, online queda el stock de Velora"
              onClick={() => void aceptarStockDistinto(c.tipo).then(n => { toast.success(`${n} vinculado${n === 1 ? '' : 's'}`); void recargar() })}>
              Vincular los {distintos} con stock distinto
            </Boton>
          )}
        </div>
        {lista.length === 0
          ? <p className="py-6 text-center text-[13px] text-texto-2">No queda nada para revisar.</p>
          : <div className="flex flex-col">{lista.map(v => <Fila key={v.id} v={v} onCambio={() => void recargar()} />)}</div>}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-borde pt-3">
          <Boton onClick={onLeerDeNuevo} disabled={'disabled' in ed}>Leer de nuevo</Boton>
          {activo
            ? <Boton principal onClick={onListo}>Listo</Boton>
            : <Boton principal onClick={() => void confirmar()} disabled={confirmando || vinculadosN === 0 || 'disabled' in ed} title={ed.title}>Confirmar y empezar a sincronizar</Boton>}
        </div>
      </section>
      <aside className={cn(panel, 'flex min-w-0 max-w-[360px] flex-[1_1_300px] flex-col gap-3 p-5')}>
        <div className="font-mono text-etiqueta uppercase text-texto-3">Cómo sigue</div>
        <Ayuda>
          {activo
            ? 'Lo que vincules ahora empieza a sincronizarse enseguida. Lo ignorado no se toca.'
            : `No se cambia nada en ${nombre} hasta que confirmes. Podés seguir vendiendo mientras tanto. Al confirmar, online queda el stock de Velora menos el stock de seguridad.`}
        </Ayuda>
        <Ayuda>Lo que dejes para revisar no se sincroniza: sus ventas se registran igual, como «Producto X», sin descontar stock.</Ayuda>
      </aside>
    </div>
  )
}
