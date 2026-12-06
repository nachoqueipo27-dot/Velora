import { DIRECCION_VACIA, parsearDireccion, type DireccionMP } from '../../lib/mercadopago'
import { CamposDireccionMP, textoDireccionMP } from '../../components/ui/CamposDireccionMP'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import { Check, Copy, CopyPlus, Info, Monitor, Plus, RefreshCw, Undo2, WifiOff } from 'lucide-react'
import { Boton, Dialogo, campo, etiqueta, panel } from '../../components/ui/kit'
import { cn } from '../../lib/utils'
import { toast } from '../../store/toastStore'
import { esMultilocal, linkWhatsAppSoporte, useLicenciaStore, validarLicencia } from '../../lib/licencia'
import { confirmarConPinDueno } from '../../lib/autorizacion'
import { registrarActividad } from '../../lib/registrarActividad'
import { sincronizar, useSyncStore } from '../../sync/motor'
import {
  ErrorDispositivos, archivarLocal, cambiarLocal, cambiarNroCaja, crearLocal, desvincularDispositivo, listarDispositivos, renombrarDispositivo,
  renombrarLocal, ultimaListaVista, type Dispositivo, type ListaDispositivos,
} from '../../lib/dispositivos'
import { getDb } from '../../db'
import { copiaParaDeshacer, deshacerCopia } from '../../lib/configuracion/copiar'
import { recargarConfiguracion } from '../../lib/configuracion/app'
import { AsistenteCopiarConfig } from './CopiarConfiguracion'
import { abrirAyuda } from '../ayuda/store'
import { ModulosCompartir } from '../../components/ui/ModulosCompartir'
import { MODULOS, comparte, guardarCompartir, resumenDelCambio, textoComparte, useCompartirStore, valoresDe, type Valores } from '../../lib/compartir'
import { textoLugares } from '../../lib/vincular'

// Configuración → Dispositivos (Dispositivos.dc.html, desde 3.6.0). Solo el dueño, y solo con
// licencia multi-local: las PCs de la licencia, quién las usa ahora y los locales.
// 46: "N de 4 dispositivos", qué comparte cada uno y «Qué comparte» para cambiarlo (por local).

const REFRESCO_MS = 30_000

const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })

/** "hace unos segundos", "hace 5 min", "hace 2 h", "ayer a las 21:40", "hace 3 días". */
export function haceLegible(iso: string | null): string {
  if (!iso) return 'nunca'
  const t = Date.parse(iso)
  const min = Math.floor((Date.now() - t) / 60_000)
  if (min < 1) return 'hace unos segundos'
  if (min < 60) return `hace ${min} min`
  const d = new Date(t)
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0)
  if (t >= hoy.getTime()) return `hace ${Math.floor(min / 60)} h`
  const ayer = hoy.getTime() - 86400000
  if (t >= ayer) return `ayer a las ${hora(d.toISOString())}`
  const dias = Math.max(2, Math.round((hoy.getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86400000))
  return `hace ${dias} días`
}

const nombrePC = (d: Dispositivo) => d.alias || d.nombre_equipo || 'Computadora'
const idCorto = (id: string) => id.slice(0, 8).toUpperCase()
const conRol = (u: string | null, r: string | null) => (u ? `${u}${r ? ` (${r})` : ''}` : null)

type Filtro = 'todos' | 'uso' | 'sin'
type Dialogo =
  | { tipo: 'renombrar'; d: Dispositivo } | { tipo: 'local'; d: Dispositivo } | { tipo: 'desvincular'; d: Dispositivo }
  | { tipo: 'nuevo-local' } | { tipo: 'editar-local'; id: string; nombre: string; direccion: string }
  | { tipo: 'copiar'; d: Dispositivo } | { tipo: 'deshacer' }
  | { tipo: 'compartir'; local: string; nombre: string; cajas: number }

