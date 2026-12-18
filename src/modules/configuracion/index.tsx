import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, ChevronRight, Info, Maximize, Search } from 'lucide-react'
import { cn } from '../../lib/utils'
import { tokens } from '../../lib/tokens'
import { useConfigStore } from '../../store/configStore'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { useNavigationStore, type ModuleId } from '../../store/navigationStore'
import { usePermisosStore } from '../../lib/permisos'
import { modulosVisiblesDe, useRubros } from '../../lib/modulos'
import { alternarPantallaCompleta } from '../../lib/pantallaCompleta'
import {
  AJUSTES, GRUPOS, ajustePorId, ajusteSeVe, buscarAjustes, cosasParaCompletar, resolverSeccion,
  type AjusteId, type GrupoId, type OtraPantalla,
} from '../../lib/configuracion/ajustes'
import type { ModuloId } from '../../lib/rubros'
import { buscarAyuda } from '../ayuda/contenido'
import { abrirAyuda } from '../ayuda/store'
import { leerEstadoInicio, type Chip, type EstadoInicio } from './estadoInicio'
import { DatosNegocio } from './DatosNegocio'
import { UsuariosRoles } from './UsuariosRoles'
import { TuNegocio } from './TuNegocio'
import { MasFunciones } from './MasFunciones'
import { Categorias } from './Categorias'
import { CategoriasGastos } from './CategoriasGastos'
import { EtiquetasOT } from './EtiquetasOT'
import { PlantillasOT } from './PlantillasOT'
import { MotivosCancelacion } from './MotivosCancelacion'
import { Multimoneda } from './Multimoneda'
import { AlertasGlobales } from './AlertasGlobales'
import { HistorialActividad } from './HistorialActividad'
import { Backup } from './Backup'
import { ConfigGeneral } from './ConfigGeneral'
import { ConfigApariencia } from './ConfigApariencia'
import { ConfigPuntoVenta } from './ConfigPuntoVenta'
import { ConfigInventario } from './ConfigInventario'
import { ConfigBalanza } from './ConfigBalanza'
import { ConfigFinanzas } from './ConfigFinanzas'
import { Licencia } from './Licencia'
import { ConfigEmpleados } from './ConfigEmpleados'
import { ConfigTicket } from './ConfigTicket'
import { FormasDeCobro, VentasOnline } from './ConfigConectores'
import { ConfigPantallaExterna } from './ConfigPantallaExterna'
import { Dispositivos } from './Dispositivos'
import { ConfigAvisos } from './ConfigAvisos'
import { ConfigAgenda } from './ConfigAgenda'
import { ReservasOnline } from './ReservasOnline'
import { CatalogoOnline } from './catalogo/CatalogoOnline'
import { ConfigFidelidad } from './fidelidad/ConfigFidelidad'
import { ConfigFacturacion } from './facturacion/ConfigFacturacion'
import { ActualizarSistema } from './ActualizarSistema'
import { GastroGeneral } from './gastronomia/GastroGeneral'
import { Estaciones } from './gastronomia/Estaciones'
import { PlanoSalon } from './gastronomia/PlanoSalon'
import { CartaOnline } from './gastronomia/CartaOnline'
import { puedeSalir } from '../../lib/salida'
import { AccesoRestringido } from '../../components/ui/AccesoRestringido'
import { FuncionApagada } from '../../components/ui/FuncionApagada'

// Configuración (42d, ConfigNueva.dc.html): los ajustes en grupos y la franja Sistema. Los de un
// módulo se ven solo con ese módulo prendido (59, Más funciones).
//  - Inicio: los grupos en columnas, cada ajuste con su línea y su estado; "Cosas para completar"
//    (solo el dueño, calculado) y el buscador.
//  - Una sección: la lista de todos los ajustes a la izquierda (fija al scrollear) y sus pantallas.
//    Las que se juntaron van una debajo de la otra, cada una con su guardar: no se perdió ninguna.
//  - Buscador sin internet: ajustes, otras pantallas y la Ayuda.
// Quién ve qué: cada ajuste declara su permiso (lib/configuracion/ajustes.ts) y se cambia por rol en
// Usuarios y permisos. Los ids de sección de antes siguen andando (resolverSeccion).

