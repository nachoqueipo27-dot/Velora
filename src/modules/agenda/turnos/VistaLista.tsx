import { useMemo, useState } from 'react'
import { MessageCircle } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { SIN_PROFESIONAL, columnaDe, useAgendaTurnos } from '../../../store/agendaTurnosStore'
import { colorAgenda } from '../../../lib/agenda/servicios'
import { local, ocupa, type Turno } from '../../../lib/agenda/turnos'
import { linkVencido } from '../../../lib/agenda/senas'
import { mostrarTelefono } from '../../../lib/whatsapp'
import { Boton, campo, etiqueta, panel } from '../../../components/ui/kit'
import { EstadoChip, MarcaNueva, hora, nombreCorto, serviciosDe } from './comun'

// Agenda → Lista (AgendaLista.dc.html): los próximos turnos agrupados por día, para la recepción.
// Filtros "Sin confirmar", "Con seña pendiente" y "Solo hoy"; en cada fila la acción que toca y
// WhatsApp. "Pedir confirmación a los de mañana por WhatsApp" abre los avisos de turno (39).

type Filtro = 'todos' | 'sin' | 'sena' | 'hoy'
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

const senaPendiente = (t: Turno) => !!t.sena && ['pendiente', 'esperando', 'vencida'].includes(t.sena.estado)

/** Estado que se muestra en la fila (con la seña) y la acción que toca. */
export function estadoDeFila(t: Turno): { texto: string; accion: string | null } {
  if (senaPendiente(t)) return { texto: linkVencido(t.sena) ? 'Seña vencida' : t.sena!.estado === 'esperando' ? 'Esperando la seña' : 'Seña pendiente', accion: 'Cobrar seña' }
  if (t.estado === 'reservado') return { texto: 'Sin confirmar', accion: 'Confirmar' }
  if (t.estado === 'confirmado') return { texto: t.sena?.estado === 'pagada' ? 'Confirmado · seña pagada' : 'Confirmado', accion: 'Marcar llegó' }
  if (t.estado === 'llego') return { texto: 'Llegó · en espera', accion: 'Pasar a atención' }
  if (t.estado === 'en_atencion') return { texto: 'En atención', accion: 'Cobrar' }
  return { texto: '', accion: null }
}

export const VistaLista = ({ onElegir, onAccion, onWhatsApp, onConfirmarManana }: {
  onElegir: (t: Turno) => void
  onAccion: (t: Turno, accion: string) => void
  onWhatsApp: (t: Turno) => void
  onConfirmarManana: () => void
}) => {
  const { turnos, filtroPro, setFiltroPro, pros, columnas } = useAgendaTurnos()
  const [filtro, setFiltro] = useState<Filtro>('todos')
  const ahora = local(new Date())
  const hoy = ahora.slice(0, 10)
  const proximos = useMemo(() => turnos.filter(t => ocupa(t) && t.estado !== 'cobrado' && t.fin >= ahora && (filtroPro === 'todos' || columnaDe(t, pros) === filtroPro)), [turnos, ahora, filtroPro, pros])
  const nSin = proximos.filter(t => t.estado === 'reservado').length
  const nSena = proximos.filter(senaPendiente).length
  const lista = proximos.filter(t => filtro === 'todos' || (filtro === 'sin' && t.estado === 'reservado') || (filtro === 'sena' && senaPendiente(t)) || (filtro === 'hoy' && t.inicio.slice(0, 10) === hoy))
  const grupos = [...new Set(lista.map(t => t.inicio.slice(0, 10)))].map(f => ({ f, items: lista.filter(t => t.inicio.slice(0, 10) === f) }))

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className={etiqueta}>Mostrar
            <select aria-label="Filtrar por estado" value={filtro} onChange={e => setFiltro(e.target.value as Filtro)} className={cn(campo, 'w-52')}>
              <option value="todos">Todos los próximos</option>
              <option value="sin">Sin confirmar</option>
              <option value="sena">Con seña pendiente</option>
              <option value="hoy">Solo hoy</option>
            </select>
          </label>
          <label className={etiqueta}>Profesional
            <select aria-label="Profesional" value={String(filtroPro)} onChange={e => setFiltroPro(e.target.value === 'todos' ? 'todos' : Number(e.target.value))} className={cn(campo, 'w-44')}>
              <option value="todos">Todos</option>
              {columnas.map(p => <option key={p.id} value={p.id}>{p.id === SIN_PROFESIONAL ? p.nombre : nombreCorto(p.nombre)}</option>)}
            </select>
          </label>
          <span className="pb-2.5 text-[13px] text-texto-2"><strong className="font-semibold text-texto">{nSin}</strong> sin confirmar · <strong className="font-semibold text-texto">{nSena}</strong> con seña pendiente</span>
        </div>
        <Boton onClick={onConfirmarManana}><MessageCircle size={14} />Pedir confirmación a los de mañana por WhatsApp</Boton>
      </div>

      {grupos.length === 0 && <p className={cn(panel, 'p-6 text-center text-[13px] text-texto-3')}>No hay turnos próximos{filtro !== 'todos' ? ' con este filtro' : ''}.</p>}
      {grupos.map(g => {
        const d = new Date(`${g.f}T12:00:00`)
        return (
          <section key={g.f} className={cn(panel, 'overflow-hidden')}>
            <div className="flex items-baseline justify-between border-b border-borde bg-superficie-suave px-4 py-2.5">
              <span className="text-[13.5px] font-semibold first-letter:uppercase">{g.f === hoy ? `Hoy · ${DIAS[d.getDay()]} ${d.getDate()}` : `${DIAS[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}`}</span>
              <span className="text-[12px] text-texto-3">{g.items.length} turno{g.items.length === 1 ? '' : 's'}</span>
            </div>
            {g.items.map(t => {
              const e = estadoDeFila(t)
              return (
                <div key={t.id} className="grid grid-cols-[56px_1.4fr_1.2fr_0.7fr_auto_auto_auto] items-center gap-3 border-t border-borde px-4 py-2.5 text-[13px] first:border-0">
                  <span className="font-mono font-medium">{hora(t.inicio)}</span>
                  <button type="button" onClick={() => onElegir(t)} className="min-w-0 text-left">
                    <strong className="font-semibold">{t.clienteNombre ?? t.titulo}</strong>
                    <span className="ml-2 inline-block align-middle"><MarcaNueva id={t.id} /></span>
                    {t.clienteTelefono && <span className="ml-2 font-mono text-[11.5px] text-texto-3">{mostrarTelefono(t.clienteTelefono)}</span>}
                  </button>
                  <span className="flex min-w-0 items-center gap-1.5 truncate text-texto-2"><span className="h-2 w-2 shrink-0 rounded-full" style={{ background: colorAgenda(t.color).punto }} />{serviciosDe(t)}</span>
                  <span className="truncate text-texto-2">{nombreCorto(t.empleadoNombre)}</span>
                  {e.texto ? <EstadoChip grande estado={senaPendiente(t) ? 'en_atencion' : t.estado} texto={e.texto} /> : <span />}
                  {e.accion ? <Boton onClick={() => onAccion(t, e.accion!)} className="h-8 px-3 text-[12.5px]">{e.accion}</Boton> : <span />}
                  <Boton aria-label="Escribir por WhatsApp" title="Escribir por WhatsApp" onClick={() => onWhatsApp(t)} className="h-8 w-8 px-0"><MessageCircle size={14} /></Boton>
                </div>
              )
            })}
          </section>
        )
      })}
    </div>
  )
}
