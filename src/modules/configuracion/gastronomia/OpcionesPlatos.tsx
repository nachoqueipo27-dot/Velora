import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowDown, ArrowUp, Plus, Search, Trash2, X } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { toast } from '../../../store/toastStore'
import { useEdicion } from '../../../lib/permisos'
import { aCentavos, aPesos, formatearPesos } from '../../../lib/dinero'
import { useInventarioStore } from '../../../store/inventarioStore'
import {
  TIPOS_GRUPO, borrarGrupo, guardarGrupo, listarGrupos, platosDelGrupo, textoReglas, validarGrupo,
  type GrupoListado, type GrupoOpciones, type TipoGrupo,
} from '../../../lib/gastronomia/opciones'
import { Boton, Dialogo, Pastilla, campo } from '../../../components/ui/kit'
import { Interruptor, Segmentos, Tarjeta } from '../catalogo/comunes'

// Configuración → Gastronomía → Opciones de los platos (53): los grupos de modificadores (punto,
// guarnición, agregados, "Sacale"), cada uno con sus opciones y en qué platos se usa. Sin diseño
// propio: con el estilo de Configuración y de la ficha del producto.

const NOMBRE_TIPO: Record<TipoGrupo, string> = { elegir: 'Elegir', agregar: 'Agregar', sacar: 'Sacar' }
const pesos = (c: number) => formatearPesos(c, { sinCentavosSiCero: true })
/** Con la carta online prendida (54), los grupos y los platos que los usan se publican de nuevo. */
const republicarCarta = () => void import('../../../lib/gastronomia/cartaPublicar').then(m => m.publicarTodoCartaPronto(1000)).catch(e => console.error('carta', e))

export const OpcionesPlatos = () => {
  const ed = useEdicion('configuracion')
  const [grupos, setGrupos] = useState<GrupoListado[] | null>(null)
  const [abierto, setAbierto] = useState<GrupoListado | 'nuevo' | null>(null)
  const recargar = () => listarGrupos().then(setGrupos).catch(e => { console.error('opciones', e); setGrupos([]) })
  useEffect(() => { void recargar() }, [])

  return (
    <div className="flex flex-col gap-3" data-ayuda="opciones-grupos">
      <Tarjeta titulo="Grupos de opciones" ayuda="Un grupo se usa en muchos platos: el mismo «Punto» para todas las carnes. En la ficha de cada plato también los podés elegir."
        extra={<Boton principal className="h-9 px-3" onClick={() => setAbierto('nuevo')} {...ed}><Plus size={15} aria-hidden="true" />Nuevo grupo</Boton>}>
        {grupos === null && <p className="py-2 text-[13px] text-texto-2">Cargando…</p>}
        {grupos?.length === 0 && (
          <p className="py-3 text-[13.5px] text-texto-2">Todavía no hay grupos. Creá el primero, por ejemplo «Punto» (Jugoso, A punto, Cocido) o «Agregados» (Queso, Huevo).</p>
        )}
        {!!grupos?.length && (
          <div className="flex flex-col">
            {grupos.map((g, i) => (
              <button key={g.id} type="button" onClick={() => setAbierto(g)}
                className={cn('flex items-center gap-3 rounded-[8px] px-2 py-3 text-left hover:bg-fondo', i > 0 && 'border-t border-borde')}>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <b className="text-[14px] font-semibold">{g.nombre}</b>
                  <span className="truncate text-[12.5px] text-texto-2">
                    {g.opciones.length ? g.opciones.map(o => o.nombre + (o.precio ? ` (+${pesos(o.precio)})` : '')).join(' · ') : 'Sin opciones'}
                  </span>
                </span>
                <Pastilla tono={g.tipo === 'agregar' ? 'ok' : g.tipo === 'sacar' ? 'alerta' : 'info'}>{NOMBRE_TIPO[g.tipo]}</Pastilla>
                <span className="w-[150px] text-[12.5px] text-texto-2">{textoReglas(g)}</span>
                <span className="w-[90px] text-right text-[12.5px] text-texto-2">{g.platos === 1 ? '1 plato' : `${g.platos} platos`}</span>
              </button>
            ))}
          </div>
        )}
      </Tarjeta>
      {abierto && (
        <ModalGrupo grupo={abierto === 'nuevo' ? null : abierto} conPlatos
          onCerrar={() => setAbierto(null)} onGuardado={() => { setAbierto(null); void recargar() }} />
      )}
    </div>
  )
}

