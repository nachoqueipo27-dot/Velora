import { useEffect, useState } from 'react'
import { cn } from '../../../lib/utils'
import { aCentavos, formatearPesos } from '../../../lib/dinero'
import { useEdicion } from '../../../lib/permisos'
import { useListasPrecio, MINORISTA } from '../../../lib/listasPrecio'
import { toast } from '../../../store/toastStore'
import type { Producto } from '../../../types/inventario'

// Ficha del producto → Precios por lista (42e): el precio en cada lista. Vacío usa el % de la lista;
// con un número, ese precio fijo. Solo aparece si hay listas además de Minorista.

const Fila = ({ p, listaId, nombre, ajuste }: { p: Producto; listaId: number; nombre: string; ajuste: number }) => {
  const fijos = useListasPrecio(s => s.fijos)
  const fijo = fijos.get(`${listaId}:${p.id}`) ?? null
  const ed = useEdicion('lista-precios')
  const [texto, setTexto] = useState(fijo != null ? String(fijo / 100).replace('.', ',') : '')
  useEffect(() => { setTexto(fijo != null ? String(fijo / 100).replace('.', ',') : '') }, [fijo])
  const calculado = Math.max(0, Math.round(p.precio * (1 + ajuste / 100)))
  const guardar = async () => {
    const nuevo = texto.trim() ? aCentavos(texto.replace(/\./g, '').replace(',', '.')) : null
    if (nuevo === fijo || (nuevo !== null && !(nuevo > 0))) { setTexto(fijo != null ? String(fijo / 100).replace('.', ',') : ''); return }
    try { await useListasPrecio.getState().guardarPrecioFijo(listaId, p.id, nuevo) } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar') }
  }
  return (
    <div className="flex items-center gap-3 border-t border-borde py-2.5 text-seccion">
      <span className="min-w-0 flex-1 truncate">{nombre} <span className="text-[12px] text-texto-3">({ajuste > 0 ? '+' : ''}{ajuste.toLocaleString('es-AR')} %)</span></span>
      <input value={texto} onChange={e => setTexto(e.target.value)} onBlur={() => void guardar()} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
        inputMode="decimal" placeholder={formatearPesos(calculado)} aria-label={`Precio fijo en ${nombre}`} disabled={'disabled' in ed}
        className={cn('h-8 w-32 rounded-control border border-borde-fuerte bg-superficie px-2 text-right font-mono text-[13px] outline-none focus:border-texto', fijo == null && 'placeholder:text-texto-2')} />
    </div>
  )
}

export const PreciosPorLista = ({ producto }: { producto: Producto }) => {
  const { listas, cargado, cargar } = useListasPrecio()
  useEffect(() => { if (!cargado) void cargar() }, [cargado, cargar])
  if (!listas.length) return null
  return (
    <section className="rounded-panel border border-borde bg-superficie p-[18px]">
      <div className="font-mono text-etiqueta uppercase text-texto-3">Precios por lista</div>
      <p className="mt-1 text-[12.5px] text-texto-2">Vacío usa el % de la lista (el número gris). Escribí un precio para fijarlo en esa lista.</p>
      <div className="mt-2 flex items-center gap-3 py-2.5 text-seccion">
        <span className="flex-1">{MINORISTA} <span className="text-[12px] text-texto-3">(precio de venta)</span></span>
        <span className="w-32 text-right font-mono">{formatearPesos(producto.precio)}</span>
      </div>
      {listas.map(l => <Fila key={l.id} p={producto} listaId={l.id} nombre={l.nombre} ajuste={l.ajustePct} />)}
    </section>
  )
}
