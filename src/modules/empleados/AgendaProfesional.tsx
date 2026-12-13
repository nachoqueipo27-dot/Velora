import { useEffect, useMemo, useRef, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { cn } from '../../lib/utils'
import { toast } from '../../store/toastStore'
import { tokens } from '../../lib/tokens'
import { formatearPesos, aCentavos, aPesos } from '../../lib/dinero'
import { useEdicion } from '../../lib/permisos'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { leerInfoCajas } from '../../lib/miCaja'
import { listarServicios, type Servicio, type TipoComision } from '../../lib/agenda/servicios'
import { borrarBloqueo, crearBloqueo, datosProfesional, guardarProfesional, listarBloqueos, type Bloqueo, type DatosProfesional } from '../../lib/agenda/profesionales'
import { comisionesDelPeriodo, type FilaComision } from '../../lib/agenda/comisiones'
import { local } from '../../lib/agenda/turnos'
import { Boton, campo, etiqueta, panel } from '../../components/ui/kit'

// Ficha del empleado → Agenda (39b): "Atiende turnos", qué servicios hace (con su comisión), color
// y orden en la agenda, comisión general, descansos por día, bloqueos puntuales y las comisiones
// del período. Los horarios y las ausencias salen de lo que ya está en Empleados.

const ORDEN_DIAS = [1, 2, 3, 4, 5, 6, 0]
const DIA = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']
const NOMBRE_COLOR: Record<string, string> = { azul: 'Azul', terracota: 'Terracota', verde: 'Verde', violeta: 'Violeta', ocre: 'Ocre', rosa: 'Rosa', pizarra: 'Pizarra' }

const Ayuda = ({ children }: { children: React.ReactNode }) => <span className="text-[12px] text-texto-3">{children}</span>

/** `enfocarServicios` (49): llega desde Configuración → Reservas online y baja hasta "Servicios que hace". */
export const AgendaProfesional = ({ empleadoId, nombre, enfocarServicios }: { empleadoId: number; nombre: string; enfocarServicios?: boolean }) => {
  const ed = useEdicion('empleados')
  const soyDueno = useAuthGlobalStore(s => s.usuario?.esAdminGeneral ?? false)
  const [d, setD] = useState<DatosProfesional | null>(null)
  const [servicios, setServicios] = useState<Servicio[]>([])
  const [locales, setLocales] = useState<{ id: string; nombre: string }[]>([])
  const [bloqueos, setBloqueos] = useState<Bloqueo[]>([])
  const [nuevoBloq, setNuevoBloq] = useState<{ fecha: string; desde: string; hasta: string; motivo: string } | null>(null)
  const [periodo, setPeriodo] = useState<'este' | 'pasado'>('este')
  const [comisiones, setComisiones] = useState<FilaComision[]>([])
  const [guardando, setGuardando] = useState(false)
  const refServicios = useRef<HTMLDivElement>(null)

  const cargarBloqueos = async () => {
    const hoy = local(new Date()).slice(0, 10)
    setBloqueos((await listarBloqueos(hoy, '9999-12-31')).filter(b => b.empleadoId === empleadoId))
  }
  useEffect(() => {
    void datosProfesional(empleadoId).then(setD)
    void listarServicios().then(s => setServicios(s.filter(x => x.activo)))
    void leerInfoCajas().then(i => { if (i.yo !== 'local') setLocales(i.locales.map(l => ({ id: l.id, nombre: l.nombre }))) }).catch(() => {})
    void cargarBloqueos()
  }, [empleadoId]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (enfocarServicios && d) refServicios.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, [enfocarServicios, d === null]) // eslint-disable-line react-hooks/exhaustive-deps

  const rango = useMemo(() => {
    const h = new Date()
    const ini = periodo === 'este' ? new Date(h.getFullYear(), h.getMonth(), 1, 12) : new Date(h.getFullYear(), h.getMonth() - 1, 1, 12)
    const fin = periodo === 'este' ? h : new Date(h.getFullYear(), h.getMonth(), 0, 12)
    return [local(ini).slice(0, 10), local(fin).slice(0, 10)] as const
  }, [periodo])
  useEffect(() => { void comisionesDelPeriodo(rango[0], rango[1], empleadoId).then(setComisiones) }, [rango, empleadoId])

  if (!d) return null
  const set = (c: Partial<DatosProfesional>) => setD({ ...d, ...c })
  const hace = (id: number) => d.servicios.find(s => s.servicioId === id)
  const ponerServicio = (id: number, on: boolean) => set({ servicios: on ? [...d.servicios, { servicioId: id, comisionTipo: 'general', comisionValor: 0 }] : d.servicios.filter(s => s.servicioId !== id) })
  const cambiarComision = (id: number, c: { comisionTipo?: TipoComision; comisionValor?: number }) => set({ servicios: d.servicios.map(s => (s.servicioId === id ? { ...s, ...c } : s)) })
  const descanso = (dia: number) => d.descansos.find(x => x.diaSemana === dia)
  const ponerDescanso = (dia: number, v: { desde: string; hasta: string } | null) =>
    set({ descansos: [...d.descansos.filter(x => x.diaSemana !== dia), ...(v ? [{ diaSemana: dia, ...v }] : [])] })

  const guardar = async () => {
    setGuardando(true)
    try { await guardarProfesional(empleadoId, nombre, d); toast.success('Agenda del profesional guardada') }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar') } finally { setGuardando(false) }
  }
  const agregarBloqueo = async () => {
    if (!nuevoBloq) return
    try {
      await crearBloqueo({ empleadoId, recursoId: null, inicio: `${nuevoBloq.fecha}T${nuevoBloq.desde}:00`, fin: `${nuevoBloq.fecha}T${nuevoBloq.hasta}:00`, motivo: nuevoBloq.motivo })
      setNuevoBloq(null); await cargarBloqueos(); toast.success('Bloqueo agregado')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo agregar') }
  }
  const totalComision = comisiones.reduce((a, c) => a + c.comision, 0)

  return (
    <section className={cn(panel, 'flex max-w-3xl flex-col gap-4 p-5')}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-seccion font-semibold">Agenda de turnos</h2>
          <p className="text-[12px] text-texto-3">Los horarios y las ausencias son los de arriba. Acá va lo propio de la agenda.</p>
        </div>
        <Boton principal onClick={() => void guardar()} disabled={guardando} {...ed}>Guardar</Boton>
      </div>

      <label className="flex items-start gap-2.5 text-[13px]">
        <input type="checkbox" checked={d.atiende} onChange={e => set({ atiende: e.target.checked })} className="mt-0.5" disabled={'disabled' in ed} />
        <span className="flex flex-col"><span className="font-medium">Atiende turnos</span>
          <Ayuda>Aparece como columna en la Agenda y se le pueden dar turnos de los servicios que hace.</Ayuda></span>
      </label>

      {d.atiende && <>
        <div className="grid grid-cols-3 gap-3">
          <label className={etiqueta}>Color en la agenda
            <select value={d.color} onChange={e => set({ color: e.target.value })} className={campo}>
              {tokens.agenda.colores.map(c => <option key={c.id} value={c.id}>{NOMBRE_COLOR[c.id] ?? c.id}</option>)}
            </select>
            <Ayuda>Su avatar y sus turnos sin servicio.</Ayuda>
          </label>
          <label className={etiqueta}>Orden
            <select value={d.orden ?? ''} onChange={e => set({ orden: e.target.value === '' ? null : Number(e.target.value) })} className={campo}>
              <option value="">Por nombre</option>
              {Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{i + 1}.º</option>)}
            </select>
            <Ayuda>En qué columna aparece.</Ayuda>
          </label>
          <label className={etiqueta}>Comisión general (%)
            <input value={d.comisionPct ?? ''} onChange={e => set({ comisionPct: e.target.value === '' ? null : Number(e.target.value.replace(',', '.')) })} inputMode="decimal" className={cn(campo, 'font-mono')} placeholder="Sin comisión" />
            <Ayuda>Sobre lo cobrado de cada servicio, salvo que el servicio tenga la suya.</Ayuda>
          </label>
        </div>

        {locales.length > 1 && (
          <div className={etiqueta}>Atiende en
            <div className="flex flex-wrap gap-3 text-[13px] text-texto">
              {locales.map(l => (
                <label key={l.id} className="flex items-center gap-1.5">
                  <input type="checkbox" disabled={!soyDueno} checked={!d.locales || d.locales.includes(l.id)}
                    onChange={e => { const actual = d.locales ?? locales.map(x => x.id); const n = e.target.checked ? [...new Set([...actual, l.id])] : actual.filter(x => x !== l.id); set({ locales: n.length === locales.length ? null : n }) }} />
                  {l.nombre}
                </label>
              ))}
            </div>
            <Ayuda>{soyDueno ? 'Un profesional es de un local; el dueño lo puede asignar a varios.' : 'Solo el dueño cambia en qué locales atiende.'}</Ayuda>
          </div>
        )}

        <div ref={refServicios} className="flex scroll-mt-4 flex-col gap-1.5">
          <div className="text-[13px] font-medium">Servicios que hace</div>
          {servicios.length === 0 && <Ayuda>Todavía no hay servicios. Se cargan en Inventario → Servicios.</Ayuda>}
          {servicios.map(s => {
            const h = hace(s.id)
            return (
              <div key={s.id} className="flex flex-wrap items-center gap-2 border-t border-borde py-1.5 text-[13px] first:border-0">
                <label className="flex min-w-[200px] flex-1 items-center gap-2"><input type="checkbox" checked={!!h} onChange={e => ponerServicio(s.id, e.target.checked)} />{s.nombre}</label>
                {h && <>
                  <select aria-label={`Comisión de ${s.nombre}`} value={h.comisionTipo} onChange={e => cambiarComision(s.id, { comisionTipo: e.target.value as TipoComision })} className={cn(campo, 'h-8 w-44')}>
                    <option value="general">Comisión general</option><option value="pct">Un % propio</option><option value="fijo">Un monto fijo</option>
                  </select>
                  {h.comisionTipo === 'pct' && <input aria-label="Porcentaje" value={h.comisionValor} onChange={e => cambiarComision(s.id, { comisionValor: Number(e.target.value.replace(',', '.')) || 0 })} inputMode="decimal" className={cn(campo, 'h-8 w-20 font-mono')} />}
                  {h.comisionTipo === 'fijo' && <input aria-label="Monto ($)" value={aPesos(h.comisionValor)} onChange={e => cambiarComision(s.id, { comisionValor: aCentavos(Number(e.target.value.replace(',', '.')) || 0) })} inputMode="decimal" className={cn(campo, 'h-8 w-28 font-mono')} />}
                </>}
              </div>
            )
          })}
          <Ayuda>La comisión propia del servicio pisa la general. Se calcula y se guarda al cobrar.</Ayuda>
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="text-[13px] font-medium">Descansos</div>
          {ORDEN_DIAS.map(dia => {
            const x = descanso(dia)
            return (
              <div key={dia} className="flex items-center gap-2 text-[13px]">
                <span className="w-24 text-texto-2">{DIA[dia]}</span>
                <select aria-label={`Descanso del ${DIA[dia]}`} value={x ? 'si' : 'no'} onChange={e => ponerDescanso(dia, e.target.value === 'si' ? { desde: '13:00', hasta: '14:00' } : null)} className={cn(campo, 'h-8 w-36')}>
                  <option value="no">Sin descanso</option><option value="si">Con descanso</option>
                </select>
                {x && <>
                  <input type="time" value={x.desde} onChange={e => ponerDescanso(dia, { desde: e.target.value, hasta: x.hasta })} className={cn(campo, 'h-8 w-28')} aria-label="Desde" />
                  <span className="text-texto-3">a</span>
                  <input type="time" value={x.hasta} onChange={e => ponerDescanso(dia, { desde: x.desde, hasta: e.target.value })} className={cn(campo, 'h-8 w-28')} aria-label="Hasta" />
                </>}
              </div>
            )
          })}
          <Ayuda>En el descanso no se dan turnos (se ve rayado en la agenda).</Ayuda>
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-medium">Bloqueos</span>
            {!nuevoBloq && <Boton onClick={() => setNuevoBloq({ fecha: local(new Date()).slice(0, 10), desde: '10:00', hasta: '11:00', motivo: 'Trámite' })} {...ed} className="h-8"><Plus size={13} />Agregar bloqueo</Boton>}
          </div>
          {nuevoBloq && (
            <div className="flex flex-wrap items-end gap-2">
              <label className={etiqueta}>Día<input type="date" value={nuevoBloq.fecha} onChange={e => setNuevoBloq({ ...nuevoBloq, fecha: e.target.value })} className={cn(campo, 'h-8')} /></label>
              <label className={etiqueta}>De<input type="time" value={nuevoBloq.desde} onChange={e => setNuevoBloq({ ...nuevoBloq, desde: e.target.value })} className={cn(campo, 'h-8 w-28')} /></label>
              <label className={etiqueta}>A<input type="time" value={nuevoBloq.hasta} onChange={e => setNuevoBloq({ ...nuevoBloq, hasta: e.target.value })} className={cn(campo, 'h-8 w-28')} /></label>
              <label className={etiqueta}>Motivo<input value={nuevoBloq.motivo} onChange={e => setNuevoBloq({ ...nuevoBloq, motivo: e.target.value })} className={cn(campo, 'h-8 w-40')} /></label>
              <Boton principal className="h-8" onClick={() => void agregarBloqueo()}>Agregar</Boton>
              <Boton className="h-8" onClick={() => setNuevoBloq(null)}>Cancelar</Boton>
            </div>
          )}
          {bloqueos.length === 0 && !nuevoBloq && <Ayuda>Sin bloqueos próximos. Un bloqueo es un rato puntual sin turnos (un trámite, un curso).</Ayuda>}
          {bloqueos.map(b => (
            <div key={b.id} className="flex items-center justify-between border-t border-borde py-1.5 text-[13px] first:border-0">
              <span>{new Date(b.inicio).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' })} · <span className="font-mono">{b.inicio.slice(11, 16)} a {b.fin.slice(11, 16)}</span> · {b.motivo}</span>
              <button type="button" aria-label="Sacar el bloqueo" onClick={() => void borrarBloqueo(b.id).then(cargarBloqueos)} className="text-texto-3 hover:text-texto"><X size={13} /></button>
            </div>
          ))}
        </div>
      </>}

      <div className="flex flex-col gap-1.5 border-t border-borde pt-3">
        <div className="flex items-center justify-between">
          <span className="text-[13px] font-medium">Comisiones del período</span>
          <select aria-label="Período" value={periodo} onChange={e => setPeriodo(e.target.value as 'este' | 'pasado')} className={cn(campo, 'h-8 w-40')}>
            <option value="este">Este mes</option><option value="pasado">El mes pasado</option>
          </select>
        </div>
        {comisiones.length === 0 ? <Ayuda>Sin servicios cobrados con este profesional en el período.</Ayuda> : <>
          {comisiones.map(c => (
            <div key={c.servicioId} className="flex justify-between text-[13px]">
              <span>{c.servicio} <span className="text-texto-3">× {c.cantidad.toLocaleString('es-AR')}</span></span>
              <span className="font-mono">{formatearPesos(c.comision)}</span>
            </div>
          ))}
          <div className="flex justify-between border-t border-borde pt-1.5 text-[14px] font-semibold"><span>Total</span><span className="font-mono">{formatearPesos(totalComision)}</span></div>
          <Ayuda>El pago se registra como un gasto (Caja del día) o un pago (Finanzas), como siempre. El detalle por servicio está en Reportes → Recursos humanos.</Ayuda>
        </>}
      </div>
    </section>
  )
}
