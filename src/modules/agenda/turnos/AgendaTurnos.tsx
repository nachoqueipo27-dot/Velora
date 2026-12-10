import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Plus, X } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { toast } from '../../../store/toastStore'
import { tokens } from '../../../lib/tokens'
import { formatearPesos } from '../../../lib/dinero'
import { useAgendaTurnos, diasDeVista, ocupacionDia } from '../../../store/agendaTurnosStore'
import { useAgendaStore } from '../../../store/agendaStore'
import { usePosStore } from '../../../store/posStore'
import { useNavigationStore } from '../../../store/navigationStore'
import { SelectorAlcance, useAlcance } from '../../../components/ui/SelectorAlcance'
import { localVisto } from '../../../lib/agenda/localTurnos'
import { traerAlAbrirAgenda } from '../../../lib/agenda/reservasOnline'
import { autorizar } from '../../../lib/autorizacion'
import { useEdicion } from '../../../lib/permisos'
import { cargarTurno as cargarTurnoPorId, cambiarEstado, cargarTurnos, conflictosDe, contextoDelDia, duracion, local, moverTurno, ocupa, type EstadoTurno, type Turno } from '../../../lib/agenda/turnos'
import { mensajeDeCita, mensajeDeTurnoNuevo } from '../../../lib/whatsapp/mensajes'
import { avisoEmpezarCerrado, cerrarAvisoEmpezar, type VistaTurnos } from '../../../lib/agenda/config'
import { useAuthGlobalStore } from '../../../store/authGlobalStore'
import { Boton, Dialogo, campo, etiqueta, panel } from '../../../components/ui/kit'
import { DialogoAviso } from '../../../components/whatsapp/DialogoAviso'
import type { Cita } from '../../../types/agenda'
import { ModalCita } from '../ModalCita'
import { VistaDia, type CambioTurno } from './VistaDia'
import { VistaSemana } from './VistaSemana'
import { VistaLinea, type Mostrar } from './VistaLinea'
import { VistaMes } from './VistaMes'
import { VistaLista } from './VistaLista'
import { PanelTurno, DialogoCobrarSena } from './PanelTurno'
import { ListaEspera } from './ListaEspera'
import { ModalTurno, type InicialTurno } from './ModalTurno'
import { CobroSena, type PedidoSena } from './CobroSena'
import { hora, nombreCorto } from './comun'
import { useRecarga } from '../../../lib/refrescar'

// Agenda de turnos (39b): desplegable "Vista" con 5 opciones (Día por profesional, Semana, Línea
// de tiempo, Mes y Lista). La vista elegida se recuerda por PC; la de fábrica es Día.
// 39d: con multi-local, el dueño (o una PC de "Casa") elige "Todos los locales / Local Centro / …";
// los demás ven su local fijo.

