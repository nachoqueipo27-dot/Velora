import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AlertCircle } from 'lucide-react'
import { cn } from '../../lib/utils'
import { formatearPesos } from '../../lib/dinero'
import { matrizQr } from '../../lib/ticket/escpos'
import type { EstadoCliente } from '../../lib/pantalla/tipos'
import './pantalla.css'

// Pantalla del cliente (ClienteVista.dc.html): todos los momentos de la venta en un lienzo fijo
// (1280 × 720, o 720 × 1280 en vertical) que se escala para llenar el monitor. "Letra grande" usa
// un lienzo más chico, así todo se ve más grande. Solo muestra lo que el cliente puede ver.

export interface OpcionesVista { qrGrande: boolean; cuponResena: boolean }

const pesos = (c: number) => formatearPesos(c, { sinCentavosSiCero: true })

/** QR como un solo path (liviano aunque tenga muchos módulos). */
export const QrCliente = ({ datos, lado, etiqueta }: { datos: string; lado: number; etiqueta: string }) => {
  const { d, n } = useMemo(() => {
    const m = matrizQr(datos)
    let p = ''
    m.forEach((fila, y) => fila.forEach((on, x) => { if (on) p += `M${x + 2} ${y + 2}h1v1h-1z` }))
    return { d: p, n: m.length + 4 }
  }, [datos])
  return (
    <svg width={lado} height={lado} viewBox={`0 0 ${n} ${n}`} role="img" aria-label={etiqueta} shapeRendering="crispEdges">
      <rect width={n} height={n} className="fill-superficie" />
      <path d={d} className="fill-texto" />
    </svg>
  )
}

const Tilde = () => (
  <span className="relative block h-[120px] w-[120px]">
    <span className="vlr-ring absolute inset-0 rounded-full bg-ok" />
    <span className="vlr-pop absolute inset-0 flex items-center justify-center rounded-full bg-ok">
      <svg width="64" height="64" viewBox="0 0 24 24" fill="none" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="stroke-superficie">
        <path className="vlr-draw" d="M5 12.5l4.5 4.5L19 7.5" />
      </svg>
    </span>
  </span>
)

const Reloj = () => {
  const [ahora, setAhora] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setAhora(new Date()), 10_000); return () => clearInterval(t) }, [])
  return <>{ahora.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })}</>
}

const Vence = ({ iso }: { iso: string }) => {
  const [ahora, setAhora] = useState(Date.now())
  useEffect(() => { const t = setInterval(() => setAhora(Date.now()), 1000); return () => clearInterval(t) }, [])
  const s = Math.max(0, Math.ceil((Date.parse(iso) - ahora) / 1000))
  return <>{`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`}</>
}

/** Cupón y QR de reseña del final (si están activados). */
const Extras = ({ e, op }: { e: EstadoCliente; op: OpcionesVista }) => {
  const g = e.gracias
  if (!op.cuponResena || !g || (!g.cuponPct && !g.resena)) return null
  return (
    <div className="vlr-rise mt-2 flex flex-wrap justify-center gap-5" style={{ animationDelay: '.75s' }}>
      {g.cuponPct ? (
        <div className="rounded-[20px] border-2 border-dashed border-texto bg-superficie px-7 py-5 text-[22px]">
          <strong className="font-semibold">{g.cuponPct}% en tu próxima compra</strong><br />
          <span className="text-[17px] text-texto-2">El cupón sale en tu ticket</span>
        </div>
      ) : null}
      {g.resena ? (
        <div className="flex items-center gap-5 rounded-[20px] bg-superficie px-7 py-4 text-left text-[22px]">
          <QrCliente datos={g.resena} lado={112} etiqueta="QR para dejar una reseña en Google" />
          <span><strong className="font-semibold">¿Te atendimos bien?</strong><br /><span className="text-[17px] text-texto-2">Escaneá y dejanos tu reseña en Google</span></span>
        </div>
      ) : null}
    </div>
  )
}

