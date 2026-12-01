import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { toast } from '../../store/toastStore'
import { formatearPesos } from '../../lib/dinero'
import { ErrorMP, abrirEspera, cancelarEspera, reclamarTransferencia, refVenta, transferenciasDesde, useMPStore, type TransferenciaMP } from '../../lib/mercadopago'
import { leerInfoCajas } from '../../lib/miCaja'
import { Boton } from '../../components/ui/kit'
import type { PagoVenta } from '../../types/pos'
import { conSeguridad, useClienteStore } from '../../lib/pantalla/cliente'
import { marcarOcupado } from '../../lib/actualizador'

// Cobro por transferencia al alias, verificada con Mercado Pago (TransferenciaEspera.dc.html y
// TransferenciaRecibida.dc.html). Al tocar se guarda la hora; Velora revisa la cuenta cada 3 s y
// toma la PRIMERA transferencia que entra después. Si coincide con el total, la reclama (cada
// transferencia se usa una sola vez) y cobra. Si no coincide, avisa en ámbar. Nunca se acepta una
// captura como prueba. Se atiende de a un cliente.

// confirmar (multi-local): entró el monto justo pero otra caja espera lo mismo: se confirma con un toque.
type Fase = 'esperando' | 'pausa' | 'ok' | 'diferencia' | 'sin_conexion' | 'confirmar'
const CADA_MS = 3000
const MAXIMO_MS = 3 * 60_000

/** Dos notas cortas (como en el diseño) al entrar la transferencia. */
function sonarEntro() {
  try {
    const C = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    const ctx = new C()
    const now = ctx.currentTime
    for (const [f, d] of [[880, 0], [1318.5, 0.13]]) {
      const o = ctx.createOscillator(); const g = ctx.createGain()
      o.type = 'sine'; o.frequency.value = f
      g.gain.setValueAtTime(0.0001, now + d); g.gain.exponentialRampToValueAtTime(0.22, now + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, now + d + 0.45)
      o.connect(g); g.connect(ctx.destination); o.start(now + d); o.stop(now + d + 0.5)
    }
  } catch { /* sin audio */ }
}

const reloj = (ms: number) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }
const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })

export const CobroTransferencia = ({ monto, abierto, onCobrado, onCambiarForma, onCancelar }: {
  monto: number
  abierto: boolean
  onCobrado: (pagos: PagoVenta[]) => void
  onCambiarForma: () => void
  onCancelar: () => void
}) => {
  // 41: con el cobro de Mercado Pago esperando no se instala una actualización.
  useEffect(() => { marcarOcupado('cobro_mp_transferencia', abierto); return () => marcarOcupado('cobro_mp_transferencia', false) }, [abierto])
  const cuenta = useMPStore(s => s.cuenta)
  const [fase, setFase] = useState<Fase>('esperando')
  const [t0, setT0] = useState(() => new Date().toISOString())
  const [desdeEspera, setDesdeEspera] = useState(Date.now())
  const [ahora, setAhora] = useState(Date.now())
  const [entro, setEntro] = useState<TransferenciaMP | null>(null)
  const [copiado, setCopiado] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const ignoradas = useRef(new Set<string>())
  const fallos = useRef(0)
  const ref = useRef(refVenta('TRF'))
  // Multi-local (3.8.0): la espera queda registrada en Mercado Pago (servidor) con el monto; si otra
  // caja espera lo mismo, se avisa y el pago se confirma a mano. Con 1 PC no se usa.
  const [otrasCajas, setOtrasCajas] = useState(0)
  const multi = useRef(false)

  useEffect(() => {
    if (!abierto) return
    setFase('esperando'); setT0(new Date().toISOString()); setDesdeEspera(Date.now()); setEntro(null); setOtrasCajas(0)
    ignoradas.current = new Set(); fallos.current = 0; ref.current = refVenta('TRF')
    let vivo = true
    void leerInfoCajas().then(async info => {
      multi.current = info.yo !== 'local'
      if (!multi.current) return
      const r = await abrirEspera(monto)
      if (vivo) setOtrasCajas(r.otras)
    }).catch(e => console.error('espera de transferencia', e))
    return () => { vivo = false; if (multi.current) void cancelarEspera().catch(() => {}) }
  }, [abierto, monto])

  const cobrar = useCallback(async (t: TransferenciaMP, extra: PagoVenta | null, confirmado = false) => {
    setOcupado(true)
    try {
      const r = await reclamarTransferencia(t.paymentId, ref.current, confirmado)
      const pagos: PagoVenta[] = [{ forma: 'transferencia', monto: r.monto, mp: { paymentId: t.paymentId, comision: r.comision, verificado: true } }]
      if (extra) pagos.push(extra)
      setEntro(t); setFase('ok'); sonarEntro()
      // Un momento para ver el tilde (y oír el aviso) antes de registrar la venta.
      setTimeout(() => onCobrado(pagos), 1400)
    } catch (e) {
      if (e instanceof ErrorMP && e.codigo === 'otra_caja') {
        // Otra caja la esperaba desde antes: que la persona confirme si es de esta venta.
        setEntro(t); setFase('confirmar'); sonarEntro()
      } else if (e instanceof ErrorMP && e.codigo === 'ya_usado') {
        toast.error('Esa transferencia ya se usó en otra venta. Sigo esperando una nueva.')
        ignoradas.current.add(t.paymentId); setFase('esperando'); setDesdeEspera(Date.now())
      } else toast.error(e instanceof Error ? e.message : 'No se pudo tomar la transferencia')
    } finally { setOcupado(false) }
  }, [onCobrado])

  // Pantalla del cliente: total, alias y "Esperando tu transferencia…"; después, "¡Recibimos tu transferencia!".
  useEffect(() => {
    const { poner, quitar } = useClienteStore.getState()
    if (!abierto) quitar(['transferencia', 'transferencia-recibida'])
    else if (fase === 'ok') poner(conSeguridad({ momento: 'transferencia-recibida', total: entro?.monto ?? monto }))
    else poner({ momento: 'transferencia', total: monto, transferencia: cuenta.alias ? { alias: cuenta.alias, titular: cuenta.titular ?? '' } : null })
  }, [abierto, fase, monto, entro, cuenta.alias, cuenta.titular])
  useEffect(() => () => useClienteStore.getState().quitar(['transferencia', 'transferencia-recibida']), [])

  // Revisa la cuenta cada 3 s, hasta 3 minutos (después, "Seguir esperando").
  useEffect(() => {
    if (!abierto || fase !== 'esperando') return
    const t = setInterval(() => {
      setAhora(Date.now())
      if (Date.now() - desdeEspera > MAXIMO_MS) { setFase('pausa'); return }
      transferenciasDesde(t0).then(lista => {
        fallos.current = 0
        const nueva = lista.find(x => !ignoradas.current.has(x.paymentId) && Date.parse(x.fecha) >= Date.parse(t0) - 5000)
        if (!nueva) return
        if (nueva.monto === monto && otrasCajas > 0) { setEntro(nueva); setFase('confirmar'); sonarEntro() }
        else if (nueva.monto === monto) void cobrar(nueva, null)
        else { setEntro(nueva); setFase('diferencia'); sonarEntro() }
      }).catch(e => {
        fallos.current++
        if (e instanceof ErrorMP && (e.codigo === 'sin_soporte' || e.codigo === 'licencia_invalida' || e.codigo === 'mp_no_conectado' || (e.codigo === 'sin_conexion' && fallos.current >= 3))) setFase('sin_conexion')
      })
    }, CADA_MS)
    return () => clearInterval(t)
  }, [abierto, fase, t0, desdeEspera, monto, cobrar, otrasCajas])

  if (!abierto) return null
  const seguir = () => { if (entro) ignoradas.current.add(entro.paymentId); setEntro(null); setFase('esperando'); setDesdeEspera(Date.now()) }
  const titulo = fase === 'ok' ? 'Venta cobrada' : fase === 'diferencia' ? 'El monto no coincide' : fase === 'sin_conexion' ? 'No se puede verificar' : 'Esperando la transferencia'
  const diferencia = entro ? monto - entro.monto : 0

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-texto/30 p-6">
      <section role="dialog" aria-modal="true" aria-labelledby="tr-t" className="flex w-[520px] max-w-full flex-col gap-[18px] rounded-panel border border-borde bg-superficie p-[26px] text-cuerpo text-texto shadow-lg">
        <div className="flex items-baseline justify-between gap-3">
          <div>
            <div className="font-mono text-[11px] tracking-[0.08em] text-texto-3">VENTA · TRANSFERENCIA</div>
            <h2 id="tr-t" className="mt-1.5 text-[22px] font-semibold tracking-[-0.01em]">{titulo}</h2>
          </div>
          <span className="font-mono text-[26px] font-semibold tabular-nums">{formatearPesos(monto)}</span>
        </div>

        {(fase === 'esperando' || fase === 'pausa') && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3 rounded-tarjeta border border-borde p-4">
              <div className="min-w-0">
                <div className="font-mono text-[11px] tracking-[0.08em] text-texto-3">TRANSFERIR AL ALIAS</div>
                <div className="mt-1 truncate font-mono text-[20px] font-semibold">{cuenta.alias || 'Cargá el alias en Conectores'}</div>
                <div className="text-[12px] text-texto-2">{cuenta.titular ?? ''} · Mercado Pago</div>
              </div>
              {cuenta.alias && (
                <Boton className="h-9 shrink-0 px-3" onClick={() => void navigator.clipboard.writeText(cuenta.alias!).then(() => { setCopiado(true); setTimeout(() => setCopiado(false), 1500) })}>
                  {copiado ? <><Check size={14} />Copiado</> : <><Copy size={14} />Copiar</>}
                </Boton>
              )}
            </div>
            <div role="status" aria-live="polite" className="flex items-center gap-4 rounded-tarjeta bg-fondo p-4">
              <span className="relative h-11 w-11 shrink-0" aria-hidden="true">
                <span className="absolute inset-0 rounded-full border-[3px] border-borde" />
                {fase === 'esperando' && <span className="absolute inset-0 animate-spin rounded-full border-[3px] border-transparent border-t-acento" />}
              </span>
              <div className="text-[14px]">
                <div className="font-medium">{fase === 'esperando' ? 'Esperando la transferencia…' : 'Pausé la revisión'}</div>
                <div className="text-[13px] text-texto-2">
                  {fase === 'esperando' ? 'Revisando la cuenta de Mercado Pago cada 3 segundos.' : 'Pasaron 3 minutos sin que entre. Si el cliente ya transfirió, tocá «Seguir esperando».'}
                  <span className="block font-mono">Esperando hace {reloj(Math.max(0, ahora - Date.parse(t0)))}</span>
                </div>
              </div>
            </div>
            {otrasCajas > 0 && (
              <span role="alert" className="rounded-tarjeta border border-alerta/30 bg-alerta-suave px-3 py-2 text-[13px]">
                Otra caja está esperando el mismo monto. Si llega, confirmá vos cuál es.
              </span>
            )}
            <span className="text-[12px] text-texto-3">Se toma la primera transferencia que entre desde que tocaste «Transferencia». Una captura de pantalla no sirve como prueba.</span>
          </div>
        )}

        {fase === 'ok' && entro && (
          <div role="status" className="flex flex-col gap-3">
            <div className="flex items-center gap-4">
              <span className="flex h-14 w-14 shrink-0 animate-modal-in items-center justify-center rounded-full bg-ok text-superficie"><Check size={28} strokeWidth={3} /></span>
              <div>
                <div className="text-[14px] text-texto-2">Entró la transferencia</div>
                <div className="font-mono text-[28px] font-semibold tabular-nums">{formatearPesos(entro.monto)}</div>
                <div className="text-[13px] text-ok">{entro.monto === monto ? 'Coincide con el total de la venta' : 'Se cobra con la diferencia aparte'}</div>
              </div>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-tarjeta bg-fondo p-4 text-[13px]">
              <dt className="text-texto-2">Hora</dt><dd>Hoy · {hora(entro.fecha)}</dd>
              <dt className="text-texto-2">Medio</dt><dd>Transferencia al alias</dd>
              {entro.payerName && <><dt className="text-texto-2">De</dt><dd>{entro.payerName}</dd></>}
              <dt className="text-texto-2">Operación de Mercado Pago</dt><dd className="font-mono">{entro.paymentId}</dd>
            </dl>
          </div>
        )}

        {fase === 'diferencia' && entro && (
          <div className="flex flex-col gap-1 rounded-tarjeta border border-alerta/30 bg-alerta-suave p-4 text-[14px]">
            <span className="font-semibold">Entró {formatearPesos(entro.monto)} y el total es {formatearPesos(monto)}</span>
            {diferencia > 0
              ? <span className="text-texto-2">Faltan <strong className="text-texto">{formatearPesos(diferencia)}</strong>. Podés cobrar la diferencia en efectivo, o esperar a que el cliente transfiera lo que falta.</span>
              : <span className="text-texto-2">Sobran <strong className="text-texto">{formatearPesos(-diferencia)}</strong>. Podés tomarla y dar el vuelto en efectivo, o seguir esperando otra transferencia.</span>}
            <span className="text-[12px] text-texto-3">Entró hoy · {hora(entro.fecha)}{entro.payerName ? ` · de ${entro.payerName}` : ''}</span>
          </div>
        )}

        {fase === 'confirmar' && entro && (
          <div className="flex flex-col gap-1 rounded-tarjeta border border-alerta/30 bg-alerta-suave p-4 text-[14px]">
            <span className="font-semibold">Entró {formatearPesos(entro.monto)}{entro.payerName ? ` de ${entro.payerName}` : ''}</span>
            <span className="text-texto-2">Otra caja está esperando el mismo monto. ¿Es la transferencia de este cliente?</span>
            <span className="text-[12px] text-texto-3">Entró hoy · {hora(entro.fecha)} · operación {entro.paymentId}</span>
          </div>
        )}

        {fase === 'sin_conexion' && (
          <div className="flex flex-col gap-1 rounded-tarjeta border border-error/30 bg-error/5 p-4 text-[14px]">
            <span className="font-semibold text-error">Velora no puede revisar la cuenta de Mercado Pago (sin internet o sin soporte al día).</span>
            <span className="text-texto-2">Podés registrar la transferencia sin verificar: queda marcada y se revisa en el cierre de caja.</span>
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          {fase !== 'ok' && <Boton onClick={onCancelar} disabled={ocupado}>Cancelar</Boton>}
          {fase !== 'ok' && <Boton onClick={onCambiarForma} disabled={ocupado}>Cambiar medio de pago</Boton>}
          {(fase === 'pausa' || fase === 'diferencia' || fase === 'confirmar') && <Boton onClick={seguir} disabled={ocupado}>{fase === 'confirmar' ? 'No, es de otra caja' : 'Seguir esperando'}</Boton>}
          {fase === 'confirmar' && entro && <Boton principal disabled={ocupado} onClick={() => void cobrar(entro, null, true)}>Sí, es de esta venta</Boton>}
          {fase === 'diferencia' && entro && (
            <Boton principal disabled={ocupado} onClick={() => void cobrar(entro, { forma: 'efectivo', monto: diferencia })}>
              {diferencia > 0 ? 'Cobrar la diferencia en efectivo' : 'Tomarla y dar el vuelto'}
            </Boton>
          )}
          {fase === 'sin_conexion' && (
            <Boton principal onClick={() => { if (window.confirm('¿Registrar la transferencia sin verificar? Queda marcada y se revisa en el cierre de caja.')) onCobrado([{ forma: 'transferencia', monto, mp: { verificado: false } }]) }}>
              Registrar sin verificar
            </Boton>
          )}
        </div>
      </section>
    </div>
  )
}