/** Licencia de 1 PC: la tarjeta del plan. */
const PlanUnaPC = () => {
  const numero = useLicenciaStore(s => s.config.whatsapp_soporte)
  const link = linkWhatsAppSoporte(numero, 'Hola, quiero pasar mi licencia de Velora al plan multi-local.')
  const [revisando, setRevisando] = useState(false)
  const revisar = async () => {
    setRevisando(true)
    const r = await validarLicencia(true).catch(() => 'error' as const)
    setRevisando(false)
    if (r === 'sin_conexion') toast.error('Sin conexión a internet.')
    else if (!esMultilocal()) toast.info('Tu licencia sigue siendo para 1 computadora.')
  }
  return (
    <div className="flex flex-col gap-4 text-cuerpo text-texto">
      <header>
        <h2 className="text-titulo font-semibold">Dispositivos</h2>
        <p className="text-[12px] text-texto-3">Las computadoras que usan tu licencia.</p>
      </header>
      <section className={cn(panel, 'flex flex-col gap-3 p-5')}>
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-superficie-suave"><Monitor size={22} className="text-texto-2" aria-hidden="true" /></span>
          <p className="text-[14px]">Tu licencia es para 1 computadora. Con el plan multi-local podés usar hasta 4 y ver todos tus locales desde casa.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Boton principal disabled={!link} onClick={() => { if (link) void openUrl(link).catch(() => {}) }}>Contactar</Boton>
          <Boton onClick={() => void revisar()} disabled={revisando}>{revisando ? 'Revisando…' : 'Ya lo contraté: revisar mi plan'}</Boton>
        </div>
        <p className="text-[12px] text-texto-3">«Contactar» abre el WhatsApp de soporte. Si ya pasaste al plan multi-local, «Revisar mi plan» lo trae sin reactivar.</p>
        <p className="text-[12px] text-texto-3">Con el plan multi-local tus datos se guardan también en la nube de Velora para compartirlos entre tus computadoras.</p>
      </section>
    </div>
  )
}

/** 47: plan mensual con 1 PC: incluye 4, y todo queda en esta PC hasta sumar otro dispositivo. */
const MensualUnaPC = ({ max }: { max: number }) => (
  <div className="flex flex-col gap-4 text-cuerpo text-texto">
    <header>
      <h2 className="text-[22px] font-semibold tracking-[-0.02em]">Dispositivos</h2>
      <p className="mt-1 text-[14px] text-texto-2">Tu plan de $ 50.000 por mes incluye hasta {max} dispositivos a la vez. Solo lo ve el dueño.</p>
    </header>
    <section className={cn(panel, 'flex flex-col gap-3 p-5')}>
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-superficie-suave"><Monitor size={22} className="text-texto-2" aria-hidden="true" /></span>
        <div>
          <div className="text-[15px] font-semibold">1 de {max} dispositivos</div>
          <p className="text-[13px] text-texto-2">Con una sola computadora, tus datos quedan solo en esta PC: nada sube a la nube.</p>
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <Boton principal className="self-start" onClick={() => abrirAyuda('guia', 'sumar-pc')}>Ver cómo se vincula</Boton>
        <p className="text-[12px] text-texto-3">Instalá Velora en otra computadora y activala con la misma clave. Ahí elegís si es otra caja o un local nuevo y aceptás que los datos se compartan: para eso Velora los sincroniza por internet, cifrados.</p>
      </div>
    </section>
  </div>
)

export const Dispositivos = () => {
  const multilocal = useLicenciaStore(s => s.estado?.tipo === 'activa' && s.estado.datos.plan === 'multilocal')
  const mensual = useLicenciaStore(s => (s.estado?.tipo === 'activa' && s.estado.datos.plan_pago === 'mensual' ? s.estado.datos.max_equipos ?? 4 : null))
  if (!multilocal && mensual) return <MensualUnaPC max={mensual} />
  if (!multilocal) return <PlanUnaPC />
  return <PanelDispositivos />
}

