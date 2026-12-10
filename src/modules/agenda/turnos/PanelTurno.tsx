import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { toast } from '../../../store/toastStore'
import { tokens } from '../../../lib/tokens'
import { formatearPesos } from '../../../lib/dinero'
import { useAgendaTurnos } from '../../../store/agendaTurnosStore'
import { usePosStore } from '../../../store/posStore'
import { useNavigationStore } from '../../../store/navigationStore'
import { colorAgenda, cantidadInsumo, textoDuracion } from '../../../lib/agenda/servicios'
import { aHoraInput, aMinutos } from '../../../lib/agenda/profesionales'
import { PASOS, cambiarEstado, duracion, haceCuanto, miEmpleadoId, pasoTolerancia, siguientePaso, ultimaVisita, type Turno } from '../../../lib/agenda/turnos'
import { avisoTarde, cancelarTurno, crearSena, linkVencido, marcarNoVino, resolverSena, senaACuenta, ETIQUETA_FORMA_SENA, type DestinoSena, type FormaSena } from '../../../lib/agenda/senas'
import { getDb } from '../../../db'
import { mensajeDeCita } from '../../../lib/whatsapp/mensajes'
import { abrirWhatsApp, mostrarTelefono } from '../../../lib/whatsapp'
import { whatsappLinkTurno } from '../../../lib/agenda/reservasOnline'
import { Boton, Dialogo, campo, etiqueta, panel } from '../../../components/ui/kit'
import { DialogoAviso } from '../../../components/whatsapp/DialogoAviso'
import { CobroSena, type PedidoSena } from './CobroSena'
import { EstadoChip, hora, nombreCorto, serviciosDe } from './comun'
import type { CambioTurno } from './VistaDia'
import { aplicarFaltaPaquete, sesionDisponible } from '../../../lib/agenda/paquetes'
import { faltaConsentimiento, guardarNotaTecnica, notaParaPrecargar, puedoVerFichas } from '../../../lib/clientes/fichaTurnos'
import { miLocalTurnos, nombreDeLocal } from '../../../lib/agenda/localTurnos'

// Panel del turno elegido (AgendaDia.dc.html): cliente, avance del turno, servicios con la seña
// descontada, insumos, última visita, el botón principal que hace avanzar el turno y las acciones
// (Mover, Recordar por WhatsApp, No vino, Cancelar).

const PRIMARIO: Record<string, string> = {
  reservado: 'Confirmar turno', confirmado: 'Marcar que llegó', llego: 'Pasar a atención', cobrado: 'Ver la venta', no_vino: 'Reprogramar', cancelado: 'Reprogramar',
}

