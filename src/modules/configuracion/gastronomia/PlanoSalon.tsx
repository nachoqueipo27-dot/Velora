import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { Copy, Plus, QrCode, RotateCw, Trash2, Undo2, X } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { tokens } from '../../../lib/tokens'
import { toast } from '../../../store/toastStore'
import { useEdicion } from '../../../lib/permisos'
import { useNavigationStore } from '../../../store/navigationStore'
import { ponerGuardiaSalida } from '../../../lib/salida'
import { QrCliente } from '../../../components/pantalla/ClienteVista'
import { conSalon, leerConfigGastronomia, useGastronomia } from '../../../lib/gastronomia/config'
import {
  FORMAS, LUGARES, MINIMO, PALETA_MESAS, ErrorPlano, guardarPlano, leerEstadoPlano, leerPlano, lugarDe, mesasAbiertas,
  numerosRepetidos, resumenPlano, salonNuevo, siguienteNumero, textoDeLugar,
  type FormaMesa, type Lugar, type MesaPlano, type Plano, type TipoLugar,
} from '../../../lib/gastronomia/plano'
import { nuevoUid } from '../../../sync/uid'
import { Boton } from '../../../components/ui/kit'

// Configuración → Gastronomía → Salón y mesas (53, PlanoSalon.dc.html).
// El lienzo son divs posicionados (en unidades de la cuadrícula × px por unidad, según el ancho que
// haya). Arrastrar: pointer capture en la pieza; cada movimiento cambia x/y (o w/h si se tira de la
// esquina) con la cuadrícula opcional. Deshacer guarda una foto del plano antes de cada cambio.

type Sel = { tipo: 'mesa' | 'lugar'; id: string } | null
type Arrastre = { tipo: 'mesa' | 'lugar'; id: string; modo: 'mover' | 'tamano'; sx: number; sy: number; ox: number; oy: number; ow: number; oh: number; movio: boolean; foto: Plano }

const MAX_HISTORIA = 50
const lim = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

