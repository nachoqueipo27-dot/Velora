import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, ExternalLink, ImageOff, X } from 'lucide-react'
import { cn } from '../../lib/utils'
import { formatearPesos } from '../../lib/dinero'
import { toast } from '../../store/toastStore'
import { useEdicion, puede } from '../../lib/permisos'
import { useNavigationStore } from '../../store/navigationStore'
import { useInventarioStore } from '../../store/inventarioStore'
import { ponerGuardiaSalida } from '../../lib/salida'
import {
  guardarCambiosCarta, listarCarta, listarOpcionesCarta, marcarOpcionAgotada, marcarPlatoAgotado, marcarSugerido, moverSugerido,
  type CategoriaCarta, type OpcionCarta, type PlatoCarta,
} from '../../lib/gastronomia/carta'
import { leerGuardadoCarta, publicadaHace, textoTurno, useCartaOnline, type Turno } from '../../lib/gastronomia/cartaOnline'
import { Boton, campo } from '../../components/ui/kit'
import { Chip, Interruptor } from '../configuracion/catalogo/comunes'

// Gastronomía → Carta (54): la pantalla de todos los días. Por categoría: si está en la carta y en
// qué turnos; sus platos con En la carta, Agotado y Sugerido hoy (con su orden), los nombres en
// inglés (solo con «Carta en inglés») y el link a la ficha. Arriba, las opciones agotadas hoy y las
// sugerencias del día. Agotado y Sugerido se guardan y publican solos (a los 3 s); lo demás, con
// Guardar. Sin diseño propio: sigue el estilo de las listas de Configuración (Tarjeta + filas).

type Edicion = Record<number, { enCarta: boolean; turnos: string[] }>
type EdicionPlato = Record<number, { enCarta: boolean; nombreEn: string; descripcionEn: string }>

const fotoDe = (p: PlatoCarta) => p.imagen