/** Pantalla completa (lo de F12 de 42b), dentro de "Pantalla y sonido". */
const PantallaCompletaF12 = () => (
  <div className="flex flex-col gap-3 text-cuerpo text-texto">
    <h2 className="font-mono text-etiqueta uppercase text-texto-3">Pantalla completa</h2>
    <div className="flex flex-wrap items-center gap-3">
      <span className="min-w-0 flex-[1_1_280px] text-[13px] text-texto-2">
        Con <kbd className="rounded-[5px] border border-borde-fuerte bg-fondo px-1.5 font-mono text-[11px]">F12</kbd> Velora entra y sale de pantalla completa,
        en cualquier pantalla. La pantalla del cliente no cambia.
      </span>
      <button type="button" onClick={() => void alternarPantallaCompleta()}
        className="flex h-9 items-center gap-2 rounded-pastilla border border-borde-fuerte bg-superficie px-3.5 text-[13px] hover:bg-superficie-suave">
        <Maximize size={14} />Probar ahora
      </button>
    </div>
  </div>
)

/** Ticket e impresora: el diseño de los demás documentos está en Documentos. */
const LinkDiseno = () => (
  <div className="flex items-center gap-2 rounded-control bg-superficie-suave px-3 py-2.5 text-[13px] text-texto-2">
    <Info size={14} className="shrink-0 text-texto-3" aria-hidden="true" />
    <span>El diseño de presupuestos, remitos y recibos está en{' '}
      <button type="button" onClick={() => useNavigationStore.getState().pedir({ modulo: 'documentos', seccion: 'diseno' })}
        className="font-medium text-texto underline underline-offset-2 hover:text-acento-texto">Documentos → Diseño</button>.</span>
  </div>
)

/** Las pantallas de cada ajuste. Las que se juntaron van en orden, cada una en su panel. */
const PANTALLAS: Record<AjusteId, () => ReactNode[]> = {
  negocio: () => [<DatosNegocio />],
  'tu-negocio': () => [<TuNegocio />],
  'mas-funciones': () => [<MasFunciones />],
  locales: () => [<Dispositivos />],
  'pantalla-sonido': () => [<ConfigGeneral />, <ConfigApariencia />, <PantallaCompletaF12 />],
  'punto-venta': () => [<ConfigPuntoVenta />, <MotivosCancelacion />],
  cobro: () => [<FormasDeCobro />],
  facturacion: () => [<ConfigFacturacion />],
  ticket: () => [<><LinkDiseno /><div className="mt-5"><ConfigTicket /></div></>],
  'pantalla-cliente': () => [<ConfigPantallaExterna />],
  agenda: () => [<ConfigAgenda />],
  reservas: () => [<ReservasOnline />],
  catalogo: () => [<CatalogoOnline cual="catalogo" />],
  mayorista: () => [<CatalogoOnline cual="mayorista" />],
  gastronomia: () => [<GastroGeneral />],
  estaciones: () => [<Estaciones />],
  plano: () => [<PlanoSalon />],
  'carta-online': () => [<CartaOnline />],
  fidelidad: () => [<ConfigFidelidad />],
  avisos: () => [<ConfigAvisos />],
  categorias: () => [<Categorias />],
  stock: () => [<ConfigInventario />, <AlertasGlobales />],
  balanza: () => [<ConfigBalanza />],
  online: () => [<VentasOnline />],
  dolar: () => [<ConfigFinanzas />, <Multimoneda />],
  'cat-gastos': () => [<CategoriasGastos />],
  usuarios: () => [<UsuariosRoles />],
  fichaje: () => [<ConfigEmpleados />],
  historial: () => [<HistorialActividad />],
  ot: () => [<EtiquetasOT />, <PlantillasOT />],
  backup: () => [<Backup />],
  actualizar: () => [<ActualizarSistema />],
  licencia: () => [<Licencia />],
}

/** Licencia y Locales y computadoras: siempre solo del dueño (como antes de 42d). */
const SIEMPRE_DUENO = new Set<AjusteId>(['licencia', 'locales'])

/** Estos ya traen sus propias tarjetas: van sin el panel blanco. */
const SIN_PANEL = new Set<AjusteId>(['tu-negocio', 'mas-funciones'])

