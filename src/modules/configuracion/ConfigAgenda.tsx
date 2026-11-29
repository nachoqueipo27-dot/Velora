import { useEffect, useState } from 'react'
import { cn } from '../../lib/utils'
import { toast } from '../../store/toastStore'
import { useEdicion } from '../../lib/permisos'
import { leerInfoCajas } from '../../lib/miCaja'
import { CONFIG_AGENDA_FABRICA, guardarConfigAgenda, leerConfigAgenda, type ConfigAgenda as Cfg } from '../../lib/agenda/config'
import { guardarRecurso, listarRecursosAgenda, type Recurso } from '../../lib/agenda/profesionales'
import { Boton, campo } from '../../components/ui/kit'

// Configuración → Agenda (39b): vista por defecto, tamaño de franja, horario visible, primer día
// de la semana, sobreturnos, tolerancia para "No vino", vencimiento del link de seña, la regla de
// la seña cuando cancelan y los recursos (sillón de lavado, camilla, equipo láser).

const Opcion = ({ titulo, ayuda, children }: { titulo: string; ayuda: string; children: React.ReactNode }) => (
  <div className="flex flex-col gap-1.5 border-t border-borde py-3 first:border-0 first:pt-0">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <span className="text-seccion font-medium">{titulo}</span>
      {children}
    </div>
    <p className="text-[12.5px] text-texto-2">{ayuda}</p>
  </div>
)

const HORAS = Array.from({ length: 25 }, (_, i) => i)