/** Crear o editar un grupo. conPlatos: muestra "En qué platos se usa" (desde la ficha del plato, no). */
export const ModalGrupo = ({ grupo, conPlatos, onCerrar, onGuardado }: {
  grupo: GrupoListado | null; conPlatos: boolean; onCerrar: () => void; onGuardado: (id: number) => void
}) => {
  const ed = useEdicion('configuracion')
  const [g, setG] = useState<GrupoOpciones>(() => grupo
    ? { id: grupo.id, nombre: grupo.nombre, nombreEn: grupo.nombreEn, tipo: grupo.tipo, minimo: grupo.minimo, maximo: grupo.maximo, opciones: grupo.opciones.map(o => ({ ...o })) }
    : { id: null, nombre: '', nombreEn: null, tipo: 'elegir', minimo: 1, maximo: 1, opciones: [] })
  // Precios como se escriben (pesos), por fila.
  const [precios, setPrecios] = useState<string[]>(() => (grupo?.opciones ?? []).map(o => (o.precio ? String(aPesos(o.precio)) : '')))
  const [platos, setPlatos] = useState<number[] | null>(conPlatos && grupo ? null : [])
  const [buscar, setBuscar] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [intento, setIntento] = useState(false)
  const productos = useInventarioStore(s => s.productos)

  useEffect(() => {
    if (conPlatos && !productos.length) void useInventarioStore.getState().cargarProductos()
    if (conPlatos && grupo) void platosDelGrupo(grupo.id).then(ps => setPlatos(ps.map(p => p.id))).catch(() => setPlatos([]))
  }, [conPlatos, grupo, productos.length])
  // Esc cierra este diálogo (y no la ficha del producto que está abajo).
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onCerrar() } }
    window.addEventListener('keydown', f, true)
    return () => window.removeEventListener('keydown', f, true)
  }, [onCerrar])

  const conPrecios: GrupoOpciones = { ...g, opciones: g.opciones.map((o, i) => ({ ...o, precio: g.tipo === 'sacar' ? 0 : aCentavos(Number((precios[i] ?? '').replace(',', '.')) || 0) })) }
  const negativo = g.tipo !== 'sacar' && precios.some(p => Number(p.replace(',', '.')) < 0)
  const error = negativo ? 'El precio de una opción no puede ser negativo.' : validarGrupo(conPrecios)

  const cambiarTipo = (tipo: TipoGrupo) => setG(x => ({
    ...x, tipo,
    // Grupo nuevo: lo más común de cada tipo (se puede cambiar).
    ...(x.id === null ? (tipo === 'elegir' ? { minimo: 1, maximo: 1 } : { minimo: 0, maximo: Math.max(x.maximo, 3) }) : {}),
  }))
  const agregarOpcion = () => { setG(x => ({ ...x, opciones: [...x.opciones, { id: null, nombre: '', nombreEn: null, precio: 0, agotado: false }] })); setPrecios(p => [...p, '']) }
  const cambiarOpcion = (i: number, c: Partial<GrupoOpciones['opciones'][number]>) => setG(x => ({ ...x, opciones: x.opciones.map((o, j) => (j === i ? { ...o, ...c } : o)) }))
  const sacarOpcion = (i: number) => { setG(x => ({ ...x, opciones: x.opciones.filter((_, j) => j !== i) })); setPrecios(p => p.filter((_, j) => j !== i)) }
  const moverOpcion = (i: number, d: -1 | 1) => {
    const j = i + d
    if (j < 0 || j >= g.opciones.length) return
    const cambiar = <T,>(a: T[]) => { const b = [...a]; [b[i], b[j]] = [b[j], b[i]]; return b }
    setG(x => ({ ...x, opciones: cambiar(x.opciones) })); setPrecios(cambiar)
  }

  const guardar = async () => {
    setIntento(true)
    if (error) return
    setGuardando(true)
    try {
      const id = await guardarGrupo(conPrecios, conPlatos ? platos ?? undefined : undefined)
      toast.success(grupo ? 'Grupo guardado.' : 'Grupo creado.')
      republicarCarta()
      onGuardado(id)
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar el grupo.') } finally { setGuardando(false) }
  }
  const borrar = async () => {
    if (!grupo) return
    if (!window.confirm(`¿Borrar «${grupo.nombre}»? Se saca de ${grupo.platos === 1 ? '1 plato' : `${grupo.platos} platos`}.`)) return
    try { await borrarGrupo(grupo.id); toast.success('Grupo borrado.'); republicarCarta(); onGuardado(grupo.id) } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo borrar.') }
  }

  const platosPosibles = useMemo(() => productos.filter(p => p.activo && (p.tipo === 'simple' || p.tipo === 'conjunto')), [productos])
  const encontrados = useMemo(() => {
    const q = buscar.trim().toLowerCase()
    if (q.length < 2) return []
    return platosPosibles.filter(p => p.nombre.toLowerCase().includes(q) && !platos?.includes(p.id)).slice(0, 8)
  }, [buscar, platosPosibles, platos])
  const tipo = TIPOS_GRUPO.find(t => t.id === g.tipo)!

  return createPortal(
    <Dialogo abierto titulo={grupo ? `Editar «${grupo.nombre}»` : 'Nuevo grupo de opciones'} onCerrar={onCerrar} ancho="w-[640px]"
      acciones={<>
        {grupo && <Boton className="mr-auto text-error" onClick={() => void borrar()} {...ed}><Trash2 size={15} aria-hidden="true" />Borrar</Boton>}
        <Boton onClick={onCerrar} disabled={guardando}>Cancelar</Boton>
        <Boton principal onClick={() => void guardar()} disabled={guardando} {...ed}>{guardando ? 'Guardando…' : 'Guardar'}</Boton>
      </>}>
      <div className="flex flex-col gap-4 pb-1">
        <label className="flex flex-col gap-1.5">
          <span className="text-[12px] text-texto-2">Nombre</span>
          <input autoFocus value={g.nombre} maxLength={40} onChange={e => setG(x => ({ ...x, nombre: e.target.value }))} placeholder="Punto, Guarnición, Agregados, Sacale…" className={campo} />
          <span className="text-[12px] text-texto-3">Es lo que lee el cliente arriba de las opciones, en la carta y al pedir.</span>
        </label>
        <div className="flex flex-col gap-1.5">
          <span className="text-[12px] text-texto-2">Tipo</span>
          <Segmentos opciones={TIPOS_GRUPO.map(t => [t.id, t.nombre] as [TipoGrupo, string])} valor={g.tipo} onCambiar={cambiarTipo} />
          <span className="text-[12px] text-texto-3">{tipo.ayuda}</span>
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <span className="flex flex-1 items-center justify-between gap-3">
            <span className="flex flex-col gap-0.5">
              <b className="text-[13.5px] font-semibold">Obligatorio</b>
              <span className="text-[12px] text-texto-2">{g.minimo >= 1 ? 'Hay que elegir al menos una para pedir el plato.' : 'El cliente puede no elegir ninguna.'}</span>
            </span>
            <Interruptor etiqueta="Obligatorio" activo={g.minimo >= 1} onCambiar={v => setG(x => ({ ...x, minimo: v ? 1 : 0, maximo: Math.max(x.maximo, v ? 1 : x.maximo) }))} />
          </span>
          <span className="flex items-center gap-3">
            <span className="flex flex-col gap-0.5">
              <b className="text-[13.5px] font-semibold">Hasta</b>
              <span className="text-[12px] text-texto-2">Cuántas se pueden elegir.</span>
            </span>
            <span className="inline-flex h-10 items-center rounded-[12px] border border-borde-fuerte bg-superficie">
              <button type="button" aria-label="Una menos" disabled={g.maximo <= Math.max(1, g.minimo)} onClick={() => setG(x => ({ ...x, maximo: x.maximo - 1 }))} className="h-9 w-9 text-[17px] font-bold disabled:opacity-40">−</button>
              <span className="min-w-[26px] text-center font-mono text-[15px] font-bold">{g.maximo}</span>
              <button type="button" aria-label="Una más" disabled={g.maximo >= 20} onClick={() => setG(x => ({ ...x, maximo: x.maximo + 1 }))} className="h-9 w-9 text-[17px] font-bold disabled:opacity-40">+</button>
            </span>
          </span>
        </div>

        <div className="flex flex-col gap-2" data-ayuda="opciones-lista">
          <span className="font-mono text-etiqueta uppercase text-texto-3">Opciones</span>
          {g.opciones.length === 0 && <span className="text-[13px] text-texto-2">Sin opciones todavía.</span>}
          {g.opciones.map((o, i) => (
            <div key={i} className="flex items-center gap-2">
              <input value={o.nombre} maxLength={60} aria-label={`Opción ${i + 1}`} placeholder={g.tipo === 'sacar' ? 'Sin cebolla' : g.tipo === 'agregar' ? 'Queso' : 'A punto'}
                onChange={e => cambiarOpcion(i, { nombre: e.target.value })} className={cn(campo, 'flex-1')} />
              {g.tipo !== 'sacar' && (
                <span className="flex items-center gap-1">
                  <span className="text-[13px] text-texto-3">+$</span>
                  <input value={precios[i] ?? ''} inputMode="decimal" aria-label={`Precio de la opción ${i + 1}`} placeholder="0"
                    onChange={e => setPrecios(p => p.map((x, j) => (j === i ? e.target.value.replace(/[^0-9,.-]/g, '') : x)))}
                    className={cn(campo, 'w-24 text-right font-mono')} />
                </span>
              )}
              <label className="flex items-center gap-1.5 whitespace-nowrap text-[12.5px] text-texto-2">
                <input type="checkbox" checked={o.agotado} onChange={e => cambiarOpcion(i, { agotado: e.target.checked })} className="h-4 w-4 accent-acento" />Agotado
              </label>
              <button type="button" aria-label="Subir" disabled={i === 0} onClick={() => moverOpcion(i, -1)} className="rounded-control p-1.5 text-texto-3 hover:bg-superficie-suave disabled:opacity-30"><ArrowUp size={15} /></button>
              <button type="button" aria-label="Bajar" disabled={i === g.opciones.length - 1} onClick={() => moverOpcion(i, 1)} className="rounded-control p-1.5 text-texto-3 hover:bg-superficie-suave disabled:opacity-30"><ArrowDown size={15} /></button>
              <button type="button" aria-label={`Sacar ${o.nombre || 'la opción'}`} onClick={() => sacarOpcion(i)} className="rounded-control p-1.5 text-texto-3 hover:bg-superficie-suave hover:text-error"><X size={15} /></button>
            </div>
          ))}
          <button type="button" onClick={agregarOpcion} className="flex items-center gap-1.5 self-start text-[13px] font-semibold text-acento-texto hover:underline">
            <Plus size={15} aria-hidden="true" />Agregar opción
          </button>
          <span className="text-[12px] text-texto-3">{g.tipo === 'sacar' ? 'Lo que se saca no cambia el precio.' : 'El precio se suma al del plato (0 = sin cargo). «Agotado» la muestra tachada en la carta.'}</span>
        </div>

        {conPlatos && (
          <div className="flex flex-col gap-2" data-ayuda="opciones-platos">
            <span className="font-mono text-etiqueta uppercase text-texto-3">En qué platos se usa</span>
            {platos === null ? <span className="text-[13px] text-texto-2">Cargando…</span> : (
              <>
                <div className="flex flex-wrap gap-1.5">
                  {platos.length === 0 && <span className="text-[13px] text-texto-2">En ninguno todavía. Buscá los platos abajo.</span>}
                  {platos.map(id => {
                    const p = productos.find(x => x.id === id)
                    return (
                      <span key={id} className="flex items-center gap-1 rounded-pastilla bg-superficie-suave py-1 pl-3 pr-1 text-[12.5px]">
                        {p?.nombre ?? `Producto ${id}`}
                        <button type="button" aria-label={`Quitar ${p?.nombre ?? 'el plato'}`} onClick={() => setPlatos(ps => ps?.filter(x => x !== id) ?? null)} className="rounded-pastilla p-0.5 text-texto-3 hover:text-texto"><X size={13} /></button>
                      </span>
                    )
                  })}
                </div>
                <label className="flex h-10 items-center gap-2 rounded-control border border-borde-fuerte bg-superficie px-3">
                  <Search size={15} className="text-texto-3" aria-hidden="true" />
                  <input value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="Buscá un plato para sumarlo" aria-label="Buscar un plato" className="min-w-0 flex-1 bg-transparent text-cuerpo outline-none" />
                </label>
                {encontrados.length > 0 && (
                  <div className="flex flex-col rounded-control border border-borde">
                    {encontrados.map(p => (
                      <button key={p.id} type="button" onClick={() => { setPlatos(ps => [...(ps ?? []), p.id]); setBuscar('') }}
                        className="flex items-center gap-2 border-b border-borde px-3 py-2 text-left text-[13px] last:border-0 hover:bg-fondo">
                        <Plus size={14} className="text-texto-3" aria-hidden="true" /><span className="flex-1">{p.nombre}</span>
                        <span className="font-mono text-[12px] text-texto-2">{pesos(p.precio)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}
        {intento && error && <span role="alert" className="rounded-control bg-acento-suave px-3 py-2 text-[13px] text-acento-texto">{error}</span>}
      </div>
    </Dialogo>,
    document.body,
  )
}