const VISTAS: { id: VistaTurnos; t: string }[] = [
  { id: 'dia', t: 'Día por profesional' }, { id: 'semana', t: 'Semana' }, { id: 'linea', t: 'Línea de tiempo' }, { id: 'mes', t: 'Mes' }, { id: 'lista', t: 'Lista' },
]
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export const AgendaTurnos = () => {
  const st = useAgendaTurnos()
  const { vista, fecha, turnos, pros, config, jornadas, seleccionado, seleccionar, iniciar, recargar, setVista, mover, irA, gestiona, filtroPro, setFiltroPro } = st
  const ed = useEdicion('agenda')
  const alc = useAlcance('agenda')
  const [modal, setModal] = useState<InicialTurno | null>(null)
  const [mostrar, setMostrar] = useState<Mostrar>('ambos')
  const [pregunta, setPregunta] = useState<{ t: Turno; c: CambioTurno; sobreturno: boolean } | null>(null)
  const [aviso, setAviso] = useState<number | null>(null)
  const [manana, setManana] = useState(false)
  const [cobrarSena, setCobrarSena] = useState<Turno | null>(null)
  const [pedido, setPedido] = useState<PedidoSena | null>(null)
  const [editarCita, setEditarCita] = useState<Cita | null>(null)

  // 48: al abrir la Agenda se traen las reservas online (si están activadas).
  useEffect(() => { traerAlAbrirAgenda() }, [])
  useEffect(() => {
    const t = setInterval(() => void useAgendaTurnos.getState().recargar(), 60000)
    return () => clearInterval(t)
  }, [])
  // F5 / ↻ (41): vuelve a leer los turnos sin cambiar la vista ni el día.
  useRecarga('agenda', () => useAgendaTurnos.getState().iniciar())
  // Al cambiar de local se vuelven a leer los profesionales, los recursos y los turnos.
  useEffect(() => { void iniciar() }, [iniciar, alc.clave])

  // 39c: la ficha del cliente pide "Darle un turno" (con el cliente cargado) o "Ver en la agenda".
  const pedidoNav = useNavigationStore(s => s.pedido)
  useEffect(() => {
    const p = useNavigationStore.getState().tomarPedido('agenda')
    if (!p?.id) return
    if (p.seccion === 'turno') setModal({ cliente: { id: p.id, nombre: p.nombre ?? '' } })
    if (p.seccion === 'ver') {
      void cargarTurnoPorId(p.id).then(t => { if (t) { irA(new Date(t.inicio), 'dia'); seleccionar(t.id) } })
    }
  }, [pedidoNav]) // eslint-disable-line react-hooks/exhaustive-deps

  const sel = turnos.find(t => t.id === seleccionado) ?? null
  const dias = diasDeVista(vista, fecha, config.primerDia)
  const hoyF = local(fecha).slice(0, 10)

  // Resumen de arriba (el día que se ve).
  const delDia = turnos.filter(t => t.inicio.slice(0, 10) === hoyF)
  const cuenta = (e: EstadoTurno) => delDia.filter(t => t.estado === e).length
  const cobradoHoy = delDia.filter(t => t.estado === 'cobrado').reduce((a, t) => a + t.precio, 0)
  const semana = useMemo(() => {
    if (vista !== 'semana') return null
    const fs = dias.map(d => local(d).slice(0, 10))
    const n = turnos.filter(t => fs.includes(t.inicio.slice(0, 10)) && ocupa(t)).length
    const os = fs.map(f => ocupacionDia(f, turnos, jornadas[f])).filter(o => o.pct !== null)
    return { n, pct: os.length ? Math.round(os.reduce((a, o) => a + o.pct!, 0) / os.length) : null }
  }, [vista, dias, turnos, jornadas])

  const titulo = (() => {
    if (vista === 'dia' || vista === 'linea') return `${cap(DIAS[fecha.getDay()])} ${fecha.getDate()} de ${MESES[fecha.getMonth()]}`
    if (vista === 'semana') { const a = dias[0], b = dias[6]; return `Semana del ${a.getDate()}${a.getMonth() !== b.getMonth() ? ` de ${MESES[a.getMonth()]}` : ''} al ${b.getDate()} de ${MESES[b.getMonth()]}` }
    if (vista === 'mes') return `${cap(MESES[fecha.getMonth()])} ${fecha.getFullYear()}`
    return 'Próximos turnos, en orden'
  })()
  const subtitulo = vista === 'semana' && semana ? `${titulo} · ${semana.n} turnos${semana.pct !== null ? ` · ocupación ${semana.pct} %` : ''}`
    : vista === 'mes' ? `${titulo} · tocá un día para ver sus turnos`
    : vista === 'lista' ? `${titulo} · ideal para la recepción`
    : `${titulo}${alc.multi ? ` · ${alc.etiqueta}` : ''}`

  /** Mover (arrastre o diálogo): si choca, sobreturno con autorización; en una serie, "solo este / este y los siguientes". */
  const intentarMover = async (t: Turno, c: CambioTurno) => {
    try {
      const dia = c.inicio.slice(0, 10)
      const ctx = await contextoDelDia(dia, c.empleadoId ? [c.empleadoId] : [])
      const rec = t.recursoDesde && t.recursoHasta ? { desde: Math.round((new Date(t.recursoDesde).getTime() - new Date(t.inicio).getTime()) / 60000), hasta: Math.round((new Date(t.recursoHasta).getTime() - new Date(t.inicio).getTime()) / 60000) } : null
      const choques = conflictosDe({ inicio: c.inicio, duracionMin: c.duracionMin ?? duracion(t), preparacionMin: t.preparacionMin, empleadoId: c.empleadoId, recursoId: t.recursoId, recurso: rec, excluir: t.id },
        ctx.turnos, c.empleadoId ? ctx.jornadas.get(c.empleadoId) : undefined)
      let sobreturno = false
      if (choques.length) {
        if (!config.sobreturnos) { toast.error(`${choques[0].texto} Los sobreturnos están desactivados en Configuración → Agenda.`); return }
        if (!window.confirm(`${choques.map(x => x.texto).join('\n')}\n\n¿Confirmarlo como sobreturno?`)) return
        const pro = pros.find(p => p.id === c.empleadoId)
        if (!(await autorizar({ accion: 'sobreturno', titulo: `Sobreturno de ${t.clienteNombre ?? t.titulo} a las ${hora(c.inicio)}${pro ? ` con ${nombreCorto(pro.nombre)}` : ''}`, resumen: [choques[0].tipo === 'recurso' ? 'Recurso ocupado' : choques[0].tipo === 'horario' ? 'Fuera de horario' : 'Se pisa con otro turno', hora(c.inicio)] }))) return
        sobreturno = true
      }
      if (t.serieId && c.duracionMin === undefined) { setPregunta({ t, c, sobreturno }); return }
      await moverTurno(t, { ...c, sobreturno }, false)
      toast.success('Turno movido')
      await recargar()
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo mover el turno') }
  }
  const moverSerie = async (siguientes: boolean) => {
    if (!pregunta) return
    const { t, c, sobreturno } = pregunta
    setPregunta(null)
    try { await moverTurno(t, { ...c, sobreturno }, siguientes); toast.success(siguientes ? 'Se movieron este y los siguientes' : 'Turno movido'); await recargar() }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo mover') }
  }

  const accionLista = async (t: Turno, a: string) => {
    try {
      if (a === 'Confirmar') await cambiarEstado(t, 'confirmado')
      else if (a === 'Marcar llegó') await cambiarEstado(t, 'llego')
      else if (a === 'Pasar a atención') await cambiarEstado(t, 'en_atencion')
      else if (a === 'Cobrar') { await usePosStore.getState().cargarTurno(t); useNavigationStore.getState().setModule('punto-venta'); return }
      else if (a === 'Cobrar seña') { setCobrarSena(t); return }
      await recargar()
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo hacer') }
  }

  const reprogramar = (t: Turno) => setModal({
    empleadoId: t.empleadoId, servicioIds: t.servicios.map(s => s.servicioId).filter(Boolean) as number[],
    cliente: t.clienteId && t.clienteNombre ? { id: t.clienteId, nombre: t.clienteNombre } : null,
  })
  const aCita = (t: Turno): Cita => ({
    id: t.id, titulo: t.titulo, clienteId: t.clienteId, clienteNombre: t.clienteNombre, empleadoId: t.empleadoId, empleadoNombre: t.empleadoNombre,
    otId: t.otId, fechaInicio: t.inicio, fechaFin: t.fin, descripcion: t.descripcion, color: t.color, creadoPor: '', duracionMinutos: duracion(t),
  })
  const panelTurno = sel && (
    <PanelTurno turno={sel} onCerrar={() => seleccionar(null)} onMover={(t, c) => void intentarMover(t, c)} onReprogramar={reprogramar}
      onEditarCita={t => setEditarCita(aCita(t))} />
  )

  return (
    <div className="flex h-full flex-col gap-4 overflow-hidden bg-fondo p-5 text-cuerpo text-texto">
      <header className="flex shrink-0 flex-wrap items-end justify-between gap-4 px-1">
        <div>
          <p className="text-seccion text-texto-2">{subtitulo}</p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <SelectorAlcance pantalla="agenda" sinCajas />
          {vista !== 'lista' && (
            <div className="flex items-center gap-1">
              <Boton aria-label="Anterior" onClick={() => mover(-1)} className="h-10 w-10 px-0"><ChevronLeft size={16} /></Boton>
              <Boton onClick={() => irA(new Date())}>Hoy</Boton>
              <Boton aria-label="Siguiente" onClick={() => mover(1)} className="h-10 w-10 px-0"><ChevronRight size={16} /></Boton>
            </div>
          )}
          <label className={etiqueta}>Vista
            <select aria-label="Vista" value={vista} onChange={e => setVista(e.target.value as VistaTurnos)} className={cn(campo, 'w-48')}>
              {VISTAS.map(v => <option key={v.id} value={v.id}>{v.t}</option>)}
            </select>
          </label>
          {vista === 'semana' && (
            <label className={etiqueta}>Profesional
              <select aria-label="Profesional" value={String(filtroPro)} onChange={e => setFiltroPro(e.target.value === 'todos' ? 'todos' : Number(e.target.value))} className={cn(campo, 'w-40')}>
                <option value="todos">Todos</option>
                {pros.map(p => <option key={p.id} value={p.id}>{nombreCorto(p.nombre)}</option>)}
              </select>
            </label>
          )}
          {vista === 'linea' && (
            <label className={etiqueta}>Mostrar
              <select aria-label="Mostrar" value={mostrar} onChange={e => setMostrar(e.target.value as Mostrar)} className={cn(campo, 'w-56')}>
                <option value="ambos">Profesionales y recursos</option><option value="pros">Solo profesionales</option><option value="rec">Solo recursos</option>
              </select>
            </label>
          )}
          {vista === 'dia' && gestiona && <Boton onClick={() => setModal({})} {...ed}>Primer hueco libre</Boton>}
          {gestiona && <Boton principal onClick={() => setModal({})} {...ed} data-ayuda="nuevo-turno"><Plus size={14} />Nuevo turno</Boton>}
        </div>
      </header>

      <AvisoEmpezar />

      {vista === 'dia' && (
        <div className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-2 px-1 text-[13px] text-texto-2">
          {[
            { n: delDia.filter(t => t.estado !== 'cancelado').length, t: 'turnos hoy', c: tokens.colores.texto },
            { n: cuenta('llego'), t: 'esperando', c: tokens.colores.ok },
            { n: cuenta('en_atencion'), t: 'en atención', c: tokens.colores.acento },
            { n: cuenta('cobrado'), t: 'cobrados', c: tokens.colores.texto3 },
            { n: cuenta('no_vino'), t: 'no vino', c: tokens.colores.error },
          ].map(k => <span key={k.t} className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: k.c }} /><strong className="font-mono font-semibold text-texto">{k.n}</strong>{k.t}</span>)}
          <span className="ml-auto">Caja de hoy por turnos: <strong className="font-mono font-semibold text-texto">{formatearPesos(cobradoHoy)}</strong></span>
        </div>
      )}

      {vista === 'dia' ? (
        <div className="grid min-h-0 flex-1 grid-cols-[1fr_340px] gap-4">
          <section aria-label="Turnos del día" className={cn(panel, 'min-h-0 overflow-auto')}>
            <VistaDia onElegir={t => seleccionar(t.id)} onNuevoEn={(empleadoId, inicio) => setModal({ empleadoId, inicio })} onMover={(t, c) => void intentarMover(t, c)} />
          </section>
          <div className="flex min-h-0 flex-col gap-4 overflow-y-auto">
            {panelTurno ?? <div className={cn(panel, 'p-5 text-[13px] text-texto-3')}>Tocá un turno para ver el detalle, o un hueco libre para cargar uno.</div>}
            <ListaEspera onDarTurno={(e, h) => setModal({ espera: e, inicio: h.inicio, empleadoId: h.empleadoId })} />
          </div>
        </div>
      ) : (
        <div className="relative flex min-h-0 flex-1 gap-4">
          <section className={cn(vista === 'lista' ? '' : panel, 'min-h-0 flex-1 overflow-auto', vista !== 'lista' && 'p-3')}>
            {vista === 'semana' && <VistaSemana onElegir={t => seleccionar(t.id)} onMover={(t, c) => void intentarMover(t, c)} />}
            {vista === 'linea' && <VistaLinea mostrar={mostrar} onElegir={t => seleccionar(t.id)} onMover={(t, c) => void intentarMover(t, c)} />}
            {vista === 'mes' && <VistaMes onElegir={t => seleccionar(t.id)} />}
            {vista === 'lista' && <VistaLista onElegir={t => seleccionar(t.id)} onAccion={(t, a) => void accionLista(t, a)} onWhatsApp={t => setAviso(t.id)} onConfirmarManana={() => setManana(true)} />}
          </section>
          {sel && <div className="w-[340px] shrink-0 overflow-y-auto">{panelTurno}</div>}
        </div>
      )}

      <ModalTurno abierto={modal !== null} inicial={modal} onCerrar={() => setModal(null)} />
      {pregunta && (
        <Dialogo abierto titulo="Es un turno que se repite" onCerrar={() => setPregunta(null)} acciones={<>
          <Boton onClick={() => void moverSerie(false)}>Solo este</Boton>
          <Boton principal onClick={() => void moverSerie(true)}>Este y los siguientes</Boton>
        </>}>
          <p className="pb-2 text-[13px] text-texto-2">¿Movés solo este turno o también los que siguen de la serie?</p>
        </Dialogo>
      )}
      {/* La vista Lista ofrece la confirmación del turno (39c). */}
      {aviso !== null && <DialogoAviso abierto cargar={() => mensajeDeTurnoNuevo(aviso)} onCerrar={() => setAviso(null)} />}
      {manana && <DialogoManana onCerrar={() => setManana(false)} />}
      {cobrarSena && <DialogoCobrarSena turno={cobrarSena} onCerrar={() => setCobrarSena(null)} onCobrar={p => { setCobrarSena(null); setPedido(p) }} />}
      <CobroSena pedido={pedido} onTerminar={() => { setPedido(null); void recargar() }} />
      {editarCita && <ModalCita open cita={editarCita} fechaInicial={null} onClose={() => { setEditarCita(null); void recargar(); void useAgendaStore.getState().recargarRango() }} />}
    </div>
  )
}