export const ConfigAgenda = () => {
  const ed = useEdicion('configuracion')
  const bloqueado = 'disabled' in ed
  const [c, setC] = useState<Cfg>(CONFIG_AGENDA_FABRICA)
  const [recursos, setRecursos] = useState<Recurso[]>([])
  const [locales, setLocales] = useState<{ id: string; nombre: string }[]>([])
  const [nuevo, setNuevo] = useState({ nombre: '', tipo: '', local: '' })

  const cargarRecursos = () => listarRecursosAgenda({ inactivos: true, todosLosLocales: true }).then(setRecursos)
  useEffect(() => {
    void leerConfigAgenda().then(setC)
    void cargarRecursos()
    void leerInfoCajas().then(i => { if (i.yo !== 'local') setLocales(i.locales.map(l => ({ id: l.id, nombre: l.nombre }))) }).catch(() => {})
  }, [])

  const cambiar = async (cambio: Partial<Cfg>) => {
    const n = { ...c, ...cambio }
    if (n.hasta <= n.desde) { toast.error('El horario visible tiene que terminar después de empezar.'); return }
    setC(n)
    try { await guardarConfigAgenda(n); toast.success('Guardado') } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar') }
  }
  const sel = (v: string | number, on: (v: string) => void, opciones: [string | number, string][], ancho = 'w-56') => (
    <select value={String(v)} onChange={e => on(e.target.value)} className={cn(campo, ancho)} disabled={bloqueado}>
      {opciones.map(([k, t]) => <option key={k} value={String(k)}>{t}</option>)}
    </select>
  )
  const agregar = async () => {
    try { await guardarRecurso({ nombre: nuevo.nombre, tipo: nuevo.tipo, local: nuevo.local || null, activo: true }); setNuevo({ nombre: '', tipo: '', local: '' }); await cargarRecursos(); toast.success('Recurso agregado') }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo agregar') }
  }

  return (
    <div className="flex max-w-2xl flex-col gap-5 text-cuerpo text-texto">
      <header>
        <h2 className="text-lg font-semibold text-texto">Agenda</h2>
        <p className="text-[12px] text-texto-3">Cómo se ve la agenda de turnos en esta computadora y las reglas de sobreturnos y señas. Los profesionales se marcan en la ficha de cada empleado.</p>
      </header>

      <fieldset className="m-0 flex flex-col rounded-panel border border-borde bg-superficie px-5 py-4" disabled={bloqueado} title={ed.title}>
        <Opcion titulo="Vista por defecto" ayuda="La que se abre al entrar a la Agenda en esta computadora. También se recuerda la última que elegiste.">
          {sel(c.vista, v => void cambiar({ vista: v as Cfg['vista'] }), [['dia', 'Día por profesional'], ['semana', 'Semana'], ['linea', 'Línea de tiempo'], ['mes', 'Mes'], ['lista', 'Lista']])}
        </Opcion>
        <Opcion titulo="Tamaño de la franja" ayuda="Cada cuántos minutos se marca la grilla y se ofrecen los huecos libres.">
          {sel(c.franja, v => void cambiar({ franja: Number(v) as Cfg['franja'] }), [[5, '5 minutos'], [10, '10 minutos'], [15, '15 minutos'], [30, '30 minutos']])}
        </Opcion>
        <Opcion titulo="Horario visible" ayuda="Las horas que muestra la grilla. Lo que queda fuera del horario de cada profesional se ve rayado.">
          <span className="flex items-center gap-2">
            {sel(c.desde, v => void cambiar({ desde: Number(v) }), HORAS.slice(0, 24).map(h => [h, `${h}:00`]), 'w-28')}
            <span className="text-texto-3">a</span>
            {sel(c.hasta, v => void cambiar({ hasta: Number(v) }), HORAS.slice(1).map(h => [h, `${h}:00`]), 'w-28')}
          </span>
        </Opcion>
        <Opcion titulo="Primer día de la semana" ayuda="Con qué día empiezan la vista Semana y el Mes.">
          {sel(c.primerDia, v => void cambiar({ primerDia: Number(v) as 0 | 1 }), [[1, 'Lunes'], [0, 'Domingo']])}
        </Opcion>
        <Opcion titulo="Sobreturnos" ayuda="Permite cargar o mover un turno encima de otro, fuera de horario o con un recurso ocupado, con la autorización de Usuarios y permisos.">
          {sel(c.sobreturnos ? 'si' : 'no', v => void cambiar({ sobreturnos: v === 'si' }), [['si', 'Permitir con autorización'], ['no', 'No permitir']])}
        </Opcion>
        <Opcion titulo="Tolerancia para «No vino»" ayuda="Cuántos minutos después de la hora del turno se puede marcar que no vino.">
          {sel(c.toleranciaNoVino, v => void cambiar({ toleranciaNoVino: Number(v) }), [[5, '5 minutos'], [10, '10 minutos'], [15, '15 minutos'], [20, '20 minutos'], [30, '30 minutos'], [45, '45 minutos'], [60, '1 hora']])}
        </Opcion>
        <Opcion titulo="Vencimiento del link de seña" ayuda="Cuánto espera un link de pago de Mercado Pago. Si no pagan a tiempo, se avisa en Inicio y en la Lista, y el horario se puede liberar.">
          {sel(c.venceLinkHoras, v => void cambiar({ venceLinkHoras: Number(v) }), [[1, '1 hora'], [2, '2 horas'], [4, '4 horas'], [12, '12 horas'], [24, '24 horas'], [48, '48 horas']])}
        </Opcion>
        <Opcion titulo="Seña cuando cancelan" ayuda="Qué se sugiere hacer con la seña pagada al cancelar un turno. Siempre se puede cambiar en el momento. Si no viene, por defecto se retiene.">
          {sel(c.reglaCancelacion, v => void cambiar({ reglaCancelacion: v as Cfg['reglaCancelacion'] }), [
            ['preguntar', 'Devolverla si avisa con 24 h; si no, retenerla'],
            ['saldo_24h', 'Saldo a favor si avisa con 24 h; si no, retenerla'],
          ], 'w-80')}
        </Opcion>
      </fieldset>

      <section className="flex flex-col gap-3 rounded-panel border border-borde bg-superficie px-5 py-4">
        <div>
          <h3 className="text-seccion font-semibold">Recursos</h3>
          <p className="text-[12.5px] text-texto-2">Lo que se reserva junto con el turno, como un sillón de lavado, una camilla o un equipo láser. Un recurso no se puede reservar dos veces a la vez. Cada servicio dice qué recurso usa.</p>
        </div>
        {recursos.map(r => (
          <div key={r.id} className="flex items-center justify-between gap-3 border-t border-borde pt-2 text-[13px] first:border-0 first:pt-0">
            <span className={cn(!r.activo && 'text-texto-3 line-through')}>{r.nombre}{r.tipo ? <span className="text-texto-3"> · {r.tipo}</span> : null}{r.local ? <span className="text-texto-3"> · {locales.find(l => l.id === r.local)?.nombre ?? 'otro local'}</span> : null}</span>
            <Boton className="h-8" disabled={bloqueado} onClick={() => void guardarRecurso({ id: r.id, nombre: r.nombre, tipo: r.tipo, local: r.local, activo: !r.activo }).then(cargarRecursos)}>{r.activo ? 'Archivar' : 'Volver a usar'}</Boton>
          </div>
        ))}
        <div className="flex flex-wrap items-end gap-2 border-t border-borde pt-3">
          <input value={nuevo.nombre} onChange={e => setNuevo({ ...nuevo, nombre: e.target.value })} placeholder="Nombre (Sillón de lavado)" className={cn(campo, 'w-56')} disabled={bloqueado} />
          <input value={nuevo.tipo} onChange={e => setNuevo({ ...nuevo, tipo: e.target.value })} placeholder="Tipo (opcional)" className={cn(campo, 'w-40')} disabled={bloqueado} />
          {locales.length > 1 && (
            <select value={nuevo.local} onChange={e => setNuevo({ ...nuevo, local: e.target.value })} className={cn(campo, 'w-44')} disabled={bloqueado} aria-label="Local del recurso">
              <option value="">Todos los locales</option>
              {locales.map(l => <option key={l.id} value={l.id}>{l.nombre}</option>)}
            </select>
          )}
          <Boton principal onClick={() => void agregar()} disabled={bloqueado || !nuevo.nombre.trim()}>Agregar recurso</Boton>
        </div>
      </section>
    </div>
  )
}
