import { useEffect, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { toast } from '../../../store/toastStore'
import { tokens } from '../../../lib/tokens'
import { useAgendaTurnos } from '../../../store/agendaTurnosStore'
import { primerosHuecos, puedenHacer, type Hueco } from '../../../lib/agenda/huecos'
import { entraEnFranja, planDe, sacarDeEspera, sumarAEspera, type EnEspera } from '../../../lib/agenda/turnos'
import { Boton, Dialogo, campo, etiqueta, panel } from '../../../components/ui/kit'
import { ElegirCliente, type ClienteElegido } from '../../../components/ui/ElegirCliente'
import { hora, nombreCorto } from './comun'

// Lista de espera (AgendaDia.dc.html): quién quiere un turno (servicio, profesional preferido y
// franja). Si hoy hay un hueco que le sirve: "Hay un hueco hoy a las 14:30" y "Darle el turno y avisarle".

const FRANJAS: Record<string, { t: string; desde: string | null; hasta: string | null }> = {
  cualquiera: { t: 'Cualquier horario', desde: null, hasta: null },
  manana: { t: 'A la mañana (hasta las 13)', desde: null, hasta: '13:00' },
  tarde: { t: 'A la tarde (desde las 13)', desde: '13:00', hasta: null },
}

export const ListaEspera = ({ onDarTurno }: { onDarTurno: (e: EnEspera, h: Hueco) => void }) => {
  const { espera, servicios, pros, config, recargar, gestiona } = useAgendaTurnos()
  const [huecos, setHuecos] = useState<Record<number, Hueco | null>>({})
  const [sumar, setSumar] = useState(false)

  // Para cada uno, el primer hueco de hoy que entra en su franja.
  useEffect(() => {
    let vivo = true
    void (async () => {
      const r: Record<number, Hueco | null> = {}
      for (const e of espera) {
        const s = servicios.find(x => x.id === e.servicioId)
        if (!s) { r[e.id] = null; continue }
        const candidatos = puedenHacer(pros, [s.id]).filter(p => !e.empleadoId || p.id === e.empleadoId)
        const hs = await primerosHuecos({ plan: planDe([s]), pros: candidatos, desde: new Date(), dias: 1, cantidad: 8, franja: config.franja })
        r[e.id] = hs.find(h => entraEnFranja(e, h.inicio.slice(0, 10), Number(h.inicio.slice(11, 13)) * 60 + Number(h.inicio.slice(14, 16)))) ?? null
      }
      if (vivo) setHuecos(r)
    })()
    return () => { vivo = false }
  }, [espera, servicios, pros, config.franja])

  return (
    <section className={cn(panel, 'flex flex-col gap-2 p-4')}>
      <div className="flex items-center justify-between">
        <h2 className="text-seccion font-semibold">Lista de espera</h2>
        <span className="flex items-center gap-2">
          <span className="text-[12px] text-texto-3">{espera.length} persona{espera.length === 1 ? '' : 's'}</span>
          {gestiona && <button type="button" onClick={() => setSumar(true)} aria-label="Sumar a la lista de espera" className="rounded-control p-1 text-texto-2 hover:bg-superficie-suave"><Plus size={15} /></button>}
        </span>
      </div>
      {espera.length === 0 && <p className="text-[12.5px] text-texto-3">Nadie esperando. Si alguien quiere un turno que no hay, sumalo con +.</p>}
      {espera.map(e => {
        const h = huecos[e.id]
        const pref = [e.empleadoNombre ? `con ${nombreCorto(e.empleadoNombre)}` : 'Cualquier profesional', e.preferencia].filter(Boolean).join(' · ')
        return (
          <div key={e.id} className="flex flex-col gap-1.5 border-t border-borde pt-2 first:border-0 first:pt-0">
            <div className="flex items-start justify-between gap-2">
              <span className="text-[13px] font-semibold">{e.nombre}{e.servicioNombre ? ` · ${e.servicioNombre}` : ''}</span>
              {gestiona && <button type="button" aria-label={`Sacar a ${e.nombre} de la lista`} onClick={() => void sacarDeEspera(e.id).then(recargar)} className="text-texto-3 hover:text-texto"><X size={13} /></button>}
            </div>
            {h ? (
              <>
                <span className="text-[12px]" style={{ color: tokens.agenda.libre.texto }}>Quiere hoy. Hay un hueco a las {hora(h.inicio)}{e.empleadoId ? '' : ` con ${nombreCorto(pros.find(p => p.id === h.empleadoId)?.nombre)}`}.</span>
                {gestiona && <Boton principal className="h-8 text-[12.5px]" onClick={() => onDarTurno(e, h)}>Darle el turno y avisarle</Boton>}
              </>
            ) : <span className="text-[12px] text-texto-3">{pref}</span>}
          </div>
        )
      })}
      {sumar && <DialogoEspera onCerrar={() => setSumar(false)} onListo={() => { setSumar(false); void recargar() }} />}
    </section>
  )
}

const DialogoEspera = ({ onCerrar, onListo }: { onCerrar: () => void; onListo: () => void }) => {
  const { servicios, pros } = useAgendaTurnos()
  const [cliente, setCliente] = useState<ClienteElegido | null>(null)
  const [servicio, setServicio] = useState<number | ''>('')
  const [pro, setPro] = useState<number | ''>('')
  const [franja, setFranja] = useState('cualquiera')
  const [cuando, setCuando] = useState('semana')
  const [nota, setNota] = useState('')
  const guardar = async () => {
    if (!cliente) { toast.error('Elegí el cliente.'); return }
    const hoy = new Date()
    const hasta = new Date(hoy); hasta.setDate(hasta.getDate() + (cuando === 'hoy' ? 0 : cuando === 'semana' ? 7 : 30))
    const f = FRANJAS[franja]
    try {
      await sumarAEspera({
        clienteId: cliente.id, nombre: cliente.nombre, telefono: null, servicioId: servicio || null, empleadoId: pro || null,
        preferencia: [cuando === 'hoy' ? 'hoy' : cuando === 'semana' ? 'esta semana' : 'este mes', franja === 'cualquiera' ? '' : f.t.toLowerCase(), nota.trim()].filter(Boolean).join(' · '),
        desdeFecha: hoy.toISOString().slice(0, 10), hastaFecha: hasta.toISOString().slice(0, 10), franjaDesde: f.desde, franjaHasta: f.hasta,
      })
      toast.success(`${cliente.nombre} quedó en la lista de espera`)
      onListo()
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo sumar') }
  }
  return (
    <Dialogo abierto titulo="Sumar a la lista de espera" onCerrar={onCerrar} acciones={<><Boton onClick={onCerrar}>Cancelar</Boton><Boton principal onClick={() => void guardar()}>Sumar</Boton></>}>
      <div className="flex flex-col gap-3 pb-2">
        <div className={etiqueta}>Cliente<ElegirCliente valor={cliente} onCambiar={setCliente} /></div>
        <label className={etiqueta}>Servicio
          <select value={servicio} onChange={e => setServicio(e.target.value ? Number(e.target.value) : '')} className={campo}>
            <option value="">Elegí…</option>
            {servicios.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
          </select>
        </label>
        <label className={etiqueta}>Profesional
          <select value={pro} onChange={e => setPro(e.target.value ? Number(e.target.value) : '')} className={campo}>
            <option value="">Cualquiera</option>
            {pros.filter(p => !servicio || p.servicios.includes(servicio)).map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className={etiqueta}>Cuándo
            <select value={cuando} onChange={e => setCuando(e.target.value)} className={campo}>
              <option value="hoy">Hoy</option><option value="semana">Esta semana</option><option value="mes">Este mes</option>
            </select>
          </label>
          <label className={etiqueta}>Franja
            <select value={franja} onChange={e => setFranja(e.target.value)} className={campo}>
              {Object.entries(FRANJAS).map(([k, f]) => <option key={k} value={k}>{f.t}</option>)}
            </select>
          </label>
        </div>
        <label className={etiqueta}>Nota<input value={nota} onChange={e => setNota(e.target.value)} placeholder="Ej.: martes o jueves" className={campo} /></label>
      </div>
    </Dialogo>
  )
}