const PanelDispositivos = () => {
  const [lista, setLista] = useState<ListaDispositivos | null>(null)
  const [sinConexion, setSinConexion] = useState(false)
  const [cargando, setCargando] = useState(false)
  const [filtro, setFiltro] = useState<Filtro>('todos')
  const [dialogo, setDialogo] = useState<Dialogo | null>(null)
  const [copiado, setCopiado] = useState<string | null>(null)
  const sync = useSyncStore()
  const filasCompartir = useCompartirStore(s => s.filas)
  useEffect(() => { void useCompartirStore.getState().cargar().catch(() => {}) }, [])
  // 38b: la última configuración copiada a esta PC (se puede deshacer durante 7 días).
  const [copia, setCopia] = useState<{ origen: string; en: string } | null>(null)
  const leerCopia = useCallback(() => { void getDb().then(copiaParaDeshacer).then(setCopia).catch(() => setCopia(null)) }, [])
  useEffect(leerCopia, [leerCopia])

  const refrescar = useCallback(async () => {
    setCargando(true)
    try { setLista(await listarDispositivos()); setSinConexion(false) }
    catch (e) {
      if (e instanceof ErrorDispositivos && e.codigo === 'sin_conexion') {
        setSinConexion(true)
        setLista(l => l)
        if (!lista) setLista(await ultimaListaVista())
      } else toast.error(e instanceof Error ? e.message : 'No se pudo leer la lista')
    } finally { setCargando(false) }
  }, [lista])
  useEffect(() => {
    void refrescar()
    const t = setInterval(() => void refrescar(), REFRESCO_MS)
    return () => clearInterval(t)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const accion = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); toast.success(ok); setDialogo(null); await refrescar() }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo completar') }
  }

  const disps = lista?.dispositivos ?? []
  const max = lista?.licencia.max_equipos ?? 4
  const enUso = (d: Dispositivo) => d.en_linea && !!d.usuario_actual
  const visibles = disps.filter(d => filtro === 'todos' || (filtro === 'uso' ? enUso(d) : !enUso(d)))
  const libres = Math.max(0, max - disps.length)
  const nombreLocal = useMemo(() => new Map((lista?.locales ?? []).map(l => [l.id, l.nombre])), [lista])
  const cajasDe = (local: string) => disps.filter(d => d.local_id === local).length
  const hayOtrosLocales = (lista?.locales.length ?? 0) > 1
  /** La línea COMPARTE de cada tarjeta (Dispositivos.dc.html). */
  const textoDe = (d: Dispositivo): string => {
    if (!d.local_id) return 'Nada todavía: elegí su local con «Cambiar de local».'
    const nombre = nombreLocal.get(d.local_id) ?? 'su local'
    const entreLocales = textoComparte(valoresDe(d.local_id, filasCompartir))
    if (cajasDe(d.local_id) > 1) return `Todo, con las otras cajas de ${nombre}.${hayOtrosLocales ? ` Con los otros locales: ${entreLocales.charAt(0).toLowerCase()}${entreLocales.slice(1)}` : ''}`
    return hayOtrosLocales ? entreLocales : 'Todo: es el único local por ahora.'
  }
  const copiar = (id: string) => void navigator.clipboard.writeText(id).then(() => { setCopiado(id); setTimeout(() => setCopiado(null), 1500) }).catch(() => {})

  return (
    <div className="flex flex-col gap-4 text-cuerpo text-texto">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-[22px] font-semibold tracking-[-0.02em]">Dispositivos</h2>
          <p className="mt-1 text-[14px] text-texto-2">Tu plan de $ 50.000 por mes incluye hasta {max} dispositivos a la vez. Solo lo ve el dueño.</p>
        </div>
        <div className="flex items-center gap-3.5 rounded-[14px] border border-borde bg-superficie px-4 py-3">
          <div aria-hidden="true" className="flex gap-[5px]">
            {Array.from({ length: max }, (_, i) => <span key={i} className={cn('h-2 w-[22px] rounded-[4px]', i < disps.length ? 'bg-acento' : 'bg-borde')} />)}
          </div>
          <div>
            <div className="text-[15px] font-semibold">{disps.length} de {max} dispositivos</div>
            <div className="text-[12px] text-texto-2">Licencia VLRA-····-{lista?.licencia.clave_final ?? '····'} · {max} incluidos</div>
          </div>
          <Boton className="h-9 px-3" disabled={sync.fase === 'sincronizando'} onClick={() => void sincronizar().then(() => refrescar())}>
            {sync.fase === 'sincronizando' ? 'Sincronizando…' : 'Sincronizar ahora'}
          </Boton>
          <button type="button" onClick={() => void refrescar()} disabled={cargando} aria-label="Refrescar" title="Refrescar"
            className="rounded-control p-1.5 text-texto-3 hover:bg-superficie-suave hover:text-texto disabled:opacity-50">
            <RefreshCw size={15} className={cn(cargando && 'animate-spin')} />
          </button>
        </div>
      </header>

      {copia && (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-tarjeta border border-borde bg-superficie px-4 py-3 text-[13px]">
          <CopyPlus size={15} className="text-texto-2" aria-hidden="true" />
          <span className="flex-1">
            Configuración copiada de <span className="font-medium">{copia.origen}</span> · {new Date(copia.en).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}.
            <span className="text-texto-2"> «Deshacer» vuelve a la configuración que tenía esta PC (hasta 7 días).</span>
          </span>
          <Boton className="h-8 px-3" onClick={() => setDialogo({ tipo: 'deshacer' })}><Undo2 size={14} />Deshacer</Boton>
        </div>
      )}

      {sinConexion && (
        <div role="status" className="flex items-center gap-2 rounded-tarjeta border border-alerta/30 bg-alerta-suave px-4 py-3 text-[13px]">
          <WifiOff size={15} className="text-alerta" aria-hidden="true" />
          Sin conexión. Mostrando lo último que se vio{lista?.leido ? `, a las ${hora(lista.leido)}` : ''}.
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {([['todos', `Todos (${disps.length})`], ['uso', `En uso (${disps.filter(enUso).length})`], ['sin', `Sin uso (${disps.filter(d => !enUso(d)).length})`]] as [Filtro, string][]).map(([id, t]) => (
          <button key={id} type="button" onClick={() => setFiltro(id)} aria-pressed={filtro === id}
            className={cn('h-[34px] rounded-pastilla border px-3.5 text-[13px]', filtro === id ? 'border-texto bg-texto text-superficie' : 'border-borde-fuerte bg-superficie text-texto')}>{t}</button>
        ))}
      </div>

      {!lista && !sinConexion && <p className="text-[13px] text-texto-3">Cargando…</p>}

      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
        {visibles.map(d => {
          const uso = enUso(d)
          const abierta = d.en_linea && !d.usuario_actual
          const ultimo = conRol(d.usuario_actual, d.rol_actual) ?? conRol(d.ultimo_usuario, d.ultimo_rol)
          return (
            <article key={d.id} className={cn('flex flex-col gap-3.5 rounded-panel border bg-superficie p-[18px]', d.en_linea ? 'border-ok/30' : 'border-borde')}>
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-superficie-suave"><Monitor size={22} className="text-texto-2" aria-hidden="true" /></span>
                  <div className="min-w-0">
                    <div className="truncate text-[16px] font-semibold">{nombrePC(d)}</div>
                    <div className="text-[13px] text-texto-2">{d.local_id ? nombreLocal.get(d.local_id) ?? 'Local archivado' : 'Sin local'}</div>
                  </div>
                </div>
                {d.es_esta && <span className="whitespace-nowrap rounded-pastilla bg-superficie-suave px-2.5 py-1 font-mono text-[11px] text-texto-3">ESTA PC</span>}
              </div>
              <div className={cn('flex items-center gap-3 rounded-[12px] px-3.5 py-3', d.en_linea ? 'bg-ok-suave' : 'bg-superficie-suave')}>
                <span aria-hidden="true" className={cn('h-3 w-3 shrink-0 rounded-full', d.en_linea ? 'bg-ok' : 'bg-texto-3', uso && 'animate-latido')} />
                <div className="min-w-0">
                  <div className={cn('text-[14px] font-medium', d.en_linea ? 'text-ok' : 'text-texto-2')}>
                    {uso ? `En uso · ${conRol(d.usuario_actual, d.rol_actual)}` : abierta ? 'Abierta · sin usuario' : `Última vez: ${ultimo ?? 'sin datos'} · ${haceLegible(d.ultimo_contacto)}`}
                  </div>
                  <div className="mt-0.5 text-[12.5px] text-texto-2">
                    {uso
                      ? `Desde las ${d.sesion_desde ? hora(d.sesion_desde) : '—'} · ${d.ventas_hoy ?? 0} venta${d.ventas_hoy === 1 ? '' : 's'} hoy`
                      : abierta ? `Velora abierta, con la pantalla bloqueada${ultimo ? ` · antes: ${ultimo}` : ''}`
                      : `Sin conexión${d.ventas_hoy ? ` · ${d.ventas_hoy} venta${d.ventas_hoy === 1 ? '' : 's'} hoy` : ''}`}
                  </div>
                </div>
              </div>
              <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3.5 gap-y-1.5 text-[13px]">
                <dt className="text-texto-2">ID del equipo</dt>
                <dd className="m-0 flex items-center justify-end gap-1.5 font-mono">
                  {idCorto(d.id_equipo)}
                  <button type="button" onClick={() => copiar(d.id_equipo)} aria-label="Copiar el ID completo" title="Copiar el ID completo"
                    className="rounded-control p-1 text-texto-3 hover:bg-superficie-suave hover:text-texto">{copiado === d.id_equipo ? <Check size={13} /> : <Copy size={13} />}</button>
                </dd>
                <dt className="text-texto-2">Número de caja</dt>
                <dd className="m-0 flex items-center justify-end">
                  <select value={d.nro_caja ?? ''} disabled={sinConexion} aria-label={`Número de caja de ${nombrePC(d)}`}
                    title="Numera las ventas de esta PC: «Caja 2 · N.º 000142». Si otra PC tenía ese número, intercambian."
                    onChange={e => { const n = Number(e.target.value); if (n) void accion(() => cambiarNroCaja(d.id, n), `Ahora es la caja ${n}`) }}
                    className="h-8 rounded-control border border-borde-fuerte bg-superficie px-2 font-mono text-[13px] outline-none focus:border-texto">
                    {d.nro_caja == null && <option value="">Sin número</option>}
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => <option key={n} value={n}>Caja {n}</option>)}
                  </select>
                </dd>
                <dt className="text-texto-2">Última sincronización</dt><dd className="m-0 text-right">{d.ultima_sync ? haceLegible(d.ultima_sync) : 'todavía no'}</dd>
                {d.es_esta && <><dt className="text-texto-2">Cambios para subir</dt><dd className="m-0 text-right font-mono">{sync.pendientes}</dd></>}
                <dt className="text-texto-2">Sistema y versión</dt><dd className="m-0 text-right font-mono">{d.sistema ?? '—'} · {d.version_app ?? '—'}</dd>
                {!d.es_esta && <><dt className="text-texto-2">Configuración</dt><dd className="m-0 text-right">{d.config_en ? haceLegible(d.config_en).replace(/^hace/, 'de hace').replace(/^ayer/, 'de ayer') : 'todavía no la subió'}</dd></>}
              </dl>
              <div className="flex items-start gap-2.5 border-t border-borde pt-3">
                <span className="pt-0.5 font-mono text-[11px] tracking-[0.08em] text-texto-3">COMPARTE</span>
                <span className="flex-1 text-[13px] leading-[1.45]">{textoDe(d)}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <Boton className="h-9 px-3.5" onClick={() => setDialogo({ tipo: 'renombrar', d })} disabled={sinConexion}>Renombrar</Boton>
                <Boton className="h-9 px-3.5" disabled={!d.local_id} title={!d.local_id ? 'Primero elegí su local' : undefined}
                  onClick={() => { if (d.local_id) setDialogo({ tipo: 'compartir', local: d.local_id, nombre: nombreLocal.get(d.local_id) ?? 'Este local', cajas: cajasDe(d.local_id) }) }}>Qué comparte</Boton>
                <Boton className="h-9 px-3.5" onClick={() => setDialogo({ tipo: 'local', d })} disabled={sinConexion}>Cambiar de local</Boton>
                <Boton className="ml-auto h-9 border-error/30 px-3.5 text-error" onClick={() => setDialogo({ tipo: 'desvincular', d })}
                  disabled={sinConexion || d.es_esta} title={d.es_esta ? 'Esta PC se desvincula desde Licencia y soporte → Pasar la licencia a otra PC' : undefined}>Desvincular</Boton>
              </div>
              {!d.es_esta && (
                <div className="flex flex-col gap-1 border-t border-borde pt-3">
                  <Boton className="h-9 self-start px-3.5" onClick={() => setDialogo({ tipo: 'copiar', d })} disabled={sinConexion || !d.config_en}
                    title={!d.config_en ? 'Esa PC todavía no subió su configuración' : undefined}><CopyPlus size={14} />Copiar su configuración a esta PC</Boton>
                  <p className="text-[12px] text-texto-3">Trae su ticket, apariencia, umbrales de caja y demás ajustes, y los adapta a esta PC (impresora, pantalla). Antes se guarda una copia para deshacer.</p>
                </div>
              )}
            </article>
          )
        })}
        {filtro !== 'uso' && lista && libres > 0 && (
          <article className="flex min-h-[300px] flex-col items-center justify-center gap-2.5 rounded-panel border-[1.5px] border-dashed border-borde-fuerte p-[18px] text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-acento-suave"><Plus size={22} className="text-acento-hover" aria-hidden="true" /></span>
            <div className="text-[15px] font-semibold">{textoLugares(libres)}</div>
            <div className="max-w-[320px] text-[13px] leading-normal text-texto-2">Instalá Velora en otra computadora y activala con la misma clave. Ahí elegís si es otra caja o un local nuevo, y qué comparte.</div>
            <Boton principal className="h-10 px-4" onClick={() => abrirAyuda('guia', 'sumar-pc')}>Ver cómo se vincula</Boton>
          </article>
        )}
      </div>

      <section className={cn(panel, 'flex flex-col gap-3 px-5 py-[18px]')}>
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="text-[15px] font-semibold">Locales</h2>
          <Boton className="h-[34px] px-3.5" onClick={() => setDialogo({ tipo: 'nuevo-local' })} disabled={sinConexion}><Plus size={14} />Nuevo local</Boton>
        </div>
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
          {(lista?.locales ?? []).map(l => {
            const n = disps.filter(d => d.local_id === l.id).length
            return (
              <div key={l.id} className="flex flex-col gap-1 rounded-[12px] bg-superficie-suave px-3.5 py-3">
                <div className="text-[14px] font-semibold">{l.nombre}</div>
                {l.direccion && <div className="text-[12.5px] text-texto-2">{l.direccion}</div>}
                <div className="text-[12.5px] text-texto-2">{n === 0 ? 'Sin computadoras' : n === 1 ? '1 caja' : `${n} cajas · comparten productos y stock`}</div>
                <div className="mt-1 flex gap-3 text-[12px]">
                  <button type="button" disabled={sinConexion} className="text-texto underline-offset-2 hover:underline disabled:opacity-50"
                    onClick={() => setDialogo({ tipo: 'editar-local', id: l.id, nombre: l.nombre, direccion: l.direccion ?? '' })}>Renombrar</button>
                  <button type="button" disabled={sinConexion || n > 0} title={n > 0 ? 'Pasá sus computadoras a otro local antes de archivarlo' : undefined}
                    className="text-texto underline-offset-2 hover:underline disabled:opacity-40"
                    onClick={() => void (async () => {
                      const pin = await confirmarConPinDueno({ accion: 'archivar_local', titulo: `Archivar «${l.nombre}»` })
                      if (pin) await accion(() => archivarLocal(l.id, pin), `«${l.nombre}» archivado`)
                    })()}>Archivar</button>
                </div>
              </div>
            )
          })}
          {disps.some(d => !d.local_id) && (
            <div className="rounded-[12px] bg-superficie-suave px-3.5 py-3">
              <div className="text-[14px] font-semibold">Sin local</div>
              <div className="text-[12.5px] text-texto-2">{disps.filter(d => !d.local_id).length} equipo{disps.filter(d => !d.local_id).length === 1 ? '' : 's'}</div>
            </div>
          )}
        </div>
        <div className="flex items-start gap-2 text-[12.5px] leading-normal text-texto-2">
          <Info size={14} className="mt-0.5 shrink-0 text-texto-3" aria-hidden="true" />
          <span>
            Las cajas de un mismo local comparten todo. Entre locales, cada uno comparte solo lo que elegiste (inventario, clientes, presupuestos, OTs, tareas y demás).
            Cada dispositivo tiene su propia caja y su propio cierre. Los datos viajan cifrados y cada local sigue funcionando sin internet: lo que se hace sin conexión se sincroniza al volver.
          </span>
        </div>
      </section>

      {dialogo?.tipo === 'renombrar' && (
        <DialogoTexto titulo="Renombrar la computadora" etiquetaCampo="Nombre" inicial={nombrePC(dialogo.d)} onCerrar={() => setDialogo(null)}
          onGuardar={v => accion(() => renombrarDispositivo(dialogo.d.id, v), 'Nombre guardado')} />
      )}
      {dialogo?.tipo === 'local' && (
        <DialogoLocal d={dialogo.d} lista={lista} onCerrar={() => setDialogo(null)}
          onGuardar={async id => {
            const pin = await confirmarConPinDueno({ accion: 'cambiar_local_pc', titulo: `Cambiar «${nombrePC(dialogo.d)}» de local` })
            if (pin) await accion(() => cambiarLocal(dialogo.d.id, id, pin), 'Local cambiado')
          }} />
      )}
      {dialogo?.tipo === 'desvincular' && (
        <Dialogo abierto titulo="Desvincular la computadora" onCerrar={() => setDialogo(null)} ancho="w-[460px]"
          acciones={<>
            <Boton onClick={() => setDialogo(null)}>Cancelar</Boton>
            <Boton peligro onClick={() => void (async () => {
              const d = dialogo.d
              const pin = await confirmarConPinDueno({ accion: 'desvincular_pc', titulo: `Desvincular «${nombrePC(d)}»`, resumen: ['ID del equipo', idCorto(d.id_equipo)] })
              if (!pin) return
              await accion(async () => {
                await desvincularDispositivo(d.id, pin)
                await registrarActividad({ modulo: 'Configuración', accion: 'Desvinculó una computadora de la licencia', detalle: `${nombrePC(d)} (${idCorto(d.id_equipo)})` })
              }, `«${nombrePC(d)}» desvinculada: el lugar quedó libre`)
            })()}>Desvincular</Boton>
          </>}>
          <div className="flex flex-col gap-2 pb-2 text-[13px]">
            <p><span className="font-medium">{nombrePC(dialogo.d)}</span> deja de usar la licencia y libera su lugar. La próxima vez que se conecte vuelve a la pantalla de activación.</p>
            <p className="text-texto-2">Sus datos quedan guardados en esa computadora: no se borra nada. Te pide el PIN del dueño.</p>
          </div>
        </Dialogo>
      )}
      {dialogo?.tipo === 'copiar' && (
        <AsistenteCopiarConfig d={dialogo.d} nombre={`${nombrePC(dialogo.d)}${dialogo.d.local_id && nombreLocal.get(dialogo.d.local_id) ? ` · ${nombreLocal.get(dialogo.d.local_id)}` : ''}`}
          haceCuanto={haceLegible} onCerrar={() => setDialogo(null)} onListo={leerCopia} />
      )}
      {dialogo?.tipo === 'deshacer' && copia && (
        <Dialogo abierto titulo="Deshacer la configuración copiada" onCerrar={() => setDialogo(null)}
          acciones={<>
            <Boton onClick={() => setDialogo(null)}>Cancelar</Boton>
            <Boton principal onClick={() => void (async () => {
              try {
                await deshacerCopia(await getDb())
                await recargarConfiguracion()
                await registrarActividad({ modulo: 'Configuración', accion: 'Deshizo la configuración copiada de otra computadora', detalle: copia.origen })
                toast.success('Esta PC volvió a la configuración que tenía')
                setDialogo(null); leerCopia()
              } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo deshacer') }
            })()}>Deshacer</Boton>
          </>}>
          <p className="pb-2 text-[13px]">Esta PC vuelve exactamente a la configuración que tenía antes de copiar la de <span className="font-medium">{copia.origen}</span>. Si después cambiaste a mano alguno de esos ajustes, también vuelve atrás.</p>
        </Dialogo>
      )}
      {dialogo?.tipo === 'compartir' && (
        <DialogoCompartir local={dialogo.local} nombre={dialogo.nombre} cajas={dialogo.cajas} onCerrar={() => setDialogo(null)} />
      )}
      {dialogo?.tipo === 'nuevo-local' && (
        <DialogoLocalNuevo titulo="Nuevo local" inicial={{ nombre: '', direccion: '' }} onCerrar={() => setDialogo(null)}
          onGuardar={(n, dir, mp) => accion(() => crearLocal(n, dir, mp), `Local «${n}» creado`)} />
      )}
      {dialogo?.tipo === 'editar-local' && (
        <DialogoLocalNuevo titulo="Renombrar el local" inicial={{ nombre: dialogo.nombre, direccion: dialogo.direccion }} onCerrar={() => setDialogo(null)}
          onGuardar={(n, dir, mp) => accion(() => renombrarLocal(dialogo.id, n, dir, mp), 'Local guardado')} />
      )}
    </div>
  )
}

