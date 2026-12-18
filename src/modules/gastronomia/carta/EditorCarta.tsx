import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import { Search, Smartphone } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { AYUDA_SOLO_VER, ErrorPermiso, useEdicion } from '../../../lib/permisos'
import { registrarActividad } from '../../../lib/registrarActividad'
import { sincronizarPronto } from '../../../sync/motor'
import { toast } from '../../../store/toastStore'
import { useNavigationStore } from '../../../store/navigationStore'
import { useInventarioStore } from '../../../store/inventarioStore'
import { useNegocioStore } from '../../../store/negocioStore'
import { marcarOpcionAgotada, marcarPlatoAgotado, marcarSugerido, ordenarSugeridos } from '../../../lib/gastronomia/carta'
import { HORARIOS_FIJOS, leerGuardadoCarta, publicadaHace, useCartaOnline, type GuardadoCarta } from '../../../lib/gastronomia/cartaOnline'
import { estadoBorrador, ponerInglesBorrador, publicarCarta } from '../../../lib/gastronomia/cartaPublicar'
import { ponerControlStock, ponerPorciones } from '../../../lib/gastronomia/porciones'
import {
  borrarPlato, cargarEjemplo, crearCategoria, crearPlato, descartarSiVacio, guardarCategoria, guardarPlato, leerEditor, leerFotosPlatos,
  ordenarCategorias, ordenarPlatos, ponerGruposPlato, textoHorario, TODO_EL_DIA,
  type CambioCategoria, type CambioPlato, type CategoriaEditor, type Editor, type PlatoEditor,
} from '../../../lib/gastronomia/editorCarta'
import { Boton, Dialogo } from '../../../components/ui/kit'
import { CartaVacia } from './CartaVacia'
import { Categorias, horariosPara } from './Categorias'
import { PanelPlato } from './PanelPlato'
import { Platos } from './Platos'
import { VistaPrevia, type LocalVista } from './VistaPrevia'
import { entrada, Llave, rotulo, simple } from './piezas'

// Gastronomía → Carta (61): el único lugar donde se arma la carta. Diseño: docs/diseno/CartaEditor.dc.html.
// Cada cambio se guarda solo en esta PC (el borrador) y sale en el QR al tocar «Publicar»; Agotado y
// Sugerido se publican solos. Los datos: lib/gastronomia/editorCarta.ts y cartaPublicar.ts.
//  - Lo que se escribe se ve en el momento y se guarda a los 400 ms (o al cerrar el plato o la pantalla).
//  - Todo lo que toca la base va en fila (`cola`), para que una lectura no pise lo que se está escribiendo.

/** Con menos ancho que esto (el de la ventana sin el menú), la vista previa pasa a ser un botón. */
const ANCHO_CON_VISTA = 1200
const SIN_PERMISO_PLATOS = 'Para crear o cambiar platos hace falta también el permiso de Productos y precios.'

const conCambio = (p: PlatoEditor, { foto, ...c }: CambioPlato): PlatoEditor =>
  ({ ...p, ...c, ...(foto !== undefined ? { conFoto: !!foto } : {}), ...(c.nombre?.trim() ? { sinNombre: false } : {}) })
const enPlatos = (ed: Editor, id: number, f: (p: PlatoEditor) => PlatoEditor): Editor =>
  ({ ...ed, categorias: ed.categorias.map(c => (c.platos.some(p => p.id === id) ? { ...c, platos: c.platos.map(p => (p.id === id ? f(p) : p)) } : c)) })
const enCategoria = (ed: Editor, id: number, c: Partial<CategoriaEditor>): Editor => ({ ...ed, categorias: ed.categorias.map(x => (x.id === id ? { ...x, ...c } : x)) })
const porIds = <T extends { id: number }>(l: T[], ids: number[]) => ids.map(i => l.find(x => x.id === i)).filter((x): x is T => !!x)

