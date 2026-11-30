import { useMemo, useState } from 'react'
import { MessageCircle, Search, Users } from 'lucide-react'
import { cn } from '../../lib/utils'
import { formatearPesos } from '../../lib/dinero'
import { CATEGORIAS_CLIENTE, type Cliente } from '../../types/clientes'
import { haceCuanto, type DatosLista } from '../../lib/clientes/resumen'
import { Segmentado, campo, panel } from '../../components/ui/kit'
import { coincideCliente } from '../../lib/clientes/buscar'
import { ChipEstado } from '../../components/fidelidad/ChipEstado'
import type { FilaFidelidad } from '../../lib/fidelidad/clienta'
import type { EstadoClienta } from '../../lib/fidelidad/metricas'

// Lista de Clientes (Clientes.dc.html): buscador, filtros (categoría, con deuda, con saldo a
// favor) y por fila: iniciales, nombre, última compra, categoría y total comprado.
// 42c (Fidelidad.dc.html, vista "clientes"): filtros de estado, premio y profesional; columnas
// visitas, viene cada, última, premios y estado; "Mandar aviso a estas N".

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
  /** 42c: fidelidad de cada clienta, el estado elegido (tarjetas de arriba) y el aviso a las de la lista. */
  fid: Map<number, FilaFidelidad> | null
  estado: EstadoClienta | 'todas'
  onEstado: (e: EstadoClienta | 'todas') => void
  onAvisar: (ids: number[]) => void
}

const diasDesde = (f: string) => Math.max(0, Math.round((Date.now() - Date.parse(`${f}T12:00:00`)) / 86400000))
const hace = (f: string | null) => { if (!f) return '—'; const d = diasDesde(f); return d === 0 ? 'hoy' : d === 1 ? 'ayer' : d < 60 ? `hace ${d} días` : `hace ${Math.round(d / 30)} meses` }