const DialogoTexto = ({ titulo, etiquetaCampo, inicial, onCerrar, onGuardar }: { titulo: string; etiquetaCampo: string; inicial: string; onCerrar: () => void; onGuardar: (v: string) => Promise<void> }) => {
  const [v, setV] = useState(inicial)
  const [ocupado, setOcupado] = useState(false)
  const guardar = async () => { if (!v.trim()) return; setOcupado(true); await onGuardar(v.trim()); setOcupado(false) }
  return (
    <Dialogo abierto titulo={titulo} onCerrar={onCerrar} acciones={<><Boton onClick={onCerrar}>Cancelar</Boton><Boton principal disabled={!v.trim() || ocupado} onClick={() => void guardar()}>Guardar</Boton></>}>
      <label className={etiqueta}>{etiquetaCampo}
        <input autoFocus value={v} onChange={e => setV(e.target.value)} maxLength={40} className={campo} onKeyDown={e => { if (e.key === 'Enter') void guardar() }} />
      </label>
    </Dialogo>
  )
}

const DialogoLocal = ({ d, lista, onCerrar, onGuardar }: { d: Dispositivo; lista: ListaDispositivos | null; onCerrar: () => void; onGuardar: (id: string) => Promise<void> }) => {
  const [id, setId] = useState(d.local_id ?? lista?.locales[0]?.id ?? '')
  const [ocupado, setOcupado] = useState(false)
  return (
    <Dialogo abierto titulo={`Local de «${nombrePC(d)}»`} onCerrar={onCerrar}
      acciones={<><Boton onClick={onCerrar}>Cancelar</Boton><Boton principal disabled={!id || ocupado} onClick={() => void (async () => { setOcupado(true); await onGuardar(id); setOcupado(false) })()}>Guardar</Boton></>}>
      {lista?.locales.length ? (
        <label className={etiqueta}>Local
          <select value={id} onChange={e => setId(e.target.value)} className={campo}>
            {lista.locales.map(l => <option key={l.id} value={l.id}>{l.nombre}</option>)}
          </select>
        </label>
      ) : <p className="text-[13px] text-texto-2">Todavía no hay locales: creá uno en la sección Locales.</p>}
    </Dialogo>
  )
}

