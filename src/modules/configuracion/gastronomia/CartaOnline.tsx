import { useEffect, useMemo, useRef, useState } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import { Map as IconoPlano, Plus, QrCode, X } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { toast } from '../../../store/toastStore'
import { useNavigationStore } from '../../../store/navigationStore'
import { useEdicion } from '../../../lib/permisos'
import { useMPStore } from '../../../lib/mercadopago'
import { valoresDelNegocio } from '../../../lib/whatsapp/plantillas'
import { cargarLocal, guardarFichaLocal, leerConfigReservas, slugValido, sugerirSlug, type LocalReservas } from '../../../lib/agenda/reservasOnline'
import { subirImagenCatalogo } from '../../../lib/catalogo/catalogoOnline'
import { conSalon, leerConfigGastronomia, useGastronomia } from '../../../lib/gastronomia/config'
import { leerPlano, type Plano } from '../../../lib/gastronomia/plano'
import { renombrarTurno } from '../../../lib/gastronomia/carta'
import {
  DIAS_SEMANA, DIVISIONES, PROPINAS, SITIO_CARTA, cambiarGuardadoCarta, estadoCarta, leerGuardadoCarta, limpiarHorario, publicadaHace, textoTurno,
  unirHorarios, useCartaOnline, type ConfigCarta, type Division, type LocalCarta, type Turno,
} from '../../../lib/gastronomia/cartaOnline'
import { guardarCarta } from '../../../lib/gastronomia/cartaPublicar'
import { NEGRO, porNumero } from '../../../lib/gastronomia/qrCarta'
import { Boton, campo } from '../../../components/ui/kit'
import { AjustarImagen, pedirImagen } from '../AjustarImagen'
import { Chip, Fila, Interruptor, Segmentos, Subtitulo, Tarjeta } from '../catalogo/comunes'
import { ModalQrGeneral } from './ModalQrGeneral'
import { ModalQrMesas } from './ModalQrMesas'
import { VentanaQrMesas } from './VentanaQrMesas'
import type { MarcaLocal } from './QrSvg'

// Configuración → Gastronomía → Carta online (54, CartaOnline.dc.html). La ficha (dirección, logo,
// portada, color) es la de Reservas online. Publicar y la portada se guardan en el momento; lo
// demás, con Guardar (carta-pc guardar → carta_config). Lo que vive solo en esta PC: los turnos con
// nombre (a Supabase va la unión de sus horarios), "Marcar en rojo lo que se demora", todos los
// motivos para llamar al mozo (van los prendidos) y las propinas elegidas.
// Diferencias con el diseño (por lo que hoy hace la web): "Pedir solo con la mesa abierta" y "Pedir
// en rondas" van fijos; las dos observaciones son un solo interruptor; no está "Marcar lo agotado
// solo"; la carta en inglés no se traduce sola; los motivos no pueden quedar vacíos (Supabase
// pondría los de fábrica).

type TurnoFila = Turno & { clave: string; original: string | null }
const nuevaClave = () => Math.random().toString(36).slice(2, 9)
const MINUTOS_RONDA = [3, 5, 10, 15, 20]
const MINUTOS_COCINA = [15, 20, 25, 30, 40, 60]
const MINUTOS_LLEVAR = [15, 20, 30, 45, 60, 90]
const RESENA = /^https:\/\/[^\s]{5,300}$/

const selector = (valor: number, onCambiar: (v: number) => void, opciones: number[], etiqueta: string) => (
  <select value={valor} onChange={e => onCambiar(Number(e.target.value))} aria-label={etiqueta} className={cn(campo, 'w-[110px] shrink-0')}>
    {!opciones.includes(valor) && <option value={valor}>{valor} min</option>}
    {opciones.map(v => <option key={v} value={v}>{v} min</option>)}
  </select>
)

