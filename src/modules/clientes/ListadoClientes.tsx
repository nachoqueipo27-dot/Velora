import { useMemo, useState } from 'react'
import { Search, Users } from 'lucide-react'
import { cn } from '../../lib/utils'
import { formatearPesos } from '../../lib/dinero'
import { CATEGORIAS_CLIENTE, type Cliente } from '../../types/clientes'
import { haceCuanto, type DatosLista } from '../../lib/clientes/resumen'
import { Segmentado, campo, panel } from '../../components/ui/kit'

// Lista de Clientes (Clientes.dc.html): buscador, filtros (categoría, con deuda, con saldo a
// favor) y por fila: iniciales, nombre, última compra, categoría y total comprado.

type Filtro = 'todos' | 'deuda' | 'saldo'

export const iniciales = (nombre: string) => {
  const partes = nombre.trim().split(/\s+/).filter(Boolean)
  if (partes.length === 0) return '?'
  return ((partes[0][0] ?? '') + (partes.length > 1 ? partes[partes.length - 1][0] ?? '' : partes[0][1] ?? '')).toUpperCase()
}

interface ListadoClientesProps {
  clientes: Cliente[]
  datos: DatosLista | null
  cargando: boolean
  seleccionadoId: number | null
  onVer: (c: Cliente) => void
}

export const ListadoClientes = ({ clientes, datos, cargando, seleccionadoId, onVer }: ListadoClientesProps) => {
  const [busqueda, setBusqueda] = useState('')
  const [categoria, setCategoria] = useState('')
  const [filtro, setFiltro] = useState<Filtro>('todos')

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    const digitos = q.replace(/\D/g, '')
    return clientes.filter(c => {
      const d = datos?.porCliente.get(c.id)
      if (categoria && c.categoria !== categoria) return false
      if (filtro === 'deuda' && !(d && d.deuda > 0)) return false
      if (filtro === 'saldo' && !(d && d.saldo > 0)) return false
      if (!q) return true
      return c.nombre.toLowerCase().includes(q) || c.email.toLowerCase().includes(q)
        || (digitos.length >= 3 && c.telefono.replace(/\D/g, '').includes(digitos))
    })
  }, [clientes, datos, busqueda, categoria, filtro])

  return (
    <section className={cn(panel, 'flex min-h-0 flex-col overflow-hidden')}>
      <div className="flex flex-wrap items-center gap-2 border-b border-borde px-[18px] py-3.5">
        <label className="flex h-[38px] min-w-[200px] flex-[1_1_220px] items-center gap-2 rounded-control border border-borde px-3 focus-within:border-texto">
          <Search size={14} className="shrink-0 text-texto-3" aria-hidden="true" />
          <span className="sr-only">Buscar cliente</span>
          <input value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Nombre, teléfono o email"
            className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-texto-3" />
        </label>
        <select value={categoria} onChange={e => setCategoria(e.target.value)} aria-label="Categoría" className={cn(campo, 'h-[38px] w-auto text-[13px]')}>
          <option value="">Todas las categorías</option>
          {CATEGORIAS_CLIENTE.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <Segmentado chico etiqueta="Filtrar" valor={filtro} onCambiar={setFiltro}
          opciones={[{ id: 'todos', label: 'Todos' }, { id: 'deuda', label: 'Con deuda' }, { id: 'saldo', label: 'Con saldo a favor' }]} />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {cargando && clientes.length === 0 ? (
          <div className="p-8 text-center text-texto-3">Cargando…</div>
        ) : filtrados.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
            <Users size={20} className="text-texto-3" aria-hidden="true" />
            <p className="text-seccion text-texto-2">{clientes.length ? 'No hay clientes con esos filtros.' : 'Todavía no hay clientes cargados.'}</p>
            <p className="text-[12px] text-texto-3">{clientes.length ? 'Probá con otra búsqueda o sacá un filtro.' : 'Creá el primero con «Nuevo cliente».'}</p>
          </div>
        ) : filtrados.map(c => {
          const d = datos?.porCliente.get(c.id)
          const ultima = d?.ultimaCompra
            ? `Última compra ${haceCuanto(d.ultimaCompra)}${d.ultimoDetalle && d.ultimoDetalle !== 'presupuesto' ? ` · ${d.ultimoDetalle}` : ''}`
            : d?.ultimoDetalle === 'presupuesto' ? 'Sin compras · presupuesto' : 'Sin compras'
          const sel = c.id === seleccionadoId
          return (
            <button key={c.id} type="button" onClick={() => onVer(c)} aria-current={sel || undefined}
              className={cn('flex w-full items-center gap-3 border-b border-borde px-[18px] py-3 text-left last:border-0 hover:bg-superficie-suave', sel && 'bg-fondo')}>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-superficie-suave text-[13px] font-medium text-texto-2">{iniciales(c.nombre)}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-seccion font-medium">{c.nombre}</span>
                <span className="mt-0.5 block truncate text-[12px] text-texto-2">
                  {ultima}
                  {d && d.deuda > 0 && <span className="text-alerta"> · Debe {formatearPesos(d.deuda)}</span>}
                  {d && d.saldo > 0 && <span className="text-ok"> · A favor {formatearPesos(d.saldo)}</span>}
                </span>
              </span>
              <span className="shrink-0 rounded-pastilla border border-borde px-2.5 py-0.5 text-[12px] text-texto-2">{c.categoria}</span>
              <span className="w-28 shrink-0 text-right font-mono text-seccion font-medium tabular-nums">{formatearPesos(d?.comprado ?? 0)}</span>
            </button>
          )
        })}
      </div>
    </section>
  )
}