const ICONO: Record<GrupoId, string> = {
  negocio: 'M3 21h18M5 21V8l7-5 7 5v13M10 21v-6h4v6',
  vender: 'M3 5h18v10H3zM7 19h10M12 15v4',
  gastronomia: 'M7 3v8a2 2 0 0 0 2 2v8M11 3v8M7 7h4M17 3c-1.7 0-3 2-3 5s1.3 4 3 4v9',
  clientes: 'M4 6h16v14H4zM4 10h16M9 3v4M15 3v4',
  online: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3.5 9h17M3.5 15h17M12 3c2.5 2.6 3.6 5.6 3.6 9s-1.1 6.4-3.6 9c-2.5-2.6-3.6-5.6-3.6-9S9.5 5.6 12 3z',
  productos: 'M20 7l-8-4-8 4 8 4zM4 7v10l8 4 8-4V7M12 11v10',
  plata: 'M12 2v20M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6',
  equipo: 'M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  ot: 'M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.8-.4-.4-2.8z',
  sistema: '',
}
const violeta = tokens.agenda.colores.find(c => c.id === 'violeta')!
const COLOR: Record<GrupoId, { className?: string; style?: React.CSSProperties }> = {
  negocio: { className: 'bg-superficie-suave text-texto-2' },
  vender: { className: 'bg-acento-suave text-acento-texto' },
  gastronomia: { className: 'bg-alerta-suave text-alerta' },
  clientes: { className: 'bg-info/10 text-info' },
  online: { className: 'bg-acento-suave text-acento-texto' },
  productos: { className: 'bg-alerta-suave text-alerta' },
  plata: { className: 'bg-ok-suave text-ok' },
  equipo: { style: { background: violeta.fondo, color: violeta.texto } },
  ot: { className: 'bg-superficie-suave text-texto-2' },
  sistema: {},
}
const CHIP: Record<Chip['tono'], string> = { ok: 'bg-ok-suave text-ok', falta: 'bg-alerta-suave text-alerta', neutro: 'bg-superficie-suave text-texto-2' }
const TEXTO_SISTEMA: Record<Chip['tono'], string> = { ok: 'text-ok', falta: 'text-alerta', neutro: 'text-texto-2' }

type Vista = { v: 'inicio' } | { v: 'seccion'; id: AjusteId } | { v: 'buscar' }