export const CartaOnline = () => {
  const ed = useEdicion('configuracion')
  const bloqueado = 'disabled' in ed
  const mp = useMPStore(s => s.cuenta.conectada)
  const config = useGastronomia(s => s.config)
  const { publicadoEn, error } = useCartaOnline()
  const [local, setLocal] = useState<LocalCarta | null>(null)
  const [ficha, setFicha] = useState<LocalReservas | null>(null)
  const [sinConexion, setSinConexion] = useState<string | null>(null)
  const [cfg, setCfg] = useState<ConfigCarta | null>(null)
  const [porHorario, setPorHorario] = useState(false)
  const [turnos, setTurnos] = useState<TurnoFila[]>([])
  const [avisosDemora, setAvisosDemora] = useState(true)
  const [motivos, setMotivos] = useState<string[]>([])
  const [motivoNuevo, setMotivoNuevo] = useState<string | null>(null)
  const [propinaOn, setPropinaOn] = useState(true)
  const [propinaElegida, setPropinaElegida] = useState<{ opciones: number[]; otro: boolean }>({ opciones: [0, 10, 15], otro: true })
  const [resenaOn, setResenaOn] = useState(false)
  const [resena, setResena] = useState('')
  const [avisoUna, setAvisoUna] = useState(false)
  const [slug, setSlug] = useState('')
  const [slugPedido, setSlugPedido] = useState(false)
  const [color, setColor] = useState('')
  const [aviso, setAviso] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [subiendo, setSubiendo] = useState(false)
  const [portada, setPortada] = useState<File | null>(null)
  const [propia, setPropia] = useState(false)
  const [plano, setPlano] = useState<Plano | null>(null)
  const [qrGeneral, setQrGeneral] = useState(false)
  const [qrMesas, setQrMesas] = useState<string | null>(null)
  const [ventana, setVentana] = useState(false)
  const [negocio, setNegocio] = useState('')
  const [, setTic] = useState(0)
  const campoSlug = useRef<HTMLInputElement>(null)

  /** Lo que muestra la pantalla a partir de la configuración guardada. */
  const tomar = (l: LocalCarta, g: Awaited<ReturnType<typeof leerGuardadoCarta>>) => {
    const c = l.carta_config
    setCfg(c)
    setPropia(!!l.carta_portada_url)
    const conPropina = c.cuenta.propina.opciones.some(o => o > 0) || c.cuenta.propina.otro
    setPropinaOn(conPropina)
    setPropinaElegida(conPropina ? { opciones: c.cuenta.propina.opciones, otro: c.cuenta.propina.otro } : g.propina)
    setResenaOn(!!c.cuenta.resena_url); setResena(c.cuenta.resena_url ?? '')
    setMotivos([...new Set([...c.mozo.motivos, ...g.motivos])])
  }

  useEffect(() => {
    void useMPStore.getState().cargar()
    void leerConfigGastronomia()
    void leerPlano().then(setPlano).catch(() => {})
    void valoresDelNegocio().then(v => {
      const n = v.negocio && v.negocio !== 'el negocio' ? v.negocio : ''
      setNegocio(n); setSlug(s => s || (n ? sugerirSlug(n) : ''))
    })
    void (async () => {
      const [g, r] = await Promise.all([leerGuardadoCarta(), leerConfigReservas()])
      setPorHorario(g.porHorario); setTurnos(g.turnos.map(t => ({ ...t, clave: nuevaClave(), original: t.nombre })))
      setAvisosDemora(g.avisosDemora)
      if (g.local) { setLocal(g.local); tomar(g.local, g) }
      if (r.local) { setFicha(r.local); setColor(r.local.color ?? '') }
      try {
        const f = await cargarLocal() // crea el local en Supabase con el nombre del negocio si hace falta
        setFicha(f); setColor(c => c || f.color || '')
        const { local: l } = await estadoCarta()
        const g2 = await cambiarGuardadoCarta(k => ({ ...k, local: l, activa: l.carta_activa }))
        setLocal(l); tomar(l, g2)
        setSinConexion(null)
      } catch (e) {
        setSinConexion(e instanceof Error ? e.message : 'No se pudo hablar con el servidor de la carta.')
      }
    })()
    const t = setInterval(() => setTic(x => x + 1), 30_000) // "Publicada hace X"
    return () => clearInterval(t)
  }, [])

  const activa = local?.carta_activa ?? false
  const tieneSlug = !!(local?.slug ?? ficha?.slug)
  const slugActual = local?.slug ?? ficha?.slug ?? null
  const url = slugActual ? `https://${SITIO_CARTA}/${slugActual}` : null
  const colorValido = /^#[0-9A-Fa-f]{6}$/.test(color)
  const marca: MarcaLocal = {
    nombre: ficha?.nombre_publico || local?.nombre_publico || negocio || 'Tu local',
    color: (colorValido ? color : null) ?? ficha?.color ?? local?.color ?? NEGRO,
    logoUrl: ficha?.logo_url ?? local?.logo_url ?? null,
  }
  const salones = useMemo(() => (plano?.salones ?? []).map(s => {
    const ms = (plano?.mesas ?? []).filter(m => m.salonUid === s.uid).sort(porNumero)
    return { uid: s.uid, nombre: s.nombre, mesas: ms, conQr: ms.filter(m => m.qrUrl).length }
  }).filter(s => s.mesas.length), [plano])

  if (!cfg) return <p className="text-[13px] text-texto-2">{sinConexion ?? 'Cargando…'}</p>
  const c = cfg
  const poner = <K extends keyof ConfigCarta>(k: K, v: ConfigCarta[K]) => setCfg(x => (x ? { ...x, [k]: v } : x))
  const cuenta = <K extends keyof ConfigCarta['cuenta']>(k: K, v: ConfigCarta['cuenta'][K]) => poner('cuenta', { ...c.cuenta, [k]: v })
  const propina = { ...c.cuenta.propina, ...(propinaOn ? propinaElegida : { opciones: [0], otro: false }) }
  const conPropinaMayor = propinaElegida.opciones.filter(o => o > 0)
  const sugerida = propinaOn && c.cuenta.propina.sugerida != null && conPropinaMayor.includes(c.cuenta.propina.sugerida) ? c.cuenta.propina.sugerida : (propinaOn ? conPropinaMayor[0] ?? null : null)

  const alternarDivision = (d: Division) => {
    const modos = c.cuenta.modos
    if (modos[d] && Object.values(modos).filter(Boolean).length === 1) { setAvisoUna(true); setTimeout(() => setAvisoUna(false), 2600); return }
    const nuevos = { ...modos, [d]: !modos[d] }
    const entrada = nuevos[c.cuenta.de_entrada] ? c.cuenta.de_entrada : (Object.keys(nuevos) as Division[]).find(k => nuevos[k])!
    poner('cuenta', { ...c.cuenta, modos: nuevos, de_entrada: entrada })
  }

  /** La dirección nueva (si todavía no tiene), guardada en la ficha compartida con Reservas. */
  const asegurarSlug = async (): Promise<boolean> => {
    if (tieneSlug) return true
    const s = sugerirSlug(slug)
    if (!slugValido(s)) {
      setAviso('Elegí la dirección de tu carta: en minúsculas, sin acentos ni espacios (letras, números y guiones), de 3 a 40 letras.')
      campoSlug.current?.focus()
      return false
    }
    const f = await guardarFichaLocal({ slug: s })
    setFicha(f)
    setLocal(l => (l ? { ...l, slug: f.slug, url: f.slug ? `https://${SITIO_CARTA}/${f.slug}` : null } : l))
    return true
  }

  /** Revisa lo que se va a guardar. Devuelve el texto del problema o null. */
  const problema = (): string | null => {
    const nombres = new Set<string>()
    if (porHorario) {
      if (!turnos.length) return 'Con «Carta por horario» prendido, agregá al menos un turno.'
      for (const t of turnos) {
        const n = t.nombre.trim()
        if (!n) return 'Cada turno necesita un nombre (Mediodía, Noche…).'
        if (nombres.has(n.toLowerCase())) return `Hay dos turnos que se llaman «${n}». Usá otro nombre.`
        nombres.add(n.toLowerCase())
        if (!t.dias.length) return `Elegí al menos un día para el turno «${n}».`
        if (!limpiarHorario(t)) return `Revisá el horario del turno «${n}»: «desde» y «hasta» no pueden ser iguales.`
      }
    }
    if (c.mozo.activo && !c.mozo.motivos.length) return 'Dejá al menos un motivo para llamar al mozo.'
    if (resenaOn && !RESENA.test(resena.trim())) return 'Pegá el link de tu ficha de Google: empieza con https://'
    if (!colorValido && color) return 'El color tiene que ser un código como #7A2633.'
    return null
  }

  const armarConfig = (): ConfigCarta => ({
    ...c,
    horarios: porHorario ? unirHorarios(turnos) : [],
    pedidos: { ...c.pedidos, agotados: 'mostrar' },
    llevar: { ...c.llevar, activo: c.llevar.activo && mp },
    cuenta: {
      ...c.cuenta,
      propina: { ...propina, sugerida },
      pagos: { ...c.cuenta.pagos, mp: c.cuenta.pagos.mp && mp },
      resena_url: resenaOn ? resena.trim() : null,
    },
  })

  const guardar = async (cambio: { carta_activa?: boolean } = {}) => {
    const activar = cambio.carta_activa ?? activa
    if (activar && !tieneSlug && cambio.carta_activa && !slugPedido) {
      setSlugPedido(true)
      setAviso('Revisá la dirección de tu carta (en «Tu carta») y volvé a prender el interruptor.')
      campoSlug.current?.focus()
      return
    }
    const p = problema()
    if (p) { setAviso(p); return }
    setGuardando(true); setAviso(null)
    try {
      if (activar && !(await asegurarSlug())) return
      if (colorValido && color !== (ficha?.color ?? '')) setFicha(await guardarFichaLocal({ color }))
      for (const t of turnos) if (t.original && t.original !== t.nombre.trim()) await renombrarTurno(t.original, t.nombre.trim())
      const limpios: Turno[] = turnos.map(t => ({ nombre: t.nombre.trim(), dias: [...t.dias].sort((a, b) => a - b), desde: t.desde, hasta: t.hasta }))
      const l = await guardarCarta({ carta_config: armarConfig(), ...cambio }, {
        porHorario, turnos: limpios, avisosDemora, motivos, propina: propinaElegida,
      }, cambio.carta_activa === true ? 'Publicó la carta online' : cambio.carta_activa === false ? 'Apagó la carta online' : 'Guardó la carta online')
      setLocal(l); setCfg(l.carta_config)
      setTurnos(limpios.map(t => ({ ...t, clave: nuevaClave(), original: t.nombre })))
      toast.success(cambio.carta_activa === true ? 'Carta publicada' : cambio.carta_activa === false ? 'Carta apagada' : 'Guardado')
    } catch (e) {
      setAviso(e instanceof Error ? e.message : 'No se pudo guardar.')
    } finally { setGuardando(false) }
  }

  // Portada propia de la carta (el mismo encuadre de Reservas, 50).
  const usarFicha = async (v: boolean) => {
    if (!v) { setPropia(true); return }
    setPropia(false)
    if (!local?.carta_portada_url) return
    try { setLocal(await guardarCarta({ carta_portada_url: null }, {}, 'Volvió a la portada de Reservas en la carta')) }
    catch (e) { setAviso(e instanceof Error ? e.message : 'No se pudo guardar.') }
  }
  const elegirPortada = async () => { const a = await pedirImagen(); if (a) { setAviso(null); setPortada(a) } }
  const reencuadrar = async () => {
    const actual = local?.carta_portada_url
    if (!actual) return void elegirPortada()
    try { const b = await (await fetch(actual)).blob(); setPortada(new File([b], 'portada.webp', { type: b.type || 'image/webp' })) }
    catch { setAviso('No se pudo traer la portada: elegí la foto de nuevo.') }
  }
  const guardarPortada = async (img: Blob) => {
    setSubiendo(true)
    try {
      const u = await subirImagenCatalogo('portada_catalogo', img)
      setLocal(await guardarCarta({ carta_portada_url: u }, {}, 'Cambió la portada de la carta online'))
      setPortada(null)
      toast.success('Portada de la carta guardada')
    } finally { setSubiendo(false) }
  }
  const copiar = async () => {
    if (!url) return
    try { await navigator.clipboard.writeText(url); toast.success('Link copiado') } catch { toast.error('No se pudo copiar el link') }
  }

  const agregarTurno = () => {
    const usados = new Set(turnos.map(t => t.nombre.trim()))
    const nombre = !usados.has('Mediodía') ? 'Mediodía' : !usados.has('Noche') ? 'Noche' : `Turno ${turnos.length + 1}`
    const [desde, hasta] = nombre === 'Mediodía' ? ['12:00', '16:00'] : nombre === 'Noche' ? ['20:00', '00:00'] : ['09:00', '12:00']
    setTurnos(l => [...l, { clave: nuevaClave(), original: null, nombre, dias: [1, 2, 3, 4, 5, 6, 7], desde, hasta }])
  }
  const cambiarTurno = (clave: string, cambio: Partial<Turno>) => setTurnos(l => l.map(t => (t.clave === clave ? { ...t, ...cambio } : t)))
  const alternarMotivo = (m: string) => {
    const on = c.mozo.motivos.includes(m)
    if (on && c.mozo.motivos.length === 1) return // Supabase pondría los de fábrica: queda al menos uno
    poner('mozo', { ...c.mozo, motivos: on ? c.mozo.motivos.filter(x => x !== m) : motivos.filter(x => x === m || c.mozo.motivos.includes(x)) })
  }
  const sumarMotivo = () => {
    const m = (motivoNuevo ?? '').trim().slice(0, 40)
    setMotivoNuevo(null)
    if (!m || motivos.some(x => x.toLowerCase() === m.toLowerCase())) return
    setMotivos(l => [...l, m])
    poner('mozo', { ...c.mozo, motivos: [...c.mozo.motivos, m].slice(0, 8) })
  }
  const alternarPropina = (p: number) => setPropinaElegida(x => {
    const opciones = x.opciones.includes(p) ? x.opciones.filter(o => o !== p) : [...x.opciones, p].sort((a, b) => a - b)
    return { ...x, opciones: opciones.length ? opciones : [0] }
  })

  const lineaError = aviso ?? sinConexion ?? (activa ? error : null)
  const salonOn = conSalon(config)
  const avisoMp = !mp && (
    <span className="flex flex-wrap items-center gap-2 text-[12.5px] text-alerta">
      Mercado Pago no está conectado: no se puede cobrar desde el celular.
      <Boton className="h-8 px-3" onClick={() => useNavigationStore.getState().pedir({ modulo: 'configuracion', seccion: 'cobro' })}>Conectar Mercado Pago</Boton>
    </span>
  )
  const fijo = <span className="text-[12px] font-semibold text-texto-3">Siempre activo</span>

  return (
    <div className="flex flex-col gap-[18px] text-cuerpo text-texto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="max-w-xl text-[13px] text-texto-2">Tus clientes ven la carta y piden desde el celular: con el QR general para llevar y con el QR de cada mesa en el salón.</p>
        <div data-ayuda="carta-activa" className="flex items-center gap-3 rounded-[14px] border border-borde bg-superficie px-4 py-3">
          <span className="flex flex-col gap-0.5">
            <b className="text-[14px]">{activa ? 'Carta publicada' : 'Carta sin publicar'}</b>
            <span className="text-[12.5px] text-texto-2">{activa ? publicadaHace(publicadoEn) : 'Tus clientes ven la carta desde el QR'}</span>
          </span>
          <Interruptor activo={activa} etiqueta="Publicar la carta online" disabled={bloqueado || guardando || !!sinConexion} onCambiar={v => void guardar({ carta_activa: v })} />
        </div>
      </div>

      <div className="rounded-[14px] bg-acento-suave px-[18px] py-3.5 text-[13.5px] leading-normal text-texto">
        Se publican los platos, precios, fotos y opciones de Gastronomía → Carta. Tus costos, recetas y números siguen solo en esta PC.
      </div>
      {lineaError && <p role="alert" className="text-[13px] text-error">{lineaError}</p>}

      <fieldset disabled={bloqueado} title={ed.title} className="m-0 grid min-w-0 grid-cols-1 items-start gap-[18px] border-0 p-0 lg:grid-cols-2 2xl:grid-cols-3">
        {/* ── Columna 1 ── */}
        <div className="flex min-w-0 flex-col gap-[18px]">
          <div data-ayuda="carta-tu-carta">
            <Tarjeta titulo="Tu carta">
              <div className="flex flex-col gap-1.5 pb-3.5 pt-2.5">
                <span className="text-[13px] text-texto-2">Dirección</span>
                {tieneSlug ? (
                  <>
                    <span className="break-all text-[14px] text-texto-2">{SITIO_CARTA}/<b className="text-texto">{slugActual}</b></span>
                    <span className="text-[12.5px] text-texto-2">Es la misma que usás en Reservas. Se cambia en Configuración → Reservas online.</span>
                  </>
                ) : (
                  <>
                    <span className={cn('flex items-center rounded-control border px-3 focus-within:border-texto', slugPedido ? 'border-acento' : 'border-borde-fuerte')}>
                      <span className="shrink-0 text-[14px] text-texto-2">{SITIO_CARTA}/</span>
                      <input ref={campoSlug} value={slug} onChange={e => setSlug(e.target.value.toLowerCase().replace(/\s+/g, '-'))}
                        onBlur={() => setSlug(s => sugerirSlug(s))} placeholder="tu-local" maxLength={40}
                        className="h-10 min-w-0 flex-1 bg-transparent font-semibold text-texto outline-none" aria-label="Dirección de tu carta" />
                    </span>
                    <span className="text-[12.5px] text-texto-2">La misma dirección sirve para Reservas y el Catálogo. Si ya la usa otro comercio, Velora te avisa al guardar.</span>
                  </>
                )}
              </div>

              <Fila titulo="Usar la portada y el logo de Reservas" ayuda="Cargás una sola vez. Apagalo si querés otra portada para la carta.">
                <Interruptor activo={!propia} etiqueta="Usar la portada y el logo de Reservas" disabled={!!sinConexion || subiendo} onCambiar={v => void usarFicha(v)} />
              </Fila>
              {!propia ? (
                <div className="flex gap-3 pb-3.5">
                  <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-[14px] bg-superficie-suave text-[11px] text-texto-2">
                    {ficha?.logo_url ? <img src={ficha.logo_url} alt="Logo" className="h-full w-full object-contain" /> : 'Logo'}
                  </div>
                  <div className="flex h-16 flex-1 items-center justify-center overflow-hidden rounded-[14px] bg-superficie-suave text-[11px] text-texto-2">
                    {ficha?.portada_url ? <img src={ficha.portada_url} alt="Portada de Reservas" className="h-full w-full object-cover" /> : 'Portada de Reservas'}
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-3 pb-3.5">
                  <div className="flex h-16 flex-1 items-center justify-center overflow-hidden rounded-[14px] bg-superficie-suave text-[11px] text-texto-2">
                    {local?.carta_portada_url ? <img src={local.carta_portada_url} alt="Portada de la carta" className="h-full w-full object-cover" /> : subiendo ? 'Subiendo…' : 'Portada solo de la carta'}
                  </div>
                  <span className="flex flex-col gap-1.5">
                    <Boton className="h-9 px-3" disabled={subiendo || !!sinConexion} onClick={() => void elegirPortada()}>Subir foto</Boton>
                    <Boton className="h-9 px-3" disabled={subiendo || !!sinConexion || !local?.carta_portada_url} onClick={() => void reencuadrar()}>Ajustar encuadre</Boton>
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between gap-3 border-t border-borde py-3.5">
                <span className="flex flex-col gap-[3px]">
                  <b className="text-[14px]">Color del local</b>
                  <span className="text-[13px] text-texto-2">El mismo de Reservas y el Catálogo: si lo cambiás acá, cambia en todos.</span>
                </span>
                <span className="flex items-center gap-2">
                  <input type="color" value={colorValido ? color : marca.color} aria-label="Elegir color" onChange={e => setColor(e.target.value.toUpperCase())}
                    className="h-11 w-11 cursor-pointer rounded-control border border-borde-fuerte bg-superficie p-0.5" />
                  <input type="text" value={color} aria-label="Código del color" maxLength={7} placeholder="#7A2633"
                    onChange={e => setColor(e.target.value ? (e.target.value.startsWith('#') ? e.target.value : `#${e.target.value}`) : '')}
                    className="h-11 w-24 rounded-control border border-borde-fuerte px-2.5 font-mono text-[14px] font-medium text-texto outline-none focus:border-texto" />
                </span>
              </div>

              <div className="flex flex-wrap gap-2.5 border-t border-borde pt-3.5">
                <Boton principal disabled={!url} onClick={() => void copiar()}>Copiar link</Boton>
                <Boton disabled={!url} onClick={() => setQrGeneral(true)}><QrCode size={15} aria-hidden="true" />QR general</Boton>
                <Boton disabled={!url || !activa} onClick={() => { if (url) void openUrl(url) }}>Ver mi carta</Boton>
              </div>
              <span className="mt-2.5 text-[12.5px] text-texto-2">El QR general va en la vidriera y en redes: sirve para ver la carta y pedir para llevar.</span>
            </Tarjeta>
          </div>

          <div data-ayuda="carta-qr-mesas">
            <Tarjeta titulo="QR de las mesas" ayuda="Cada mesa tiene el suyo. Las mesas salen del plano del salón.">
              {!salonOn ? (
                <span className="pb-2 text-[13px] text-texto-2">Para tener QR en las mesas, prendé «Salón con mesas» en Gastronomía → General.</span>
              ) : !salones.length ? (
                <div className="flex flex-col items-start gap-2 pb-2">
                  <span className="text-[13px] text-texto-2">Todavía no hay mesas. Dibujá el plano del salón y guardalo con internet: cada mesa recibe su QR.</span>
                  <Boton onClick={() => useNavigationStore.getState().pedir({ modulo: 'configuracion', seccion: 'plano' })}>Dibujar el plano</Boton>
                </div>
              ) : (
                <>
                  {salones.map(s => (
                    <div key={s.uid} className="flex items-center justify-between gap-3 border-t border-borde py-3 first:border-0">
                      <span className="text-[14px]"><b>{s.nombre}</b> · mesas {s.mesas[0].numero}{s.mesas.length > 1 ? ` a ${s.mesas[s.mesas.length - 1].numero}` : ''}
                        {s.conQr < s.mesas.length && <span className="block text-[12px] text-alerta">{s.mesas.length - s.conQr} sin QR: guardá el plano con internet</span>}
                      </span>
                      <Boton className="h-9 px-3" disabled={!s.conQr} onClick={() => setQrMesas(s.uid)}>Imprimir {s.conQr}</Boton>
                    </div>
                  ))}
                  <Boton className="mt-1" onClick={() => setVentana(true)}><IconoPlano size={15} aria-hidden="true" />Ver todos los QR en el plano</Boton>
                </>
              )}
              <Fila titulo="Pedir solo con la mesa abierta" ayuda="Se puede pedir solo mientras la mesa está abierta. Al cerrarla se cierra la sesión, y una foto vieja del QR ya no sirve para pedir desde la casa." debajo={fijo}>
                <Interruptor activo etiqueta="Pedir solo con la mesa abierta" disabled onCambiar={() => {}} />
              </Fila>
              <Fila titulo="El cliente puede abrir una mesa libre" ayuda="Escanea, dice cuántos son y empieza a pedir. Apagado, el mozo abre la mesa y mientras tanto el cliente solo mira la carta.">
                <Interruptor activo={c.mesas.cliente_abre} etiqueta="El cliente puede abrir una mesa libre" onCambiar={v => poner('mesas', { ...c.mesas, cliente_abre: v })} />
              </Fila>
              <Fila titulo="Pedir el nombre al entrar" ayuda="Cada comensal pone su nombre la primera vez, para que se vea quién pidió qué.">
                <Interruptor activo={c.mesas.pedir_nombre} etiqueta="Pedir el nombre al entrar" onCambiar={v => poner('mesas', { ...c.mesas, pedir_nombre: v })} />
              </Fila>
            </Tarjeta>
          </div>

          <div data-ayuda="carta-horarios">
            <Tarjeta titulo="Horarios">
              <Fila primera titulo="Carta por horario" ayuda="Mostrás una carta al mediodía y otra a la noche: cada categoría elige sus turnos en Gastronomía → Carta. Fuera de los turnos no se puede pedir."
                debajo={porHorario && (
                  <div className="flex flex-col gap-2">
                    {turnos.map(t => (
                      <div key={t.clave} className="flex flex-col gap-2 rounded-[12px] border border-borde p-3">
                        <div className="flex items-center gap-2">
                          <input value={t.nombre} onChange={e => cambiarTurno(t.clave, { nombre: e.target.value })} maxLength={30} placeholder="Nombre del turno" aria-label="Nombre del turno" className={cn(campo, 'h-9 flex-1 font-semibold')} />
                          <input type="time" value={t.desde} onChange={e => cambiarTurno(t.clave, { desde: e.target.value })} aria-label="Desde" className={cn(campo, 'h-9 w-[104px] font-mono')} />
                          <span className="text-[12.5px] text-texto-2">a</span>
                          <input type="time" value={t.hasta} onChange={e => cambiarTurno(t.clave, { hasta: e.target.value })} aria-label="Hasta" className={cn(campo, 'h-9 w-[104px] font-mono')} />
                          <button type="button" aria-label={`Sacar el turno ${t.nombre}`} onClick={() => setTurnos(l => l.filter(x => x.clave !== t.clave))}
                            className="flex h-8 w-8 items-center justify-center rounded-control text-texto-3 hover:bg-superficie-suave hover:text-texto"><X size={15} /></button>
                        </div>
                        <div className="flex flex-wrap items-center gap-1">
                          {DIAS_SEMANA.map(([d, n]) => (
                            <Chip key={d} activo={t.dias.includes(d)} onClick={() => cambiarTurno(t.clave, { dias: t.dias.includes(d) ? t.dias.filter(x => x !== d) : [...t.dias, d] })}>{n}</Chip>
                          ))}
                          <span className="ml-1 text-[12px] text-texto-2">{limpiarHorario(t) ? textoTurno(t) : 'Elegí los días y el horario'}{t.hasta < t.desde && limpiarHorario(t) ? ' (cruza la medianoche)' : ''}</span>
                        </div>
                      </div>
                    ))}
                    <button type="button" disabled={turnos.length >= 8} onClick={agregarTurno} className="flex items-center gap-1 self-start text-[13px] font-semibold text-acento-texto hover:underline disabled:opacity-40">
                      <Plus size={14} aria-hidden="true" />Agregar turno
                    </button>
                  </div>
                )}>
                <Interruptor activo={porHorario} etiqueta="Carta por horario" onCambiar={v => { setPorHorario(v); if (v && !turnos.length) agregarTurno() }} />
              </Fila>
              <Fila titulo="Dejar ver la carta fuera de horario" ayuda="Se ve pero no se puede pedir. Apagado, muestra solo «Cerrado» y el horario.">
                <Interruptor activo={c.ver_fuera_horario} etiqueta="Dejar ver la carta fuera de horario" onCambiar={v => poner('ver_fuera_horario', v)} />
              </Fila>
            </Tarjeta>
          </div>
        </div>

        {/* ── Columna 2 ── */}
        <div className="flex min-w-0 flex-col gap-[18px]">
          <div data-ayuda="carta-pedidos">
            <Tarjeta titulo="Pedidos desde la mesa">
              <Fila primera titulo="Se puede pedir desde la mesa" ayuda="Apagado, la carta del QR es solo para mirar y piden al mozo.">
                <Interruptor activo={c.pedidos.activo} etiqueta="Se puede pedir desde la mesa" onCambiar={v => poner('pedidos', { ...c.pedidos, activo: v })} />
              </Fila>
              <div className={cn('flex flex-col transition-opacity', !c.pedidos.activo && 'pointer-events-none opacity-40')}>
                <div className="flex flex-col gap-2 border-t border-borde py-3.5">
                  <b className="text-[14px]">Antes de ir a la cocina</b>
                  <Segmentos<'mozo' | 'directo'> opciones={[['mozo', 'El mozo confirma'], ['directo', 'Va directo a la cocina']]} valor={c.pedidos.mozo_confirma ? 'mozo' : 'directo'}
                    onCambiar={v => poner('pedidos', { ...c.pedidos, mozo_confirma: v === 'mozo' })} />
                  <span className="text-[12.5px] text-texto-2">{c.pedidos.mozo_confirma ? 'El pedido le llega al mozo en el celular o la caja; cuando lo confirma, sale la comanda.' : 'Sale la comanda apenas la mesa envía. El mozo igual ve todo lo que se pidió.'}</span>
                </div>
                <Fila titulo="Pedir en rondas" ayuda="Cada vez que la mesa envía, empieza un pedido nuevo. Todo suma a la misma cuenta y se ve quién pidió cada cosa." debajo={fijo}>
                  <Interruptor activo etiqueta="Pedir en rondas" disabled onCambiar={() => {}} />
                </Fila>
                <Fila titulo="Observaciones" ayuda="Por plato («Sin sal», «cortado en tiras»: le llega a la cocina) y para toda la mesa («Traigan todo junto»: le llega al mozo).">
                  <Interruptor activo={c.pedidos.observaciones} etiqueta="Observaciones" onCambiar={v => poner('pedidos', { ...c.pedidos, observaciones: v })} />
                </Fila>
                <Fila titulo="Sugerencias del día" ayuda="Arriba de la carta. Las elegís cada día desde Gastronomía → Carta.">
                  <Interruptor activo={c.pedidos.sugerencias} etiqueta="Sugerencias del día" onCambiar={v => poner('pedidos', { ...c.pedidos, sugerencias: v })} />
                </Fila>
                <Fila titulo="Botón «Otra igual para mí»" ayuda="En el pedido de la mesa, para repetir algo que ya se pidió con un toque.">
                  <Interruptor activo={c.pedidos.otra_igual} etiqueta="Otra igual para mí" onCambiar={v => poner('pedidos', { ...c.pedidos, otra_igual: v })} />
                </Fila>
                <Fila titulo="Filtros por dieta" ayuda="Sin TACC, veggie y sin lactosa. Usa las etiquetas que le ponés a cada plato en su ficha.">
                  <Interruptor activo={c.pedidos.dietas} etiqueta="Filtros por dieta" onCambiar={v => poner('pedidos', { ...c.pedidos, dietas: v })} />
                </Fila>
                <Fila titulo="Carta en inglés" ayuda="Aparece el botón ES / EN. Los nombres en inglés los cargás vos en Gastronomía → Carta; los platos sin traducir se ven en castellano.">
                  <Interruptor activo={c.pedidos.ingles} etiqueta="Carta en inglés" onCambiar={v => poner('pedidos', { ...c.pedidos, ingles: v })} />
                </Fila>
              </div>
            </Tarjeta>
          </div>

          <div data-ayuda="carta-demoras">
            <Tarjeta titulo="Avisos de demora">
              <Fila primera titulo="Marcar en rojo lo que se demora" ayuda="En El salón y en Pedidos de la carta, con un número rojo arriba de la lista."
                debajo={avisosDemora && (
                  <div className="flex flex-col gap-2 text-[13px] text-texto-2">
                    <span className="flex items-center justify-between gap-2">Una ronda espera que la confirmen más de {selector(c.demoras.ronda_min, v => poner('demoras', { ...c.demoras, ronda_min: v }), MINUTOS_RONDA, 'Minutos de una ronda sin confirmar')}</span>
                    <span className="flex items-center justify-between gap-2">Un plato está en la cocina más de {selector(c.demoras.cocina_min, v => poner('demoras', { ...c.demoras, cocina_min: v }), MINUTOS_COCINA, 'Minutos de un plato en la cocina')}</span>
                  </div>
                )}>
                <Interruptor activo={avisosDemora} etiqueta="Marcar en rojo lo que se demora" onCambiar={setAvisosDemora} />
              </Fila>
            </Tarjeta>
          </div>

          <div data-ayuda="carta-mozo">
            <Tarjeta titulo="Llamar al mozo">
              <Fila primera titulo="Botón «Llamar al mozo»" ayuda="Le avisa a la caja con un cartel, un sonido y la mesa marcada en el plano."
                debajo={c.mozo.activo && (
                  <div className="flex flex-col gap-3">
                    <div className="flex flex-col gap-2">
                      <b className="text-[13.5px]">A quién le llega el aviso</b>
                      <Segmentos<'mesa' | 'cualquiera'> opciones={[['mesa', 'Al mozo de la mesa'], ['cualquiera', 'A cualquiera disponible']]} valor={c.mozo.a_quien}
                        onCambiar={v => poner('mozo', { ...c.mozo, a_quien: v })} />
                      <span className="text-[12.5px] text-texto-2">{c.mozo.a_quien === 'mesa' ? 'Cada mesa tiene su mozo (se asigna al abrirla). Desde la caja igual podés mandar a cualquiera disponible.' : 'Le llega a todos los mozos del turno y va el primero que lo toma. Las mesas no tienen mozo fijo.'}</span>
                    </div>
                    <div className="flex flex-col gap-2">
                      <b className="text-[13.5px]">Para qué pueden llamar</b>
                      <div className="flex flex-wrap gap-1.5">
                        {motivos.map(m => {
                          const on = c.mozo.motivos.includes(m)
                          return (
                            <button key={m} type="button" aria-pressed={on} onClick={() => alternarMotivo(m)} disabled={!on && c.mozo.motivos.length >= 8}
                              className={cn('min-h-9 rounded-pastilla px-3.5 text-[13px] font-semibold disabled:opacity-40',
                                on ? 'border border-texto bg-texto text-superficie' : 'border border-dashed border-borde-fuerte bg-superficie text-texto-3 line-through')}>{m}</button>
                          )
                        })}
                        {motivoNuevo === null ? (
                          <button type="button" onClick={() => setMotivoNuevo('')} disabled={c.mozo.motivos.length >= 8}
                            className="min-h-9 rounded-pastilla border border-borde-fuerte bg-superficie px-3.5 text-[13px] font-semibold text-acento-texto disabled:opacity-40">+ motivo</button>
                        ) : (
                          <input autoFocus value={motivoNuevo} maxLength={40} placeholder="Hielo, la cuenta…" aria-label="Motivo nuevo"
                            onChange={e => setMotivoNuevo(e.target.value)} onBlur={sumarMotivo}
                            onKeyDown={e => { if (e.key === 'Enter') sumarMotivo(); if (e.key === 'Escape') setMotivoNuevo(null) }}
                            className={cn(campo, 'h-9 w-[180px] rounded-pastilla')} />
                        )}
                      </div>
                      <span className="text-[12.5px] text-texto-2">Tocá para sacar o poner un motivo. Tiene que quedar al menos uno (hasta 8).</span>
                    </div>
                  </div>
                )}>
                <Interruptor activo={c.mozo.activo} etiqueta="Botón Llamar al mozo" onCambiar={v => poner('mozo', { ...c.mozo, activo: v })} />
              </Fila>
            </Tarjeta>
          </div>

          <div data-ayuda="carta-llevar">
            <Tarjeta titulo="Para llevar" ayuda="Desde el QR general, la vidriera o redes.">
              <Fila primera titulo="Pedir para llevar" ayuda="El cliente paga antes con Mercado Pago y retira en el local."
                debajo={(c.llevar.activo && mp && (
                  <span className="flex items-center justify-between gap-2 text-[13px] text-texto-2">Listo en — lo que le decimos al cliente al pedir {selector(c.llevar.minutos, v => poner('llevar', { ...c.llevar, minutos: v }), MINUTOS_LLEVAR, 'Minutos hasta que está listo')}</span>
                )) || avisoMp}>
                <Interruptor activo={c.llevar.activo && mp} disabled={!mp} etiqueta="Pedir para llevar" onCambiar={v => poner('llevar', { ...c.llevar, activo: v })} />
              </Fila>
            </Tarjeta>
          </div>
        </div>

        {/* ── Columna 3 ── */}
        <div className="flex min-w-0 flex-col gap-[18px]">
          <div data-ayuda="carta-cuenta">
            <Tarjeta titulo="La cuenta" ayuda="Qué puede hacer el cliente cuando pide la cuenta desde el celular.">
              <Fila primera titulo="Pedir la cuenta desde el celular" ayuda="Apagado, el botón solo le avisa al mozo que lleve la cuenta.">
                <Interruptor activo={c.cuenta.activa} etiqueta="Pedir la cuenta desde el celular" onCambiar={v => cuenta('activa', v)} />
              </Fila>
              <div className={cn('flex flex-col transition-opacity', !c.cuenta.activa && 'pointer-events-none opacity-40')}>
                <Subtitulo>Cómo la pueden dividir</Subtitulo>
                <span className="text-[12.5px] text-texto-2">Apagá las que no quieras. «De entrada» es la que aparece marcada.</span>
                {DIVISIONES.map(d => {
                  const on = c.cuenta.modos[d.id], esDef = on && c.cuenta.de_entrada === d.id
                  return (
                    <div key={d.id} className={cn('flex items-center gap-2.5 border-t border-borde py-3 first-of-type:border-0', !on && 'opacity-55')}>
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5"><b className="text-[14px]">{d.nombre}</b><span className="text-[12.5px] text-texto-2">{d.ayuda}</span></span>
                      <button type="button" aria-pressed={esDef} onClick={() => on && cuenta('de_entrada', d.id)}
                        className={cn('min-h-8 shrink-0 rounded-pastilla border px-2.5 text-[12px] font-semibold', !on && 'invisible',
                          esDef ? 'border-acento/40 bg-acento-suave text-acento-texto' : 'border-borde bg-superficie text-texto-2')}>{esDef ? '✓ De entrada' : 'De entrada'}</button>
                      <Interruptor activo={on} etiqueta={d.nombre} onCambiar={() => alternarDivision(d.id)} />
                    </div>
                  )
                })}
                {avisoUna && <span role="status" className="text-[12.5px] text-alerta">Tiene que quedar al menos una forma de pagar.</span>}

                <Subtitulo>Propina</Subtitulo>
                <Fila primera titulo="Ofrecer propina" ayuda="Apagado, no aparece el paso de propina."
                  debajo={propinaOn && (
                    <div className="flex flex-col gap-2.5">
                      <span className="text-[12.5px] text-texto-2">Opciones · tocá para sacar o poner</span>
                      <div className="flex flex-wrap gap-1.5">
                        {PROPINAS.map(p => {
                          const on = propinaElegida.opciones.includes(p)
                          return (
                            <button key={p} type="button" aria-pressed={on} onClick={() => alternarPropina(p)}
                              className={cn('min-h-9 rounded-pastilla px-3.5 text-[13px] font-semibold',
                                on ? 'border border-texto bg-texto text-superficie' : 'border border-dashed border-borde-fuerte bg-superficie text-texto-3 line-through')}>{p ? `${p} %` : 'Sin propina'}</button>
                          )
                        })}
                      </div>
                      <span className="flex items-center justify-between gap-2 text-[13px] text-texto-2">
                        Sugerida (aparece marcada)
                        <select value={sugerida ?? ''} onChange={e => cuenta('propina', { ...c.cuenta.propina, sugerida: e.target.value ? Number(e.target.value) : null })}
                          aria-label="Propina sugerida" className={cn(campo, 'w-[110px] shrink-0')}>
                          <option value="">Ninguna</option>
                          {conPropinaMayor.map(p => <option key={p} value={p}>{p} %</option>)}
                        </select>
                      </span>
                      <div className="flex flex-col gap-1.5">
                        <span className="text-[13px] text-texto-2">La propina va</span>
                        <Segmentos<'mozo' | 'turno'> opciones={[['mozo', 'Al mozo de la mesa'], ['turno', 'Se reparte en el turno']]} valor={c.cuenta.propina.destino}
                          onCambiar={v => cuenta('propina', { ...c.cuenta.propina, destino: v })} />
                      </div>
                    </div>
                  )}>
                  <Interruptor activo={propinaOn} etiqueta="Ofrecer propina" onCambiar={setPropinaOn} />
                </Fila>
                <Fila titulo="Permitir otro monto de propina" ayuda="El cliente escribe cuánto deja.">
                  <Interruptor activo={propinaOn && propinaElegida.otro} disabled={!propinaOn} etiqueta="Permitir otro monto de propina" onCambiar={v => setPropinaElegida(x => ({ ...x, otro: v }))} />
                </Fila>

                <Subtitulo>Cómo se paga</Subtitulo>
                <Fila primera titulo="Mercado Pago desde el celular" ayuda="Se acredita en tu cuenta y la venta entra sola a la caja." debajo={avisoMp}>
                  <Interruptor activo={c.cuenta.pagos.mp && mp} disabled={!mp} etiqueta="Mercado Pago desde el celular" onCambiar={v => cuenta('pagos', { ...c.cuenta.pagos, mp: v })} />
                </Fila>
                <Fila titulo="«Prefiero pagar en la mesa»" ayuda="Le avisa al mozo que lleve la cuenta, el posnet o el QR.">
                  <Interruptor activo={c.cuenta.pagos.mesa} etiqueta="Prefiero pagar en la mesa" onCambiar={v => cuenta('pagos', { ...c.cuenta.pagos, mesa: v })} />
                </Fila>
                <Fila titulo="Liberar la mesa sola al pagar todo" ayuda="La mesa pasa a «Por limpiar» en el plano.">
                  <Interruptor activo={c.cuenta.liberar_sola} etiqueta="Liberar la mesa sola al pagar todo" onCambiar={v => cuenta('liberar_sola', v)} />
                </Fila>
                <Fila titulo="Pedir una reseña en Google al pagar" ayuda="En «¡Mesa pagada!» aparece el botón para dejar la reseña. Se le muestra a todos, les haya gustado o no."
                  debajo={resenaOn && (
                    <label className="flex flex-col gap-1.5 text-[12.5px] text-texto-2">
                      Link de tu ficha de Google
                      <input value={resena} onChange={e => setResena(e.target.value)} placeholder="https://g.page/r/…/review" maxLength={300} className={cn(campo, 'h-9 font-mono text-[13px]')} />
                    </label>
                  )}>
                  <Interruptor activo={resenaOn} etiqueta="Pedir una reseña en Google al pagar" onCambiar={setResenaOn} />
                </Fila>
              </div>
            </Tarjeta>
          </div>

          <div data-ayuda="carta-vista">
            <Tarjeta titulo="Así lo ve el cliente">
              <div className="mx-auto flex w-full max-w-[300px] flex-col gap-2.5 rounded-[22px] border border-borde bg-fondo p-4">
                <b className="text-[15px]">La cuenta · Mesa 7</b>
                {!c.cuenta.activa ? <span className="text-[12.5px] text-texto-2">Solo el botón «Pedir la cuenta»: le avisa al mozo.</span> : (
                  <>
                    <span className="text-[12.5px] text-texto-2">¿Cómo pagan?</span>
                    <div className="flex flex-col overflow-hidden rounded-[12px] border border-borde bg-superficie">
                      {DIVISIONES.filter(d => c.cuenta.modos[d.id]).map((d, i) => {
                        const def = c.cuenta.de_entrada === d.id
                        return (
                          <span key={d.id} className={cn('flex min-h-10 items-center gap-2.5 px-3 text-[13.5px]', i > 0 && 'border-t border-borde', def ? 'font-semibold' : 'font-medium')}>
                            <span className={cn('flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-pastilla border-2', def ? 'border-acento' : 'border-borde-fuerte')}>
                              {def && <span className="h-2 w-2 rounded-pastilla bg-acento" />}
                            </span>{d.nombre}
                          </span>
                        )
                      })}
                    </div>
                    <span className="text-[12.5px] text-texto-2">
                      {!propinaOn ? 'Sin paso de propina.' : `Propina: ${propinaElegida.opciones.map(o => (o ? `${o} %` : 'Sin propina')).join(' · ')}${propinaElegida.otro ? ' · Otro monto' : ''}${sugerida ? ` (sugerida ${sugerida} %)` : ''}.`}
                    </span>
                    <div className="flex flex-col gap-1.5">
                      {c.cuenta.pagos.mp && mp && <span className="rounded-[10px] bg-texto px-3 py-2 text-center text-[13px] font-semibold text-superficie">Pagar con Mercado Pago</span>}
                      {c.cuenta.pagos.mesa && <span className="rounded-[10px] border border-borde-fuerte bg-superficie px-3 py-2 text-center text-[13px] font-semibold">Prefiero pagar en la mesa</span>}
                    </div>
                  </>
                )}
              </div>
            </Tarjeta>
          </div>
        </div>
      </fieldset>

      <div className="flex items-center justify-end gap-3">
        <span className="text-[12.5px] text-texto-2">{activa ? 'Al guardar se publica todo de nuevo.' : 'Tu carta no está publicada.'}</span>
        <Boton principal disabled={bloqueado || guardando || !!sinConexion} onClick={() => void guardar()}>{guardando ? 'Guardando…' : 'Guardar'}</Boton>
      </div>

      {qrGeneral && url && <ModalQrGeneral url={url} marca={marca} onCerrar={() => setQrGeneral(false)} />}
      {qrMesas && <ModalQrMesas marca={marca} salonInicial={qrMesas} onCerrar={() => setQrMesas(null)} />}
      {ventana && <VentanaQrMesas marca={marca} onCerrar={() => { setVentana(false); void leerPlano().then(setPlano).catch(() => {}) }} />}
      {portada && (
        <AjustarImagen tipo="portada" archivo={portada}
          actuales={{ portada: local?.carta_portada_url ?? ficha?.portada_url ?? null, logo: ficha?.logo_url ?? null, equipo: null, nombre: marca.nombre, color: marca.color }}
          onCancelar={() => setPortada(null)} onGuardar={guardarPortada} />
      )}
    </div>
  )
}