const DialogoLocalNuevo = ({ titulo, inicial, onCerrar, onGuardar }: { titulo: string; inicial: { nombre: string; direccion: string }; onCerrar: () => void; onGuardar: (n: string, d: string, mp: DireccionMP) => Promise<void> }) => {
  const [nombre, setNombre] = useState(inicial.nombre)
  // 3.9.0: la dirección con los campos de Mercado Pago (la de antes se separa como se puede).
  const [direccion, setDireccion] = useState<DireccionMP>(() => (inicial.direccion ? parsearDireccion(inicial.direccion) : DIRECCION_VACIA))
  const [ocupado, setOcupado] = useState(false)
  const guardar = async () => { if (!nombre.trim()) return; setOcupado(true); await onGuardar(nombre.trim(), textoDireccionMP(direccion), direccion); setOcupado(false) }
  return (
    <Dialogo abierto titulo={titulo} onCerrar={onCerrar} acciones={<><Boton onClick={onCerrar}>Cancelar</Boton><Boton principal disabled={!nombre.trim() || ocupado} onClick={() => void guardar()}>Guardar</Boton></>}>
      <div className="flex flex-col gap-3 pb-1">
        <label className={etiqueta}>Nombre
          <input autoFocus value={nombre} onChange={e => setNombre(e.target.value)} maxLength={60} placeholder="Local Centro" className={campo} />
        </label>
        <CamposDireccionMP valor={direccion} onCambiar={setDireccion} />
      </div>
    </Dialogo>
  )
}