export const PanelTurno = ({ turno, onCerrar, onMover, onReprogramar, onEditarCita }: {
  turno: Turno
  onCerrar: () => void
  onMover: (t: Turno, c: CambioTurno) => void
  onReprogramar: (t: Turno) => void
  onEditarCita: (t: Turno) => void
}) => {
  const { config, gestiona, recargar } = useAgendaTurnos()
  const [insumos, setInsumos] = useState<string>('…')
  const [ultima, setUltima] = useState<string>('…')
  const [aviso, setAviso] = useState(false)
  const [mover, setMover] = useState(false)
  const [cancelar, setCancelar] = useState(false)
  const [cobrarSena, setCobrarSena] = useState(false)
  const [pedido, setPedido] = useState<PedidoSena | null>(null)
  const [ocupado, setOcupado] = useState(false)
  // 39c: nota técnica (se completa al cobrar, con la anterior precargada) y consentimiento.
  const [nota, setNota] = useState<{ texto: string; cobrar: boolean } | null>(null)
  const [verFichas, setVerFichas] = useState(false)
  const [sinConsentimiento, setSinConsentimiento] = useState<string[]>([])
  // 39c: servicios que salen de un paquete del cliente (se cobran $ 0).
  const [sesiones, setSesiones] = useState<{ servicioId: number; nombre: string; restan: number; sesiones: number; vence: string | null }[]>([])
  // 39d: el turno es de otro local (se ve con "Todos los locales" o con el selector en otro local).
  const [otroLocal, setOtroLocal] = useState<string | null>(null)
  const t = turno
  useEffect(() => {
    setOtroLocal(null)
    void miLocalTurnos().then(async mio => { if (mio && t.localOrigen && t.localOrigen !== mio) setOtroLocal(await nombreDeLocal(t.localOrigen) ?? 'otro local') }).catch(() => {})
  }, [t.id, t.localOrigen])
  const propio = !!t.empleadoId && t.empleadoId === miEmpleadoId()
  const puede = gestiona || propio

  useEffect(() => {
    void (async () => {
      const db = await getDb()
      const ids = t.servicios.map(s => s.servicioId).filter(Boolean) as number[]
      if (!ids.length) { setInsumos('Nada del stock'); } else {
        const f = await db.select<{ nombre: string; cantidad: number; unidad_medida: string | null }[]>(
          `SELECT p.nombre, i.cantidad, p.unidad_medida FROM servicio_insumos i JOIN productos p ON p.id = i.producto_id WHERE i.servicio_id IN (${ids.join(', ')})`)
        setInsumos(f.length ? f.map(x => `${x.nombre} ${cantidadInsumo({ cantidad: x.cantidad, unidad: (x.unidad_medida ?? 'unidad') as never })}`).join(' · ') : 'Nada del stock')
      }
      if (t.clienteId) { const u = await ultimaVisita(t.clienteId, t.inicio); setUltima(u ? `${haceCuanto(u.fecha)} · ${u.titulo}` : 'Primera vez') } else setUltima('—')
    })()
  }, [t.id, t.inicio]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    puedoVerFichas().then(setVerFichas).catch(() => setVerFichas(false))
    void Promise.all(t.servicios.filter(s => s.servicioId).map(async s => {
      const d = await sesionDisponible(t.clienteId, s.servicioId!, t.inicio.slice(0, 10))
      return d ? { servicioId: s.servicioId!, nombre: d.paquete.nombre, restan: d.restan, sesiones: d.paquete.sesiones, vence: d.paquete.venceEn } : null
    })).then(l => setSesiones(l.filter((x): x is NonNullable<typeof x> => !!x))).catch(() => setSesiones([]))
    faltaConsentimiento(t.clienteId, t.servicios.map(s => s.servicioId).filter(Boolean) as number[]).then(setSinConsentimiento).catch(() => setSinConsentimiento([]))
  }, [t.id, t.clienteId]) // eslint-disable-line react-hooks/exhaustive-deps
  const abrirNota = async (cobrarDespues: boolean) => setNota({ texto: await notaParaPrecargar(t.clienteId, t.id).catch(() => ''), cobrar: cobrarDespues })

  const sena = senaACuenta(t)
  const porPaquete = t.servicios.filter(s => sesiones.some(x => x.servicioId === s.servicioId)).reduce((a, s) => a + s.precio, 0)
  const aCobrar = Math.max(0, t.precio - porPaquete - sena)
  const idx = PASOS.indexOf(t.estado)
  const senaPendiente = !!t.sena && ['pendiente', 'esperando', 'vencida'].includes(t.sena.estado)

  const hacer = async (f: () => Promise<void>, ok?: string) => {
    setOcupado(true)
    try { await f(); if (ok) toast.success(ok); await recargar() } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo hacer') } finally { setOcupado(false) }
  }
  const cobrar = async () => {
    try {
      await usePosStore.getState().cargarTurno(t)
      useNavigationStore.getState().setModule('punto-venta')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo cobrar') }
  }
  const primario = async () => {
    if (t.estado === 'cobrado') { useNavigationStore.getState().setModule('caja-diaria'); return }
    if (t.estado === 'no_vino' || t.estado === 'cancelado') { onReprogramar(t); return }
    if (t.estado === 'en_atencion') { if (verFichas) await abrirNota(true); else await cobrar(); return }
    const s = siguientePaso(t.estado)
    if (s) await hacer(() => cambiarEstado(t, s))
  }
  const textoPrimario = t.estado === 'en_atencion' ? `Cobrar ${formatearPesos(aCobrar)}` : PRIMARIO[t.estado]
  const tolerancia = pasoTolerancia(t, config.toleranciaNoVino)

  if (t.esCita) {
    return (
      <aside aria-label="Cita elegida" className={cn(panel, 'flex flex-col gap-3 p-5')}>
        <div className="flex items-start justify-between">
          <div className="font-mono text-etiqueta uppercase text-texto-3">{hora(t.inicio)} a {hora(t.fin)}{t.empleadoNombre ? ` · ${nombreCorto(t.empleadoNombre).toUpperCase()}` : ''}</div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className="text-texto-3 hover:text-texto"><X size={16} /></button>
        </div>
        <div className="text-[18px] font-semibold">{t.titulo}</div>
        {t.clienteNombre && <div className="text-[13px] text-texto-2">{t.clienteNombre}{t.clienteTelefono ? ` · ${mostrarTelefono(t.clienteTelefono)}` : ''}</div>}
        {t.descripcion && <p className="text-[13px] text-texto-2">{t.descripcion}</p>}
        {t.otId && <p className="text-[12px] text-texto-3">Vinculada a una orden de trabajo.</p>}
        <div className="flex flex-wrap gap-2">
          <Boton onClick={() => onEditarCita(t)}>Editar la cita</Boton>
          {t.clienteId && <Boton onClick={() => setAviso(true)}>Recordar por WhatsApp</Boton>}
        </div>
        {aviso && <DialogoAviso abierto cargar={() => mensajeDeCita(t.id)} onCerrar={() => setAviso(false)} />}
      </aside>
    )
  }

  return (
    <aside aria-label="Turno elegido" className={cn(panel, 'flex flex-col gap-3.5 p-5')}>
      <div className="flex items-start justify-between">
        <div className="font-mono text-etiqueta uppercase text-texto-3">{hora(t.inicio)} a {hora(t.fin)} · {nombreCorto(t.empleadoNombre).toUpperCase()}</div>
        <button type="button" onClick={onCerrar} aria-label="Cerrar" className="text-texto-3 hover:text-texto"><X size={16} /></button>
      </div>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-[20px] font-semibold tracking-[-0.01em]">{t.clienteNombre ?? 'Sin cliente'}</div>
          {t.clienteTelefono && <div className="font-mono text-[12.5px] text-texto-2">{mostrarTelefono(t.clienteTelefono)}</div>}
        </div>
        <EstadoChip estado={t.estado} grande />
      </div>
      {otroLocal && <span className="w-fit rounded-pastilla border border-borde px-2 py-0.5 text-[11px] font-medium text-texto-2">Turno de {otroLocal} · se cobra en ese local</span>}
      {sinConsentimiento.length > 0 && (
        <div className="rounded-control bg-alerta-suave px-3 py-2 text-[12.5px] text-alerta">
          {sinConsentimiento.join(' y ')} pide consentimiento firmado y {t.clienteNombre ?? 'el cliente'} no tiene uno cargado. Cargalo en su ficha.
        </div>
      )}
      {t.sobreturno && <span className="w-fit rounded-pastilla bg-acento-suave px-2 py-0.5 text-[11px] font-medium text-acento-texto">Sobreturno</span>}
      {t.reservaOnlineId && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="w-fit rounded-pastilla bg-acento-suave px-2 py-0.5 text-[11px] font-medium text-acento-texto">Reserva online</span>
          {t.clienteTelefono && !['cobrado', 'cancelado', 'no_vino'].includes(t.estado) && (
            <button type="button" disabled={ocupado} className="text-[12px] font-medium text-texto underline underline-offset-2 disabled:opacity-50"
              onClick={() => void (async () => {
                setOcupado(true)
                try { await abrirWhatsApp(await whatsappLinkTurno(t.reservaOnlineId!, t.clienteNombre, t.clienteTelefono)) }
                catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo armar el link') }
                finally { setOcupado(false) }
              })()}>Enviar link por WhatsApp</button>
          )}
        </div>
      )}
      {t.estado === 'cancelado' && t.sena?.estado === 'pagada' && (
        <div className="flex flex-col gap-2 rounded-control bg-alerta-suave px-3 py-2 text-[12.5px] text-alerta">
          <span>Devolver seña: el turno está cancelado y la seña de {formatearPesos(t.sena.monto)} sigue cobrada.</span>
          {gestiona && (
            <span className="flex flex-wrap gap-2">
              <Boton className="h-8 px-3" disabled={ocupado} onClick={() => void hacer(() => resolverSena(t, 'devolver', 'mp'), 'Seña devuelta')}>Devolverla</Boton>
              {t.clienteId && <Boton className="h-8 px-3" disabled={ocupado} onClick={() => void hacer(() => resolverSena(t, 'saldo'), 'Quedó como saldo a favor')}>Dejarla a favor</Boton>}
              <Boton className="h-8 px-3" disabled={ocupado} onClick={() => void hacer(() => resolverSena(t, 'retener'), 'Seña retenida')}>Retenerla</Boton>
            </span>
          )}
        </div>
      )}

      <ol aria-label="Estado del turno" className="grid grid-cols-5 gap-1.5">
        {PASOS.map((p, i) => (
          <li key={p} className="flex flex-col gap-1">
            <span className="h-1 rounded-full" style={{ background: t.estado !== 'no_vino' && t.estado !== 'cancelado' && i <= idx ? tokens.colores.acento : tokens.colores.borde }} />
            <span className={cn('text-[10.5px]', i === idx ? 'font-semibold text-texto' : 'text-texto-3')}>{['Reservado', 'Confirmado', 'Llegó', 'En atención', 'Cobrado'][i]}</span>
          </li>
        ))}
      </ol>

      <div className="flex flex-col gap-1.5 rounded-tarjeta bg-fondo p-3">
        {t.servicios.map(s => (
          <div key={s.id} className="flex items-center gap-2 text-[13px]">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: colorAgenda(t.color).punto }} />
            <span className="flex-1">{s.nombre} · <span className="text-texto-2">{textoDuracion(s.duracionMin)}</span></span>
            <span className="font-mono">{formatearPesos(s.precio)}</span>
          </div>
        ))}
        {sesiones.map(x => (
          <div key={x.servicioId} className="rounded-control bg-ok-suave px-2.5 py-1.5 text-[12px] text-ok">
            Usa una sesión de su paquete: le quedan {x.restan} de {x.sesiones}{x.vence ? ` · vence ${x.vence.split('-').reverse().join('/')}` : ''}
          </div>
        ))}
        <div className="mt-1 flex justify-between border-t border-borde pt-1.5 text-[12.5px] text-texto-2">
          <span>Seña pagada</span><span className="font-mono">{sena ? `− ${formatearPesos(sena)}` : '—'}</span>
        </div>
        <div className="flex justify-between text-[14px] font-semibold"><span>A cobrar</span><span className="font-mono">{formatearPesos(aCobrar)}</span></div>
        {senaPendiente && (
          <div className="mt-1 flex items-center justify-between gap-2 rounded-control px-2.5 py-1.5 text-[12px]" style={{ background: tokens.agenda.libre.fondo, color: tokens.agenda.libre.texto }}>
            <span>{linkVencido(t.sena) ? 'El link de la seña venció sin pago' : t.sena!.estado === 'esperando' ? `Esperando la seña de ${formatearPesos(t.sena!.monto)}` : `Seña pendiente de ${formatearPesos(t.sena!.monto)}`}</span>
            {puede && <button type="button" className="font-medium underline" onClick={() => setCobrarSena(true)}>Cobrar seña</button>}
          </div>
        )}
        {!t.sena && puede && ['reservado', 'confirmado'].includes(t.estado) && t.precio > 0 && (
          <button type="button" className="mt-1 w-fit text-[12px] text-texto-2 underline" onClick={() => setCobrarSena(true)}>Cobrar seña</button>
        )}
      </div>

      <dl className="grid grid-cols-[96px_1fr] gap-x-3 gap-y-1.5 text-[12.5px]">
        <dt className="text-texto-3">Profesional</dt><dd>{t.empleadoNombre ?? '—'}</dd>
        <dt className="text-texto-3">Horario</dt><dd>{hora(t.inicio)} a {hora(t.fin)}{t.preparacionMin ? ` + ${t.preparacionMin} min de limpieza` : ''}</dd>
        {t.recursoNombre && <><dt className="text-texto-3">Usa</dt><dd>{t.recursoNombre}{t.recursoDesde ? ` de ${hora(t.recursoDesde)} a ${hora(t.recursoHasta!)}` : ''}</dd></>}
        <dt className="text-texto-3">Descuenta</dt><dd>{insumos}</dd>
        <dt className="text-texto-3">Última visita</dt><dd>{ultima}</dd>
        {t.notaProfesional && <><dt className="text-texto-3">Nota</dt><dd>{t.notaProfesional}</dd></>}
        {verFichas && t.clienteId && ['en_atencion', 'cobrado'].includes(t.estado) && (
          <><dt className="text-texto-3">Nota técnica</dt><dd><button type="button" className="text-left underline decoration-borde-fuerte underline-offset-2" onClick={() => void abrirNota(false)}>{t.notaTecnica || 'Agregar'}</button></dd></>
        )}
        {t.llegadaEn && <><dt className="text-texto-3">Llegó</dt><dd>{hora(t.llegadaEn)}</dd></>}
        {t.motivoCancelacion && <><dt className="text-texto-3">Motivo</dt><dd>{t.motivoCancelacion}</dd></>}
      </dl>

      {textoPrimario && (puede || t.estado === 'cobrado') && (
        <button type="button" disabled={ocupado} onClick={() => void primario()}
          className="h-[46px] rounded-pastilla text-[15px] font-medium text-white disabled:opacity-50"
          style={{ background: t.estado === 'en_atencion' ? tokens.colores.acento : tokens.colores.texto }}>{textoPrimario}</button>
      )}
      {t.estado === 'llego' && puede && <Boton onClick={() => void (verFichas && t.clienteId ? abrirNota(true) : cobrar())}>Cobrar {formatearPesos(aCobrar)}</Boton>}
      <div className="grid grid-cols-2 gap-2">
        {gestiona && !['cobrado'].includes(t.estado) && <Boton onClick={() => setMover(true)}>Mover</Boton>}
        <Boton onClick={() => setAviso(true)} disabled={!t.clienteId}>Recordar por WhatsApp</Boton>
        {puede && ['reservado', 'confirmado'].includes(t.estado) && (
          <Boton disabled={!tolerancia || ocupado} title={tolerancia ? undefined : `Se puede marcar a los ${config.toleranciaNoVino} min de la hora del turno`}
            onClick={() => void hacer(async () => {
              await marcarNoVino(t)
              // 39c: si el servicio sale de un paquete, la regla del paquete para las faltas.
              const r = await aplicarFaltaPaquete(t)
              if (r.pregunta && window.confirm(`${t.clienteNombre ?? 'El cliente'} tiene este servicio en un paquete. ¿Le descontamos la sesión por faltar sin avisar?`)) await aplicarFaltaPaquete(t, true)
            }, 'Marcado: no vino')}>No vino</Boton>
        )}
        {gestiona && !['cobrado', 'cancelado', 'no_vino'].includes(t.estado) && <Boton peligro onClick={() => setCancelar(true)}>Cancelar turno</Boton>}
      </div>

      {aviso && <DialogoAviso abierto cargar={() => mensajeDeCita(t.id)} onCerrar={() => setAviso(false)} />}
      {mover && <DialogoMover turno={t} onCerrar={() => setMover(false)} onMover={c => { setMover(false); onMover(t, c) }} />}
      {cancelar && <DialogoCancelar turno={t} onCerrar={() => setCancelar(false)} onListo={() => { setCancelar(false); void recargar() }} />}
      {cobrarSena && <DialogoCobrarSena turno={t} onCerrar={() => setCobrarSena(false)} onCobrar={p => { setCobrarSena(false); setPedido(p) }} />}
      <CobroSena pedido={pedido} onTerminar={() => { setPedido(null); void recargar() }} />
      {nota && (
        <Dialogo abierto titulo="Nota técnica del turno" onCerrar={() => setNota(null)} acciones={<>
          {nota.cobrar ? <Boton onClick={() => { setNota(null); void cobrar() }}>Cobrar sin nota</Boton> : <Boton onClick={() => setNota(null)}>Cancelar</Boton>}
          <Boton principal onClick={() => void (async () => {
            try { await guardarNotaTecnica(t.id, nota.texto); const c = nota.cobrar; setNota(null); if (c) await cobrar(); else { toast.success('Nota guardada'); await recargar() } }
            catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar') }
          })()}>{nota.cobrar ? 'Guardar y cobrar' : 'Guardar'}</Boton>
        </>}>
          <div className="flex flex-col gap-2 pb-2">
            <p className="text-[13px] text-texto-2">{t.clienteNombre} · {serviciosDe(t)}</p>
            <textarea value={nota.texto} onChange={e => setNota({ ...nota, texto: e.target.value })} rows={4} autoFocus placeholder="Fórmula, tiempos, cómo quedó…" className={cn(campo, 'h-auto resize-y py-2')} />
            <span className="text-[12px] text-texto-3">Viene precargada la nota anterior (o la fórmula de su ficha técnica). Queda en el historial de la ficha del cliente.</span>
          </div>
        </Dialogo>
      )}
    </aside>
  )
}