export const PlanoSalon = () => {
  const ed = useEdicion('configuracion')
  const soloVer = 'disabled' in ed
  const config = useGastronomia(s => s.config)
  const [plano, setPlano] = useState<Plano | null>(null)
  const [guardado, setGuardado] = useState<string>('')
  const [historia, setHistoria] = useState<Plano[]>([])
  const [actual, setActual] = useState('')
  const [sel, setSel] = useState<Sel>(null)
  const [imanes, setImanes] = useState(true)
  const [guardando, setGuardando] = useState(false)
  const [aviso, setAviso] = useState<{ texto: string; error: boolean } | null>(null)
  const [renombrando, setRenombrando] = useState<{ uid: string; nombre: string } | null>(null)
  const [pendiente, setPendiente] = useState<{ pendiente: boolean; error: string | null }>({ pendiente: false, error: null })
  const [px, setPx] = useState(10)
  const lienzo = useRef<HTMLDivElement>(null)
  const arrastre = useRef<Arrastre | null>(null)
  const ultimoCampo = useRef<string | null>(null)

  const cargar = useCallback(async () => {
    const [p, e] = await Promise.all([leerPlano(), leerEstadoPlano(), leerConfigGastronomia()])
    setPlano(p); setGuardado(JSON.stringify(p)); setHistoria([]); setSel(null); setPendiente(e)
    setActual(a => (p.salones.some(s => s.uid === a) ? a : p.salones[0].uid))
  }, [])
  useEffect(() => { void cargar().catch(e => { console.error('plano', e); toast.error('No se pudo abrir el plano.') }) }, [cargar])

  const cambios = !!plano && JSON.stringify(plano) !== guardado
  // Al salir con cambios sin guardar, pregunta.
  const hayCambios = useRef(false)
  hayCambios.current = cambios
  useEffect(() => ponerGuardiaSalida(() => !hayCambios.current || window.confirm('El plano tiene cambios sin guardar. ¿Salir igual? Se pierden.')), [])

  const salon = plano?.salones.find(s => s.uid === actual) ?? plano?.salones[0]
  const anchoSalon = salon?.ancho ?? 82
  // px por unidad según el ancho disponible (el lienzo entra entero).
  useLayoutEffect(() => {
    const el = lienzo.current
    if (!el) return
    const ro = new ResizeObserver(() => setPx(Math.max(4, Math.min(16, el.clientWidth / anchoSalon))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [anchoSalon, !!plano, conSalon(config)])

  const repetidos = useMemo(() => (plano ? numerosRepetidos(plano.mesas) : new Set<string>()), [plano])

  if (!plano || !salon) return <p className="text-[13px] text-texto-2">Cargando el plano…</p>

  if (!conSalon(config)) {
    return (
      <div className="flex flex-col items-start gap-3">
        <b className="text-[16px]">El plano es para «Salón con mesas»</b>
        <p className="text-[13.5px] text-texto-2">Prendelo en Configuración → Gastronomía → General para dibujar tus salones y tener el QR de cada mesa.</p>
        <Boton onClick={() => useNavigationStore.getState().pedir({ modulo: 'configuracion', seccion: 'gastronomia' })}>Ir a General</Boton>
      </div>
    )
  }

  // ── Cambios (con Deshacer) ───────────────────────────────────────────────
  /** Cambia el plano guardando la foto de antes. Cambios seguidos del mismo campo son un solo paso. */
  const cambiar = (f: (p: Plano) => Plano, campo?: string) => {
    if (soloVer) return
    if (!campo || campo !== ultimoCampo.current) setHistoria(h => [...h, plano].slice(-MAX_HISTORIA))
    ultimoCampo.current = campo ?? null
    setPlano(p => (p ? f(p) : p))
  }
  const cambiarMesa = (uid: string, c: Partial<MesaPlano>, campo?: string) =>
    cambiar(p => ({ ...p, mesas: p.mesas.map(m => (m.uid === uid ? { ...m, ...c } : m)) }), campo)
  const cambiarLugar = (id: string, c: Partial<Lugar>, campo?: string) =>
    cambiar(p => ({ ...p, salones: p.salones.map(s => (s.uid === salon.uid ? { ...s, lugares: s.lugares.map(l => (l.id === id ? { ...l, ...c } : l)) } : s)) }), campo)
  const deshacer = () => {
    const prev = historia[historia.length - 1]
    if (!prev) return
    setHistoria(h => h.slice(0, -1)); setPlano(prev); setSel(null); ultimoCampo.current = null
    if (!prev.salones.some(s => s.uid === actual)) setActual(prev.salones[0].uid)
  }

  const snap = (v: number) => (imanes ? Math.round(v) : Math.round(v * 10) / 10)
  const mesasSalon = plano.mesas.filter(m => m.salonUid === salon.uid)

  // ── Agregar piezas (en el centro, elegidas) ───────────────────────────────
  const centro = (w: number, h: number) => {
    let x = Math.round((salon.ancho - w) / 2), y = Math.round((salon.alto - h) / 2)
    const ocupado = (a: number, b: number) => [...mesasSalon, ...salon.lugares].some(q => q.x === a && q.y === b)
    for (let i = 0; i < 20 && ocupado(x, y); i++) { x = lim(x + 2, 0, salon.ancho - w); y = lim(y + 2, 0, salon.alto - h) }
    return { x, y }
  }
  const agregarMesa = (b: (typeof PALETA_MESAS)[number]) => {
    if (plano.mesas.length >= 500) { toast.info('Llegaste al máximo de 500 mesas.'); return }
    const m: MesaPlano = { uid: nuevoUid(), salonUid: salon.uid, numero: siguienteNumero(plano.mesas), personas: b.personas, forma: b.forma, ...centro(b.w, b.h), w: b.w, h: b.h, rot: 0, nombre: null, qr: null, qrUrl: null }
    cambiar(p => ({ ...p, mesas: [...p.mesas, m] }))
    setSel({ tipo: 'mesa', id: m.uid })
  }
  const agregarLugar = (tipo: TipoLugar) => {
    const d = lugarDe(tipo)
    const l: Lugar = { id: nuevoUid().slice(0, 8), tipo, ...centro(d.w, d.h), w: d.w, h: d.h, rot: 0, texto: null }
    cambiar(p => ({ ...p, salones: p.salones.map(s => (s.uid === salon.uid ? { ...s, lugares: [...s.lugares, l] } : s)) }))
    setSel({ tipo: 'lugar', id: l.id })
  }

  // ── Salones ──────────────────────────────────────────────────────────────
  const agregarSalon = () => {
    if (plano.salones.length >= 30) { toast.info('Llegaste al máximo de 30 salones.'); return }
    const nombres = new Set(plano.salones.map(s => s.nombre))
    let nombre = 'Terraza', i = 1
    while (nombres.has(nombre)) nombre = `Salón ${++i}`
    const s = salonNuevo(nombre, plano.salones.length)
    cambiar(p => ({ ...p, salones: [...p.salones, s] }))
    setActual(s.uid); setSel(null)
  }
  const renombrar = () => {
    if (!renombrando) return
    const nombre = renombrando.nombre.trim().slice(0, 40)
    if (nombre) cambiar(p => ({ ...p, salones: p.salones.map(s => (s.uid === renombrando.uid ? { ...s, nombre } : s)) }))
    setRenombrando(null)
  }
  const borrarSalon = async () => {
    if (plano.salones.length < 2) return
    const abiertas = await mesasAbiertas()
    const abierta = mesasSalon.find(m => abiertas.has(m.uid))
    if (abierta) { toast.error(`La mesa ${abierta.numero} está abierta: cerrala antes de borrar ${salon.nombre}.`); return }
    if (mesasSalon.length && !window.confirm(`¿Borrar ${salon.nombre} con sus ${mesasSalon.length} mesas? Sus QR dejan de funcionar.`)) return
    const resto = plano.salones.filter(s => s.uid !== salon.uid)
    cambiar(p => ({ salones: p.salones.filter(s => s.uid !== salon.uid), mesas: p.mesas.filter(m => m.salonUid !== salon.uid) }))
    setActual(resto[0].uid); setSel(null)
  }

  // ── Arrastrar y agrandar ─────────────────────────────────────────────────
  const empezar = (e: PointerEvent<HTMLElement>, tipo: 'mesa' | 'lugar', id: string, modo: 'mover' | 'tamano') => {
    e.stopPropagation()
    setSel({ tipo, id })
    if (soloVer || e.button !== 0) return
    const q = tipo === 'mesa' ? plano.mesas.find(m => m.uid === id) : salon.lugares.find(l => l.id === id)
    if (!q) return
    arrastre.current = { tipo, id, modo, sx: e.clientX, sy: e.clientY, ox: q.x, oy: q.y, ow: q.w, oh: q.h, movio: false, foto: plano }
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* sin captura igual anda */ }
  }
  const mover = (e: PointerEvent<HTMLElement>) => {
    const d = arrastre.current
    if (!d) return
    const dx = (e.clientX - d.sx) / px, dy = (e.clientY - d.sy) / px
    if (!d.movio) {
      if (Math.abs(dx) < 0.3 && Math.abs(dy) < 0.3) return
      d.movio = true
      setHistoria(h => [...h, d.foto].slice(-MAX_HISTORIA)); ultimoCampo.current = null
    }
    let c: Partial<MesaPlano>
    if (d.modo === 'mover') c = { x: lim(snap(d.ox + dx), 0, salon.ancho - d.ow), y: lim(snap(d.oy + dy), 0, salon.alto - d.oh) }
    else {
      const w = lim(snap(d.ow + dx), MINIMO, salon.ancho - d.ox), h = lim(snap(d.oh + dy), MINIMO, salon.alto - d.oy)
      const redonda = d.tipo === 'mesa' && plano.mesas.find(m => m.uid === d.id)?.forma === 'redonda'
      const lado = Math.min(Math.max(w, h), salon.ancho - d.ox, salon.alto - d.oy)
      c = redonda ? { w: lado, h: lado } : { w, h }
    }
    if (d.tipo === 'mesa') setPlano(p => (p ? { ...p, mesas: p.mesas.map(m => (m.uid === d.id ? { ...m, ...c } : m)) } : p))
    else setPlano(p => (p ? { ...p, salones: p.salones.map(s => (s.uid === salon.uid ? { ...s, lugares: s.lugares.map(l => (l.id === d.id ? { ...l, ...c } : l)) } : s)) } : p))
  }
  const soltar = () => { arrastre.current = null }
  // Flechas: 1 cuadro; con Shift, 5.
  const tecla = (e: KeyboardEvent<HTMLElement>, tipo: 'mesa' | 'lugar', q: { x: number; y: number; w: number; h: number }, id: string) => {
    const paso = e.shiftKey ? 5 : 1
    const m = ({ ArrowLeft: [-paso, 0], ArrowRight: [paso, 0], ArrowUp: [0, -paso], ArrowDown: [0, paso] } as Record<string, [number, number]>)[e.key]
    if (!m) return
    e.preventDefault()
    setSel({ tipo, id })
    const c = { x: lim(snap(q.x + m[0]), 0, salon.ancho - q.w), y: lim(snap(q.y + m[1]), 0, salon.alto - q.h) }
    if (tipo === 'mesa') cambiarMesa(id, c, `flechas:${id}`); else cambiarLugar(id, c, `flechas:${id}`)
  }

  // ── Lo elegido ───────────────────────────────────────────────────────────
  const mesa = sel?.tipo === 'mesa' ? plano.mesas.find(m => m.uid === sel.id) ?? null : null
  const lugar = sel?.tipo === 'lugar' ? salon.lugares.find(l => l.id === sel.id) ?? null : null
  const pieza = mesa ?? lugar
  const girar = () => {
    if (!pieza) return
    const c = { w: Math.min(pieza.h, salon.ancho - pieza.x), h: Math.min(pieza.w, salon.alto - pieza.y), rot: (pieza.rot + 90) % 360 }
    if (mesa) cambiarMesa(mesa.uid, c); else if (lugar) cambiarLugar(lugar.id, c)
  }
  const duplicar = () => {
    if (mesa) {
      const m: MesaPlano = { ...mesa, uid: nuevoUid(), numero: siguienteNumero(plano.mesas), qr: null, qrUrl: null, x: lim(mesa.x + 2, 0, salon.ancho - mesa.w), y: lim(mesa.y + 2, 0, salon.alto - mesa.h) }
      cambiar(p => ({ ...p, mesas: [...p.mesas, m] })); setSel({ tipo: 'mesa', id: m.uid })
    } else if (lugar) {
      const l: Lugar = { ...lugar, id: nuevoUid().slice(0, 8), x: lim(lugar.x + 2, 0, salon.ancho - lugar.w), y: lim(lugar.y + 2, 0, salon.alto - lugar.h) }
      cambiar(p => ({ ...p, salones: p.salones.map(s => (s.uid === salon.uid ? { ...s, lugares: [...s.lugares, l] } : s)) })); setSel({ tipo: 'lugar', id: l.id })
    }
  }
  const sacar = async () => {
    if (mesa) {
      if ((await mesasAbiertas()).has(mesa.uid)) { toast.error(`La mesa ${mesa.numero} está abierta: cerrala antes de sacarla del plano.`); return }
      cambiar(p => ({ ...p, mesas: p.mesas.filter(m => m.uid !== mesa.uid) }))
    } else if (lugar) cambiar(p => ({ ...p, salones: p.salones.map(s => (s.uid === salon.uid ? { ...s, lugares: s.lugares.filter(l => l.id !== lugar.id) } : s)) }))
    setSel(null)
  }
  const cambiarForma = (forma: FormaMesa) => {
    if (!mesa || mesa.forma === forma) return
    const corto = Math.min(mesa.w, mesa.h)
    const t = forma === 'rectangular' ? { w: Math.min(Math.max(mesa.w, mesa.h) * 2, salon.ancho - mesa.x), h: corto }
      : forma === 'banqueta' ? { w: 4, h: 4 } : { w: corto, h: corto }
    cambiarMesa(mesa.uid, { forma, ...t })
  }

  // ── Guardar ──────────────────────────────────────────────────────────────
  const guardar = async () => {
    setGuardando(true); setAviso(null)
    try {
      const r = await guardarPlano(plano)
      setPlano(r.plano); setGuardado(JSON.stringify(r.plano)); setHistoria([]); ultimoCampo.current = null
      setPendiente(await leerEstadoPlano())
      if (r.aviso) setAviso({ texto: r.aviso, error: false }); else toast.success('Plano guardado.')
    } catch (e) {
      if (e instanceof ErrorPlano) setAviso({ texto: e.message, error: true })
      else { console.error('guardar plano', e); toast.error(e instanceof Error ? e.message : 'No se pudo guardar el plano.') }
    } finally { setGuardando(false) }
  }

  const textoQr = (m: MesaPlano) => {
    const yaGuardada = guardado.includes(`"uid":"${m.uid}"`)
    if (m.qrUrl) return 'Su QR no cambia aunque la muevas, le cambies el número o la forma.'
    if (!yaGuardada) return 'Mesa nueva: su QR se crea al guardar.'
    if (m.qr) return 'Su QR ya está creado. Para que lleve a tu carta, elegí la dirección de tu página en Reservas online.'
    return 'El QR se crea al conectarse.'
  }

  const estiloLugar = (l: Lugar, elegido: boolean): CSSProperties => {
    const c = tokens.salon.lugares[l.tipo] ?? tokens.salon.lugares.cocina
    return { background: c.fondo, color: c.texto, borderColor: elegido ? undefined : c.borde, borderStyle: c.punteado ? 'dashed' : 'solid' }
  }
  const caja = (q: { x: number; y: number; w: number; h: number }): CSSProperties => ({ left: q.x * px, top: q.y * px, width: q.w * px, height: q.h * px })

  return (
    <div className="flex flex-col gap-4 text-texto">
      {/* Arriba: resumen, Deshacer y Guardar */}
      <div className="flex flex-wrap items-center justify-end gap-2.5" data-ayuda="plano-guardar">
        <span className="mr-auto text-[13px] text-texto-2">{resumenPlano(plano)}</span>
        <Boton onClick={deshacer} disabled={!historia.length || soloVer}><Undo2 size={16} aria-hidden="true" />Deshacer</Boton>
        <Boton principal={cambios} onClick={() => void guardar()} disabled={!cambios || guardando || soloVer}
          className={cn(!cambios && !guardando && 'border-ok/30 bg-ok-suave text-ok disabled:cursor-default disabled:opacity-100')} {...ed}>
          {guardando ? 'Guardando…' : cambios ? 'Guardar cambios' : 'Guardado'}
        </Boton>
      </div>
      {aviso && (
        <div role={aviso.error ? 'alert' : 'status'} className={cn('flex items-start gap-2 rounded-control px-3.5 py-2.5 text-[13px]', aviso.error ? 'bg-acento-suave text-acento-texto' : 'bg-superficie-suave text-texto-2')}>
          <span className="flex-1">{aviso.texto}</span>
          <button type="button" onClick={() => setAviso(null)} aria-label="Cerrar el aviso" className="text-texto-3 hover:text-texto"><X size={15} /></button>
        </div>
      )}
      {!aviso && pendiente.pendiente && !cambios && (
        <div role="status" className="rounded-control bg-superficie-suave px-3.5 py-2.5 text-[13px] text-texto-2">
          {pendiente.error ?? 'El plano está guardado en esta PC y todavía no se publicó: se publica solo cuando haya internet. Hasta entonces, las mesas nuevas no tienen QR.'}
        </div>
      )}

      {/* Salones */}
      <div className="flex flex-wrap items-center gap-1 border-b border-borde" role="tablist" aria-label="Salones" data-ayuda="plano-salones">
        {plano.salones.map(s => {
          const activo = s.uid === salon.uid
          if (renombrando?.uid === s.uid) {
            return (
              <input key={s.uid} autoFocus value={renombrando.nombre} maxLength={40} aria-label="Nombre del salón"
                onChange={e => setRenombrando({ uid: s.uid, nombre: e.target.value })} onBlur={renombrar}
                onKeyDown={e => { if (e.key === 'Enter') renombrar(); if (e.key === 'Escape') setRenombrando(null) }}
                className="mb-1 h-9 w-40 rounded-control border border-texto bg-superficie px-2 text-[14px] outline-none" />
            )
          }
          return (
            <span key={s.uid} className={cn('flex items-center border-b-2', activo ? 'border-acento' : 'border-transparent')}>
              <button type="button" role="tab" aria-selected={activo} title="Doble clic para cambiarle el nombre"
                onClick={() => { setActual(s.uid); setSel(null) }} onDoubleClick={() => !soloVer && setRenombrando({ uid: s.uid, nombre: s.nombre })}
                className={cn('min-h-11 px-1.5 text-[15px]', activo ? 'font-semibold text-texto' : 'text-texto-2 hover:text-texto')}>
                {s.nombre} · <span className="font-mono">{plano.mesas.filter(m => m.salonUid === s.uid).length}</span>
              </button>
              {activo && plano.salones.length > 1 && !soloVer && (
                <button type="button" onClick={() => void borrarSalon()} aria-label={`Borrar ${s.nombre}`} title={`Borrar ${s.nombre}`}
                  className="flex h-7 w-7 items-center justify-center rounded-pastilla text-texto-3 hover:bg-superficie-suave hover:text-error"><X size={14} /></button>
              )}
            </span>
          )
        })}
        <button type="button" onClick={agregarSalon} disabled={soloVer}
          className="ml-2 flex min-h-11 items-center gap-1.5 px-2 text-[14px] font-semibold text-acento-texto hover:underline disabled:opacity-50">
          <Plus size={16} aria-hidden="true" />Agregar salón
        </button>
      </div>

      {/* Piezas */}
      <div className="flex flex-wrap items-center gap-2" data-ayuda="plano-piezas">
        <span className="mr-1 font-mono text-etiqueta uppercase text-texto-3">Mesas</span>
        {PALETA_MESAS.map(b => (
          <button key={b.nombre} type="button" onClick={() => agregarMesa(b)} disabled={soloVer}
            className="flex min-h-10 items-center gap-[7px] whitespace-nowrap rounded-control border border-borde-fuerte bg-superficie px-3 text-[13px] font-semibold hover:bg-superficie-suave disabled:opacity-50">
            <span aria-hidden="true" className={cn('w-3.5 shrink-0 border-2 border-texto-3 bg-superficie', b.forma === 'rectangular' ? 'h-[9px] rounded-[3px]' : 'h-3.5', b.forma === 'redonda' || b.forma === 'banqueta' ? 'rounded-pastilla' : 'rounded-[3px]')} />
            {b.nombre}
          </button>
        ))}
        <span className="mx-1.5 h-7 w-px bg-borde" aria-hidden="true" />
        <span className="mr-1 font-mono text-etiqueta uppercase text-texto-3">Lugares</span>
        {LUGARES.map(l => {
          const c = tokens.salon.lugares[l.tipo]
          return (
            <button key={l.tipo} type="button" onClick={() => agregarLugar(l.tipo)} disabled={soloVer}
              className="flex min-h-10 items-center gap-[7px] whitespace-nowrap rounded-control border border-borde-fuerte bg-superficie px-3 text-[13px] font-semibold hover:bg-superficie-suave disabled:opacity-50">
              <span aria-hidden="true" className="h-3.5 w-3.5 shrink-0 rounded-[3px] border-2" style={{ background: c.fondo === 'transparent' ? undefined : c.fondo, borderColor: c.borde === 'transparent' ? tokens.salon.puntos : c.borde, borderStyle: c.punteado ? 'dashed' : 'solid' }} />
              {l.nombre}
            </button>
          )
        })}
      </div>

      <div className="grid items-start gap-[18px] xl:grid-cols-[minmax(0,1fr)_300px]">
        {/* Lienzo */}
        <div className="flex min-w-0 flex-col gap-3 rounded-[18px] border border-borde bg-superficie p-4" data-ayuda="plano-lienzo">
          <div ref={lienzo} className="relative w-full select-none overflow-hidden rounded-[14px] bg-fondo"
            style={{ height: salon.alto * px, backgroundImage: `radial-gradient(${tokens.salon.puntos} 1px, transparent 1px)`, backgroundSize: `${px * 2}px ${px * 2}px` }}
            onPointerDown={e => { if (e.target === e.currentTarget) setSel(null) }}>
            {mesasSalon.length === 0 && salon.lugares.length === 0 && (
              <div className="pointer-events-none absolute left-1/2 top-1/2 w-[360px] max-w-[80%] -translate-x-1/2 -translate-y-1/2 text-center text-[14px] leading-normal text-texto-2">
                Este salón está vacío. Agregá mesas y lugares con los botones de arriba y arrastralos a donde van.
              </div>
            )}
            {salon.lugares.map(l => {
              const elegido = sel?.tipo === 'lugar' && sel.id === l.id
              const vertical = l.h > l.w * 1.6 && l.w < 9
              return (
                <button key={l.id} type="button" aria-label={textoDeLugar(l) || lugarDe(l.tipo).nombre} aria-pressed={elegido}
                  onPointerDown={e => empezar(e, 'lugar', l.id, 'mover')} onPointerMove={mover} onPointerUp={soltar} onPointerCancel={soltar}
                  onKeyDown={e => tecla(e, 'lugar', l, l.id)}
                  className={cn('absolute flex touch-none items-center justify-center overflow-visible rounded-[10px] border-2 p-0', soloVer ? 'cursor-default' : 'cursor-grab',
                    elegido && 'z-[3] border-acento ring-4 ring-acento/20')}
                  style={{ ...caja(l), ...estiloLugar(l, elegido) }}>
                  <b className={cn('text-center font-semibold uppercase leading-tight tracking-[0.06em]', vertical ? '-rotate-90 whitespace-nowrap' : 'px-1.5')} style={{ fontSize: Math.max(8, Math.min(12, px * 1.2)) }}>{textoDeLugar(l)}</b>
                  {elegido && !soloVer && (
                    <span aria-hidden="true" onPointerDown={e => empezar(e, 'lugar', l.id, 'tamano')}
                      className="absolute -bottom-[7px] -right-[7px] h-3.5 w-3.5 cursor-nwse-resize rounded-[4px] border-2 border-acento bg-superficie" />
                  )}
                </button>
              )
            })}
            {mesasSalon.map(m => {
              const elegido = sel?.tipo === 'mesa' && sel.id === m.uid
              const rep = repetidos.has(m.uid)
              return (
                <button key={m.uid} type="button" aria-label={`Mesa ${m.numero}, ${m.personas} ${m.personas === 1 ? 'persona' : 'personas'}`} aria-pressed={elegido}
                  onPointerDown={e => empezar(e, 'mesa', m.uid, 'mover')} onPointerMove={mover} onPointerUp={soltar} onPointerCancel={soltar}
                  onKeyDown={e => tecla(e, 'mesa', m, m.uid)}
                  className={cn('absolute flex touch-none flex-col items-center justify-center gap-0.5 overflow-visible border-2 bg-superficie p-0 text-texto',
                    soloVer ? 'cursor-default' : 'cursor-grab', m.forma === 'redonda' || m.forma === 'banqueta' ? 'rounded-pastilla' : 'rounded-[14px]',
                    elegido ? 'z-[3] border-acento ring-4 ring-acento/20' : rep ? 'border-error' : 'border-borde-fuerte')}
                  style={caja(m)}>
                  <b className="font-mono font-bold leading-none" style={{ fontSize: Math.max(9, Math.min(20, px * (m.forma === 'banqueta' ? 1.4 : 2))) }}>{m.numero || '?'}</b>
                  {m.forma !== 'banqueta' && m.h * px >= 44 && (
                    <span className="max-w-full truncate px-1 text-[10.5px] font-semibold opacity-70">{m.nombre?.trim() || `${m.personas}p`}</span>
                  )}
                  {elegido && !soloVer && (
                    <span aria-hidden="true" onPointerDown={e => empezar(e, 'mesa', m.uid, 'tamano')}
                      className="absolute -bottom-[7px] -right-[7px] h-3.5 w-3.5 cursor-nwse-resize rounded-[4px] border-2 border-acento bg-superficie" />
                  )}
                </button>
              )
            })}
          </div>
          <div className="flex flex-wrap items-center gap-4 text-[12.5px] text-texto-2">
            <span>Arrastrá para mover · tirá de la esquina para agrandar · con una pieza elegida, las flechas la mueven (con Shift, más rápido)</span>
            <span className="flex-1" />
            <button type="button" role="switch" aria-checked={imanes} onClick={() => setImanes(v => !v)}
              className="flex min-h-9 items-center gap-2 text-[12.5px] font-semibold text-texto">
              <span className={cn('relative h-6 w-10 rounded-pastilla transition-colors', imanes ? 'bg-acento' : 'bg-borde-fuerte')}>
                <span className={cn('absolute top-[3px] h-[18px] w-[18px] rounded-pastilla bg-superficie transition-all', imanes ? 'left-[19px]' : 'left-[3px]')} />
              </span>
              Ajustar a la cuadrícula
            </button>
          </div>
        </div>

        {/* Panel de lo elegido */}
        <div className="flex flex-col gap-4 rounded-[18px] border border-borde bg-superficie p-[22px]" data-ayuda="plano-panel">
          {!pieza && (
            <div className="flex flex-col gap-2.5">
              <b className="text-[16px]">Tocá una pieza del plano</b>
              <span className="text-[13px] leading-normal text-texto-2">Para cambiarle el número, las personas, la forma o el nombre. Todo se mueve arrastrando.</span>
              <div className="flex flex-col gap-2 rounded-[12px] bg-fondo p-3.5 text-[13px] leading-normal text-texto-2">
                <b className="text-texto">Así lo usan después</b>
                <span>El mozo y la caja ven este mismo plano en Salón, en el menú, con el estado de cada mesa. Cada mesa tiene su QR: si la movés o le cambiás la forma, el QR sigue siendo el mismo.</span>
              </div>
            </div>
          )}

          {mesa && (
            <div className="flex flex-col gap-4">
              <div className="flex items-baseline justify-between gap-2">
                <b className="text-[30px] font-semibold leading-none tracking-[-0.02em]">Mesa <span className="font-mono">{mesa.numero || '?'}</span></b>
                <span className="text-[12.5px] text-texto-2">{salon.nombre}</span>
              </div>
              <label className="flex flex-col gap-1.5">
                <span className="text-[13px] font-semibold">Número</span>
                <input value={mesa.numero} disabled={soloVer} maxLength={5} inputMode="numeric" aria-invalid={repetidos.has(mesa.uid) || !mesa.numero.trim()}
                  onChange={e => cambiarMesa(mesa.uid, { numero: e.target.value.replace(/[^0-9A-Za-z]/g, '').slice(0, 5) }, `num:${mesa.uid}`)}
                  className="h-11 rounded-control border border-borde-fuerte bg-superficie px-3 font-mono text-[15px] font-semibold outline-none focus:border-texto" />
              </label>
              {repetidos.has(mesa.uid) && <span role="alert" className="-mt-2 rounded-[8px] bg-acento-suave px-2.5 py-2 text-[12.5px] text-acento-texto">Ya hay otra mesa {mesa.numero}. Usá otro número.</span>}
              {!mesa.numero.trim() && <span role="alert" className="-mt-2 rounded-[8px] bg-acento-suave px-2.5 py-2 text-[12.5px] text-acento-texto">Poné un número para poder guardar.</span>}
              <div className="flex items-center gap-3">
                <span className="flex flex-1 flex-col gap-0.5"><b className="text-[13px]">Personas</b><span className="text-[12px] text-texto-2">Se usa para ubicar a la gente</span></span>
                <div className="inline-flex h-[42px] items-center rounded-[12px] border border-borde-fuerte bg-superficie">
                  <button type="button" disabled={soloVer || mesa.personas <= 1} onClick={() => cambiarMesa(mesa.uid, { personas: Math.max(1, mesa.personas - 1) }, `pers:${mesa.uid}`)} aria-label="Una persona menos" className="h-10 w-10 text-[18px] font-bold disabled:opacity-40">−</button>
                  <span className="min-w-[26px] text-center font-mono text-[15px] font-bold">{mesa.personas}</span>
                  <button type="button" disabled={soloVer || mesa.personas >= 30} onClick={() => cambiarMesa(mesa.uid, { personas: Math.min(30, mesa.personas + 1) }, `pers:${mesa.uid}`)} aria-label="Una persona más" className="h-10 w-10 text-[18px] font-bold disabled:opacity-40">+</button>
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                <b className="text-[13px]">Forma</b>
                <div className="grid grid-cols-2 gap-1 rounded-[12px] bg-superficie-suave p-1">
                  {FORMAS.map(f => (
                    <button key={f.id} type="button" aria-pressed={mesa.forma === f.id} disabled={soloVer} onClick={() => cambiarForma(f.id)}
                      className={cn('min-h-[38px] rounded-[9px] px-1.5 text-[13px] font-semibold', mesa.forma === f.id ? 'bg-superficie text-texto shadow' : 'text-texto-2')}>{f.nombre}</button>
                  ))}
                </div>
              </div>
              <label className="flex flex-col gap-1.5">
                <span className="text-[13px] font-semibold">Nombre en el plano</span>
                <input value={mesa.nombre ?? ''} disabled={soloVer} maxLength={24} placeholder="Opcional: «Ventana», «VIP»"
                  onChange={e => cambiarMesa(mesa.uid, { nombre: e.target.value || null }, `nom:${mesa.uid}`)}
                  className="h-11 rounded-control border border-borde-fuerte bg-superficie px-3 text-[14px] outline-none focus:border-texto" />
                <span className="text-[12px] text-texto-2">Se ve en el plano en lugar de las personas.</span>
              </label>
              <div className="flex items-center gap-2.5 rounded-control bg-fondo px-3 py-2.5 text-[12.5px] text-texto-2">
                {mesa.qrUrl ? <QrCliente datos={mesa.qrUrl} lado={64} etiqueta={`QR de la mesa ${mesa.numero}`} /> : <QrCode size={16} aria-hidden="true" className="shrink-0" />}
                <span className="flex-1">{textoQr(mesa)}</span>
              </div>
            </div>
          )}

          {lugar && (
            <div className="flex flex-col gap-4">
              <b className="text-[30px] font-semibold leading-none tracking-[-0.02em]">{lugarDe(lugar.tipo).nombre}</b>
              <label className="flex flex-col gap-1.5">
                <span className="text-[13px] font-semibold">Texto en el plano</span>
                <input value={lugar.texto ?? ''} disabled={soloVer} maxLength={24} placeholder={lugar.tipo === 'pared' ? 'Opcional' : lugarDe(lugar.tipo).nombre}
                  onChange={e => cambiarLugar(lugar.id, { texto: e.target.value || null }, `txt:${lugar.id}`)}
                  className="h-11 rounded-control border border-borde-fuerte bg-superficie px-3 text-[14px] outline-none focus:border-texto" />
              </label>
              <span className="text-[12.5px] leading-snug text-texto-2">{lugarDe(lugar.tipo).ayuda}</span>
            </div>
          )}

          {pieza && (
            <div className="flex flex-col gap-2 border-t border-borde pt-3.5">
              <div className="grid grid-cols-2 gap-2">
                <Boton onClick={girar} disabled={soloVer}><RotateCw size={16} aria-hidden="true" />Girar</Boton>
                <Boton onClick={duplicar} disabled={soloVer}><Copy size={16} aria-hidden="true" />Duplicar</Boton>
              </div>
              <Boton className="text-error" onClick={() => void sacar()} disabled={soloVer}><Trash2 size={16} aria-hidden="true" />{mesa ? `Sacar la mesa ${mesa.numero}` : 'Sacar del plano'}</Boton>
              <span className="text-[12px] leading-snug text-texto-2">
                {mesa ? 'Si la mesa está abierta, no se puede sacar hasta que se cierre. Su QR deja de funcionar: si la volvés a poner, es otra mesa con otro QR.' : 'Lo podés volver a poner cuando quieras.'}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
