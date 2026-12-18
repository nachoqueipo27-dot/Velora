import { useState } from 'react'
import { ArrowUp, X } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { toast } from '../../../store/toastStore'
import {
  borrarGrupo, conOpciones, conRegla, esObligatorio, esVarios, guardarGrupo, limpiarGrupo, validarGrupo,
  type GrupoListado, type GrupoOpciones, type OpcionPlato,
} from '../../../lib/gastronomia/opciones'
import { textoRegla, textoUsos, type PlatoEditor } from '../../../lib/gastronomia/editorCarta'
import { BotonChico, CampoPesos, entrada, Llave, pesos, rotulo } from './piezas'

// Panel del plato → Opciones: lo que el cliente elige al pedir. Un grupo («Punto de la carne») se usa en
// muchos platos; se crea y se cambia acá mismo. Tocar una opción la marca agotada hoy, en todos los platos.

const GRUPO_NUEVO: GrupoOpciones = { id: null, nombre: '', nombreEn: null, tipo: 'agregar', minimo: 0, maximo: 2, opciones: [] }
const OPCION_NUEVA: OpcionPlato = { id: null, nombre: '', nombreEn: null, precio: 0, agotado: false }

/** "Varios · opcional" y, si tiene un tope, "hasta 2". */
const regla = (g: GrupoOpciones) => textoRegla(esVarios(g), esObligatorio(g)) + (esVarios(g) && g.maximo < g.opciones.length ? ` · hasta ${g.maximo}` : '')
const resumen = (g: GrupoOpciones) => g.opciones.map(o => o.nombre + (o.precio ? ` +${pesos(o.precio)}` : '')).join(' · ') || 'Sin opciones'

export const OpcionesPlato = ({ plato, grupos, ingles, soloVer, sinEditar, onGrupos, onAgotada, onGrupoGuardado }: {
  plato: PlatoEditor; grupos: GrupoListado[]; ingles: boolean
  /** Sin permiso de Gastronomía. */
  soloVer: boolean
  /** Sin permiso para cambiar platos (Inventario): qué decir. */
  sinEditar?: string
  onGrupos: (ids: number[]) => void; onAgotada: (o: OpcionPlato) => void
  /** Se guardó, se creó o se borró un grupo: `usar` = el id del nuevo, para ponerlo en este plato. */
  onGrupoGuardado: (usar?: number) => Promise<void>
}) => {
  const [viendo, setViendo] = useState<'nuevo' | 'elegir' | number | null>(null)
  const suyos = plato.grupos.map(id => grupos.find(g => g.id === id)).filter((g): g is GrupoListado => !!g)
  const libres = grupos.filter(g => !plato.grupos.includes(g.id))
  const bloqueado = !!sinEditar

  return (
    <div className="flex flex-col gap-2.5" data-ayuda="plato-opciones">
      <div className="flex items-baseline justify-between gap-2">
        <b className="text-[15px]">Opciones</b>
        <span className="text-[12px] text-texto-3">Lo que el cliente elige al pedir</span>
      </div>

      {suyos.map((g, i) => viendo === g.id
        ? <FormGrupo key={g.id} grupo={g} ingles={ingles} onCerrar={() => setViendo(null)} onHecho={async () => { await onGrupoGuardado(); setViendo(null) }} />
        : (
          <div key={g.id} className="flex flex-col gap-2 rounded-tarjeta border border-borde px-3.5 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <b className="text-[14px]">{g.nombre}</b>
              <span className={cn('rounded-pastilla px-[9px] py-[3px] text-[11.5px] font-semibold', esObligatorio(g) ? 'bg-acento-suave text-acento-texto' : 'bg-superficie-suave text-texto-2')}>{regla(g)}</span>
              <span className="flex-1 text-[12px] text-texto-3">{textoUsos(g.platos)}</span>
              {i > 0 && (
                <BotonChico className="px-2" disabled={bloqueado} title={sinEditar ?? 'Mostrarlo antes'} aria-label={`Mostrar antes ${g.nombre}`}
                  onClick={() => { const l = suyos.map(x => x.id); [l[i - 1], l[i]] = [l[i], l[i - 1]]; onGrupos(l) }}><ArrowUp size={13} /></BotonChico>
              )}
              <BotonChico disabled={bloqueado || viendo !== null} title={sinEditar} onClick={() => setViendo(g.id)}>Editar</BotonChico>
              <BotonChico disabled={bloqueado} title={sinEditar} onClick={() => onGrupos(plato.grupos.filter(x => x !== g.id))}>Quitar de este plato</BotonChico>
            </div>
            <span className="flex flex-wrap gap-1.5">
              {g.opciones.map(o => (
                <button key={o.id} type="button" aria-pressed={o.agotado} disabled={soloVer || g.tipo === 'sacar'} onClick={() => onAgotada(o)}
                  title={g.tipo === 'sacar' ? undefined : o.agotado ? 'Está agotada hoy. Tocá para volver a ofrecerla.' : 'Tocá para marcarla agotada hoy'}
                  className={cn('rounded-[8px] px-2.5 py-[5px] text-[13px] disabled:cursor-default', o.agotado ? 'bg-error/10 text-error line-through' : 'bg-superficie-suave text-texto enabled:hover:bg-borde')}>
                  {o.nombre}{o.precio ? <span className="font-mono text-[12px]">{`  +${pesos(o.precio)}`}</span> : ''}
                </button>
              ))}
              {!g.opciones.length && <span className="text-[13px] text-texto-3">Sin opciones todavía.</span>}
            </span>
          </div>
        ))}
      {suyos.some(g => g.tipo !== 'sacar' && g.opciones.length > 0) && <span className="text-[12px] text-texto-3">Tocá una opción para marcarla agotada hoy, en todos los platos que la usan. Se publica sola.</span>}

      {viendo === 'nuevo' && <FormGrupo grupo={null} ingles={ingles} onCerrar={() => setViendo(null)} onHecho={async id => { await onGrupoGuardado(id); setViendo(null) }} />}

      {viendo === 'elegir' && (
        <div className="flex flex-col rounded-tarjeta border border-borde p-1.5">
          <span className="flex items-center justify-between px-2 py-1.5 text-[12px] text-texto-3">Grupos que ya tenés
            <button type="button" aria-label="Cerrar la lista de grupos" onClick={() => setViendo(null)} className="rounded-control p-1 hover:bg-superficie-suave hover:text-texto"><X size={14} /></button>
          </span>
          {libres.map(g => (
            <button key={g.id} type="button" onClick={() => { setViendo(null); onGrupos([...plato.grupos, g.id]) }}
              className="flex min-h-11 items-center gap-2.5 rounded-control px-2.5 text-left hover:bg-superficie-suave">
              <b className="whitespace-nowrap text-[13.5px] font-semibold">{g.nombre}</b>
              <span className="min-w-0 flex-1 truncate text-[12px] text-texto-3">{resumen(g)}</span>
              <span className="whitespace-nowrap text-[12px] text-texto-3">{textoUsos(g.platos)}</span>
            </button>
          ))}
          {!libres.length && <span className="px-2.5 pb-2 text-[13px] text-texto-2">{grupos.length ? 'Este plato ya usa todos tus grupos.' : 'Todavía no hay ninguno. Creá el primero, por ejemplo «Punto de la carne».'}</span>}
        </div>
      )}

      {viendo === null && (
        <span className="flex flex-wrap gap-2">
          <BotonChico className="min-h-10 rounded-control px-3.5 text-[13px]" disabled={bloqueado} title={sinEditar} onClick={() => setViendo('elegir')}>+ Usar un grupo que ya tenés</BotonChico>
          <BotonChico className="min-h-10 rounded-control px-3.5 text-[13px]" disabled={bloqueado} title={sinEditar} onClick={() => setViendo('nuevo')}>+ Crear grupo</BotonChico>
        </span>
      )}
    </div>
  )
}

