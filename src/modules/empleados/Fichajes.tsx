import { useCallback, useEffect, useState } from 'react'
import { useEmpleadosStore } from '../../store/empleadosStore'
import { useNegocioStore } from '../../store/negocioStore'
import { toast } from '../../store/toastStore'
import { useEdicion } from '../../lib/permisos'
import { cn } from '../../lib/utils'
import { cajaCerradaHoy, fichajesDeHoy, salidaSinRegistrar, type FichajeDelDia } from '../../lib/empleados/fichaje'
import { Boton, Dialogo, Pastilla, campo, etiqueta, panel } from '../../components/ui/kit'

/** Hora de cierre del local hoy ('HH:MM'), o null si hoy no abre (Datos del negocio). */
export function useContextoSalida() {
  const horario = useNegocioStore(s => s.datos.horario)
  const [cajaCerrada, setCajaCerrada] = useState(false)
  useEffect(() => { cajaCerradaHoy().then(setCajaCerrada).catch(() => setCajaCerrada(false)) }, [])
  const cierreLocal = horario && horario.dias.includes(new Date().getDay()) ? horario.hasta : null
  return { cierreLocal, cajaCerrada }
}

export interface FichajeACorregir { id: number; nombre: string; fecha: string; entrada: string | null; salida: string | null }

/** Corregir la entrada o la salida (lo hace el encargado; queda en el Historial). */
export const DialogoCorregirFichaje = ({ fichaje, onCerrar, onListo }: { fichaje: FichajeACorregir | null; onCerrar: () => void; onListo: () => void }) => {
  const corregir = useEmpleadosStore(s => s.corregirFichaje)
  const ed = useEdicion('empleados')
  const [entrada, setEntrada] = useState('')
  const [salida, setSalida] = useState('')
  const [guardando, setGuardando] = useState(false)
  useEffect(() => { setEntrada(fichaje?.entrada ?? ''); setSalida(fichaje?.salida ?? ''); setGuardando(false) }, [fichaje])

  const guardar = async () => {
    if (!fichaje) return
    setGuardando(true)
    try {
      await corregir(fichaje.id, entrada, salida === '' ? null : salida)
      toast.success('Fichaje corregido')
      onListo()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo corregir')
      setGuardando(false)
    }
  }

  return (
    <Dialogo abierto={!!fichaje} titulo="Corregir fichaje" onCerrar={onCerrar} ancho="w-[400px]"
      acciones={<>
        <Boton onClick={onCerrar} disabled={guardando}>Cancelar</Boton>
        <Boton principal onClick={() => void guardar()} disabled={guardando || entrada === ''} {...ed}>{guardando ? 'Guardando…' : 'Guardar'}</Boton>
      </>}>
      {fichaje && (
        <div className="flex flex-col gap-3 pb-1">
          <p className="text-[13px] text-texto-2">{fichaje.nombre} · {new Date(`${fichaje.fecha.slice(0, 10)}T12:00:00`).toLocaleDateString('es-AR')}</p>
          <div className="grid grid-cols-2 gap-3">
            <label className={etiqueta}>Entrada<input type="time" value={entrada} onChange={e => setEntrada(e.target.value)} className={cn(campo, 'font-mono')} /></label>
            <label className={etiqueta}>Salida<input type="time" value={salida} onChange={e => setSalida(e.target.value)} className={cn(campo, 'font-mono')} /></label>
          </div>
          <span className="text-[12px] text-texto-3">Las horas trabajadas se recalculan. Queda en el Historial quién lo corrigió.</span>
        </div>
      )}
    </Dialogo>
  )
}

interface Evento { hora: string; texto: string; fichaje: FichajeDelDia; sinSalida: boolean }

/** Empleados.dc.html → "Fichajes de hoy": entradas y salidas del equipo, lo último primero. */
export const FichajesDeHoy = ({ recargar }: { recargar: number }) => {
  const ed = useEdicion('empleados')
  const contexto = useContextoSalida()
  const [fichajes, setFichajes] = useState<FichajeDelDia[]>([])
  const [corregir, setCorregir] = useState<FichajeACorregir | null>(null)
  const cargar = useCallback(() => { fichajesDeHoy().then(setFichajes).catch(e => console.error('fichajes de hoy', e)) }, [])
  useEffect(() => { cargar() }, [cargar, recargar])

  const hoy = new Date()
  const fecha = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`
  const eventos: Evento[] = []
  for (const f of fichajes) {
    const sinSalida = salidaSinRegistrar({ fecha, entrada: f.entrada, salida: f.salida }, contexto)
    if (f.entrada) eventos.push({ hora: f.entrada, texto: `${f.nombre} fichó la entrada`, fichaje: f, sinSalida })
    if (f.salida) eventos.push({ hora: f.salida, texto: `${f.nombre} fichó la salida`, fichaje: f, sinSalida: false })
  }
  eventos.sort((a, b) => b.hora.localeCompare(a.hora))

  return (
    <section className={cn(panel, 'px-5 py-[18px]')}>
      <h2 className="mb-1.5 text-seccion font-semibold">Fichajes de hoy</h2>
      {eventos.length === 0 ? (
        <p className="border-t border-borde py-2.5 text-[13px] text-texto-3">Todavía nadie fichó hoy. Se ficha solo, al entrar con el PIN.</p>
      ) : eventos.map((ev, i) => (
        <div key={`${ev.fichaje.id}-${i}`} className="flex items-center gap-3.5 border-t border-borde py-2.5 text-[14px]">
          <span className="w-12 shrink-0 font-mono text-[12px] text-texto-3">{ev.hora}</span>
          <span className="min-w-0 flex-1">{ev.texto}</span>
          {ev.sinSalida && <Pastilla tono="alerta">Salida sin registrar</Pastilla>}
          {ev.sinSalida && (
            <Boton className="h-8 px-3" onClick={() => setCorregir({ ...ev.fichaje, fecha })} {...ed}>Corregir</Boton>
          )}
        </div>
      ))}
      <DialogoCorregirFichaje fichaje={corregir} onCerrar={() => setCorregir(null)} onListo={() => { setCorregir(null); cargar() }} />
    </section>
  )
}