/**
 * 39e: mientras no haya profesionales, para el dueño y el encargado: cómo empezar a dar turnos por
 * profesional. Se cierra y no vuelve a aparecer (en esta PC).
 */
const AvisoEmpezar = () => {
  const { listo, pros } = useAgendaTurnos()
  const u = useAuthGlobalStore(s => s.usuario)
  const [cerrado, setCerrado] = useState(true)
  useEffect(() => { void avisoEmpezarCerrado().then(setCerrado).catch(() => setCerrado(true)) }, [])
  const quien = !!u && (u.esAdminGeneral || /encargad/i.test(u.rol ?? ''))
  if (!listo || pros.length > 0 || cerrado || !quien) return null
  const nav = useNavigationStore.getState()
  return (
    <div role="status" className="flex shrink-0 flex-wrap items-center gap-3 rounded-tarjeta border border-borde bg-superficie px-4 py-3 text-[13px]">
      <p className="min-w-0 flex-1 text-texto-2">Para dar turnos por profesional, marcá en Empleados quién atiende turnos y cargá tus servicios en Inventario → Servicios.</p>
      <Boton className="h-8 text-[12.5px]" onClick={() => nav.setModule('empleados')}>Ir a Empleados</Boton>
      <Boton className="h-8 text-[12.5px]" onClick={() => nav.pedir({ modulo: 'inventario', seccion: 'servicios' })}>Cargar servicios</Boton>
      <button type="button" aria-label="Cerrar el aviso" onClick={() => { setCerrado(true); void cerrarAvisoEmpezar().catch(() => {}) }} className="rounded-control p-1 text-texto-3 hover:text-texto"><X size={15} /></button>
    </div>
  )
}

