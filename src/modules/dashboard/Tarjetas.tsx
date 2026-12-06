import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { getDb } from '../../db'
import { toast } from '../../store/toastStore'
import { useNavigationStore } from '../../store/navigationStore'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { useSyncStore } from '../../sync/motor'
import { useRecarga } from '../../lib/refrescar'
import { formatearPesos } from '../../lib/dinero'
import { listarDispositivos, ultimaListaVista } from '../../lib/dispositivos'
import { misCajasHoy, proximasEntregas, proximosTurnos, type FilaProxima, type MisCajas, type EstadoCaja } from '../../lib/inicioTarjetas'
import { crearTarea, cuandoAtrasada, listarTareas, marcarTarea, veTodasLasTareas, type Tarea } from '../../lib/tareas'
import {
  estadoServidor, historialLocal, instalarAhora, marcarNotasVistas, puedeActualizar, tarjetaActualizacion, useActualizacion,
  versionDeLasNotas, type Novedad,
} from '../../lib/actualizador'

// Las tarjetas del Inicio nuevo (Inicio.dc.html, 45): Mis cajas y locales, Próximos turnos (o
// Próximas entregas), Tareas de hoy y Actualizaciones.

const pesos = (n: number) => formatearPesos(n, { sinCentavosSiCero: true })
const fila = 'mt-2 flex items-center gap-3 border-t border-borde py-[11px]'

const Tarjeta = ({ titulo, derecha, children, className, id }: { titulo: string; derecha?: ReactNode; children: ReactNode; className?: string; id: string }) => (
  <section aria-labelledby={id} className={cn('min-w-0 rounded-panel border border-borde bg-superficie px-5 py-4', className)}>
    <div className="flex items-baseline justify-between gap-3">
      <h2 id={id} className="m-0 text-[15px] font-semibold">{titulo}</h2>
      {derecha}
    </div>
    {children}
  </section>
)
const Enlace = ({ children, onClick }: { children: ReactNode; onClick: () => void }) => (
  <button type="button" onClick={onClick} className="text-[12.5px] text-texto underline-offset-2 hover:text-texto-2 hover:underline">{children}</button>
)
const Vacio = ({ children }: { children: ReactNode }) => <p className={cn(fila, 'text-[13px] text-texto-3')}>{children}</p>