/** Crear un grupo o cambiar uno que ya está. */
const FormGrupo = ({ grupo, ingles, onCerrar, onHecho }: { grupo: GrupoListado | null; ingles: boolean; onCerrar: () => void; onHecho: (id: number) => Promise<void> }) => {
  const [g, setG] = useState<GrupoOpciones>(() => grupo
    ? { ...grupo, opciones: grupo.opciones.map(o => ({ ...o })) }
    : { ...GRUPO_NUEVO, opciones: [{ ...OPCION_NUEVA }, { ...OPCION_NUEVA }] })
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const varios = esVarios(g)
  const cambiar = (i: number, c: Partial<OpcionPlato>) => setG(x => ({ ...x, opciones: x.opciones.map((o, j) => (j === i ? { ...o, ...c } : o)) }))

  const guardar = async () => {
    const listo = limpiarGrupo(conOpciones(g, g.opciones.filter(o => o.nombre.trim())))
    const e = validarGrupo(listo) ?? (!listo.opciones.length ? 'Poné al menos una opción.' : null)
    if (e) { setError(e); return }
    setGuardando(true)
    try { await onHecho(await guardarGrupo(listo)) }
    catch (x) { setError(x instanceof Error ? x.message : 'No se pudo guardar el grupo.'); setGuardando(false) }
  }
  const borrar = async () => {
    if (!grupo || !window.confirm(`¿Borrar «${grupo.nombre}»? Se saca de ${grupo.platos === 1 ? '1 plato' : `${grupo.platos} platos`}.`)) return
    setGuardando(true)
    try { await borrarGrupo(grupo.id); toast.success('Grupo borrado.'); await onHecho(grupo.id) }
    catch (x) { setError(x instanceof Error ? x.message : 'No se pudo borrar el grupo.'); setGuardando(false) }
  }

  return (
    <div className="flex flex-col gap-2.5 rounded-tarjeta border-[1.5px] border-texto p-3.5" data-ayuda="plato-grupo">
      <b className="text-[14px]">{grupo ? 'Editar el grupo' : 'Grupo nuevo'}</b>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2.5">
        <label className={rotulo}>Nombre del grupo
          <input autoFocus value={g.nombre} maxLength={40} placeholder="Ej.: Agregados" onChange={e => setG(x => ({ ...x, nombre: e.target.value }))} className={cn(entrada, 'h-10 font-semibold')} />
        </label>
        <div role="group" aria-label="Cuántas se eligen" className="flex gap-0.5 rounded-control bg-superficie-suave p-[3px]">
          {([[false, 'Elegir 1'], [true, 'Varios']] as const).map(([v, t]) => (
            <button key={t} type="button" aria-pressed={varios === v} onClick={() => setG(x => conRegla(x, { varios: v }))}
              className={cn('min-h-[34px] rounded-[8px] px-3 text-[12.5px] font-semibold', varios === v ? 'bg-superficie text-texto shadow-sm' : 'text-texto-2 hover:text-texto')}>{t}</button>
          ))}
        </div>
      </div>
      {ingles && <input value={g.nombreEn ?? ''} maxLength={40} aria-label="Nombre del grupo en inglés" placeholder="Group name in English" onChange={e => setG(x => ({ ...x, nombreEn: e.target.value }))} className={cn(entrada, 'h-9')} />}
      <span className="flex items-center gap-2.5 text-[13.5px]">
        <Llave activo={esObligatorio(g)} etiqueta="Obligatorio" onCambiar={v => setG(x => conRegla(x, { obligatorio: v }))} />Obligatorio: no se puede pedir sin elegir
      </span>
      <div className="flex flex-col gap-1.5">
        {g.opciones.map((o, i) => (
          <div key={i} className="flex flex-col gap-1">
            <div className={cn('grid gap-2', g.tipo === 'sacar' ? 'grid-cols-[minmax(0,1fr)_28px]' : 'grid-cols-[minmax(0,1fr)_120px_28px]')}>
              <input value={o.nombre} maxLength={60} aria-label="Opción" placeholder="Opción" onChange={e => cambiar(i, { nombre: e.target.value })} className={cn(entrada, 'h-[38px] font-medium')} />
              {g.tipo !== 'sacar' && <CampoPesos valor={o.precio} signo="+$" alto="h-[38px]" etiqueta={`Precio extra de ${o.nombre || 'la opción'}`} onCambiar={c => cambiar(i, { precio: c })} />}
              <button type="button" aria-label={`Sacar ${o.nombre || 'la opción'}`} onClick={() => setG(x => conOpciones(x, x.opciones.filter((_, j) => j !== i)))}
                className="flex items-center justify-center rounded-control text-texto-3 hover:bg-superficie-suave hover:text-error"><X size={15} /></button>
            </div>
            {ingles && <input value={o.nombreEn ?? ''} maxLength={60} aria-label={`${o.nombre || 'Opción'} en inglés`} placeholder="Option in English" onChange={e => cambiar(i, { nombreEn: e.target.value })} className={cn(entrada, 'h-8 text-[13px]')} />}
          </div>
        ))}
        <button type="button" onClick={() => setG(x => conOpciones(x, [...x.opciones, { ...OPCION_NUEVA }]))} className="min-h-8 self-start rounded-[8px] px-2.5 text-[13px] font-semibold text-acento-texto hover:bg-superficie-suave">+ Otra opción</button>
      </div>
      {error && <span role="alert" className="rounded-control bg-acento-suave px-3 py-2 text-[12.5px] text-acento-texto">{error}</span>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {grupo
          ? <span className="text-[12px] text-texto-3">{grupo.platos > 1 ? `${textoUsos(grupo.platos)}: el cambio vale para todos. ` : ''}<button type="button" disabled={guardando} onClick={() => void borrar()} className="font-semibold text-error hover:underline">Borrar el grupo</button></span>
          : <span className="text-[12px] text-texto-3">Queda guardado para usarlo en otros platos.</span>}
        <span className="flex gap-1.5">
          <BotonChico className="min-h-[38px] rounded-control px-3.5 text-[13px]" disabled={guardando} onClick={onCerrar}>Cancelar</BotonChico>
          <button type="button" disabled={guardando} onClick={() => void guardar()} className="min-h-[38px] rounded-control bg-texto px-3.5 text-[13px] font-semibold text-superficie hover:opacity-90 disabled:opacity-50">{guardando ? 'Guardando…' : 'Guardar grupo'}</button>
        </span>
      </div>
    </div>
  )
}