/** Mover: otro día, otra hora u otro profesional (también se arrastra la tarjeta). */
const DialogoMover = ({ turno, onCerrar, onMover }: { turno: Turno; onCerrar: () => void; onMover: (c: CambioTurno) => void }) => {
  const { pros } = useAgendaTurnos()
  const [fecha, setFecha] = useState(turno.inicio.slice(0, 10))
  const [horaIni, setHoraIni] = useState(turno.inicio.slice(11, 16))
  const [pro, setPro] = useState<number | null>(turno.empleadoId)
  const ids = turno.servicios.map(s => s.servicioId).filter(Boolean) as number[]
  return (
    <Dialogo abierto titulo="Mover el turno" onCerrar={onCerrar} acciones={<>
      <Boton onClick={onCerrar}>Cancelar</Boton>
      <Boton principal onClick={() => onMover({ inicio: `${fecha}T${aHoraInput(aMinutos(horaIni))}:00`, empleadoId: pro })}>Mover</Boton>
    </>}>
      <div className="flex flex-col gap-3 pb-2">
        <div className="grid grid-cols-2 gap-3">
          <label className={etiqueta}>Día<input type="date" value={fecha} onChange={e => setFecha(e.target.value)} className={campo} /></label>
          <label className={etiqueta}>Hora<input type="time" step={300} value={horaIni} onChange={e => setHoraIni(e.target.value)} className={campo} /></label>
        </div>
        <label className={etiqueta}>Profesional
          <select value={pro ?? ''} onChange={e => setPro(e.target.value ? Number(e.target.value) : null)} className={campo}>
            {pros.map(p => { const no = ids.some(id => !p.servicios.includes(id)); return <option key={p.id} value={p.id} disabled={no}>{p.nombre}{no ? ' · no hace este servicio' : ''}</option> })}
          </select>
        </label>
        <p className="text-[12px] text-texto-3">Dura {textoDuracion(duracion(turno))}. Si choca con otro turno, con el horario o con un recurso, se puede dar como sobreturno con autorización.</p>
      </div>
    </Dialogo>
  )
}

