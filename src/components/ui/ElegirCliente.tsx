import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, UserPlus, X } from 'lucide-react'
import { useClientesStore } from '../../store/clientesStore'
import { usePermiso } from '../../lib/permisos'
import { toast } from '../../store/toastStore'
import { campo } from './kit'
import { coincideCliente, soloDigitos } from '../../lib/clientes/buscar'

export interface ClienteElegido { id: number; nombre: string }

/**
 * Buscador de clientes (nombre, teléfono o DNI/CUIT) con "Crear cliente «…»" al final, para quien puede
 * editar Clientes. Se usa en Devoluciones (saldo a favor) y en el punto de venta.
 */
export const ElegirCliente = ({ valor, onCambiar, placeholder = 'Buscar cliente por nombre, teléfono o DNI', autoFocus }: {
  valor: ClienteElegido | null
  onCambiar: (c: ClienteElegido | null) => void
  placeholder?: string
  autoFocus?: boolean
}) => {
  const { clientes, cargarClientes, crearCliente } = useClientesStore()
  const puedeCrear = usePermiso('clientes') === 'editar'
  const [texto, setTexto] = useState('')
  const [abierto, setAbierto] = useState(false)
  const [creando, setCreando] = useState(false)
  const caja = useRef<HTMLDivElement>(null)

  useEffect(() => { if (clientes.length === 0) void cargarClientes() }, [clientes.length, cargarClientes])
  useEffect(() => {
    if (!abierto) return
    const fuera = (e: MouseEvent) => { if (caja.current && !caja.current.contains(e.target as Node)) setAbierto(false) }
    window.addEventListener('mousedown', fuera)
    return () => window.removeEventListener('mousedown', fuera)
  }, [abierto])

  const q = texto.trim().toLowerCase()
  const encontrados = useMemo(() => clientes.filter(c => coincideCliente(c, q)).slice(0, 8), [clientes, q])
  // Si se buscó por DNI/CUIT, se muestra el documento en vez del teléfono.
  const detalle = (c: { telefono: string; documento: string }) => {
    const d = soloDigitos(q)
    return d.length >= 3 && soloDigitos(c.documento).includes(d) ? c.documento : c.telefono
  }

  const elegir = (c: ClienteElegido) => { onCambiar(c); setTexto(''); setAbierto(false) }

  const crear = async () => {
    const nombre = texto.trim()
    if (!nombre) return
    setCreando(true)
    try {
      await crearCliente({ nombre, telefono: '', email: '', direccion: '', categoria: 'General', notas: '' })
      const nuevo = [...useClientesStore.getState().clientes].sort((a, b) => b.id - a.id).find(c => c.nombre === nombre)
      if (nuevo) { elegir({ id: nuevo.id, nombre: nuevo.nombre }); toast.success(`Cliente «${nombre}» creado`) }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo crear el cliente')
    } finally { setCreando(false) }
  }

  if (valor) {
    return (
      <div className="flex h-10 items-center gap-2 rounded-control border border-borde-fuerte bg-superficie px-3">
        <span className="min-w-0 flex-1 truncate text-cuerpo font-medium">{valor.nombre}</span>
        <button type="button" onClick={() => onCambiar(null)} aria-label="Quitar cliente"
          className="rounded-control p-1 text-texto-3 hover:text-texto"><X size={14} /></button>
      </div>
    )
  }

  return (
    <div ref={caja} className="relative">
      <div className="relative">
        <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-texto-3" aria-hidden="true" />
        <input value={texto} onChange={e => { setTexto(e.target.value); setAbierto(true) }} onFocus={() => setAbierto(true)}
          onKeyDown={e => { if (e.key === 'Escape') setAbierto(false) }}
          placeholder={placeholder} aria-label="Cliente" autoFocus={autoFocus} className={`${campo} pl-8`} />
      </div>
      {abierto && (
        <div role="listbox" className="absolute left-0 right-0 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-tarjeta border border-borde bg-superficie py-1 shadow-lg">
          {encontrados.map(c => (
            <button key={c.id} type="button" role="option" aria-selected={false} onClick={() => elegir({ id: c.id, nombre: c.nombre })}
              className="flex w-full items-baseline justify-between gap-3 px-3 py-2 text-left text-cuerpo hover:bg-superficie-suave">
              <span className="truncate">{c.nombre}</span>
              {detalle(c) && <span className="shrink-0 font-mono text-[12px] text-texto-3">{detalle(c)}</span>}
            </button>
          ))}
          {encontrados.length === 0 && <div className="px-3 py-2 text-[13px] text-texto-3">{q ? 'No hay clientes con ese nombre.' : 'Todavía no hay clientes.'}</div>}
          {puedeCrear && q && (
            <button type="button" onClick={() => void crear()} disabled={creando}
              className="flex w-full items-center gap-2 border-t border-borde px-3 py-2 text-left text-cuerpo text-acento-texto hover:bg-superficie-suave disabled:opacity-50">
              <UserPlus size={14} />{creando ? 'Creando…' : `Crear cliente «${texto.trim()}»`}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