const Escaneando = ({ e, vertical }: { e: EstadoCliente; vertical: boolean }) => {
  const max = vertical ? 11 : 7
  const vistos = e.items.slice(-max)
  const ocultos = e.items.length - vistos.length
  const productos = e.items.length
  const promo = e.promosVenta[0] ?? (e.promosVigentes[0] ? `${e.promosVigentes[0].etiqueta} · ${e.promosVigentes[0].nombre}` : null)
  return (
    <div className={cn('flex flex-1 gap-6 p-10', vertical && 'flex-col')}>
      <section className="flex min-h-0 flex-1 flex-col rounded-[24px] bg-superficie px-8 py-7">
        <div className="mb-2 font-mono text-[14px] tracking-[0.08em] text-texto-3">TU COMPRA{ocultos > 0 ? ` · ${ocultos} PRODUCTO${ocultos === 1 ? '' : 'S'} MÁS ARRIBA` : ''}</div>
        {vistos.map((i, k) => {
          const ultimo = k === vistos.length - 1
          return (
            <div key={`${e.items.length - vistos.length + k}-${i.nombre}`}
              className={cn('flex items-baseline gap-4 rounded-[12px] border-b border-superficie-suave px-3 py-4', ultimo && 'vlr-entra bg-acento-suave/40')}>
              <span className={cn('min-w-0 flex-1 truncate text-[26px]', ultimo ? 'font-semibold' : 'font-normal')}>{i.nombre}</span>
              {i.promo && <span className="rounded-pastilla bg-acento-suave px-3 py-0.5 text-[16px] font-medium text-acento-texto">{i.promo}</span>}
              <span className="text-[20px] text-texto-2">{i.cantidad}</span>
              <span className="w-[170px] text-right text-[26px] font-semibold tabular-nums">{pesos(i.subtotal)}</span>
            </div>
          )
        })}
      </section>
      <aside className={cn('flex flex-col gap-5', vertical ? 'w-full' : 'w-[380px]')}>
        <div className="flex flex-col gap-2 rounded-[24px] bg-texto p-8 text-superficie">
          <span className="text-[20px] opacity-75">Total</span>
          <span className="text-[64px] font-semibold leading-none tracking-[-0.03em] tabular-nums">{pesos(e.total)}</span>
          <span className="text-[18px] opacity-75">{productos} producto{productos === 1 ? '' : 's'}</span>
          {e.ahorro > 0 && <span className="mt-1 text-[22px] font-medium">Ahorraste {pesos(e.ahorro)}</span>}
        </div>
        {promo && (
          <div className={cn('flex flex-col justify-center gap-2 rounded-[24px] bg-acento-suave p-7', !vertical && 'flex-1')}>
            <span className="font-mono text-[14px] tracking-[0.08em] text-acento-texto">{e.promosVenta.length ? 'PROMO APLICADA' : 'PROMO DE HOY'}</span>
            <span className="text-[32px] font-semibold leading-[1.15] text-acento-texto">{promo}</span>
          </div>
        )}
      </aside>
    </div>
  )
}

const Cobrando = ({ e, op, vertical }: { e: EstadoCliente; op: OpcionesVista; vertical: boolean }) => (
  <div className={cn('flex flex-1 items-center justify-center gap-[72px] p-10', vertical && 'flex-col gap-12 text-center')}>
    <div className={cn('flex max-w-[520px] flex-col gap-3', vertical && 'items-center')}>
      <span className="text-[26px] text-texto-2">Total a pagar</span>
      <span className="text-[104px] font-semibold leading-none tracking-[-0.04em] tabular-nums">{pesos(e.total)}</span>
      <span className="mt-4 text-[26px] leading-[1.35]">Escaneá el código con Mercado Pago o con la app de tu banco.</span>
      <span className="text-[18px] text-texto-3">Esperando el pago…</span>
    </div>
    {e.qr && (
      <div className="flex flex-col items-center gap-3.5 rounded-[28px] bg-superficie p-7">
        <QrCliente datos={e.qr.datos} lado={op.qrGrande ? 320 : 220} etiqueta="Código QR para pagar" />
        <span className="text-[16px] text-texto-2">El código vence en <span className="tabular-nums"><Vence iso={e.qr.vence} /></span></span>
      </div>
    )}
  </div>
)