const Configuracion = () => {
  const cargarTodo = useConfigStore(s => s.cargarTodo)
  const soyDueno = useAuthGlobalStore(s => s.usuario?.esAdminGeneral ?? false)
  const permitidos = usePermisosStore(s => s.ajustes)
  const rubros = useRubros()
  const prendidos = useMemo(() => modulosVisiblesDe(rubros), [rubros])
  const [vista, setVista] = useState<Vista>({ v: 'inicio' })
  const caja = useRef<HTMLDivElement>(null)

  useEffect(() => { void cargarTodo() }, [cargarTodo])

  // Los ajustes que ve este rol, y los de cada módulo solo si está prendido.
  const visibles = useMemo(() => AJUSTES.filter(a =>
    (soyDueno || !SIEMPRE_DUENO.has(a.id)) &&
    (permitidos === null || permitidos.includes(a.id)) &&
    ajusteSeVe(a, prendidos)).map(a => a.id), [soyDueno, permitidos, prendidos])

  // 53: con cambios sin guardar (el plano del salón), pregunta antes de cambiar de ajuste.
  const abrir = (id: AjusteId) => { if ((vista.v !== 'seccion' || vista.id !== id) && puedeSalir()) setVista({ v: 'seccion', id }) }
  const alInicio = () => { if (puedeSalir()) setVista({ v: 'inicio' }) }
  useEffect(() => { caja.current?.scrollTo({ top: 0 }) }, [vista])
  // El alto visible de la pantalla: la lista de ajustes de una sección no pasa de ahí y scrollea sola,
  // así al tocar un ajuste de abajo la lista queda donde estaba (solo el contenido vuelve arriba).
  const [alto, setAlto] = useState(0)
  useLayoutEffect(() => {
    const el = caja.current
    if (!el) return
    const ro = new ResizeObserver(() => setAlto(el.clientHeight))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Otra pantalla pide abrir un ajuste (con el id de antes o el nuevo).
  const pedido = useNavigationStore(s => s.pedido)
  useEffect(() => {
    const p = useNavigationStore.getState().tomarPedido('configuracion')
    if (!p) return
    const destino = resolverSeccion(p.seccion)
    if (destino === 'documentos/diseno') useNavigationStore.getState().pedir({ modulo: 'documentos', seccion: 'diseno' })
    else if (destino === 'gastronomia/carta') useNavigationStore.getState().pedir({ modulo: 'gastronomia', seccion: 'carta' })
    else if (destino) abrir(destino)
  }, [pedido])

  return (
    <div ref={caja} className="flex h-full flex-col gap-3.5 overflow-y-auto bg-fondo p-5 text-cuerpo text-texto">
      {vista.v === 'inicio' && <Inicio visibles={visibles} soyDueno={soyDueno} abrir={abrir} buscar={() => setVista({ v: 'buscar' })} />}
      {vista.v === 'buscar' && <Buscar visibles={visibles} prendidos={prendidos} abrir={abrir} volver={() => setVista({ v: 'inicio' })} />}
      {vista.v === 'seccion' && <Seccion id={vista.id} visibles={visibles} prendidos={prendidos} abrir={abrir} volver={alInicio} altoLista={alto - 40} />}
    </div>
  )
}

export default Configuracion

// ─── Inicio ──────────────────────────────────────────────────────────────────

const Inicio = ({ visibles, soyDueno, abrir, buscar }: { visibles: AjusteId[]; soyDueno: boolean; abrir: (id: AjusteId) => void; buscar: () => void }) => {
  const [estado, setEstado] = useState<EstadoInicio | null>(null)
  useEffect(() => { let vivo = true; void leerEstadoInicio().then(e => { if (vivo) setEstado(e) }).catch(e => console.error('configuración: estados', e)); return () => { vivo = false } }, [])
  const grupos = GRUPOS.filter(g => g.id !== 'sistema')
    .map(g => ({ ...g, items: AJUSTES.filter(a => a.grupo === g.id && visibles.includes(a.id)) }))
    .filter(g => g.items.length)
  const sistema = AJUSTES.filter(a => a.grupo === 'sistema' && visibles.includes(a.id))
  const pendientes = soyDueno && estado ? cosasParaCompletar(estado.completar).filter(p => visibles.includes(p.ajuste)) : []
  const total = grupos.reduce((s, g) => s + g.items.length, 0) + sistema.length
  const lista = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`)

  return (
    <>
      <header className="flex flex-wrap items-center gap-4 px-1 pt-2">
        <div className="flex-[1_1_300px]">
          <h1 className="text-[28px] font-semibold tracking-[-0.02em]">Configuración</h1>
          <p className="mt-1 text-[14px] text-texto-2">{soyDueno ? `${total} ajustes en ${grupos.length} grupos. Tocá uno, o buscalo.` : 'Lo que puede cambiar tu rol.'}</p>
        </div>
        <button type="button" onClick={buscar}
          className="flex h-[46px] flex-[0_1_440px] cursor-text items-center gap-2.5 rounded-[14px] border-[1.5px] border-borde-fuerte bg-superficie px-3.5 text-left text-[14.5px] text-texto-3">
          <Search size={18} className="text-texto-2" aria-hidden="true" />Buscá un ajuste: impresora, dólar, seña…
        </button>
      </header>

      {pendientes.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-tarjeta border border-acento/40 bg-acento-suave px-4 py-3">
          <span className="h-2.5 w-2.5 rounded-full bg-acento" aria-hidden="true" />
          <span className="flex-[1_1_300px] text-[14px]">
            <strong className="font-semibold">{pendientes.length === 1 ? '1 cosa' : `${pendientes.length} cosas`} para completar:</strong>{' '}
            <span className="text-texto-2">{lista(pendientes.map(p => p.texto))}.</span>
          </span>
          <button type="button" onClick={() => abrir(pendientes[0].ajuste)} className="h-[34px] rounded-pastilla border border-borde-fuerte bg-superficie px-3.5 text-[13px]">Completar</button>
        </div>
      )}

      <section className="gap-3.5 [column-width:300px]">
        {grupos.map(g => (
          <div key={g.id} className="mb-3.5 break-inside-avoid rounded-[18px] border border-borde bg-superficie px-4 pb-2 pt-4">
            <div className="mb-1.5 flex items-center gap-2.5">
              <span className={cn('flex h-[34px] w-[34px] items-center justify-center rounded-control', COLOR[g.id].className)} style={COLOR[g.id].style}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICONO[g.id]} /></svg>
              </span>
              <h2 className="text-[16px] font-semibold">{g.titulo}</h2>
            </div>
            {g.items.map(a => {
              const chip = estado?.chips[a.id]
              return (
                <button key={a.id} type="button" onClick={() => abrir(a.id)}
                  className="flex w-full items-center gap-2.5 rounded-[8px] border-t border-borde px-2 py-2.5 text-left hover:bg-fondo">
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14.5px] font-medium">{a.titulo}</span>
                    <span className="mt-px block text-[12.5px] text-texto-2">{a.descripcion}</span>
                  </span>
                  {chip && <span className={cn('whitespace-nowrap rounded-pastilla px-[9px] py-0.5 text-[11.5px] font-medium', CHIP[chip.tono])}>{chip.texto}</span>}
                  <ChevronRight size={15} className="shrink-0 text-texto-3" aria-hidden="true" />
                </button>
              )
            })}
          </div>
        ))}
      </section>

      {sistema.length > 0 && (
        <section className="flex flex-wrap items-center gap-2.5 rounded-panel border border-borde bg-superficie-suave px-4 py-3">
          <span className="mr-1.5 font-mono text-etiqueta uppercase text-texto-3">Sistema</span>
          {sistema.map(a => {
            const chip = estado?.chips[a.id]
            return (
              <button key={a.id} type="button" onClick={() => abrir(a.id)}
                className="flex h-9 items-center gap-2 rounded-pastilla border border-borde bg-superficie px-3.5 text-[13.5px] hover:border-borde-fuerte">
                {a.titulo}{chip && <span className={cn('text-[12px]', TEXTO_SISTEMA[chip.tono])}>{chip.texto}</span>}
              </button>
            )
          })}
        </section>
      )}

      {!soyDueno && (
        <p className="mx-1 text-[12.5px] text-texto-2">
          Lo que no ves acá (por ejemplo datos del negocio, facturación, usuarios o licencia) lo maneja el dueño. Qué ve cada rol se elige en Equipo → Usuarios y permisos.
        </p>
      )}
    </>
  )
}

// ─── Una sección abierta ─────────────────────────────────────────────────────

const Seccion = ({ id, visibles, prendidos, abrir, volver, altoLista }: { id: AjusteId; visibles: AjusteId[]; prendidos: ModuloId[]; abrir: (id: AjusteId) => void; volver: () => void; altoLista: number }) => {
  const a = ajustePorId(id)!
  // Si el ajuste abierto no se ve en la lista (se entró desde el inicio o el buscador), la lista lo muestra.
  const lista = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = lista.current, item = el?.querySelector<HTMLElement>('[aria-current="page"]')
    if (!el || !item) return
    if (item.offsetTop < el.scrollTop || item.offsetTop + item.offsetHeight > el.scrollTop + el.clientHeight)
      el.scrollTop = item.offsetTop - el.clientHeight / 2
  }, [id])
  const permitido = visibles.includes(id)
  const grupo = GRUPOS.find(g => g.id === a.grupo)!
  const nav = GRUPOS.map(g => ({ ...g, items: AJUSTES.filter(x => x.grupo === g.id && visibles.includes(x.id)) })).filter(g => g.items.length)
  return (
    <div className="flex flex-1 items-start gap-3.5">
      <nav ref={lista} aria-label="Secciones de configuración" style={altoLista > 0 ? { maxHeight: altoLista } : undefined}
        className="sticky top-0 flex w-[250px] shrink-0 flex-col gap-0.5 self-start overflow-y-auto rounded-[18px] border border-borde bg-superficie px-2.5 py-3.5">
        <button type="button" onClick={volver} className="flex items-center gap-2 px-2 pb-2.5 pt-1 text-left text-[13px] text-texto-2 hover:text-texto">
          <ArrowLeft size={14} />Toda la configuración
        </button>
        {nav.map(g => (
          <div key={g.id} className="mb-2 flex flex-col gap-px">
            <div className="px-2 py-1 font-mono text-[10.5px] uppercase tracking-[0.08em] text-texto-3">{g.titulo}</div>
            {g.items.map(x => (
              <button key={x.id} type="button" onClick={() => abrir(x.id)} aria-current={x.id === id ? 'page' : undefined}
                className={cn('rounded-[8px] px-2.5 py-[7px] text-left text-[13.5px]', x.id === id ? 'bg-acento-suave font-semibold text-acento-texto' : 'text-texto hover:bg-fondo')}>
                {x.titulo}
              </button>
            ))}
          </div>
        ))}
      </nav>
      <section className="flex min-w-0 flex-1 flex-col gap-3.5">
        <div>
          <div className="text-[13px] text-texto-2">{grupo.titulo}</div>
          <h1 className="mt-0.5 text-[26px] font-semibold tracking-[-0.02em]">{a.titulo}</h1>
          <p className="mt-1 text-[14px] text-texto-2">{a.ayuda}</p>
        </div>
        {permitido
          ? PANTALLAS[id]().map((p, i) => <div key={i} className={SIN_PANEL.has(id) ? 'flex flex-col gap-3.5' : 'rounded-[18px] border border-borde bg-superficie p-6'}>{p}</div>)
          : !ajusteSeVe(a, prendidos) ? <FuncionApagada modulo={a.modulos![0]} />
          : <div className="rounded-[18px] border border-borde bg-superficie p-6"><AccesoRestringido /></div>}
      </section>
    </div>
  )
}

// ─── Buscador ────────────────────────────────────────────────────────────────

interface Resultado { clave: string; titulo: string; donde: string; tipo: 'Ajuste' | 'Otra pantalla' | 'Ayuda'; ir: () => void }

const irAPantalla = (p: OtraPantalla) => {
  const [modulo, seccion] = p.ruta.split('/')
  useNavigationStore.getState().pedir({ modulo: modulo as ModuleId, seccion: seccion ?? '' })
}

const Buscar = ({ visibles, prendidos, abrir, volver }: { visibles: AjusteId[]; prendidos: ModuloId[]; abrir: (id: AjusteId) => void; volver: () => void }) => {
  const [q, setQ] = useState('')
  const resultados = useMemo<Resultado[]>(() => {
    if (q.trim().length < 2) return []
    const propios: Resultado[] = buscarAjustes(q, visibles, prendidos).map(r => r.tipo === 'ajuste'
      ? { clave: r.ajuste.id, titulo: r.ajuste.titulo, donde: GRUPOS.find(g => g.id === r.ajuste.grupo)!.titulo, tipo: 'Ajuste', ir: () => abrir(r.ajuste.id) }
      : { clave: r.pantalla.ruta, titulo: r.pantalla.titulo, donde: r.pantalla.donde, tipo: 'Otra pantalla', ir: () => irAPantalla(r.pantalla) })
    const ayuda = buscarAyuda(q)
    return [
      ...propios,
      ...ayuda.problemas.slice(0, 2).map(({ problema: p }) => ({ clave: `p-${p.id}`, titulo: p.titulo, donde: 'Ayuda → Algo no anda', tipo: 'Ayuda' as const, ir: () => abrirAyuda('problemas', p.id) })),
      ...ayuda.guias.slice(0, 3).map(({ guia: g }) => ({ clave: `g-${g.id}`, titulo: g.titulo, donde: 'Ayuda → Guías', tipo: 'Ayuda' as const, ir: () => abrirAyuda('guia', g.id) })),
    ]
  }, [q, visibles, prendidos, abrir])
  return (
    <>
      <header className="flex flex-col gap-3 px-1 pt-2">
        <button type="button" onClick={volver} className="flex items-center gap-1.5 self-start text-[13px] text-texto-2 hover:text-texto"><ArrowLeft size={14} />Configuración</button>
        <label className="flex h-[54px] max-w-[760px] items-center gap-3 rounded-[16px] border-[1.5px] border-texto bg-superficie px-[18px]">
          <Search size={20} aria-hidden="true" />
          <input autoFocus aria-label="Buscar un ajuste" value={q} onChange={e => setQ(e.target.value)} placeholder="Impresora, dólar, seña, cancelación…"
            onKeyDown={e => { if (e.key === 'Enter' && resultados[0]) resultados[0].ir() }}
            className="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-texto-3" />
        </label>
      </header>
      {q.trim().length >= 2 && (
        <section className="flex max-w-[760px] flex-col rounded-[18px] border border-borde bg-superficie px-3 py-2">
          {resultados.length === 0 && <p className="px-2.5 py-4 text-[13.5px] text-texto-2">No encontramos nada con «{q.trim()}». Probá con otra palabra.</p>}
          {resultados.map(r => (
            <button key={`${r.tipo}-${r.clave}`} type="button" onClick={r.ir}
              className="flex items-center gap-3.5 rounded-[8px] border-b border-borde px-2.5 py-3.5 text-left last:border-0 hover:bg-fondo">
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-medium">{r.titulo}</span>
                <span className="mt-0.5 block text-[12.5px] text-texto-2">{r.donde}</span>
              </span>
              <span className="rounded-pastilla bg-superficie-suave px-2.5 py-[3px] text-[12px] text-texto-2">{r.tipo}</span>
            </button>
          ))}
        </section>
      )}
    </>
  )
}