/**
 * «Qué comparte» (46): el paso 2 de Vincular para un local que ya existe. Primero se elige, después
 * se ve el resumen de lo que va a pasar y recién ahí se aplica (con el PIN del dueño).
 */
const DialogoCompartir = ({ local, nombre, cajas, onCerrar }: { local: string; nombre: string; cajas: number; onCerrar: () => void }) => {
  const filas = useCompartirStore(s => s.filas)
  const [valores, setValores] = useState<Valores>(() => valoresDe(local, filas))
  const [resumen, setResumen] = useState<string[] | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const cambia = MODULOS.some(m => m.siempre === null && valores[m.id] !== comparte(local, m.id, filas))

  const revisar = async () => {
    setOcupado(true)
    try { setResumen(await resumenDelCambio(local, valores)) }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo armar el resumen') }
    finally { setOcupado(false) }
  }
  const aplicar = async () => {
    const pin = await confirmarConPinDueno({ accion: 'compartir_local', titulo: `Cambiar qué comparte «${nombre}»`, resumen: ['Comparte', textoComparte(valores)] })
    if (!pin) return
    setOcupado(true)
    try {
      await guardarCompartir(local, valores)
      await registrarActividad({ modulo: 'Configuración', accion: 'Cambió qué comparte un local', detalle: `${nombre}: ${textoComparte(valores)}` })
      toast.success(`Listo: ${nombre} ya comparte lo nuevo`)
      void sincronizar().catch(() => {})
      onCerrar()
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar') }
    finally { setOcupado(false) }
  }

  return (
    <Dialogo abierto titulo={resumen ? 'Antes de aplicar' : `Qué comparte ${nombre}`} onCerrar={onCerrar} ancho="w-[640px]"
      acciones={resumen
        ? <><Boton onClick={() => setResumen(null)} disabled={ocupado}>Volver</Boton><Boton principal disabled={ocupado} onClick={() => void aplicar()}>{ocupado ? 'Aplicando…' : 'Aplicar'}</Boton></>
        : <><Boton onClick={onCerrar}>Cancelar</Boton><Boton principal disabled={!cambia || ocupado} onClick={() => void revisar()}>{ocupado ? 'Revisando…' : 'Revisar el cambio'}</Boton></>}>
      {resumen ? (
        <div className="flex flex-col gap-3 pb-2 text-[13.5px] leading-normal">
          <p className="text-texto-2">Esto es lo que va a pasar en {nombre}. No se mueve ni se borra nada: si después volvés atrás, queda como estaba.</p>
          <ul className="flex flex-col gap-2">
            {resumen.map(l => <li key={l} className="rounded-[12px] bg-superficie-suave px-3.5 py-2.5">{l}</li>)}
          </ul>
          <p className="text-[12.5px] text-texto-3">Las otras computadoras se enteran en la próxima sincronización. Te pide el PIN del dueño.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-3 pb-2">
          <p className="text-[13.5px] text-texto-2">
            {cajas > 1 ? `Las ${cajas} cajas de ${nombre} comparten todo entre ellas. ` : ''}Elegí qué comparte {nombre} con los otros locales.
          </p>
          <ModulosCompartir valores={valores} onCambiar={setValores} />
        </div>
      )}
    </Dialogo>
  )
}