const Transferencia = ({ e, vertical }: { e: EstadoCliente; vertical: boolean }) => (
  <div className={cn('flex flex-1 items-center justify-center gap-[72px] p-10', vertical && 'flex-col gap-12')}>
    <div className="flex max-w-[600px] flex-col gap-3">
      <span className="text-[26px] text-texto-2">Total a transferir</span>
      <span className="text-[104px] font-semibold leading-none tracking-[-0.04em] tabular-nums">{pesos(e.total)}</span>
      {e.transferencia && (
        <div className="mt-5 flex flex-col gap-1.5 rounded-[24px] bg-superficie px-7 py-6">
          {e.transferencia.alias && <>
            <span className="font-mono text-[15px] tracking-[0.08em] text-texto-3">ALIAS</span>
            <span className="break-all font-mono text-[44px] font-medium tracking-[-0.01em]">{e.transferencia.alias}</span>
          </>}
          {e.transferencia.cbu && <>
            <span className={cn('font-mono text-[15px] tracking-[0.08em] text-texto-3', e.transferencia.alias && 'mt-2')}>CBU / CVU</span>
            <span className="break-all font-mono text-[30px] font-medium">{e.transferencia.cbu}</span>
          </>}
          <span className="text-[20px] text-texto-2">{e.transferencia.titular} · {e.transferencia.banco ?? 'Mercado Pago'}</span>
        </div>
      )}
      <span className="mt-2 text-[22px] text-texto-2">{e.transferencia?.banco ? 'Transferí desde la app de tu banco o billetera.' : 'Transferí desde Mercado Pago o la app de tu banco.'}</span>
    </div>
    <div role="status" className="flex flex-col items-center gap-[22px]">
      {/* Un círculo clásico girando (el mismo que "Procesando tu pago…"): gira siempre, aunque las
          animaciones estén reducidas. */}
      <div aria-hidden="true" className="relative h-[160px] w-[160px]">
        <span className="absolute inset-0 rounded-full border-[12px] border-borde" />
        <span className="vlr-spin absolute inset-0 rounded-full border-[12px] border-transparent border-r-acento border-t-acento" />
      </div>
      <span className="text-[28px] font-medium">Esperando tu transferencia<span className="vlr-d1">.</span><span className="vlr-d2">.</span><span className="vlr-d3">.</span></span>
      <span className="text-[18px] text-texto-3">{e.transferencia?.banco ? 'Avisanos cuando la hagas.' : 'Se confirma sola apenas llega.'}</span>
    </div>
  </div>
)

const Final = ({ e, op, titulo }: { e: EstadoCliente; op: OpcionesVista; titulo: string }) => (
  <div className="flex flex-1 flex-col items-center justify-center gap-7 p-10 text-center">
    <Tilde />
    <span className="vlr-rise text-[64px] font-semibold tracking-[-0.03em]" style={{ animationDelay: '.45s' }}>{titulo}</span>
    {e.momento === 'transferencia-recibida' ? (
      <span className="vlr-rise text-[34px] text-texto-2 tabular-nums" style={{ animationDelay: '.6s' }}><strong className="font-semibold text-texto">{pesos(e.total)}</strong> · Gracias por tu compra</span>
    ) : e.gracias && e.gracias.vuelto > 0 ? (
      <span className="vlr-rise text-[30px] text-texto-2" style={{ animationDelay: '.6s' }}>Tu vuelto: <strong className="font-semibold text-texto tabular-nums">{pesos(e.gracias.vuelto)}</strong></span>
    ) : null}
    <Extras e={e} op={op} />
  </div>
)

const Procesando = ({ e }: { e: EstadoCliente }) => (
  <div className="flex flex-1 flex-col items-center justify-center gap-[26px] p-10 text-center">
    <div role="status" aria-label="Procesando el pago" className="relative h-[132px] w-[132px]">
      <span className="absolute inset-0 rounded-full border-[10px] border-borde" />
      <span className="vlr-spin absolute inset-0 rounded-full border-[10px] border-transparent border-r-acento border-t-acento" />
    </div>
    <span className="text-[56px] font-semibold tracking-[-0.03em]">Procesando tu pago…</span>
    <span className="text-[30px] text-texto-2 tabular-nums">{pesos(e.total)}{e.medio ? ` · ${e.medio}` : ''}</span>
    <span className="text-[22px] text-texto-2">Esperá un momento y no cierres la app de tu banco.</span>
  </div>
)

const Rechazado = () => (
  <div className="flex flex-1 flex-col items-center justify-center gap-6 p-10 text-center">
    <span className="flex h-[120px] w-[120px] items-center justify-center rounded-full bg-alerta-suave text-alerta"><AlertCircle size={60} strokeWidth={2.2} /></span>
    <span className="text-[56px] font-semibold tracking-[-0.03em]">El pago no se completó</span>
    <span className="text-[30px] font-medium text-ok">No se te cobró nada.</span>
    <span className="max-w-[760px] text-[24px] leading-[1.4] text-texto-2">Podés intentar de nuevo o pagar de otra forma. El cajero te ayuda.</span>
  </div>
)

