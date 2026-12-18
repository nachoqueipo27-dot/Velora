import { useEffect, useMemo, useState } from 'react'
import { Check, Clock, Plus, X } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { toast } from '../../../store/toastStore'
import { tokens } from '../../../lib/tokens'
import { getDb } from '../../../db'
import { aCentavos, aPesos, formatearPesos } from '../../../lib/dinero'
import { SIN_PROFESIONAL, useAgendaTurnos } from '../../../store/agendaTurnosStore'
import { autorizar } from '../../../lib/autorizacion'
import { colorAgenda, montoSena, textoDuracion, type Servicio, type TipoSena } from '../../../lib/agenda/servicios'
import { aHora } from '../../../lib/agenda/profesionales'
import { primerosHuecos, puedenHacer, type Hueco } from '../../../lib/agenda/huecos'
import { cargarTurno, cargarTurnos, conflictosDe, contextoDelDia, crearTurno, haceCuanto, local, minutosDe, planDe, sacarDeEspera, ultimaVisita, type EnEspera, type OrigenTurno, type Repetir, type Turno } from '../../../lib/agenda/turnos'
import { crearSena, ETIQUETA_FORMA_SENA, type FormaSena } from '../../../lib/agenda/senas'
import { mensajeDeLugarLibre, mensajeDeTurnoNuevo } from '../../../lib/whatsapp/mensajes'
import { useMPStore } from '../../../lib/mercadopago'
import { mostrarTelefono } from '../../../lib/whatsapp'
import { Boton, campo, etiqueta } from '../../../components/ui/kit'
import { ElegirCliente, type ClienteElegido } from '../../../components/ui/ElegirCliente'
import { DialogoAviso } from '../../../components/whatsapp/DialogoAviso'
import { faltaConsentimiento } from '../../../lib/clientes/fichaTurnos'
import { CobroSena, type PedidoSena } from './CobroSena'
import { hora, nombreCorto } from './comun'
import { resumenClienta, type ResumenClienta } from '../../../lib/fidelidad/clienta'
import { premioParaTurno } from '../../../lib/fidelidad/cobro'
import { useModulo } from '../../../lib/modulos'
import { useAlcanceStore } from '../../../lib/alcance'
import { Chip, ChipEstado } from '../../../components/fidelidad/ChipEstado'

// Nuevo turno (TurnoNuevo.dc.html): cliente con alta rápida, servicios (con ✕ y "+ Agregar otro
// servicio…"), duración, limpieza y precio calculados, profesional ("Cualquiera (N pueden)"),
// los primeros 5 huecos libres y cómo queda ese día, repetir, nota y la seña con cómo la paga.
// 39e: "Sin profesional" y los servicios opcionales: un turno con solo un título (como las citas de
// antes, ej. la entrega de una OT) se carga con día, hora y duración a mano.

export interface InicialTurno {
  empleadoId?: number | null; inicio?: string | null; espera?: EnEspera | null; servicioId?: number | null
  /** Reprogramar: los servicios y el cliente del turno de antes. */
  servicioIds?: number[]; cliente?: ClienteElegido | null
}

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const DURACIONES = [15, 30, 45, 60, 90, 120, 180, 240]
const dos = (n: number) => String(n).padStart(2, '0')

/** "Hoy, sábado 28" · "Martes 1 de diciembre". */
export function textoDia(iso: string): string {
  const d = new Date(iso), hoy = new Date()
  const man = new Date(); man.setDate(man.getDate() + 1)
  if (d.toDateString() === hoy.toDateString()) return `Hoy, ${DIAS[d.getDay()]} ${d.getDate()}`
  if (d.toDateString() === man.toDateString()) return `Mañana, ${DIAS[d.getDay()]} ${d.getDate()}`
  return cap(`${DIAS[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}`)
}

type OpcionSena = 'no' | 'p30' | 'p50' | 'pserv' | 'fijo' | 'total'
const REPETIR: { id: string; t: string; r: Repetir | null }[] = [
  { id: 'no', t: 'No se repite', r: null },
  { id: '1x4', t: 'Cada semana, 4 veces', r: { cadaSemanas: 1, veces: 4 } },
  { id: '2x4', t: 'Cada 2 semanas, 4 veces', r: { cadaSemanas: 2, veces: 4 } },
  { id: '3x4', t: 'Cada 3 semanas, 4 veces', r: { cadaSemanas: 3, veces: 4 } },
  { id: '4x6', t: 'Cada 4 semanas, 6 veces', r: { cadaSemanas: 4, veces: 6 } },
  { id: '4fin', t: 'Cada 4 semanas, hasta fin de año', r: { cadaSemanas: 4, hasta: `${new Date().getFullYear()}-12-31` } },
]