export const EditorCarta = ({ abrir, onAbierto }: { /** Entrar con este plato abierto (desde Inventario). */ abrir: number | null; onAbierto: () => void }) => {
  const soloVer = 'disabled' in useEdicion('gastronomia')
  const sinInventario = 'disabled' in useEdicion('inventario')
  const sinEditar = soloVer ? AYUDA_SOLO_VER : sinInventario ? SIN_PERMISO_PLATOS : undefined
  const { activa, error: errorPublicar } = useCartaOnline()
  const negocio = useNegocioStore(s => s.datos)

  const [ed, setEd] = useState<Editor | null>(null)
  const [guardado, setGuardado] = useState<GuardadoCarta | null>(null)
  const [estado, setEstado] = useState<{ en: string | null; cambios: number } | null>(null)
  const [sel, setSel] = useState<number | null>(null)
  const [abierto, setAbierto] = useState<number | null>(null)
  const [buscar, setBuscar] = useState('')
  const [fotos, setFotos] = useState<Map<number, string>>(new Map())
  const [vista, setVista] = useState(false)
  const [ocupado, setOcupado] = useState<'ejemplo' | 'publicar' | null>(null)
  const [aviso, setAviso] = useState<'apagada' | 'en_cero' | null>(null)
  const [errorNombre, setErrorNombre] = useState<{ id: number; texto: string } | null>(null)
  const errorNombreRef = useRef<string | null>(null)
  const [errorPlato, setErrorPlato] = useState(false)
  const [, setTic] = useState(0)

  const edRef = useRef<Editor | null>(null)
  edRef.current = ed
  const abiertoRef = useRef<number | null>(null)
  const vivo = useRef(true)

  // ── Guardar solo ──────────────────────────────────────────────────────────
  const cola = useRef<Promise<unknown>>(Promise.resolve())
  const platosPend = useRef(new Map<number, CambioPlato>())
  const catsPend = useRef(new Map<number, CambioCategoria>())
  const reloj = useRef<ReturnType<typeof setTimeout> | null>(null)
  const relojEstado = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** Platos cambiados desde que se abrió el panel (para anotarlo una sola vez) y los recién creados. */
  const tocados = useRef(new Set<number>()), nuevos = useRef(new Set<number>())

  const refrescarEstado = useCallback(() => {
    if (relojEstado.current) clearTimeout(relojEstado.current)
    relojEstado.current = setTimeout(() => {
      void estadoBorrador().then(e => { if (vivo.current) setEstado(e) }).catch(e => console.error('estado de la carta', e))
    }, 250)
  }, [])

  const enFila = useCallback(<T,>(f: () => Promise<T>): Promise<T> => {
    const p = cola.current.then(f)
    cola.current = p.catch(() => {})
    return p
  }, [])

  const leer = useCallback(async () => {
    const [e, g] = await Promise.all([leerEditor(), leerGuardadoCarta()])
    if (!vivo.current) return
    // Lo que se escribió mientras se leía y todavía no se guardó, queda encima.
    let r = e
    for (const [id, c] of platosPend.current) r = enPlatos(r, id, p => conCambio(p, c))
    for (const [id, c] of catsPend.current) r = enCategoria(r, id, c)
    setEd(r); setGuardado(g)
  }, [])

  /** Escribe ya lo que está esperando. */
  const vaciar = useCallback((): Promise<void> => {
    if (reloj.current) { clearTimeout(reloj.current); reloj.current = null }
    const ps = [...platosPend.current], cs = [...catsPend.current]
    platosPend.current.clear(); catsPend.current.clear()
    if (!ps.length && !cs.length) return cola.current.then(() => {})
    return enFila(async () => {
      for (const [id, c] of cs) {
        try { await guardarCategoria(id, c); if (c.nombre !== undefined) { errorNombreRef.current = null; setErrorNombre(null) } }
        catch (e) {
          const texto = e instanceof Error ? e.message : 'No se pudo guardar la categoría.'
          if (c.nombre !== undefined) { errorNombreRef.current = texto; setErrorNombre({ id, texto }) } else if (!(e instanceof ErrorPermiso)) toast.error(texto)
        }
      }
      let mal = false
      for (const [id, c] of ps) {
        try { await guardarPlato(id, c) }
        catch (e) { mal = true; console.error('guardar el plato', e); if (!(e instanceof ErrorPermiso)) toast.error('No se pudo guardar el plato. Probá de nuevo.') }
      }
      if (ps.length) setErrorPlato(mal)
      refrescarEstado()
    })
  }, [enFila, refrescarEstado])

  const programar = () => {
    if (reloj.current) clearTimeout(reloj.current)
    reloj.current = setTimeout(() => void vaciar(), 400)
  }
  const cambiarPlato = (id: number, c: CambioPlato) => {
    setEd(e => e && enPlatos(e, id, p => conCambio(p, c)))
    platosPend.current.set(id, { ...platosPend.current.get(id), ...c })
    tocados.current.add(id)
    programar()
  }
  const cambiarCategoria = (id: number, c: CambioCategoria) => {
    setEd(e => e && enCategoria(e, id, c))
    catsPend.current.set(id, { ...catsPend.current.get(id), ...c })
    programar()
  }

  /** Al salir del nombre de la categoría: si quedó vacío o repetido, vuelve el que tenía. */
  const dejarNombre = async (c: CategoriaEditor) => {
    await vaciar()
    const e = errorNombreRef.current
    if (!e && c.nombre.trim()) return
    if (e) toast.error(`${e} Quedó con el nombre de antes.`)
    errorNombreRef.current = null
    setErrorNombre(null)
    await enFila(leer).catch(x => console.error('carta', x))
  }

  /** Algo que se guarda en el momento: después se vuelve a leer todo. Devuelve si salió bien. */
  const hacer = useCallback(async <T,>(f: () => Promise<T>, siFalla: string): Promise<{ r: T } | null> => {
    await vaciar()
    try {
      const r = await enFila(async () => { const x = await f(); await leer(); return x })
      refrescarEstado()
      return { r }
    } catch (e) {
      console.error('carta', e)
      if (!(e instanceof ErrorPermiso)) toast.error(e instanceof Error && e.message ? e.message : siFalla)
      await enFila(leer).catch(() => {})
      return null
    }
  }, [enFila, leer, refrescarEstado, vaciar])

  // ── Entrar, salir y lo que cambia otra caja ───────────────────────────────
  const cerrarRef = useRef<() => void>(() => {})
  useEffect(() => {
    vivo.current = true
    enFila(leer).then(refrescarEstado).catch(e => { console.error('carta', e); toast.error('No se pudo abrir la carta.') })
    const t = setInterval(() => {
      setTic(x => x + 1) // "Publicada hace 3 min"
      refrescarEstado()
      if (abiertoRef.current === null) void enFila(leer).catch(e => console.error('carta', e))
    }, 20_000)
    return () => {
      clearInterval(t)
      if (abiertoRef.current !== null) cerrarRef.current(); else void vaciar()
      if (relojEstado.current) clearTimeout(relojEstado.current)
      vivo.current = false
    }
  }, [enFila, leer, refrescarEstado, vaciar])

  // El ancho de la pantalla (sin el menú).
  const raiz = useRef<HTMLDivElement>(null)
  const [chica, setChica] = useState(false)
  useEffect(() => {
    if (!raiz.current) return
    const ro = new ResizeObserver(([x]) => setChica(x.contentRect.width < ANCHO_CON_VISTA - 40))
    ro.observe(raiz.current)
    return () => ro.disconnect()
  }, [])

  // ── Lo que se ve ──────────────────────────────────────────────────────────
  const cats = useMemo(() => ed?.categorias ?? [], [ed])
  const elegida = cats.find(c => c.id === sel) ?? cats.find(c => c.enCarta) ?? cats[0] ?? null
  const vacia = !!ed && !cats.some(c => c.enCarta || c.platos.length > 0)
  const enLaCarta = cats.filter(c => c.enCarta).flatMap(c => c.platos).filter(p => p.enCarta && !p.sinNombre)
  const q = simple(buscar)
  const lista = useMemo(() => (q
    ? cats.flatMap(c => c.platos.filter(p => !p.sinNombre && simple(p.nombre).includes(q)).map(plato => ({ plato, categoria: c })))
    : (elegida?.platos ?? []).map(plato => ({ plato, categoria: elegida! }))), [q, cats, elegida])
  const catAbierta = abierto === null ? null : cats.find(c => c.platos.some(p => p.id === abierto)) ?? null
  const platoAbierto = catAbierta?.platos.find(p => p.id === abierto) ?? null
  const inglesPublicado = !!guardado?.local?.carta_config.pedidos.ingles
  const ingles = guardado?.inglesBorrador ?? inglesPublicado

  // Las fotos se leen a medida que hacen falta: las de la lista, las sugeridas y las de la vista previa.
  const versiones = useRef(new Map<number, string>())
  useEffect(() => {
    const ver = new Map<number, PlatoEditor>()
    for (const p of [...lista.map(x => x.plato), ...(elegida?.platos ?? []), ...cats.flatMap(c => c.platos).filter(p => p.sugerido != null)]) ver.set(p.id, p)
    const faltan = [...ver.values()].filter(p => versiones.current.get(p.id) !== p.version)
    if (!faltan.length) return
    for (const p of faltan) versiones.current.set(p.id, p.version)
    void leerFotosPlatos(faltan.filter(p => p.conFoto).map(p => p.id)).then(m => {
      if (!vivo.current) return
      setFotos(f => { const n = new Map(f); for (const p of faltan) { const x = m.get(p.id); if (x) n.set(p.id, x); else n.delete(p.id) } return n })
    }).catch(e => { console.error('fotos de la carta', e); for (const p of faltan) versiones.current.delete(p.id) })
  }, [lista, elegida, cats])

  const local: LocalVista = {
    nombre: guardado?.local?.nombre_publico || negocio.nombreNegocio || 'Tu local',
    color: guardado?.local?.color || 'rgb(var(--texto))',
    logo: guardado?.local?.logo_url ?? negocio.logo ?? null,
    portada: guardado?.local?.carta_portada_url ?? guardado?.local?.portada_url ?? null,
  }

  // ── El panel del plato ────────────────────────────────────────────────────
  const abrirPlato = (id: number, categoriaId: number) => {
    void cerrar()
    abiertoRef.current = id
    setSel(categoriaId); setAbierto(id); setBuscar(''); setVista(false); setErrorPlato(false)
  }
  const cerrar = async () => {
    const id = abiertoRef.current
    if (id === null) return
    abiertoRef.current = null
    setAbierto(null)
    const p = edRef.current?.categorias.flatMap(c => c.platos).find(x => x.id === id)
    await vaciar()
    const tocado = tocados.current.delete(id), nuevo = nuevos.current.delete(id)
    if (!p || (!tocado && !nuevo)) return
    try {
      if (p.sinNombre) {
        if (!(await enFila(() => descartarSiVacio(id)))) toast.info('El plato quedó sin nombre: no sale en la carta hasta que se lo pongas.')
      } else await registrarActividad({ modulo: 'Gastronomía', accion: nuevo ? 'Creó un plato' : 'Cambió un plato de la carta', detalle: p.nombre || undefined, entidadTipo: 'producto', entidadId: id })
      await useInventarioStore.getState().cargarProductos()
    } catch (e) { console.error('cerrar el plato', e) }
    if (vivo.current && abiertoRef.current === null) await enFila(leer).catch(e => console.error('carta', e))
    if (vivo.current) refrescarEstado()
  }
  cerrarRef.current = () => void cerrar()

  // Desde Inventario: «Editar en la carta».
  const edListo = !!ed
  useEffect(() => {
    if (abrir === null || !edListo) return
    const c = edRef.current?.categorias.find(x => x.platos.some(p => p.id === abrir))
    if (c) abrirPlato(abrir, c.id)
    else toast.info('Para sumarlo a la carta, el producto necesita una categoría. Elegísela en su ficha y volvé.')
    onAbierto()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abrir, edListo])

  // ── Acciones ──────────────────────────────────────────────────────────────
  const solo = activa ? ' Se publicó solo.' : ''
  const agotado = async (p: PlatoEditor) => {
    if (await hacer(() => marcarPlatoAgotado(p.id, !p.agotado), 'No se pudo guardar.')) toast.success(`${p.nombre} ${p.agotado ? 'volvió a la carta' : 'quedó agotado hoy'}.${solo}`)
  }
  const sugerido = async (p: PlatoEditor) => {
    const era = p.sugerido != null
    if (await hacer(() => marcarSugerido(p.id, !era), 'No se pudo guardar.')) toast.success(`${p.nombre} ${era ? 'ya no está sugerido' : 'es sugerido hoy'}.${solo}`)
  }
  const nuevaCategoria = async () => {
    void cerrar()
    const x = await hacer(() => crearCategoria(), 'No se pudo crear la categoría.')
    if (x) { setSel(x.r); setBuscar(''); setTimeout(() => { const i = document.getElementById('carta-nombre-categoria') as HTMLInputElement | null; i?.focus(); i?.select() }, 60) }
  }
  const nuevoPlato = async () => {
    if (!elegida) return
    const cat = elegida.id
    const x = await hacer(() => crearPlato(cat), 'No se pudo crear el plato.')
    if (x) { nuevos.current.add(x.r); abrirPlato(x.r, cat) }
  }
  const ejemplo = async () => {
    setOcupado('ejemplo')
    const x = await hacer(cargarEjemplo, 'No se pudo cargar el ejemplo.')
    setOcupado(null)
    if (x) { setSel(x.r); toast.success('Cargamos un ejemplo. Cambiá lo que quieras y publicá.') }
  }
  const borrar = async (p: PlatoEditor) => {
    abiertoRef.current = null
    setAbierto(null)
    const platoNuevo = nuevos.current.delete(p.id)
    tocados.current.delete(p.id)
    const x = await hacer(() => borrarPlato(p.id), 'No se pudo borrar el plato.')
    if (!x) return
    if (x.r === 'sacado') { toast.info(`${p.nombre} ya tiene ventas: lo sacamos de la carta en lugar de borrarlo.`); void useInventarioStore.getState().cargarProductos() }
    else if (!platoNuevo || !p.sinNombre) toast.success(`${p.sinNombre ? 'El plato' : p.nombre} se borró.`)
  }

  const enCero = enLaCarta.filter(p => p.precio === 0)
  const sePuedePublicar = !!estado && (estado.en ? estado.cambios > 0 : !vacia)
  const publicar = async (igual = false) => {
    setAviso(null)
    if (!activa) { setAviso('apagada'); return }
    if (!igual && enCero.length) { setAviso('en_cero'); return }
    setOcupado('publicar')
    const x = await hacer(publicarCarta, 'No se pudo publicar. Tus cambios quedaron guardados: probá de nuevo.')
    setOcupado(null)
    if (x) toast.success(x.r === 'publicada' ? 'Listo: tu carta nueva ya está en el QR.' : 'Listo: la caja principal del local la publica en unos segundos.')
  }
  const verPublicada = () => {
    const url = guardado?.local?.url
    if (!activa || !url) { setAviso('apagada'); return }
    void openUrl(url).catch(e => { console.error('abrir la carta', e); toast.error('No se pudo abrir la carta.') })
  }

  const tituloEstado = !estado ? 'Mirando la carta…'
    : !estado.en ? 'Todavía no publicaste tu carta'
      : estado.cambios > 0 ? `Tenés ${estado.cambios === 1 ? '1 cambio' : `${estado.cambios} cambios`} sin publicar` : publicadaHace(estado.en)
  const conCambios = !!estado?.en && estado.cambios > 0

  const previa = elegida || vacia ? (
    <VistaPrevia categorias={cats} elegida={elegida} abierto={abierto} fotos={fotos} local={local} vacia={vacia} soloVer={soloVer} onOrdenSugeridos={ids => void hacer(() => ordenarSugeridos(ids), 'No se pudo ordenar.')} onPublicada={verPublicada} />
  ) : null

  return (
    <div ref={raiz} className={cn('relative flex min-h-0 flex-1 flex-col', chica ? 'gap-3.5' : 'gap-[18px]')} data-ayuda="carta-pantalla">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <span className="text-[13px] text-texto-3">Gastronomía</span>
          <h1 className="text-[34px] font-semibold leading-none tracking-[-0.03em]">Carta {ed && !vacia && <span className="text-[0.7em] tracking-[-0.04em] text-acento">· {enLaCarta.length} plato{enLaCarta.length === 1 ? '' : 's'}</span>}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {ed && !vacia && (
            <label className={cn('flex h-11 items-center gap-2 rounded-[12px] border border-borde bg-superficie px-3 focus-within:border-texto', chica ? 'w-[170px]' : 'w-[230px]')} data-ayuda="carta-buscar">
              <Search size={16} className="shrink-0 text-texto-3" aria-hidden="true" />
              <input type="search" value={buscar} placeholder="Buscar un plato" aria-label="Buscar un plato en toda la carta" onChange={e => { void cerrar(); setBuscar(e.target.value) }}
                className="min-w-0 flex-1 bg-transparent text-[14px] text-texto outline-none" />
            </label>
          )}
          <span className="flex min-h-11 items-center gap-2.5 rounded-[12px] border border-borde bg-superficie px-3.5 text-[13.5px] font-medium" data-ayuda="carta-ingles">
            Carta en inglés
            <Llave activo={ingles} etiqueta="Carta en inglés" disabled={soloVer || !guardado?.local} titulo={guardado?.local ? 'Suma los nombres en inglés para turistas' : 'Primero activá la Carta QR en Configuración'}
              onCambiar={v => void hacer(() => ponerInglesBorrador(v), 'No se pudo guardar.')} />
          </span>
          {chica && (
            <button type="button" onClick={() => setVista(true)} className="inline-flex min-h-11 items-center gap-2 rounded-[12px] border border-borde-fuerte bg-superficie px-3.5 text-[13.5px] font-semibold hover:bg-superficie-suave"><Smartphone size={16} aria-hidden="true" />Vista previa</button>
          )}
          <div data-ayuda="carta-publicar" className={cn('flex min-h-11 items-center gap-3 rounded-tarjeta border bg-superficie py-1.5 pl-3.5 pr-1.5', conCambios ? 'border-acento/30' : 'border-borde')}>
            <span className={cn('h-[9px] w-[9px] shrink-0 rounded-pastilla', conCambios ? 'bg-acento' : estado?.en ? 'bg-ok' : 'bg-borde-fuerte')} />
            <span className="flex flex-col gap-px">
              <b className="text-[13.5px] font-semibold">{tituloEstado}</b>
              <span className="text-[12px] text-texto-3">Agotado y Sugerido se publican solos</span>
            </span>
            <button type="button" onClick={() => void publicar()} disabled={!sePuedePublicar || soloVer || ocupado !== null} title={soloVer ? AYUDA_SOLO_VER : undefined}
              className={cn('min-h-[38px] rounded-control px-[18px] text-[13.5px] font-semibold', sePuedePublicar && !soloVer ? 'bg-acento text-superficie hover:bg-acento-hover disabled:opacity-60' : 'cursor-default bg-superficie-suave text-texto-3')}>
              {ocupado === 'publicar' ? 'Publicando…' : 'Publicar'}
            </button>
          </div>
        </div>
      </div>
      {activa && errorPublicar && <span role="alert" className="-mt-2 text-[12.5px] text-error">{errorPublicar}</span>}

      {!ed ? <p className="text-[13px] text-texto-2">Cargando la carta…</p> : (
        <div className={cn('grid min-h-0 flex-1 gap-3.5', chica ? 'grid-cols-[210px_minmax(0,1fr)]' : 'grid-cols-[240px_minmax(0,1fr)_316px]')}>
          <Categorias categorias={cats} elegida={vacia ? null : elegida?.id ?? null} estaciones={ed.estaciones} soloVer={soloVer} sinCrear={sinEditar}
            onElegir={id => { void cerrar(); setSel(id); setBuscar('') }}
            onOrden={ids => { setEd(e => e && { ...e, categorias: porIds(e.categorias, ids) }); void hacer(() => ordenarCategorias(ids), 'No se pudo ordenar.') }}
            onEnCarta={(c, v) => cambiarCategoria(c.id, { enCarta: v })} onNueva={() => void nuevaCategoria()} />

          <section className="relative flex min-h-0 min-w-0 flex-col">
            {vacia || !elegida ? <CartaVacia sinCrear={sinEditar} ocupado={ocupado !== null} onEjemplo={() => void ejemplo()} onCategoria={() => void nuevaCategoria()} /> : (
              <div className="flex min-h-0 flex-1 flex-col gap-3">
                {!q && (
                  <div className="flex flex-wrap items-end gap-2.5 rounded-[18px] border border-borde bg-superficie px-4 py-3.5" data-ayuda="carta-categoria">
                    <label className={cn(rotulo, 'flex-[1_1_160px]')}>Nombre de la categoría
                      <input id="carta-nombre-categoria" value={elegida.nombre} maxLength={60} disabled={!!sinEditar} title={sinEditar} onChange={e => cambiarCategoria(elegida.id, { nombre: e.target.value })}
                        onBlur={() => void dejarNombre(elegida)} className={cn(entrada, 'text-[16px] font-semibold')} />
                    </label>
                    {ingles && (
                      <label className={cn(rotulo, 'flex-[1_1_130px]')}>En inglés
                        <input value={elegida.nombreEn} maxLength={60} disabled={soloVer} placeholder="Name in English" onChange={e => cambiarCategoria(elegida.id, { nombreEn: e.target.value })} className={entrada} />
                      </label>
                    )}
                    <label className={cn(rotulo, 'flex-[0_1_130px]')}>Sale por
                      <select value={elegida.estacion} disabled={soloVer} onChange={e => cambiarCategoria(elegida.id, { estacion: e.target.value })} className={cn(entrada, 'px-2.5 font-medium')}>
                        {ed.estaciones.map(e => <option key={e.uid} value={e.uid}>{e.nombre}</option>)}
                      </select>
                    </label>
                    <label className={cn(rotulo, 'flex-[0_1_180px]')}>Horario
                      <select value={textoHorario(elegida.turnos)} disabled={soloVer} className={cn(entrada, 'px-2.5 font-medium')}
                        onChange={e => { const v = e.target.value; if (v !== textoHorario(elegida.turnos)) cambiarCategoria(elegida.id, { turnos: v === TODO_EL_DIA ? [] : [v] }) }}>
                        {horariosPara(elegida, [...HORARIOS_FIJOS, ...ed.turnos].map(t => t.nombre)).map(h => <option key={h} value={h}>{h}</option>)}
                      </select>
                    </label>
                    {errorNombre?.id === elegida.id && <span role="alert" className="w-full text-[12px] text-error">{errorNombre.texto}</span>}
                  </div>
                )}
                {q && <div className="px-1 text-[13px] text-texto-2">{lista.length === 1 ? '1 plato encontrado en toda la carta' : `${lista.length} platos encontrados en toda la carta`}</div>}
                <Platos platos={lista} buscando={!!q} categoria={elegida} fotos={fotos} abierto={abierto} chica={chica} soloVer={soloVer} sinCrear={sinEditar}
                  onAbrir={(p, c) => abrirPlato(p.id, c.id)}
                  onOrden={ids => { const id = elegida.id; setEd(e => e && enCategoria(e, id, { platos: porIds(elegida.platos, ids) })); void hacer(() => ordenarPlatos(ids), 'No se pudo ordenar.') }}
                  onAgotado={p => void agotado(p)} onSugerido={p => void sugerido(p)} onEnCarta={p => void hacer(() => guardarPlato(p.id, { enCarta: !p.enCarta }), 'No se pudo guardar.')}
                  onNuevo={() => void nuevoPlato()} />
              </div>
            )}
            {platoAbierto && catAbierta && (
              <PanelPlato key={platoAbierto.id} plato={platoAbierto} categoria={catAbierta} estacion={ed.estaciones.find(e => e.uid === catAbierta.estacion)?.nombre ?? 'Cocina'}
                grupos={ed.grupos} ingles={ingles} foto={platoAbierto.conFoto ? fotos.get(platoAbierto.id) ?? null : null} error={errorPlato} soloVer={soloVer} sinEditar={sinEditar}
                onCambiar={c => cambiarPlato(platoAbierto.id, c)}
                onFoto={f => { tocados.current.add(platoAbierto.id); void hacer(() => guardarPlato(platoAbierto.id, { foto: f }), 'No se pudo guardar la foto.') }}
                onGrupos={ids => { tocados.current.add(platoAbierto.id); setEd(e => e && enPlatos(e, platoAbierto.id, p => ({ ...p, grupos: ids }))); void hacer(() => ponerGruposPlato(platoAbierto.id, ids), 'No se pudo guardar.') }}
                onAgotada={o => void hacer(() => marcarOpcionAgotada(o.id!, !o.agotado), 'No se pudo guardar.').then(x => { if (x) toast.success(`${o.nombre} ${o.agotado ? 'se puede volver a pedir' : 'quedó agotada hoy'}.${solo}`) })}
                onGrupoGuardado={async usar => {
                  tocados.current.add(platoAbierto.id)
                  sincronizarPronto()
                  await hacer(async () => { if (usar) await ponerGruposPlato(platoAbierto.id, [...platoAbierto.grupos, usar]) }, 'No se pudo guardar.')
                }}
                onControlStock={v => { tocados.current.add(platoAbierto.id); void hacer(() => ponerControlStock(platoAbierto.id, v), 'No se pudo guardar.') }}
                onPorciones={n => void hacer(() => ponerPorciones(platoAbierto.id, n), 'No se pudieron guardar las porciones.').then(x => {
                  if (x) { tocados.current.add(platoAbierto.id); toast.success(x.r.agotado ? `${platoAbierto.nombre} quedó agotado hoy.${solo}` : `${platoAbierto.nombre}: quedan ${n} porci${n === 1 ? 'ón' : 'ones'}.`) }
                })}
                onBorrar={() => void borrar(platoAbierto)} onCerrar={() => void cerrar()} />
            )}
          </section>

          {!chica && <aside aria-label="Vista previa de la carta" data-ayuda="carta-vista" className="flex min-h-0 flex-col gap-3">{previa}</aside>}
        </div>
      )}

      {chica && vista && (
        <aside aria-label="Vista previa de la carta" className="absolute -bottom-2 -right-2 -top-2 z-[6] flex w-[340px] flex-col gap-3 rounded-[20px] border border-borde bg-fondo p-3.5 shadow-lg animate-modal-in">
          <button type="button" onClick={() => setVista(false)} className="min-h-10 self-end rounded-control border border-borde-fuerte bg-superficie px-3.5 text-[13px] font-semibold hover:bg-superficie-suave">Cerrar vista previa</button>
          {previa}
        </aside>
      )}

      <Dialogo abierto={aviso === 'apagada'} titulo="La carta online está apagada" onCerrar={() => setAviso(null)}
        acciones={<><Boton onClick={() => setAviso(null)}>Ahora no</Boton><Boton principal onClick={() => { setAviso(null); useNavigationStore.getState().pedir({ modulo: 'configuracion', seccion: 'carta-online' }) }}>Ir a Carta QR</Boton></>}>
        <p className="pb-2 text-[13.5px] text-texto-2">Se prende en Configuración → Gastronomía → Carta QR. Al prenderla, tus clientes ven lo que armaste acá. Mientras tanto, todo queda guardado en esta PC.</p>
      </Dialogo>
      <Dialogo abierto={aviso === 'en_cero'} titulo={enCero.length === 1 ? 'Hay un plato en $ 0' : `Hay ${enCero.length} platos en $ 0`} onCerrar={() => setAviso(null)}
        acciones={<><Boton onClick={() => setAviso(null)}>Volver a la carta</Boton><Boton principal onClick={() => void publicar(true)}>Publicar igual</Boton></>}>
        <p className="pb-2 text-[13.5px] text-texto-2">{enCero.slice(0, 5).map(p => p.nombre).join(', ')}{enCero.length > 5 ? ` y ${enCero.length - 5} más` : ''}. Si publicás así, tus clientes {enCero.length === 1 ? 'lo ven' : 'los ven'} y {enCero.length === 1 ? 'lo pueden' : 'los pueden'} pedir a $ 0.</p>
      </Dialogo>
    </div>
  )
}