/** Cancelar con motivo y decidir la seña: devolverla, dejarla como saldo a favor o retenerla. */
const DialogoCancelar = ({ turno, onCerrar, onListo }: { turno: Turno; onCerrar: () => void; onListo: () => void }) => {
  const { config } = useAgendaTurnos()
  const pagada = turno.sena?.estado === 'pagada'
  const tarde = avisoTarde(turno)
  const sugerido: DestinoSena = !pagada ? 'retener' : config.reglaCancelacion === 'preguntar' ? (tarde ? 'retener' : 'devolver')
    : tarde ? 'retener' : config.reglaCancelacion === 'saldo_24h' ? 'saldo' : 'devolver'
  const [motivo, setMotivo] = useState('Avisó que no puede venir')
  const [otro, setOtro] = useState('')
  const [destino, setDestino] = useState<string>(sugerido === 'devolver' ? 'devolver_efectivo' : sugerido)
  const [ocupado, setOcupado] = useState(false)
  const porMP = pagada && ['qr', 'transferencia', 'link'].includes(turno.sena!.forma)
  const confirmar = async () => {
    setOcupado(true)
    try {
      const d: DestinoSena | null = pagada ? (destino.startsWith('devolver') ? 'devolver' : destino as DestinoSena) : null
      await cancelarTurno(turno, motivo === 'otro' ? otro : motivo, d, destino === 'devolver_mp' ? 'mp' : 'efectivo')
      toast.success('Turno cancelado')
      onListo()
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo cancelar') } finally { setOcupado(false) }
  }
  return (
    <Dialogo abierto titulo="Cancelar el turno" onCerrar={onCerrar} acciones={<>
      <Boton onClick={onCerrar}>Volver</Boton>
      <Boton peligro onClick={() => void confirmar()} disabled={ocupado || (motivo === 'otro' && !otro.trim())}>Cancelar turno</Boton>
    </>}>
      <div className="flex flex-col gap-3 pb-2">
        <p className="text-[13px] text-texto-2">{turno.clienteNombre ?? 'Sin cliente'} · {serviciosDe(turno)} · {hora(turno.inicio)}</p>
        <label className={etiqueta}>Motivo
          <select value={motivo} onChange={e => setMotivo(e.target.value)} className={campo}>
            <option>Avisó que no puede venir</option>
            <option>Se enfermó</option>
            <option>Lo cancela el local</option>
            <option>Cargado por error</option>
            <option value="otro">Otro…</option>
          </select>
        </label>
        {motivo === 'otro' && <input value={otro} onChange={e => setOtro(e.target.value)} placeholder="Escribí el motivo" className={campo} autoFocus />}
        {pagada && (
          <label className={etiqueta}>La seña de {formatearPesos(turno.sena!.monto)}
            <select value={destino} onChange={e => setDestino(e.target.value)} className={campo}>
              <option value="devolver_efectivo">Devolverla en efectivo (sale de la caja)</option>
              {porMP && <option value="devolver_mp">Devolverla por Mercado Pago</option>}
              <option value="saldo" disabled={!turno.clienteId}>Dejarla como saldo a favor del cliente</option>
              <option value="retener">Retenerla</option>
            </select>
            <span className="text-[12px] text-texto-3">{tarde ? 'Avisó con menos de 24 h: por la regla de Configuración → Agenda se sugiere retenerla.' : 'Avisó con más de 24 h de anticipación.'}</span>
          </label>
        )}
      </div>
    </Dialogo>
  )
}

/** Cobrar la seña después (desde el panel o la Lista). */
export const DialogoCobrarSena = ({ turno, onCerrar, onCobrar }: { turno: Turno; onCerrar: () => void; onCobrar: (p: PedidoSena) => void }) => {
  const [monto, setMonto] = useState(String((turno.sena?.monto ?? Math.round(turno.precio * 0.3 / 10000) * 10000) / 100))
  const [forma, setForma] = useState<FormaSena>((turno.sena?.forma as FormaSena) ?? 'efectivo')
  const [cupon, setCupon] = useState('')
  const ir = async () => {
    const m = Math.round((Number(monto.replace(',', '.')) || 0) * 100)
    if (m <= 0) { toast.error('Poné el monto de la seña.'); return }
    if (forma === 'tarjeta' && !cupon.trim()) { toast.error('Poné el número de cupón del posnet.'); return }
    try {
      const id = await crearSena(turno, m, forma)
      onCobrar({ turno, senaId: id, monto: m, forma, cupon })
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo crear la seña') }
  }
  return (
    <Dialogo abierto titulo="Cobrar la seña" onCerrar={onCerrar} acciones={<><Boton onClick={onCerrar}>Cancelar</Boton><Boton principal onClick={() => void ir()}>Cobrar</Boton></>}>
      <div className="flex flex-col gap-3 pb-2">
        <p className="text-[13px] text-texto-2">{turno.clienteNombre ?? 'Sin cliente'} · {serviciosDe(turno)} · {formatearPesos(turno.precio)}</p>
        <div className="grid grid-cols-2 gap-3">
          <label className={etiqueta}>Monto ($)<input value={monto} onChange={e => setMonto(e.target.value)} inputMode="decimal" className={cn(campo, 'font-mono')} /></label>
          <label className={etiqueta}>Cómo la paga
            <select value={forma} onChange={e => setForma(e.target.value as FormaSena)} className={campo}>
              {(Object.keys(ETIQUETA_FORMA_SENA) as FormaSena[]).map(f => <option key={f} value={f}>{ETIQUETA_FORMA_SENA[f]}</option>)}
            </select>
          </label>
        </div>
        {forma === 'tarjeta' && <label className={etiqueta}>Número de cupón<input value={cupon} onChange={e => setCupon(e.target.value)} inputMode="numeric" className={cn(campo, 'font-mono')} /></label>}
      </div>
    </Dialogo>
  )
}