export const Carta = () => {
  const ed = useEdicion('gastronomia')
  const soloVer = 'disabled' in ed
  const { activa, publicadoEn, ingles, error } = useCartaOnline()
  const [cats, setCats] = useState<CategoriaCarta[] | null>(null)
  const [opciones, setOpciones] = useState<OpcionCarta[]>([])
  const [turnos, setTurnos] = useState<Turno[]>([])
  const [porHorario, setPorHorario] = useState(false)
  const [conIngles, setConIngles] = useState(false)
  const [edCat, setEdCat] = useState<Edicion>({})
  const [edPlato, setEdPlato] = useState<EdicionPlato>({})
  const [abiertasIngles, setAbiertasIngles] = useState<Set<number>>(new Set())
  const [verFuera, setVerFuera] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [, setTic] = useState(0)

  const cargar = useCallback(async () => {
    const [c, o, g] = await Promise.all([listarCarta(), listarOpcionesCarta(), leerGuardadoCarta()])
    setCats(c); setOpciones(o)
    setTurnos(g.turnos); setPorHorario(g.porHorario)
    setConIngles(!!g.local?.carta_config.pedidos.ingles)
    setEdCat({}); setEdPlato({})
  }, [])
  useEffect(() => {
    void cargar().catch(e => { console.error('carta', e); toast.error('No se pudo abrir la carta.') })
    const t = setInterval(() => setTic(x => x + 1), 30_000) // "Publicada hace X"
    return () => clearInterval(t)
  }, [cargar])
  useEffect(() => { if (ingles) setConIngles(true) }, [ingles])

  const hayCambios = Object.keys(edCat).length > 0 || Object.keys(edPlato).length > 0
  const cambiosRef = useRef(false)
  cambiosRef.current = hayCambios
  useEffect(() => ponerGuardiaSalida(() => !cambiosRef.current || window.confirm('La carta tiene cambios sin guardar. ¿Salir igual? Se pierden.')), [])

  // Lo que se ve: lo guardado con los cambios de la pantalla encima.
  const vista = useMemo(() => (cats ?? []).map(c => ({
    ...c, ...(edCat[c.id] ?? {}),
    platos: c.platos.map(p => ({ ...p, ...(edPlato[p.id] ?? {}) })),
  })), [cats, edCat, edPlato])
  const enCarta = vista.filter(c => c.enCarta)
  const fuera = vista.filter(c => !c.enCarta)
  const sugeridos = useMemo(() => enCarta.flatMap(c => c.platos).filter(p => p.sugerido != null).sort((a, b) => a.sugerido! - b.sugerido!), [enCarta])
  const platosEnCarta = enCarta.reduce((n, c) => n + c.platos.filter(p => p.enCarta).length, 0)
  const agotados = enCarta.reduce((n, c) => n + c.platos.filter(p => p.enCarta && p.agotado).length, 0)

  const cambiarCat = (c: CategoriaCarta, cambio: Partial<{ enCarta: boolean; turnos: string[] }>) => setEdCat(e => {
    const base = cats!.find(x => x.id === c.id)!
    const nuevo = { ...(e[c.id] ?? { enCarta: base.enCarta, turnos: base.turnos }), ...cambio }
    const igual = nuevo.enCarta === base.enCarta && JSON.stringify(nuevo.turnos) === JSON.stringify(base.turnos)
    const { [c.id]: _, ...resto } = e
    return igual ? resto : { ...resto, [c.id]: nuevo }
  })
  const cambiarPlato = (p: PlatoCarta, cambio: Partial<{ enCarta: boolean; nombreEn: string; descripcionEn: string }>) => setEdPlato(e => {
    const base = cats!.flatMap(c => c.platos).find(x => x.id === p.id)!
    const nuevo = { ...(e[p.id] ?? { enCarta: base.enCarta, nombreEn: base.nombreEn, descripcionEn: base.descripcionEn }), ...cambio }
    const igual = nuevo.enCarta === base.enCarta && nuevo.nombreEn === base.nombreEn && nuevo.descripcionEn === base.descripcionEn
    const { [p.id]: _, ...resto } = e
    return igual ? resto : { ...resto, [p.id]: nuevo }
  })

  const guardar = async () => {
    setGuardando(true)
    try {
      await guardarCambiosCarta({
        categorias: Object.entries(edCat).map(([id, v]) => ({ id: Number(id), ...v })),
        platos: Object.entries(edPlato).map(([id, v]) => ({ id: Number(id), ...v })),
      })
      await cargar()
      toast.success(activa ? 'Carta guardada: se publica en unos segundos' : 'Carta guardada')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar la carta.') }
    finally { setGuardando(false) }
  }

  /** Agotado y sugerido: se guardan ya (y se publican solos a los 3 s). */
  const enVivo = async (f: () => Promise<void>) => {
    try { await f(); const [c, o] = await Promise.all([listarCarta(), listarOpcionesCarta()]); setCats(c); setOpciones(o) }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar.') }
  }

  const abrirFicha = async (id: number) => {
    if (!puede('inventario', 'ver')) { toast.error('Tu rol no puede ver la ficha de los productos.'); return }
    const inv = useInventarioStore.getState()
    if (!inv.productos.length) await inv.cargarProductos()
    const prod = useInventarioStore.getState().productos.find(x => x.id === id)
    if (!prod) return
    useNavigationStore.getState().setModule('inventario')
    // Con cambios sin guardar, la guardia pudo frenar la salida: solo si se fue, se abre la ficha.
    if (useNavigationStore.getState().activeModule === 'inventario') useInventarioStore.getState().seleccionarProducto(prod)
  }

  if (!cats) return <p className="p-1 text-[13px] text-texto-2">Cargando la carta…</p>

  const filaPlato = (p: PlatoCarta) => {
    const abierto = abiertasIngles.has(p.id)
    return (
      <div key={p.id} className="flex flex-col border-t border-borde py-2.5 first:border-0">
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-[10px] bg-superficie-suave text-texto-3">
            {fotoDe(p) ? <img src={fotoDe(p)!} alt="" className="h-full w-full object-cover" /> : <ImageOff size={16} aria-hidden="true" />}
          </span>
          <span className={cn('flex min-w-[160px] flex-1 flex-col gap-0.5', !p.enCarta && 'opacity-55')}>
            <b className="text-[14px] font-semibold">{p.nombre}</b>
            <span className="font-mono text-[12.5px] text-texto-2">{formatearPesos(p.precio, { sinCentavosSiCero: true })}{p.nombreEn && conIngles ? ` · ${p.nombreEn}` : ''}</span>
          </span>
          <label className="flex items-center gap-2 text-[12.5px] font-semibold">
            <Interruptor activo={p.enCarta} etiqueta={`${p.nombre} en la carta`} disabled={soloVer} onCambiar={v => cambiarPlato(p, { enCarta: v })} />En la carta
          </label>
          <label className="flex items-center gap-2 text-[12.5px] font-semibold">
            <Interruptor activo={p.agotado} etiqueta={`${p.nombre} agotado`} disabled={soloVer || !p.enCarta} onCambiar={v => void enVivo(() => marcarPlatoAgotado(p.id, v))} />Agotado
          </label>
          <span className="flex items-center gap-2 text-[12.5px] font-semibold">
            <Interruptor activo={p.sugerido != null} etiqueta={`${p.nombre} sugerido hoy`} disabled={soloVer || !p.enCarta} onCambiar={v => void enVivo(() => marcarSugerido(p.id, v))} />
            Sugerido hoy{p.sugerido != null && <span className="font-mono text-texto-2">#{p.sugerido}</span>}
          </span>
          {conIngles && (
            <button type="button" onClick={() => setAbiertasIngles(s => { const n = new Set(s); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n })}
              aria-expanded={abierto} className="flex min-h-9 items-center gap-1 rounded-control px-2 text-[12.5px] font-semibold text-texto-2 hover:bg-superficie-suave hover:text-texto">
              {abierto ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}Inglés
            </button>
          )}
          <button type="button" onClick={() => void abrirFicha(p.id)} title="Sector, opciones y etiquetas de dieta"
            className="flex min-h-9 items-center gap-1 rounded-control px-2 text-[12.5px] font-semibold text-acento-texto hover:underline">
            Ficha<ExternalLink size={13} aria-hidden="true" />
          </button>
        </div>
        {conIngles && abierto && (
          <div className="mt-2 grid gap-2 pl-14 md:grid-cols-[1fr_2fr]">
            <input value={p.nombreEn} onChange={e => cambiarPlato(p, { nombreEn: e.target.value })} maxLength={120} disabled={soloVer}
              placeholder="Name in English" aria-label={`Nombre en inglés de ${p.nombre}`} className={cn(campo, 'h-9')} />
            <input value={p.descripcionEn} onChange={e => cambiarPlato(p, { descripcionEn: e.target.value })} maxLength={1000} disabled={soloVer}
              placeholder="Description (optional)" aria-label={`Descripción en inglés de ${p.nombre}`} className={cn(campo, 'h-9')} />
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-[18px]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="flex flex-col gap-0.5">
          <span className="text-[13px] text-texto-2">
            {platosEnCarta} plato{platosEnCarta === 1 ? '' : 's'} en la carta · {agotados} agotado{agotados === 1 ? '' : 's'} · {sugeridos.length} sugerido{sugeridos.length === 1 ? '' : 's'} hoy
          </span>
          <span className={cn('text-[12.5px]', activa ? 'text-texto-2' : 'text-alerta')}>
            {activa ? `${publicadaHace(publicadoEn)}. Agotado y Sugerido hoy se publican solos en unos segundos.` : 'La carta online está apagada: se prende en Configuración → Gastronomía → Carta online.'}
          </span>
          {activa && error && <span role="alert" className="text-[12.5px] text-error">{error}</span>}
        </span>
        <span className="flex items-center gap-2.5">
          {!activa && <Boton onClick={() => useNavigationStore.getState().pedir({ modulo: 'configuracion', seccion: 'carta-online' })}>Ir a Carta online</Boton>}
          <Boton principal={hayCambios} disabled={!hayCambios || guardando || soloVer} onClick={() => void guardar()}
            className={cn(!hayCambios && !guardando && 'border-ok/30 bg-ok-suave text-ok disabled:cursor-default disabled:opacity-100')} {...ed}>
            {guardando ? 'Guardando…' : hayCambios ? 'Guardar cambios' : 'Guardado'}
          </Boton>
        </span>
      </div>

      <div className="grid items-start gap-[18px] lg:grid-cols-2">
        <section data-ayuda="carta-agotadas" className="flex flex-col gap-2 rounded-[18px] border border-borde bg-superficie p-[22px]">
          <b className="text-[16px]">Opciones agotadas hoy</b>
          <span className="text-[12.5px] text-texto-2">Las opciones de los platos («Papas fritas», «Al punto»). Tocá una para marcarla agotada: en la carta se ve, pero no se puede elegir. No se borra sola.</span>
          {!opciones.length
            ? <span className="text-[13px] text-texto-2">Ningún plato de la carta tiene opciones. Se cargan en Configuración → Gastronomía → Opciones de los platos.</span>
            : (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {opciones.map(o => (
                  <Chip key={o.id} activo={o.agotado} disabled={soloVer} onClick={() => void enVivo(() => marcarOpcionAgotada(o.id, !o.agotado))}>
                    {o.agotado && '✕ '}{o.nombre} <span className="font-normal opacity-70">· {o.grupo}</span>
                  </Chip>
                ))}
              </div>
            )}
        </section>

        <section data-ayuda="carta-sugeridos" className="flex flex-col gap-2 rounded-[18px] border border-borde bg-superficie p-[22px]">
          <b className="text-[16px]">Sugerencias del día</b>
          <span className="text-[12.5px] text-texto-2">Van arriba de la carta, en este orden. Se borran solas a las 5 de la mañana.</span>
          {!sugeridos.length
            ? <span className="text-[13px] text-texto-2">Ninguna. Prendé «Sugerido hoy» en los platos de abajo.</span>
            : sugeridos.map((p, i) => (
              <div key={p.id} className="flex items-center gap-2 border-t border-borde py-1.5 first:border-0">
                <span className="w-6 font-mono text-[12px] text-texto-3">{i + 1}</span>
                <span className="flex-1 truncate text-[13.5px]">{p.nombre}</span>
                <button type="button" disabled={soloVer || i === 0} onClick={() => void enVivo(() => moverSugerido(p.id, -1))} aria-label={`Subir ${p.nombre}`}
                  className="flex h-8 w-8 items-center justify-center rounded-control text-texto-2 hover:bg-superficie-suave disabled:opacity-30"><ArrowUp size={15} /></button>
                <button type="button" disabled={soloVer || i === sugeridos.length - 1} onClick={() => void enVivo(() => moverSugerido(p.id, 1))} aria-label={`Bajar ${p.nombre}`}
                  className="flex h-8 w-8 items-center justify-center rounded-control text-texto-2 hover:bg-superficie-suave disabled:opacity-30"><ArrowDown size={15} /></button>
                <button type="button" disabled={soloVer} onClick={() => void enVivo(() => marcarSugerido(p.id, false))} aria-label={`Sacar ${p.nombre} de las sugerencias`}
                  className="flex h-8 w-8 items-center justify-center rounded-control text-texto-3 hover:bg-superficie-suave hover:text-texto disabled:opacity-30"><X size={15} /></button>
              </div>
            ))}
        </section>
      </div>

      <div data-ayuda="carta-categorias" className="flex flex-col gap-[18px]">
        {!enCarta.length && (
          <div className="rounded-[18px] border border-dashed border-borde-fuerte bg-superficie px-[22px] py-5 text-[13.5px] text-texto-2">
            Todavía no hay categorías en la carta. Prendé «En la carta» en las de abajo (Entradas, Principales, Bebidas…) y tocá Guardar.
          </div>
        )}
        {enCarta.map(c => (
          <section key={c.id} className="flex flex-col rounded-[18px] border border-borde bg-superficie p-[22px]">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-2">
              <span className="flex items-baseline gap-2">
                <b className="text-[16px]">{c.nombre}</b>
                <span className="text-[12.5px] text-texto-2">{c.platos.filter(p => p.enCarta).length} de {c.platos.length} en la carta</span>
              </span>
              <label className="flex items-center gap-2 text-[12.5px] font-semibold">
                <Interruptor activo etiqueta={`${c.nombre} en la carta`} disabled={soloVer} onCambiar={v => cambiarCat(c, { enCarta: v })} />En la carta
              </label>
            </div>
            {porHorario && turnos.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pb-2.5">
                <span className="mr-1 text-[12.5px] text-texto-2">Se ofrece:</span>
                <Chip activo={!c.turnos.length} disabled={soloVer} onClick={() => cambiarCat(c, { turnos: [] })}>Siempre</Chip>
                {turnos.map(t => {
                  const on = c.turnos.includes(t.nombre)
                  return (
                    <span key={t.nombre} title={textoTurno(t)}>
                      <Chip activo={on} disabled={soloVer} onClick={() => cambiarCat(c, { turnos: on ? c.turnos.filter(x => x !== t.nombre) : [...c.turnos, t.nombre] })}>{t.nombre}</Chip>
                    </span>
                  )
                })}
              </div>
            )}
            {!c.platos.length
              ? <span className="border-t border-borde pt-2.5 text-[13px] text-texto-2">Esta categoría no tiene productos. Se cargan en Productos y precios.</span>
              : <div className="border-t border-borde">{c.platos.map(filaPlato)}</div>}
          </section>
        ))}

        {fuera.length > 0 && (
          <section className="flex flex-col rounded-[18px] border border-borde bg-superficie p-[22px]">
            <button type="button" onClick={() => setVerFuera(v => !v)} aria-expanded={verFuera} className="flex items-center gap-2 text-left">
              {verFuera ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
              <b className="text-[15px]">Categorías que no están en la carta</b>
              <span className="text-[12.5px] text-texto-2">· {fuera.length}</span>
            </button>
            {verFuera && (
              <div className="mt-2">
                {fuera.map(c => (
                  <div key={c.id} className="flex items-center justify-between gap-3 border-t border-borde py-2.5">
                    <span className="text-[13.5px]">{c.nombre} <span className="text-texto-3">· {c.platos.length} producto{c.platos.length === 1 ? '' : 's'}</span></span>
                    <Interruptor activo={false} etiqueta={`${c.nombre} en la carta`} disabled={soloVer} onCambiar={v => cambiarCat(c, { enCarta: v })} />
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  )
}