const Reposo = ({ e, vertical }: { e: EstadoCliente; vertical: boolean }) => {
  const promos = e.promosVigentes
  const [i, setI] = useState(0)
  useEffect(() => { setI(0); if (promos.length < 2) return; const t = setInterval(() => setI(n => n + 1), 7000); return () => clearInterval(t) }, [promos.length])
  const p = promos.length ? promos[i % promos.length] : null
  return (
    <div className={cn('flex flex-1 gap-6 p-10', vertical && 'flex-col')}>
      <div key={p ? `${i}` : 'neg'} className="vlr-rise flex min-h-0 flex-1 flex-col justify-center gap-[18px] rounded-[28px] bg-acento-suave p-14">
        {p ? (
          <>
            <span className="font-mono text-[18px] tracking-[0.1em] text-acento-texto">PROMOCIÓN · {p.etiqueta.toUpperCase()}</span>
            <span className="text-[80px] font-semibold leading-[0.98] tracking-[-0.04em] text-acento-texto">{p.nombre}</span>
          </>
        ) : (
          <>
            <span className="font-mono text-[18px] tracking-[0.1em] text-acento-texto">BIENVENIDOS</span>
            <span className="text-[80px] font-semibold leading-[0.98] tracking-[-0.04em] text-acento-texto">{e.negocio.nombre || '¡Hola!'}</span>
          </>
        )}
      </div>
      <aside className={cn('flex gap-6', vertical ? 'w-full' : 'w-[320px] flex-col')}>
        <div className="flex flex-1 flex-col justify-center gap-2.5 rounded-[28px] bg-superficie p-8">
          {e.negocio.logo && <img src={e.negocio.logo} alt="" className="max-h-[96px] max-w-full self-start object-contain" />}
          <span className="text-[30px] font-semibold leading-[1.15]">{e.negocio.nombre}</span>
          {e.negocio.mensaje && <span className="text-[18px] text-texto-2">{e.negocio.mensaje}</span>}
        </div>
        <div className="flex items-center justify-center rounded-[28px] bg-texto p-7 text-[56px] font-semibold tracking-[-0.02em] text-superficie tabular-nums"><Reloj /></div>
      </aside>
    </div>
  )
}

/** Un momento de la pantalla del cliente, en su lienzo. */
export const ClienteVista = ({ estado: e, opciones, ancho, alto }: { estado: EstadoCliente; opciones: OpcionesVista; ancho: number; alto: number }) => {
  const vertical = alto > ancho
  let cuerpo: ReactNode
  switch (e.momento) {
    case 'escaneando': cuerpo = <Escaneando e={e} vertical={vertical} />; break
    case 'cobrando': cuerpo = <Cobrando e={e} op={opciones} vertical={vertical} />; break
    case 'transferencia': cuerpo = <Transferencia e={e} vertical={vertical} />; break
    case 'transferencia-recibida': cuerpo = <Final e={e} op={opciones} titulo="¡Recibimos tu transferencia!" />; break
    case 'procesando': cuerpo = <Procesando e={e} />; break
    case 'rechazado': cuerpo = <Rechazado />; break
    case 'gracias': cuerpo = <Final e={e} op={opciones} titulo="¡Gracias por tu compra!" />; break
    default: cuerpo = <Reposo e={e} vertical={vertical} />
  }
  return (
    <div style={{ width: ancho, height: alto }} className="flex flex-col overflow-hidden bg-superficie-suave font-sans text-texto">
      <div key={e.momento} className="flex min-h-0 flex-1 flex-col">{cuerpo}</div>
      <footer className="flex h-14 shrink-0 items-center justify-between gap-6 border-t border-borde px-10 text-[16px] text-texto-2">
        <span className="truncate">{e.negocio.nombre}</span><span className="truncate">{e.negocio.aceptamos}</span>
      </footer>
    </div>
  )
}

/**
 * Lienzo fijo escalado para llenar el contenedor (centrado). `rotar`: el monitor está en vertical
 * pero Windows lo muestra horizontal (o al revés): el contenido se gira 90°.
 */
export const Escalado = ({ ancho, alto, rotar, children, className }: { ancho: number; alto: number; rotar?: boolean; children: ReactNode; className?: string }) => {
  const ref = useRef<HTMLDivElement>(null)
  const [caja, setCaja] = useState({ w: ancho, h: alto })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const medir = () => setCaja({ w: el.clientWidth, h: el.clientHeight })
    medir()
    const ro = new ResizeObserver(medir)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const w = rotar ? alto : ancho
  const h = rotar ? ancho : alto
  const escala = Math.min(caja.w / w, caja.h / h) || 1
  return (
    <div ref={ref} className={cn('relative h-full w-full overflow-hidden', className)}>
      <div className="absolute left-1/2 top-1/2" style={{ width: ancho, height: alto, transform: `translate(-50%, -50%) scale(${escala})${rotar ? ' rotate(90deg)' : ''}` }}>
        {children}
      </div>
    </div>
  )
}

/** Tamaño del lienzo según orientación y "letra grande". */
export function lienzo(vertical: boolean, letraGrande: boolean): { ancho: number; alto: number } {
  const [a, b] = letraGrande ? [1066, 600] : [1280, 720]
  return vertical ? { ancho: b, alto: a } : { ancho: a, alto: b }
}