export const ModalTurno = ({ abierto, inicial, onCerrar }: { abierto: boolean; inicial: InicialTurno | null; onCerrar: () => void }) => {
  const { pros, servicios, config, recargar } = useAgendaTurnos()
  const conFidelidad = useModulo('fide')
  const cuentaMP = useMPStore(s => (s.cuenta.conectada ? s.cuenta : null))
  const [cliente, setCliente] = useState<ClienteElegido | null>(null)
  const [telefono, setTelefono] = useState('')
  const [telGuardado, setTelGuardado] = useState<string | null>(null)
  const [ultima, setUltima] = useState<string | null>(null)
  const [elegidos, setElegidos] = useState<number[]>([])
  const [pro, setPro] = useState<number | 'any'>('any')
  const [huecos, setHuecos] = useState<Hueco[]>([])
  const [buscando, setBuscando] = useState(false)
  const [hueco, setHueco] = useState(0)
  const [diaPro, setDiaPro] = useState<Turno[]>([])
  const [repetir, setRepetir] = useState('no')
  const [origen, setOrigen] = useState<OrigenTurno>('mostrador')
  const [nota, setNota] = useState('')
  const [opSena, setOpSena] = useState<OpcionSena>('no')
  const [fijo, setFijo] = useState('')
  const [forma, setForma] = useState<FormaSena>('link')
  const [cupon, setCupon] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [guardado, setGuardado] = useState<Turno | null>(null)
  const [senaEstado, setSenaEstado] = useState<'pendiente' | 'esperando' | 'pagada'>('pendiente')
  const [pedido, setPedido] = useState<PedidoSena | null>(null)
  const [aviso, setAviso] = useState<number | null>(null)
  // 39c: servicios que piden consentimiento y el cliente no tiene uno.
  const [sinConsentimiento, setSinConsentimiento] = useState<string[]>([])
  // 39e: sin servicio (o sin profesional): título, día, hora y duración a mano.
  const [titulo, setTitulo] = useState('')
  const [diaM, setDiaM] = useState('')
  const [horaM, setHoraM] = useState('')
  const [durM, setDurM] = useState(30)
  // 42c: fidelidad de la clienta (etiquetas) y si este turno es "el gratis" de su tarjeta.
  const [fid, setFid] = useState<ResumenClienta | null>(null)
  const [premio, setPremio] = useState<Awaited<ReturnType<typeof premioParaTurno>>>(null)

  // Al abrir: lo que trae el hueco tocado o la lista de espera.
  useEffect(() => {
    if (!abierto) return
    const e = inicial?.espera
    setCliente(inicial?.cliente ?? (e?.clienteId ? { id: e.clienteId, nombre: e.nombre } : null))
    setTelefono(''); setTelGuardado(null); setUltima(null)
    const serv = e?.servicioId ?? inicial?.servicioId ?? null
    setElegidos(inicial?.servicioIds?.length ? inicial.servicioIds : serv ? [serv] : [])
    // Sin profesionales cargados, "Sin profesional" (id 0).
    setPro(inicial?.empleadoId ?? e?.empleadoId ?? (pros.length ? 'any' : SIN_PROFESIONAL))
    const base = inicial?.inicio ? new Date(inicial.inicio) : (() => { const d = new Date(); d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0); return d })()
    setTitulo(''); setDurM(30)
    setDiaM(local(base).slice(0, 10)); setHoraM(`${dos(base.getHours())}:${dos(base.getMinutes())}`)
    setHuecos([]); setHueco(0); setRepetir('no'); setOrigen('mostrador'); setNota(''); setCupon('')
    setGuardado(null); setSenaEstado('pendiente'); setPedido(null); setAviso(null)
  }, [abierto, inicial])

  useEffect(() => {
    faltaConsentimiento(cliente?.id ?? null, elegidos).then(setSinConsentimiento).catch(() => setSinConsentimiento([]))
  }, [cliente?.id, elegidos.join(',')]) // eslint-disable-line react-hooks/exhaustive-deps

  const sel = useMemo(() => elegidos.map(id => servicios.find(s => s.id === id)).filter((s): s is Servicio => !!s), [elegidos, servicios])
  const plan = useMemo(() => planDe(sel), [sel])
  const pueden = useMemo(() => puedenHacer(pros, elegidos), [pros, elegidos])
  const proValido: number | 'any' = pro !== 'any' && pro !== SIN_PROFESIONAL && !pueden.some(p => p.id === pro) && elegidos.length ? 'any' : pro
  // A mano: sin servicio o sin profesional (no hay huecos que buscar). "Cualquiera" sin servicio = sin profesional.
  const manual = !sel.length || proValido === SIN_PROFESIONAL
  const proManual = proValido === 'any' ? SIN_PROFESIONAL : proValido
  const durManual = sel.length ? plan.duracionMin : durM

  // La seña de fábrica sale del servicio (el primero que pide seña).
  useEffect(() => {
    const s = sel.find(x => x.senaTipo !== 'no')
    if (!s) { setOpSena('no'); return }
    if (s.senaTipo === 'total') setOpSena('total')
    else if (s.senaTipo === 'fijo') { setOpSena('fijo'); setFijo(String(aPesos(s.senaValor))) }
    else setOpSena(s.senaValor === 30 ? 'p30' : s.senaValor === 50 ? 'p50' : 'pserv')
  }, [elegidos.join(',')]) // eslint-disable-line react-hooks/exhaustive-deps
  const pctServ = sel.find(x => x.senaTipo === 'pct')?.senaValor ?? 30
  const senaDe = (o: OpcionSena): number => {
    const tipo: TipoSena = o === 'no' ? 'no' : o === 'total' ? 'total' : o === 'fijo' ? 'fijo' : 'pct'
    const valor = o === 'p30' ? 30 : o === 'p50' ? 50 : o === 'pserv' ? pctServ : o === 'fijo' ? aCentavos(Number(fijo.replace(',', '.')) || 0) : 0
    return montoSena(tipo, valor, plan.precio)
  }
  const sena = senaDe(opSena)
  const conSena = opSena !== 'no' && sena > 0

  // Cliente: teléfono y última visita.
  useEffect(() => {
    if (!cliente) { setUltima(null); setTelGuardado(null); return }
    void (async () => {
      const db = await getDb()
      const [c] = await db.select<{ telefono: string | null }[]>('SELECT telefono FROM clientes WHERE id = ?', [cliente.id])
      setTelGuardado(c?.telefono?.trim() || null)
      const u = await ultimaVisita(cliente.id, local(new Date()))
      setUltima(u ? `${haceCuanto(u.fecha)} · ${u.titulo}` : 'Primera vez')
    })()
  }, [cliente])
  useEffect(() => {
    setFid(null)
    if (!cliente) return
    let vivo = true
    void resumenClienta(cliente.id).then(r => { if (vivo) setFid(r) }).catch(e => console.error('fidelidad del turno', e))
    return () => { vivo = false }
  }, [cliente])
  // 42c: si el servicio es el premio listo de su tarjeta, el turno es "el gratis": sin seña.
  useEffect(() => {
    setPremio(null)
    if (!cliente || !elegidos.length || guardado) return
    let vivo = true
    void premioParaTurno(cliente.id, elegidos, useAlcanceStore.getState().info?.localId ?? null)
      .then(p => { if (vivo) { setPremio(p); if (p) setOpSena('no') } }).catch(e => console.error('premio del turno', e))
    return () => { vivo = false }
  }, [cliente, elegidos.join(',')]) // eslint-disable-line react-hooks/exhaustive-deps

  // Los primeros huecos libres (o el hueco que se tocó, primero).
  const buscar = async (desde: Date, sumar = false) => {
    if (!sel.length) { setHuecos([]); return }
    setBuscando(true)
    try {
      const candidatos = proValido === 'any' ? pueden : pueden.filter(p => p.id === proValido)
      const nuevos = await primerosHuecos({ plan, pros: candidatos, desde, cantidad: 5, franja: config.franja })
      setHuecos(h => (sumar ? [...h, ...nuevos.filter(n => !h.some(x => x.inicio === n.inicio && x.empleadoId === n.empleadoId))] : nuevos))
      if (!sumar) setHueco(0)
    } finally { setBuscando(false) }
  }
  useEffect(() => {
    if (!abierto) return
    const tocado = inicial?.inicio && inicial.empleadoId
    if (tocado) {
      const propio: Hueco = { inicio: inicial!.inicio!, empleadoId: inicial!.empleadoId! }
      if (!sel.length) { setHuecos([propio]); return }
      void primerosHuecos({ plan, pros: pueden.filter(p => proValido === 'any' || p.id === proValido), desde: new Date(), cantidad: 4, franja: config.franja })
        .then(h => { setHuecos([propio, ...h.filter(x => x.inicio !== propio.inicio || x.empleadoId !== propio.empleadoId)]); setHueco(0) })
    } else void buscar(new Date())
  }, [abierto, elegidos.join(','), proValido, plan.duracionMin, plan.preparacionMin]) // eslint-disable-line react-hooks/exhaustive-deps

  const elegido: Hueco | null = manual
    ? (/^\d{4}-\d{2}-\d{2}$/.test(diaM) && /^\d{2}:\d{2}$/.test(horaM) ? { inicio: `${diaM}T${horaM}:00`, empleadoId: proManual } : null)
    : huecos[Math.min(hueco, huecos.length - 1)] ?? null
  useEffect(() => {
    if (!elegido) { setDiaPro([]); return }
    void cargarTurnos(elegido.inicio.slice(0, 10), elegido.inicio.slice(0, 10)).then(ts => setDiaPro(ts.filter(t => t.empleadoId === elegido.empleadoId && t.estado !== 'cancelado' && t.estado !== 'no_vino')))
  }, [elegido?.inicio, elegido?.empleadoId]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!abierto) return null
  const nombrePro = (id: number) => nombreCorto(pros.find(p => p.id === id)?.nombre)
  /** " con Lucía" (o nada, sin profesional). */
  const conQuien = (id: number) => (id === SIN_PROFESIONAL ? '' : ` con ${nombrePro(id)}`)
  const disponibles = servicios.filter(s => !elegidos.includes(s.id))
  const antes = elegido ? diaPro.filter(t => t.fin <= elegido.inicio).slice(-1)[0] : null
  const despues = elegido ? diaPro.find(t => t.inicio >= elegido.inicio) : null

  /** Guarda el turno (si no estaba) y, si hay seña, la crea y arranca el cobro con el medio elegido. */
  const guardar = async (o: { avisar?: boolean; cobrarSena?: boolean } = {}) => {
    if (guardado) {
      if (o.cobrarSena && conSena && senaEstado === 'pendiente') await iniciarSena(guardado)
      else if (o.avisar) setAviso(guardado.id)
      else cerrar()
      return
    }
    if (!sel.length && !titulo.trim()) { toast.error('Elegí un servicio o escribí qué es (por ejemplo «Entrega de la OT»).'); return }
    if (!elegido) { toast.error(manual ? 'Poné el día y la hora.' : 'No hay un horario elegido.'); return }
    const empleadoId = elegido.empleadoId === SIN_PROFESIONAL ? null : elegido.empleadoId
    if (conSena && forma === 'tarjeta' && o.cobrarSena && !cupon.trim()) { toast.error('Poné el número de cupón del posnet.'); return }
    if (conSena && ['qr', 'transferencia', 'link'].includes(forma) && !cuentaMP && o.cobrarSena) { toast.error('Para cobrar la seña con Mercado Pago, conectá la cuenta en Configuración → Formas de cobro.'); return }
    setGuardando(true)
    try {
      // Choques (por si cambió algo desde que se buscaron los huecos o es el hueco tocado).
      const ctx = await contextoDelDia(elegido.inicio.slice(0, 10), empleadoId ? [empleadoId] : [])
      const choques = conflictosDe({ inicio: elegido.inicio, duracionMin: durManual, preparacionMin: plan.preparacionMin, empleadoId, recursoId: plan.recursoId, recurso: plan.recurso }, ctx.turnos, empleadoId ? ctx.jornadas.get(empleadoId) : undefined)
      let sobreturno = false
      if (choques.length) {
        if (!config.sobreturnos) { toast.error(`${choques[0].texto} Los sobreturnos están desactivados en Configuración → Agenda.`); return }
        if (!window.confirm(`${choques.map(c => c.texto).join('\n')}\n\n¿Darlo como sobreturno?`)) return
        if (!(await autorizar({ accion: 'sobreturno', titulo: `Sobreturno a las ${hora(elegido.inicio)}${conQuien(elegido.empleadoId)}`, resumen: [textoDia(elegido.inicio), sel.length ? plan.titulo : titulo.trim()] }))) return
        sobreturno = true
      }
      if (cliente && !telGuardado && telefono.trim()) {
        const db = await getDb()
        await db.execute('UPDATE clientes SET telefono = ?, actualizado_en = ? WHERE id = ?', [telefono.trim(), new Date().toISOString(), cliente.id])
      }
      const id = await crearTurno({
        clienteId: cliente?.id ?? null, servicioIds: elegidos, empleadoId, inicio: elegido.inicio,
        titulo: sel.length ? undefined : titulo.trim(), duracionMin: sel.length ? undefined : durM,
        notaProfesional: nota, origen, repetir: REPETIR.find(r => r.id === repetir)?.r ?? null, sobreturno,
        premioProgramaId: premio?.programaId ?? null,
      })
      if (inicial?.espera) await sacarDeEspera(inicial.espera.id, id)
      const t = await cargarTurno(id)
      if (!t) throw new Error('No se pudo leer el turno guardado.')
      setGuardado(t)
      toast.success(`Turno guardado · ${textoDia(t.inicio)} a las ${hora(t.inicio)}${conQuien(elegido.empleadoId)}`)
      void recargar()
      if (conSena) {
        // La seña queda pendiente; si se pidió, se cobra ya con el medio elegido.
        const sid = await crearSena(t, sena, forma)
        const conSenaRow = await cargarTurno(id)
        if (conSenaRow) setGuardado(conSenaRow)
        if (o.cobrarSena || (o.avisar && forma === 'link')) { setPedido({ turno: conSenaRow ?? t, senaId: sid, monto: sena, forma, cupon }); return }
      }
      if (o.avisar) setAviso(id)
      else if (!o.cobrarSena) cerrar()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo guardar el turno')
    } finally { setGuardando(false) }
  }
  const iniciarSena = async (t: Turno) => {
    const fresco = await cargarTurno(t.id)
    const sid = fresco?.sena && ['pendiente', 'vencida'].includes(fresco.sena.estado) ? fresco.sena.id : await crearSena(t, sena, forma)
    setPedido({ turno: fresco ?? t, senaId: sid, monto: sena, forma, cupon })
  }
  const cerrar = () => { void recargar(); onCerrar() }

  const pend = {
    link: [`Link de pago de ${formatearPesos(sena)}`, `Le llega por WhatsApp. Paga con Mercado Pago, tarjeta o dinero en cuenta. El turno queda reservado ${config.venceLinkHoras} h esperando el pago.`, 'Enviar link'],
    qr: [`QR de ${formatearPesos(sena)}`, 'Se muestra en la pantalla del cliente para escanearlo con Mercado Pago o la app de su banco.', 'Mostrar QR'],
    transferencia: [`Transferencia de ${formatearPesos(sena)} al alias`, `${cuentaMP?.alias ?? 'El alias de Mercado Pago'} · Velora la verifica sola en Mercado Pago, como en el cobro.`, 'Esperar transferencia'],
    efectivo: [`Efectivo · ${formatearPesos(sena)}`, 'Entra a la caja abierta y se descuenta al cobrar el turno.', 'Registrar seña'],
    tarjeta: [`Tarjeta · ${formatearPesos(sena)}`, 'Cobrala en el posnet y registrala acá con el número de cupón.', 'Registrar seña'],
  }[forma]
  const caja = senaEstado === 'pagada'
    ? { fondo: tokens.colores.okSuave, borde: '#C3E0CE', icono: tokens.colores.ok, titulo: `Seña pagada · ${formatearPesos(sena)}`, detalle: `${ETIQUETA_FORMA_SENA[forma]} · Se descuenta al cobrar el turno. Saldo: ${formatearPesos(plan.precio - sena)}` }
    : senaEstado === 'esperando'
      ? { fondo: tokens.agenda.libre.fondo, borde: tokens.agenda.libre.borde, icono: tokens.colores.acento, titulo: 'Esperando el pago del link', detalle: `Enviado por WhatsApp. Se confirma solo cuando paga; si no paga en ${config.venceLinkHoras} h, se avisa en Inicio y el horario se puede liberar.` }
      : { fondo: tokens.colores.fondo, borde: tokens.colores.borde, icono: tokens.colores.texto2, titulo: pend[0], detalle: pend[1] }
  const local_ = cliente ? cliente.nombre : 'el cliente'

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-texto/30 p-6 animate-overlay-in" onMouseDown={() => !guardando && !pedido && cerrar()}>
      <div role="dialog" aria-modal="true" aria-labelledby="tn-tit" onMouseDown={e => e.stopPropagation()}
        className="flex max-h-[92vh] w-[980px] max-w-full flex-col rounded-panel border border-borde bg-superficie text-cuerpo text-texto shadow-lg animate-modal-in">
        <div className="flex items-start justify-between px-6 pb-3 pt-5">
          <div>
            <div className="font-mono text-etiqueta uppercase text-texto-3">Agenda</div>
            <h2 id="tn-tit" className="mt-1 text-[22px] font-semibold tracking-[-0.01em]">{guardado ? 'Turno guardado' : 'Nuevo turno'}</h2>
          </div>
          <button type="button" aria-label="Cerrar" onClick={cerrar} className="rounded-control p-1.5 text-texto-3 hover:bg-superficie-suave"><X size={18} /></button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-[1.15fr_1fr] gap-6 overflow-y-auto px-6 pb-2">
          <div className="flex flex-col gap-4">
            <div className={etiqueta} data-ayuda="turno-cliente">Cliente
              <ElegirCliente valor={cliente} onCambiar={setCliente} placeholder="Buscar o crear el cliente" />
              {cliente && (telGuardado
                ? <span className="text-[12px] text-texto-2"><span className="font-mono">{mostrarTelefono(telGuardado)}</span> · Última visita: {ultima ?? '…'}</span>
                : <span className="flex items-center gap-2 text-[12px] text-texto-2">
                    <input value={telefono} onChange={e => setTelefono(e.target.value)} inputMode="tel" placeholder="Teléfono (para avisarle por WhatsApp)" className={cn(campo, 'h-8 w-60')} />
                    {ultima && <span>Última visita: {ultima}</span>}
                  </span>)}
              {conFidelidad && cliente && fid && (fid.estado || fid.nivel || fid.ritmo) && (
                <span className="flex flex-wrap gap-1.5" data-ayuda="fidelidad-turno">
                  <ChipEstado estado={fid.estado} />
                  {fid.nivel && <Chip className="bg-alerta-suave text-alerta">{fid.nivel.nombre}</Chip>}
                  {fid.ritmo && <Chip className="bg-superficie-suave text-texto-2">Viene cada {Math.round(fid.ritmo)} días</Chip>}
                </span>
              )}
            </div>

            {sinConsentimiento.length > 0 && (
              <p className="rounded-control bg-alerta-suave px-3 py-2 text-[12.5px] text-alerta">{sinConsentimiento.join(' y ')} pide consentimiento firmado y este cliente no tiene uno: cargalo en su ficha antes del turno.</p>
            )}
            <div className={etiqueta}>Servicios
              <div className="flex flex-col gap-1.5">
                {sel.map(s => (
                  <div key={s.id} className="flex items-center gap-2.5 rounded-control border border-borde px-3 py-2 text-[13.5px] text-texto">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: colorAgenda(s.color).punto }} />
                    <span className="flex-1">{s.nombre} · <span className="text-texto-2">{textoDuracion(s.duracion)}</span></span>
                    <span className="font-mono">{formatearPesos(s.precio)}</span>
                    {!guardado && <button type="button" aria-label={`Quitar ${s.nombre}`} onClick={() => setElegidos(elegidos.filter(x => x !== s.id))} className="rounded p-0.5 text-texto-3 hover:text-texto"><X size={14} /></button>}
                  </div>
                ))}
                {!guardado && (
                  <select value="" data-ayuda="turno-servicio" onChange={e => { const id = Number(e.target.value); if (id) setElegidos([...elegidos, id]) }} className={campo}>
                    <option value="">{sel.length ? '+ Agregar otro servicio…' : 'Elegí el servicio…'}</option>
                    {disponibles.map(s => <option key={s.id} value={s.id}>{s.nombre} · {textoDuracion(s.duracion)} · {formatearPesos(s.precio)}</option>)}
                  </select>
                )}
              </div>
              {!sel.length && !guardado && (
                <label className={etiqueta}>O, sin servicio, qué es
                  <input value={titulo} onChange={e => setTitulo(e.target.value)} maxLength={120} placeholder="Por ejemplo: Entrega de la OT 0012" className={campo} />
                </label>
              )}
              <span className="flex gap-4 text-[12.5px] text-texto-2">
                <span>Duración <strong className="font-semibold text-texto">{sel.length ? textoDuracion(plan.duracionMin) : '—'}</strong></span>
                <span>Limpieza <strong className="font-semibold text-texto">{plan.preparacionMin ? `${plan.preparacionMin} min` : 'Sin limpieza'}</strong></span>
                <span>Precio <strong className="font-mono font-semibold text-texto">{formatearPesos(plan.precio)}</strong></span>
              </span>
            </div>

            <label className={etiqueta}>Profesional
              <select value={String(proValido)} data-ayuda="turno-profesional" disabled={!!guardado} onChange={e => setPro(e.target.value === 'any' ? 'any' : Number(e.target.value))} className={campo}>
                {pros.length > 0 && <option value="any">Cualquiera ({pueden.length} pueden)</option>}
                <option value={SIN_PROFESIONAL}>Sin profesional</option>
                {pros.map(p => {
                  const no = sel.filter(s => !p.servicios.includes(s.id))
                  return <option key={p.id} value={p.id} disabled={no.length > 0}>{nombreCorto(p.nombre)}{no.length ? ` · no hace ${no.map(s => s.nombre.toLowerCase()).join(' ni ')}` : ''}</option>
                })}
              </select>
            </label>

            {premio && (
              <p className="flex items-start gap-2.5 rounded-tarjeta border border-ok/30 bg-ok-suave px-3.5 py-3 text-[13.5px] text-ok">
                <span aria-hidden="true" className="text-[18px] leading-none">🎁</span>
                <span><strong className="font-semibold">Este {sel.find(x => x.id === elegidos[0])?.nombre.toLowerCase() ?? 'servicio'} es el gratis</strong> ({Math.min(premio.tiene, premio.total)} de {premio.total} sellos). No se le pide seña y queda marcado en la agenda.</span>
              </p>
            )}
            <div className="grid grid-cols-2 gap-3" data-ayuda="sena-turno">
              <label className={etiqueta}>Seña
                <select value={opSena} disabled={!!guardado && senaEstado !== 'pendiente'} onChange={e => setOpSena(e.target.value as OpcionSena)} className={campo}>
                  <option value="no">Sin seña</option>
                  <option value="p30">30 % del precio · {formatearPesos(senaDe('p30'))}</option>
                  <option value="p50">50 % del precio · {formatearPesos(senaDe('p50'))}</option>
                  {![30, 50].includes(pctServ) && <option value="pserv">{pctServ} % del precio · {formatearPesos(senaDe('pserv'))}</option>}
                  <option value="fijo">Monto fijo{fijo ? ` · ${formatearPesos(senaDe('fijo'))}` : ''}</option>
                  <option value="total">Pagar todo por adelantado · {formatearPesos(plan.precio)}</option>
                </select>
              </label>
              {opSena !== 'no' && (
                <label className={etiqueta}>Cómo la paga
                  <select value={forma} disabled={senaEstado !== 'pendiente'} onChange={e => setForma(e.target.value as FormaSena)} className={campo}>
                    {(Object.keys(ETIQUETA_FORMA_SENA) as FormaSena[]).map(f => <option key={f} value={f}>{ETIQUETA_FORMA_SENA[f]}</option>)}
                  </select>
                </label>
              )}
            </div>
            {opSena === 'fijo' && senaEstado === 'pendiente' && (
              <label className={etiqueta}>Monto de la seña ($)
                <input value={fijo} onChange={e => setFijo(e.target.value)} inputMode="decimal" className={cn(campo, 'w-40 font-mono')} />
              </label>
            )}
            {conSena && (
              <div className="flex items-center gap-3 rounded-[12px] border px-3.5 py-3" style={{ background: caja.fondo, borderColor: caja.borde }}>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white" style={{ background: caja.icono }}>
                  {senaEstado === 'pagada' ? <Check size={16} /> : senaEstado === 'esperando' ? <Clock size={16} /> : <Plus size={16} />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] font-semibold">{caja.titulo}</div>
                  <div className="text-[12px] text-texto-2">{caja.detalle}</div>
                  {forma === 'tarjeta' && senaEstado === 'pendiente' && (
                    <input value={cupon} onChange={e => setCupon(e.target.value)} placeholder="Número de cupón" inputMode="numeric" className={cn(campo, 'mt-2 h-8 w-44 font-mono')} />
                  )}
                </div>
                {senaEstado === 'pendiente' && <Boton onClick={() => void guardar({ cobrarSena: true })} disabled={guardando}>{pend[2]}</Boton>}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <label className={etiqueta}>Repetir
                <select value={repetir} disabled={!!guardado} onChange={e => setRepetir(e.target.value)} className={campo}>
                  {REPETIR.map(r => <option key={r.id} value={r.id}>{r.t}</option>)}
                </select>
              </label>
              <label className={etiqueta}>Lo pidió por
                <select value={origen} disabled={!!guardado} onChange={e => setOrigen(e.target.value as OrigenTurno)} className={campo}>
                  <option value="mostrador">En el local o por teléfono</option>
                  <option value="whatsapp">WhatsApp</option>
                </select>
              </label>
            </div>
            <label className={etiqueta}>Nota para el profesional
              <textarea value={nota} disabled={!!guardado} onChange={e => setNota(e.target.value)} rows={2} maxLength={300} className={cn(campo, 'h-auto py-2')} placeholder="Opcional" />
            </label>
          </div>

          <div className="flex flex-col gap-3">
            {manual && (
              <div className="rounded-tarjeta border border-borde bg-fondo p-4">
                <div className="text-[13.5px] font-semibold">Día y horario</div>
                <div className="mt-0.5 text-[12px] text-texto-2">{sel.length ? 'Sin profesional: elegí el día y la hora.' : 'Sin servicio: elegí el día, la hora y cuánto dura.'}</div>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  <label className={etiqueta}>Día<input type="date" value={diaM} disabled={!!guardado} onChange={e => setDiaM(e.target.value)} className={campo} /></label>
                  <label className={etiqueta}>Hora<input type="time" value={horaM} step={300} disabled={!!guardado} onChange={e => setHoraM(e.target.value)} className={campo} /></label>
                  <label className={etiqueta}>Dura
                    <select value={sel.length ? plan.duracionMin : durM} disabled={!!guardado || sel.length > 0} onChange={e => setDurM(Number(e.target.value))} className={campo}>
                      {[...new Set([...DURACIONES, sel.length ? plan.duracionMin : durM])].sort((a, b) => a - b).map(m => <option key={m} value={m}>{textoDuracion(m)}</option>)}
                    </select>
                  </label>
                </div>
                {elegido && <p className="mt-3 text-[12.5px] text-texto-2"><strong className="font-semibold text-texto">Elegido:</strong> {textoDia(elegido.inicio)} a las {hora(elegido.inicio)}{conQuien(elegido.empleadoId)} · {sel.length ? plan.titulo : titulo.trim() || 'sin título'} · {textoDuracion(durManual)}</p>}
              </div>
            )}
            {!manual && <div className="rounded-tarjeta border border-borde bg-fondo p-4">
              <div className="text-[13.5px] font-semibold">Primeros huecos libres</div>
              <div className="mt-0.5 text-[12px] text-texto-2">
                {sel.length ? <>Para {textoDuracion(plan.duracionMin)} con {proValido === 'any' ? 'cualquier profesional' : nombrePro(proValido)}. Ya respetan horarios, descansos y la limpieza.</> : 'Elegí el servicio para ver los huecos.'}
              </div>
              <label className={cn(etiqueta, 'mt-3')}>Día y horario
                <select value={String(Math.min(hueco, Math.max(0, huecos.length - 1)))} disabled={!!guardado || !huecos.length} onChange={e => setHueco(Number(e.target.value))} className={campo}>
                  {!huecos.length && <option>{buscando ? 'Buscando…' : sel.length ? (pueden.length ? 'No hay huecos en las próximas 3 semanas' : 'Nadie hace esta combinación') : '—'}</option>}
                  {huecos.map((h, i) => <option key={`${h.inicio}${h.empleadoId}`} value={i}>{textoDia(h.inicio)} · {hora(h.inicio)} · con {nombrePro(h.empleadoId)}</option>)}
                </select>
              </label>
              {elegido && sel.length > 0 && (
                <div className="mt-3 rounded-control border border-borde bg-superficie p-3">
                  <div className="mb-2 font-mono text-etiqueta uppercase text-texto-3">Ese día con {nombrePro(elegido.empleadoId)}</div>
                  <div className="flex flex-col gap-1.5 text-[12.5px]">
                    <div className="flex gap-3"><span className="w-12 font-mono text-texto-3">{antes ? hora(antes.inicio) : 'antes'}</span><span className="text-texto-2">{antes ? `Turno de otro cliente · hasta ${hora(antes.fin)}` : 'Libre'}</span></div>
                    <div className="flex gap-3"><span className="w-12 font-mono">{hora(elegido.inicio)}</span><span className="rounded-[6px] px-2 py-[3px] font-semibold" style={{ background: tokens.colores.acentoSuave, color: tokens.agenda.libre.texto }}>{plan.titulo} · {local_}</span></div>
                    <div className="flex gap-3"><span className="w-12 font-mono text-texto-3">+{textoDuracion(plan.duracionMin)}</span><span className="text-texto-2">{plan.preparacionMin ? `Limpieza ${plan.preparacionMin} min · hasta ${aHora(minutosDe(elegido.inicio) + plan.duracionMin + plan.preparacionMin)}` : `Termina a las ${aHora(minutosDe(elegido.inicio) + plan.duracionMin)}`}</span></div>
                    <div className="flex gap-3"><span className="w-12 font-mono text-texto-3">{despues ? hora(despues.inicio) : 'después'}</span><span style={{ color: despues ? tokens.colores.texto2 : tokens.colores.ok }}>{despues ? 'Turno de otro cliente' : 'Libre'}</span></div>
                  </div>
                </div>
              )}
              {!guardado && sel.length > 0 && (
                <Boton className="mt-3" disabled={buscando} onClick={() => { const u = huecos[huecos.length - 1]; const d = u ? new Date(u.inicio) : new Date(); d.setDate(d.getDate() + 1); d.setHours(0, 0, 0, 0); void buscar(d, true) }}>Ver más días</Boton>
              )}
            </div>}
            {!manual && elegido && sel.length > 0 && (
              <p className="text-[12.5px] text-texto-2"><strong className="font-semibold text-texto">Elegido:</strong> {textoDia(elegido.inicio)} a las {hora(elegido.inicio)} con {nombrePro(elegido.empleadoId)} · {plan.titulo} · {textoDuracion(plan.duracionMin)}</p>
            )}
            <p className="text-[12px] text-texto-3">El cliente recibe el recordatorio por WhatsApp el día anterior (en la bandeja «Para avisar hoy» de Inicio).</p>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-borde px-6 py-4" data-ayuda="guardar-turno">
          <Boton onClick={() => void guardar()} disabled={guardando}>{guardado ? 'Listo' : 'Guardar'}</Boton>
          <Boton principal onClick={() => void guardar({ avisar: true })} disabled={guardando}>{guardado ? 'Avisar por WhatsApp' : 'Guardar y avisar por WhatsApp'}</Boton>
        </div>
      </div>

      <CobroSena pedido={pedido} onTerminar={e => {
        setPedido(null)
        if (e) setSenaEstado(e)
        void recargar()
      }} />
      {/* 39c: confirmación del turno nuevo; si viene de la lista de espera, "Hay un lugar libre". */}
      {aviso !== null && <DialogoAviso abierto cargar={() => (inicial?.espera ? mensajeDeLugarLibre(inicial.espera.id, aviso) : mensajeDeTurnoNuevo(aviso))} onCerrar={() => { setAviso(null); cerrar() }} onEnviado={() => { setAviso(null); cerrar() }} />}
    </div>
  )
}