/** "Pedir confirmación a los de mañana por WhatsApp": los turnos de mañana, cada uno con su aviso (39). */
const DialogoManana = ({ onCerrar }: { onCerrar: () => void }) => {
  const [lista, setLista] = useState<Turno[]>([])
  const [aviso, setAviso] = useState<number | null>(null)
  const [enviados, setEnviados] = useState<number[]>([])
  useEffect(() => {
    const m = new Date(); m.setDate(m.getDate() + 1)
    const f = local(m).slice(0, 10)
    void localVisto('agenda').then(l => cargarTurnos(f, f, l)).then(ts => setLista(ts.filter(t => ocupa(t) && t.clienteId)))
  }, [])
  return (
    <Dialogo abierto titulo="Pedir confirmación a los de mañana" onCerrar={onCerrar} ancho="w-[560px]" acciones={<Boton onClick={onCerrar}>Listo</Boton>}>
      <div className="flex flex-col pb-2">
        {lista.length === 0 && <p className="py-3 text-[13px] text-texto-3">No hay turnos con cliente para mañana.</p>}
        {lista.map(t => (
          <div key={t.id} className="flex items-center justify-between gap-3 border-t border-borde py-2 text-[13px] first:border-0">
            <span className="min-w-0 truncate"><span className="font-mono">{hora(t.inicio)}</span> · <strong className="font-semibold">{t.clienteNombre}</strong> · {t.titulo}</span>
            {enviados.includes(t.id) ? <span className="text-[12px] text-ok">Enviado</span> : <Boton className="h-8 text-[12.5px]" onClick={() => setAviso(t.id)}>Avisar</Boton>}
          </div>
        ))}
      </div>
      {aviso !== null && <DialogoAviso abierto cargar={() => mensajeDeCita(aviso)} onCerrar={() => setAviso(null)} onEnviado={() => { setEnviados(e => [...e, aviso]); setAviso(null) }} />}
    </Dialogo>
  )
}