export const ListadoClientes = ({ clientes, datos, cargando, seleccionadoId, onVer, fid, estado, onEstado, onAvisar }: ListadoClientesProps) => {
  const [busqueda, setBusqueda] = useState('')
  const [categoria, setCategoria] = useState('')
  const [filtro, setFiltro] = useState<Filtro>('todos')
  const [premio, setPremio] = useState<'' | 'listo' | 'falta' | string>('')
  const [profesional, setProfesional] = useState('')
  const profesionales = useMemo(() => [...new Set([...(fid?.values() ?? [])].map(f => f.profesional).filter((x): x is string => !!x))].sort(), [fid])
  const nivelesLista = useMemo(() => [...new Set([...(fid?.values() ?? [])].map(f => f.nivel).filter((x): x is string => !!x))].sort(), [fid])

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return clientes.filter(c => {
      const d = datos?.porCliente.get(c.id)
      if (categoria && c.categoria !== categoria) return false
      if (filtro === 'deuda' && !(d && d.deuda > 0)) return false
      if (filtro === 'saldo' && !(d && d.saldo > 0)) return false
      const f = fid?.get(c.id)
      if (estado !== 'todas' && f?.estado !== estado) return false
      if (premio === 'listo' && !f?.premioListo) return false
      if (premio === 'falta' && !f?.faltaUno) return false
      if (premio.startsWith('nivel:') && f?.nivel !== premio.slice(6)) return false
      if (profesional && f?.profesional !== profesional) return false
      return coincideCliente(c, q)
    })
  }, [clientes, datos, busqueda, categoria, filtro, fid, estado, premio, profesional])
  const filtrosFid = estado !== 'todas' || !!premio || !!profesional

  return (
    <section className={cn(panel, 'flex min-h-0 flex-col overflow-hidden')}>
      <div className="flex flex-wrap items-center gap-2 border-b border-borde px-[18px] py-3.5">
        <label className="flex h-[38px] min-w-[200px] flex-[1_1_220px] items-center gap-2 rounded-control border border-borde px-3 focus-within:border-texto">
          <Search size={14} className="shrink-0 text-texto-3" aria-hidden="true" />
          <span className="sr-only">Buscar cliente</span>
          <input value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Nombre, teléfono, email o DNI"
            className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-texto-3" />
        </label>
        <select value={categoria} onChange={e => setCategoria(e.target.value)} aria-label="Categoría" className={cn(campo, 'h-[38px] w-auto text-[13px]')}>
          <option value="">Todas las categorías</option>
          {CATEGORIAS_CLIENTE.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <Segmentado chico etiqueta="Filtrar" valor={filtro} onCambiar={setFiltro}
          opciones={[{ id: 'todos', label: 'Todos' }, { id: 'deuda', label: 'Con deuda' }, { id: 'saldo', label: 'Con saldo a favor' }]} />
      </div>
      {fid && (
        <div className="flex flex-wrap items-center gap-2 border-b border-borde px-[18px] py-2.5" data-ayuda="filtros-fidelidad">
          <select value={estado} onChange={e => onEstado(e.target.value as EstadoClienta | 'todas')} aria-label="Estado" className={cn(campo, 'h-[34px] w-auto text-[13px]')}>
            <option value="todas">Todos los estados</option><option value="nueva">Nuevas</option><option value="frecuente">Frecuentes</option><option value="riesgo">En riesgo</option><option value="perdida">Perdidas</option>
          </select>
          <select value={premio} onChange={e => setPremio(e.target.value)} aria-label="Premio" className={cn(campo, 'h-[34px] w-auto text-[13px]')}>
            <option value="">Todos los premios</option><option value="listo">Les toca un premio</option><option value="falta">Les falta 1</option>
            {nivelesLista.map(n => <option key={n} value={`nivel:${n}`}>Nivel {n}</option>)}
          </select>
          <select value={profesional} onChange={e => setProfesional(e.target.value)} aria-label="Profesional" className={cn(campo, 'h-[34px] w-auto text-[13px]')}>
            <option value="">Todas las profesionales</option>
            {profesionales.map(p => <option key={p} value={p}>{p}</option>)}
          </select>
          <span className="flex-1" />
          {filtrosFid && filtrados.length > 0 && (
            <button type="button" onClick={() => onAvisar(filtrados.map(c => c.id))} data-ayuda="avisar-clientas"
              className="flex h-[34px] items-center gap-1.5 rounded-pastilla bg-texto px-3.5 text-[13px] font-medium text-superficie hover:opacity-90">
              <MessageCircle size={14} />Mandar aviso a estas {filtrados.length}
            </button>
          )}
        </div>
      )}
      {fid && (
        <div className="grid grid-cols-[minmax(0,1.7fr)_56px_76px_92px_minmax(0,1fr)_96px_104px] gap-3 border-b border-borde px-[18px] py-2 font-mono text-[11px] uppercase tracking-[0.05em] text-texto-3">
          <span>Clienta</span><span className="text-right">Visitas</span><span>Viene cada</span><span>Última</span><span>Premios</span><span>Estado</span><span className="text-right">Comprado</span>
        </div>
      )}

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
          const f = fid?.get(c.id)
          if (fid) return (
            <button key={c.id} type="button" onClick={() => onVer(c)} aria-current={sel || undefined}
              className={cn('grid w-full grid-cols-[minmax(0,1.7fr)_56px_76px_92px_minmax(0,1fr)_96px_104px] items-center gap-3 border-b border-borde px-[18px] py-2.5 text-left last:border-0 hover:bg-superficie-suave', sel && 'bg-fondo')}>
              <span className="flex min-w-0 items-center gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-superficie-suave text-[12px] font-medium text-texto-2">{iniciales(c.nombre)}</span>
                <span className="min-w-0">
                  <span className="block truncate text-[14px] font-medium">{c.nombre}</span>
                  <span className="block truncate text-[12px] text-texto-2">
                    {f?.profesional ? `Prefiere a ${f.profesional.split(' ')[0]}` : c.categoria}
                    {d && d.deuda > 0 && <span className="text-alerta"> · Debe {formatearPesos(d.deuda)}</span>}
                    {d && d.saldo > 0 && <span className="text-ok"> · A favor {formatearPesos(d.saldo)}</span>}
                  </span>
                </span>
              </span>
              <span className="text-right font-mono text-[13px]">{f?.visitas ?? 0}</span>
              <span className="font-mono text-[13px] text-texto-2">{f?.ritmo ? `${Math.round(f.ritmo)} días` : '—'}</span>
              <span className={cn('text-[12.5px]', f?.estado === 'riesgo' ? 'text-acento-texto' : 'text-texto-2')}>{hace(f?.ultima ?? null)}</span>
              <span className={cn('truncate text-[12.5px]', f?.premioListo ? 'font-medium text-ok' : 'text-texto-2')}>{f?.premio || '—'}</span>
              <span><ChipEstado estado={f?.estado ?? null} /></span>
              <span className="text-right font-mono text-[13px] font-medium tabular-nums">{formatearPesos(d?.comprado ?? 0)}</span>
            </button>
          )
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