/** Vuelve a leer al cambiar el alcance, con cada sincronización y con F5. */
function useDatos<T>(leer: () => Promise<T>, clave: string): T | undefined {
  const ultimaSync = useSyncStore(s => s.ultimaSync)
  const [d, setD] = useState<T>()
  const cargar = useCallback(() => { leer().then(setD).catch(e => console.error('inicio: tarjeta', e)) }, [clave]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(cargar, [cargar, ultimaSync])
  useRecarga('dashboard', cargar)
  return d
}

// ── Mis cajas y locales (solo multi-local) ──────────────────────────────────

const PUNTO: Record<EstadoCaja, string> = { abierta: 'bg-ok', cerrada: 'bg-texto-3', sin_abrir: 'bg-borde-fuerte', sin_conexion: 'bg-alerta' }

export const MisCajasYLocales = ({ datos }: { datos: MisCajas }) => {
  const dueno = useAuthGlobalStore(s => s.usuario?.esAdminGeneral ?? false)
  const pedir = useNavigationStore(s => s.pedir)
  return (
    <Tarjeta id="mis-cajas" titulo="Mis cajas y locales"
      derecha={dueno ? <Enlace onClick={() => pedir({ modulo: 'configuracion', seccion: 'locales' })}>Ver todos</Enlace> : undefined}>
      {datos.filas.map(f => (
        <div key={f.equipo} className={fila}>
          <span aria-hidden="true" className={cn('h-2 w-2 shrink-0 rounded-full', f.conDiferencia ? 'bg-error' : PUNTO[f.estado])} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-seccion font-medium">{f.nombre}</span>
            <span className={cn('block truncate text-[12.5px]', f.conDiferencia ? 'text-error' : 'text-texto-2')}>{f.detalle}</span>
          </span>
          <span className="shrink-0 font-mono text-seccion font-semibold tabular-nums">{pesos(f.total)}</span>
        </div>
      ))}
      <div className={fila}>
        <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-texto" />
        <span className="min-w-0 flex-1">
          <span className="block text-seccion font-medium">Total de hoy</span>
          <span className="block text-[12.5px] text-texto-2">{datos.total.dispositivos} {datos.total.dispositivos === 1 ? 'dispositivo' : 'dispositivos'} · {datos.total.ventas} {datos.total.ventas === 1 ? 'venta' : 'ventas'}</span>
        </span>
        <span className="shrink-0 font-mono text-seccion font-semibold tabular-nums">{pesos(datos.total.total)}</span>
      </div>
    </Tarjeta>
  )
}

/** Las cajas del alcance (null con 1 PC: la tarjeta no aparece). La presencia se pide cada minuto. */
export function useMisCajas(clave: string): MisCajas | null | undefined {
  const [tick, setTick] = useState(0)
  useEffect(() => { const t = setInterval(() => setTick(x => x + 1), 60000); return () => clearInterval(t) }, [])
  return useDatos(() => misCajasHoy(() => listarDispositivos().catch(() => ultimaListaVista())), `${clave}:${tick}`)
}

// ── Próximos turnos / Próximas entregas ─────────────────────────────────────

export const Proximos = ({ tipo, clave }: { tipo: 'turnos' | 'entregas'; clave: string }) => {
  const setModule = useNavigationStore(s => s.setModule)
  const pedir = useNavigationStore(s => s.pedir)
  const filas = useDatos<FilaProxima[]>(() => (tipo === 'turnos' ? proximosTurnos() : proximasEntregas()), `${tipo}:${clave}`)
  const turnos = tipo === 'turnos'
  return (
    <Tarjeta id="proximos" titulo={turnos ? 'Próximos turnos' : 'Próximas entregas'}
      derecha={<Enlace onClick={() => setModule(turnos ? 'agenda' : 'ordenes-trabajo')}>{turnos ? 'Abrir agenda' : 'Ver órdenes'}</Enlace>}>
      {filas === undefined ? <Vacio>Cargando…</Vacio> : filas.length === 0 ? <Vacio>{turnos ? 'No quedan turnos por hoy.' : 'No hay entregas pendientes.'}</Vacio> : filas.map(f => (
        <button key={f.id} type="button" onClick={() => (turnos ? setModule('agenda') : pedir({ modulo: 'ordenes-trabajo', seccion: 'ficha', id: f.id }))}
          className={cn(fila, 'w-full gap-3.5 text-left hover:text-texto-2')}>
          <span className="w-11 shrink-0 font-mono text-[13px]">{f.hora}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-seccion font-medium">{f.titulo}</span>
            <span className="block truncate text-[12.5px] text-texto-2">{f.detalle}</span>
          </span>
          <span className={cn('shrink-0 rounded-pastilla px-2.5 py-1 text-[12px]', f.confirmado ? 'bg-ok-suave text-ok' : 'bg-alerta-suave text-alerta')}>{f.chip}</span>
        </button>
      ))}
    </Tarjeta>
  )
}

// ── Tareas de hoy ───────────────────────────────────────────────────────────

export const TareasDeHoy = ({ clave }: { clave: string }) => {
  const u = useAuthGlobalStore(s => s.usuario)
  const todas = veTodasLasTareas(u)
  const [nonce, setNonce] = useState(0)
  const tareas = useDatos<Tarea[]>(() => listarTareas(u), `${clave}:${u?.dni ?? ''}:${nonce}`)
  const [texto, setTexto] = useState('')
  const [para, setPara] = useState<number | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [empleados, setEmpleados] = useState<{ id: number; nombre: string }[]>([])
  useEffect(() => {
    if (!todas) return
    void getDb().then(db => db.select<{ id: number; nombre: string }[]>(`SELECT id, nombre FROM empleados WHERE COALESCE(activo, 1) = 1 ORDER BY nombre`))
      .then(setEmpleados).catch(() => setEmpleados([]))
  }, [todas])

  const hechas = tareas?.filter(t => t.hecha).length ?? 0
  const agregar = async () => {
    if (!texto.trim() || guardando) return
    setGuardando(true)
    try {
      await crearTarea(texto, todas ? para : (u?.empleadoId ?? null), u)
      setTexto(''); setNonce(n => n + 1)
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar la tarea') } finally { setGuardando(false) }
  }
  const tildar = async (t: Tarea) => {
    try { await marcarTarea(t.id, !t.hecha, u); setNonce(n => n + 1) } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo marcar la tarea') }
  }

  return (
    <Tarjeta id="tareas" titulo="Tareas de hoy"
      derecha={tareas?.length ? <span className="text-[12.5px] text-texto-2">{hechas} de {tareas.length} hechas</span> : undefined}>
      {tareas?.map(t => (
        <label key={t.id} className={cn('mt-1.5 flex cursor-pointer items-center gap-3 border-t border-borde py-[9px] text-seccion', t.hecha ? 'text-texto-2' : 'text-texto')}>
          <input type="checkbox" checked={t.hecha} onChange={() => void tildar(t)} className="h-[18px] w-[18px] shrink-0 accent-ok" />
          <span className={cn('min-w-0 flex-1', t.hecha && 'line-through')}>{t.texto}</span>
          {t.atrasada && <span className="shrink-0 text-[12px] text-alerta">{cuandoAtrasada(t.fecha)}</span>}
          <span className="shrink-0 text-[12.5px] text-texto-2">{(t.responsable ?? '').split(' ')[0] || 'Todos'}</span>
        </label>
      ))}
      {tareas?.length === 0 && <Vacio>No hay tareas para hoy. Sumá la primera abajo.</Vacio>}
      <div className="mt-1.5 flex items-center gap-2 border-t border-borde pt-2.5">
        <input value={texto} onChange={e => setTexto(e.target.value.slice(0, 200))} onKeyDown={e => { if (e.key === 'Enter') void agregar() }}
          placeholder="Nueva tarea…" aria-label="Nueva tarea (Enter guarda)" disabled={guardando}
          className="h-9 min-w-0 flex-1 rounded-control border border-borde-fuerte bg-superficie px-3 text-[13.5px] text-texto outline-none placeholder:text-texto-3 focus:border-texto" />
        {todas && (
          <select value={para ?? ''} onChange={e => setPara(e.target.value ? Number(e.target.value) : null)} aria-label="Para quién es la tarea"
            className="h-9 max-w-[140px] rounded-control border border-borde-fuerte bg-superficie px-2 text-[13px] text-texto">
            <option value="">Para todos</option>
            {empleados.map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}
          </select>
        )}
      </div>
    </Tarjeta>
  )
}

// ── Actualizaciones ─────────────────────────────────────────────────────────

export const Actualizaciones = () => {
  const a = useActualizacion()
  const u = useAuthGlobalStore(s => s.usuario)
  const pedir = useNavigationStore(s => s.pedir)
  const t = tarjetaActualizacion(a)
  const version = versionDeLasNotas(a)
  const [notasInstalada, setNotasInstalada] = useState<Novedad[]>([])
  const [instalando, setInstalando] = useState(false)

  // Al abrir el Inicio, las novedades quedan vistas (se apaga el punto del menú).
  useEffect(() => { void marcarNotasVistas() }, [version])
  useEffect(() => {
    if (t.hayNueva || !a.instalada) return
    let vivo = true
    void (async () => {
      const srv = await estadoServidor().catch(() => null)
      const v = srv?.versiones.find(x => x.version === a.instalada) ?? (await historialLocal().catch(() => [])).find(x => x.version === a.instalada)
      if (vivo) setNotasInstalada(v?.notas ?? [])
    })()
    return () => { vivo = false }
  }, [t.hayNueva, a.instalada])

  const notas = (t.hayNueva ? a.proxima?.notas ?? [] : notasInstalada).slice(0, 3)
  const actualizar = async () => {
    setInstalando(true)
    try { const motivo = await instalarAhora(); if (motivo) toast.error(motivo) } finally { setInstalando(false) }
  }

  return (
    <section aria-labelledby="act" className={cn('flex min-w-0 flex-col gap-2.5 rounded-panel border bg-superficie px-5 py-4', t.hayNueva ? 'border-acento/40' : 'border-borde')}>
      <div className="flex items-center justify-between gap-2.5">
        <h2 id="act" className="m-0 text-[15px] font-semibold">Actualizaciones</h2>
        <span className={cn('rounded-pastilla px-2.5 py-1 text-[12px] font-medium', t.hayNueva ? 'bg-acento-suave text-acento-texto' : 'bg-ok-suave text-ok')}>{t.chip}</span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-tarjeta bg-superficie-suave px-3.5 py-3">
        <span className="min-w-0">
          <span className="block text-titulo font-semibold">{t.titulo}</span>
          <span className="block text-[12.5px] text-texto-2">{t.sub}</span>
        </span>
        {t.lista && puedeActualizar(u) && (
          <button type="button" onClick={() => void actualizar()} disabled={instalando || a.fase === 'instalando'}
            className="min-h-10 rounded-control bg-acento px-4 text-[13.5px] font-semibold text-white hover:bg-acento-hover disabled:opacity-50">
            {a.fase === 'instalando' ? 'Instalando…' : 'Actualizar ahora'}
          </button>
        )}
      </div>
      {notas.length > 0 && <div className="font-mono text-etiqueta text-texto-3">{t.cambiosTitulo}</div>}
      {notas.map((c, i) => (
        <div key={i} className="flex gap-2.5 text-[13.5px] leading-snug">
          <span className="shrink-0 font-semibold text-acento-texto">{c.tipo}</span><span>{c.titulo}</span>
        </div>
      ))}
      {u?.esAdminGeneral && (
        <button type="button" onClick={() => pedir({ modulo: 'configuracion', seccion: 'actualizar' })}
          className="mt-0.5 w-fit text-[12.5px] text-texto underline-offset-2 hover:text-texto-2 hover:underline">Ver todas las versiones</button>
      )}
    </section>
  )
}
