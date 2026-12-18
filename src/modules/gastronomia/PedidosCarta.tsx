import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, MoreHorizontal, Printer } from 'lucide-react'
import { cn } from '../../lib/utils'
import { formatearPesos } from '../../lib/dinero'
import { toast } from '../../store/toastStore'
import { useEdicion } from '../../lib/permisos'
import { leerPlano, type Plano } from '../../lib/gastronomia/plano'
import { avisoComandas, estacionDePlato, nombreEstacion, textoOpcion, type ResultadoComandas } from '../../lib/gastronomia/comandas'
import {
  FOTO_VACIA, cambiarRonda, confirmarRonda, confirmarServida, contexto, cosasDe, cuentaDeSesion, demoradas, haceCuanto, horaCorta, leerFoto, listaNombres, mensajeSalon,
  mirarSalon, nombreComensal, rechazarRonda, reimprimirRonda, rondaServida, sinListo, textoSectores, traerSalon, useSalon,
  type EstadoRonda, type Foto, type ItemRonda, type RondaCarta,
} from '../../lib/gastronomia/salon'
import { Boton, Dialogo, campo, etiqueta } from '../../components/ui/kit'
import { inicial, useCabecera } from './comun'

// Gastronomía → Pedidos de la carta (55, PedidosCarta.dc.html): las rondas que mandan las mesas.
// A la izquierda, los filtros (Por confirmar, En la cocina, Servidas, Rechazadas) y las rondas; a la
// derecha, el detalle por persona con los botones: confirmar (sale la comanda), cambiar cantidades,
// rechazar con un motivo, o —en la cocina— reimprimir la comanda y, en «Más», marcarla servida (61: pregunta
// siempre; no queda al lado de los otros botones para no tocarla sin querer).

const FILTROS: { id: EstadoRonda; nombre: string; vacio: string }[] = [
  { id: 'enviada', nombre: 'Por confirmar', vacio: 'No hay nada por confirmar. Cuando una mesa envíe una ronda, aparece acá con un sonido.' },
  { id: 'en_cocina', nombre: 'En la cocina', vacio: 'No hay rondas en la cocina.' },
  { id: 'servida', nombre: 'Servidas', vacio: 'Todavía no se sirvió ninguna ronda hoy.' },
  { id: 'rechazada', nombre: 'Rechazadas', vacio: 'No se rechazó ninguna ronda hoy.' },
]
const MOTIVOS = ['Se terminó', 'La cocina está cerrada', 'Otro']
const caraEstilo = 'inline-flex shrink-0 items-center justify-center rounded-pastilla bg-superficie-suave font-bold text-texto'

export const PedidosCarta = ({ abrir, onVolver }: { abrir: string | null; onVolver?: () => void }) => {
  const version = useSalon(s => s.version)
  const config = useSalon(s => s.config)
  const cabecera = useCabecera()
  const [foto, setFoto] = useState<Foto>(FOTO_VACIA)
  const [plano, setPlano] = useState<Plano | null>(null)
  const [filtro, setFiltro] = useState<EstadoRonda>('enviada')
  const [sel, setSel] = useState<string | null>(abrir)
  const [ok, setOk] = useState<string | null>(null)
  const [, setTic] = useState(0)

  useEffect(() => mirarSalon(), [])
  useEffect(() => { const t = setInterval(() => setTic(x => x + 1), 15_000); return () => clearInterval(t) }, [])
  const leer = useCallback(async () => {
    const [f, p] = await Promise.all([leerFoto(), leerPlano().catch(() => null)])
    setFoto(f); setPlano(p)
  }, [])
  useEffect(() => { void leer().catch(e => console.error('pedidos de la carta', e)) }, [leer, version])
  // "Ver" desde El salón o Comandas en vivo: abre esa ronda en su filtro, una sola vez (al confirmar
  // sigue con la próxima, no con la misma en «En la cocina»).
  const abierta = useRef<string | null>(null)
  useEffect(() => {
    if (!abrir || abierta.current === abrir) return
    const r = foto.rondas.find(x => x.id === abrir)
    if (!r) return
    abierta.current = abrir
    setSel(abrir)
    setFiltro(r.estado)
  }, [abrir, foto.rondas])
  useEffect(() => { if (!ok) return; const t = setTimeout(() => setOk(null), 4_000); return () => clearTimeout(t) }, [ok])

  const ahora = Date.now()
  const dem = useMemo(() => demoradas(foto.rondas, config, foto.comandas, ahora), [foto.rondas, foto.comandas, config, ahora])
  const deFiltro = (e: EstadoRonda) => foto.rondas.filter(r => r.estado === e)
    .sort((a, b) => (e === 'enviada' ? (a.enviada_en ?? '').localeCompare(b.enviada_en ?? '') : (b.enviada_en ?? '').localeCompare(a.enviada_en ?? '')))
  const lista = deFiltro(filtro)
  const elegida = lista.find(r => r.id === sel) ?? lista[0] ?? null

  const despues = (titulo: string, r: ResultadoComandas | null, texto: string) => {
    const aviso = r ? avisoComandas(r) : null
    setOk(`${titulo} ${texto}${r?.impresas.length ? ` · salió la comanda en ${r.impresas.map(s => s.nombre).join(' y ')}` : ''}`)
    if (aviso) toast.info(`${aviso}.`)
    // Sigue con la próxima por confirmar.
    const quedan = deFiltro(filtro).filter(x => x.id !== elegida?.id)
    setSel(quedan[0]?.id ?? null)
  }

  return (
    <div className="flex flex-col gap-5" data-ayuda="pedidos-carta-pantalla">
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] text-texto-2">{cabecera}</span>
          <h2 className="text-[34px] font-semibold leading-none tracking-[-0.03em]">Pedidos de la <span className="text-acento">carta</span></h2>
        </div>
        {onVolver && <Boton onClick={onVolver}>Volver al salón</Boton>}
      </div>

      {!config.pedidos.mozo_confirma && (
        <div className="rounded-tarjeta border border-borde bg-superficie-suave px-4 py-2.5 text-[13px] text-texto-2">
          Las rondas van directo a la cocina: llegan «En la cocina» y la comanda sale sola, una vez, en la caja que publica la carta. Se cambia en Configuración → Carta QR.
        </div>
      )}

      <div className="grid items-start gap-[18px] lg:grid-cols-[360px_minmax(0,1fr)]">
        <div className="flex flex-col gap-3" data-ayuda="pedidos-carta-lista">
          <div className="grid grid-cols-2 gap-1 rounded-[12px] bg-superficie-suave p-1">
            {FILTROS.map(f => {
              const n = deFiltro(f.id).length
              return (
                <button key={f.id} type="button" aria-pressed={filtro === f.id} onClick={() => { setFiltro(f.id); setSel(null) }}
                  className={cn('min-h-10 rounded-[9px] px-1.5 text-[13px] font-semibold', filtro === f.id ? 'bg-superficie text-texto shadow-sm' : 'text-texto-2')}>
                  {f.nombre}{n ? ` · ${n}` : ''}
                </button>
              )
            })}
          </div>
          {lista.map(r => <TarjetaRonda key={r.id} ronda={r} foto={foto} plano={plano} on={r.id === elegida?.id} demora={dem.get(r.id)} onClick={() => setSel(r.id)} />)}
          {!lista.length && <div className="rounded-[16px] border-[1.5px] border-dashed border-borde-fuerte p-[22px] text-center text-[14px] leading-normal text-texto-2">{FILTROS.find(f => f.id === filtro)!.vacio}</div>}
        </div>

        {elegida && <DetalleRonda key={elegida.id} ronda={elegida} foto={foto} plano={plano} demora={dem.get(elegida.id)} ok={ok} onHecho={despues} />}
        {!elegida && ok && <div role="status" className="flex items-center gap-2.5 rounded-[12px] bg-ok-suave px-3.5 py-3 text-[13.5px] font-semibold text-ok"><Check size={18} aria-hidden="true" />{ok}</div>}
      </div>
    </div>
  )
}

const TarjetaRonda = ({ ronda: r, foto, plano, on, demora, onClick }: { ronda: RondaCarta; foto: Foto; plano: Plano | null; on: boolean; demora?: number; onClick: () => void }) => {
  const { sesion, salon } = contexto(foto, plano, r.sesion_id)
  const personas = [...new Set((r.mesa_items ?? []).filter(i => Number(i.cantidad) > 0).map(i => nombreComensal(sesion, i.comensal_id)))]
  const n = cosasDe(r)
  return (
    <button type="button" onClick={onClick} aria-pressed={on}
      className={cn('flex flex-col gap-2 rounded-[16px] bg-superficie p-4 text-left text-texto', on ? 'border-2 border-texto' : 'border border-borde')}>
      <span className="flex items-center gap-2.5">
        <b className="flex-1 text-[17px]">Mesa {sesion?.mesas?.numero ?? '?'} · Ronda {r.numero}</b>
        <span className={cn('shrink-0 rounded-pastilla px-2 py-0.5 text-[11.5px] font-bold',
          demora != null ? 'bg-error text-white' : r.estado === 'enviada' ? 'bg-acento-suave text-acento-texto' : r.estado === 'servida' ? 'bg-ok-suave text-ok' : r.estado === 'en_cocina' ? 'bg-superficie-suave text-info' : 'bg-error/10 text-error')}>
          {demora != null ? `Espera hace ${demora} min` : r.estado === 'enviada' ? haceCuanto(r.enviada_en) : FILTROS.find(f => f.id === r.estado)!.nombre}
        </span>
      </span>
      <span className="text-[13px] text-texto-2">{[salon, sesion?.mozo, `${n} ${n === 1 ? 'cosa' : 'cosas'}`].filter(Boolean).join(' · ')}</span>
      <span className="flex items-center gap-1.5">
        {personas.map(p => <span key={p} title={p} className={cn(caraEstilo, 'h-[26px] w-[26px] text-[10.5px]')}>{inicial(p)}</span>)}
        <span className="flex-1" />
        <b className="font-mono text-[14px]">{formatearPesos(r.mesa_items?.reduce((t, i) => t + Math.max(0, Number(i.precio) || 0) * Math.max(0, Number(i.cantidad) || 0), 0) ?? 0)}</b>
      </span>
    </button>
  )
}

/** 61: las acciones de la ronda que se usan poco. */
const MenuMas = ({ disabled, opciones }: { disabled?: boolean; opciones: { texto: string; onClick: () => void; disabled?: boolean }[] }) => {
  const [abierto, setAbierto] = useState(false)
  const caja = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!abierto) return
    const fuera = (e: MouseEvent) => { if (!caja.current?.contains(e.target as Node)) setAbierto(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAbierto(false) }
    window.addEventListener('mousedown', fuera); window.addEventListener('keydown', esc)
    return () => { window.removeEventListener('mousedown', fuera); window.removeEventListener('keydown', esc) }
  }, [abierto])
  return (
    <span ref={caja} className="relative">
      <Boton className="min-h-[52px]" disabled={disabled} aria-haspopup="menu" aria-expanded={abierto} onClick={() => setAbierto(a => !a)}><MoreHorizontal size={16} aria-hidden="true" />Más</Boton>
      {abierto && (
        <span role="menu" className="absolute bottom-full left-0 z-10 mb-1.5 flex min-w-[220px] flex-col rounded-tarjeta border border-borde bg-superficie p-1 shadow-lg">
          {opciones.map(o => (
            <button key={o.texto} type="button" role="menuitem" disabled={o.disabled} onClick={() => { setAbierto(false); o.onClick() }}
              className="flex min-h-10 items-center rounded-control px-3 text-left text-[13.5px] hover:bg-superficie-suave disabled:opacity-40">{o.texto}</button>
          ))}
        </span>
      )}
    </span>
  )
}

const DetalleRonda = ({ ronda: r, foto, plano, demora, ok, onHecho }: {
  ronda: RondaCarta; foto: Foto; plano: Plano | null; demora?: number; ok: string | null
  onHecho: (titulo: string, res: ResultadoComandas | null, texto: string) => void
}) => {
  const ed = useEdicion('gastronomia')
  const estaciones = useSalon(s => s.config.estaciones)
  const { sesion, salon } = contexto(foto, plano, r.sesion_id)
  const [modo, setModo] = useState<'ver' | 'cambiar' | 'rechazar' | 'servir'>('ver')
  const [cant, setCant] = useState<Map<number, number>>(new Map())
  const [mensaje, setMensaje] = useState('')
  const [motivo, setMotivo] = useState(MOTIVOS[0])
  const [libre, setLibre] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const titulo = `Mesa ${sesion?.mesas?.numero ?? '?'} · Ronda ${r.numero}`
  const q = (i: ItemRonda) => (modo === 'cambiar' ? cant.get(i.id) ?? Number(i.cantidad) : Number(i.cantidad))
  const items = (r.mesa_items ?? []).filter(i => modo === 'cambiar' || Number(i.cantidad) > 0 || i.pedida)
  const total = items.reduce((t, i) => t + Math.max(0, Number(i.precio) || 0) * Math.max(0, q(i)), 0)
  const cuentaMesa = sesion ? cuentaDeSesion(foto.rondas.filter(x => x.sesion_id === sesion.id), foto.pagos.filter(p => p.sesion_id === sesion.id)).total : 0
  const porPersona = new Map<string, ItemRonda[]>()
  for (const i of items) { const n = nombreComensal(sesion, i.comensal_id); porPersona.set(n, [...(porPersona.get(n) ?? []), i]) }
  const cambios = modo === 'cambiar' ? new Map([...cant].filter(([id, v]) => v !== Number(r.mesa_items?.find(i => i.id === id)?.cantidad))) : new Map<number, number>()
  const info = [salon, sesion?.mozo, `enviada ${horaCorta(r.enviada_en)}`, demora != null ? `espera hace ${demora} min` : haceCuanto(r.enviada_en)].filter(Boolean).join(' · ')

  const correr = async (f: () => Promise<void>) => {
    setOcupado(true)
    try { await f() } catch (e) { toast.error(mensajeSalon(e)); void traerSalon() } finally { setOcupado(false) }
  }
  const confirmar = () => correr(async () => onHecho(titulo, await confirmarRonda(r), 'confirmada'))
  const conCambios = () => correr(async () => {
    if (![...(r.mesa_items ?? [])].some(i => q(i) > 0)) { toast.error('Quedó todo en 0: para no hacer nada, usá «No se puede».'); return }
    onHecho(titulo, await cambiarRonda(r, cant, mensaje), 'confirmada con cambios')
  })
  const rechazar = () => correr(async () => {
    const m = motivo === 'Otro' ? libre.trim() : `${motivo}${libre.trim() ? `: ${libre.trim()}` : ''}`
    if (!m) { toast.error('Escribí por qué no se puede.'); return }
    await rechazarRonda(r, m)
    onHecho(titulo, null, 'rechazada · le avisamos a la mesa')
  })
  const faltan = sinListo(r, foto.comandas).map(u => nombreEstacion(u, estaciones))
  const servida = () => correr(async () => { await rondaServida(r, sesion?.mesas?.numero ?? '?', faltan); onHecho(titulo, null, 'en la mesa') })
  const reimprimir = () => correr(async () => {
    const res = await reimprimirRonda(r)
    const aviso = avisoComandas(res)
    if (aviso) toast.info(`${aviso}.`)
    else if (res.impresas.length) toast.success(`Comanda reimpresa en ${res.impresas.map(s => s.nombre).join(' y ')}`)
  })

  return (
    <div className="flex flex-col gap-[18px] rounded-[18px] border border-borde bg-superficie p-6" data-ayuda="pedidos-carta-detalle">
      {ok && <div role="status" className="flex items-center gap-2.5 rounded-[12px] bg-ok-suave px-3.5 py-3 text-[13.5px] font-semibold text-ok animate-fade-slide-down"><Check size={18} aria-hidden="true" />{ok}</div>}
      <div className="flex items-start gap-4">
        <span className="flex flex-1 flex-col gap-1">
          <b className="text-[30px] font-semibold leading-none tracking-[-0.02em]">{titulo}</b>
          <span className={cn('text-[13.5px]', demora != null ? 'text-error' : 'text-texto-2')}>{info}</span>
        </span>
        <span className="flex flex-col items-end gap-0.5">
          <span className="text-[12.5px] text-texto-2">Esta ronda</span>
          <b className="font-mono text-[22px]">{formatearPesos(total)}</b>
          <span className="text-[12.5px] text-texto-2">Cuenta de la mesa {formatearPesos(cuentaMesa)}</span>
        </span>
      </div>
      {r.observaciones && <div className="flex gap-2.5 rounded-[12px] bg-alerta-suave px-3.5 py-3 text-[13.5px]"><b className="whitespace-nowrap">Para toda la mesa:</b><span>«{r.observaciones}»</span></div>}
      {r.mensaje && <div className="rounded-[12px] bg-superficie-suave px-3.5 py-3 text-[13.5px]"><b>Lo cambió el mozo:</b> «{r.mensaje}»</div>}
      {r.estado === 'rechazada' && r.motivo && <div className="rounded-[12px] bg-error/10 px-3.5 py-3 text-[13.5px] text-error"><b>Rechazada:</b> {r.motivo}</div>}

      <div className="flex flex-col overflow-hidden rounded-[14px] border border-borde">
        {[...porPersona].map(([nombre, l], gi) => {
          const c = l.reduce((t, i) => t + Math.max(0, q(i)), 0)
          return (
            <div key={nombre} className={cn(gi > 0 && 'border-t border-borde')}>
              <div className="flex items-center gap-2.5 bg-fondo px-4 py-3">
                <span className={cn(caraEstilo, 'h-[30px] w-[30px] text-[12px]')}>{inicial(nombre)}</span>
                <b className="flex-1 text-[15px]">{nombre === 'La mesa' ? 'Para la mesa' : `Pidió ${nombre}`}</b>
                <span className="text-[13px] text-texto-2">{c} {c === 1 ? 'cosa' : 'cosas'}</span>
                <b className="font-mono text-[14px]">{formatearPesos(l.reduce((t, i) => t + Math.max(0, Number(i.precio) || 0) * Math.max(0, q(i)), 0))}</b>
              </div>
              {l.map(i => {
                const n = q(i)
                const original = Number(i.cantidad)
                const cambiadoAhora = modo === 'cambiar' && n !== original
                const cambiadoAntes = modo !== 'cambiar' && i.pedida != null && Number(i.pedida) !== original
                return (
                  <div key={i.id} className="flex items-start gap-3 border-t border-borde px-4 py-3">
                    {modo === 'cambiar' ? (
                      <span className="inline-flex h-9 shrink-0 items-center rounded-[10px] border border-borde-fuerte bg-superficie">
                        <button type="button" aria-label="Uno menos" onClick={() => setCant(m => new Map(m).set(i.id, Math.max(0, n - 1)))} className="h-[34px] w-[34px] text-[16px] font-bold">−</button>
                        <span className="min-w-[22px] text-center font-mono text-[14px] font-bold">{n}</span>
                        <button type="button" aria-label="Uno más" onClick={() => setCant(m => new Map(m).set(i.id, Math.min(99, n + 1)))} className="h-[34px] w-[34px] text-[16px] font-bold">+</button>
                      </span>
                    ) : <b className="w-7 shrink-0 font-mono text-[15px]">{n}×</b>}
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <b className={cn('text-[15px]', n === 0 && 'text-texto-3 line-through')}>{i.nombre}</b>
                      {cambiadoAhora && <span className="self-start rounded-[6px] bg-superficie-suave px-1.5 py-0.5 text-[11.5px] font-bold text-info">{n === 0 ? 'Se saca' : `Antes ${original}`}</span>}
                      {cambiadoAntes && <span className="self-start rounded-[6px] bg-superficie-suave px-1.5 py-0.5 text-[11.5px] font-bold text-info">Lo cambió el mozo · {original === 0 ? 'se sacó' : `antes ${i.pedida}`}</span>}
                      {!!i.opciones?.length && <span className="text-[13px] text-texto-2">{i.opciones.map(textoOpcion).join(' · ')}</span>}
                      {i.observacion && <span className="self-start rounded-[6px] bg-alerta-suave px-2 py-0.5 text-[12.5px] font-semibold">«{i.observacion}»</span>}
                    </span>
                    <span className={cn('shrink-0 rounded-[6px] px-2 py-0.5 text-[12px] font-bold', estacionDePlato(i.sector, estaciones) === 'cocina' ? 'bg-acento-suave text-acento-texto' : 'bg-superficie-suave text-info')}>{nombreEstacion(estacionDePlato(i.sector, estaciones), estaciones)}</span>
                    <b className="w-[86px] shrink-0 text-right font-mono text-[14px]">{formatearPesos(Math.max(0, Number(i.precio) || 0) * Math.max(0, n))}</b>
                  </div>
                )
              })}
            </div>
          )
        })}
      </div>

      {r.estado === 'enviada' && (
        <>
          <div className="flex items-center gap-2.5 text-[13px] text-texto-2" data-ayuda="pedidos-carta-comanda">
            <Printer size={16} aria-hidden="true" />
            <span>Al confirmar sale la comanda en: <b className="text-texto">{textoSectores(r, modo === 'cambiar' ? new Map([...(r.mesa_items ?? [])].map(i => [i.id, q(i)])) : undefined, estaciones) || '—'}</b>. La mesa lo ve como «En la cocina».</span>
          </div>

          {modo === 'rechazar' && (
            <div className="flex flex-col gap-2.5 rounded-[14px] bg-error/10 p-4">
              <b className="text-[14px] text-error">¿Por qué no se puede hacer? Se lo avisamos a la mesa.</b>
              <div className="flex flex-wrap gap-2">
                {MOTIVOS.map(m => (
                  <button key={m} type="button" aria-pressed={motivo === m} onClick={() => setMotivo(m)}
                    className={cn('min-h-9 rounded-pastilla border px-3 text-[13px] font-semibold', motivo === m ? 'border-error bg-error text-white' : 'border-error/30 bg-superficie text-texto')}>{m}</button>
                ))}
              </div>
              <label className={etiqueta}>{motivo === 'Otro' ? 'Contale a la mesa qué pasó' : 'Algo más (opcional)'}
                <input value={libre} onChange={e => setLibre(e.target.value.slice(0, 150))} placeholder="Ej.: no queda flan, les ofrecemos panqueque" className={campo} />
              </label>
              <div className="flex gap-2">
                <Boton peligro {...ed} disabled={ocupado || ed.disabled} onClick={() => void rechazar()}>Rechazar la ronda</Boton>
                <Boton onClick={() => setModo('ver')}>Volver</Boton>
              </div>
            </div>
          )}
          {modo === 'cambiar' && (
            <div className="flex flex-col gap-2.5 rounded-[14px] bg-superficie-suave p-4">
              <b className="text-[14px] text-info">Cambiá las cantidades. Lo que quede en 0 se saca de la ronda.</b>
              <label className={etiqueta}>Mensaje para la mesa (opcional)
                <input value={mensaje} onChange={e => setMensaje(e.target.value.slice(0, 200))} placeholder="Ej.: no queda flan, les ofrecemos panqueque" className={campo} />
              </label>
              <span className="text-[12.5px] leading-snug text-texto-2">La mesa ve el cambio en su pedido, marcado como «Lo cambió el mozo». Para sumar algo nuevo, cargalo en la mesa desde el punto de venta.</span>
              <div className="flex gap-2">
                <Boton principal {...ed} disabled={ocupado || ed.disabled || !cambios.size} onClick={() => void conCambios()}>Confirmar con los cambios</Boton>
                <Boton onClick={() => { setModo('ver'); setCant(new Map()); setMensaje('') }}>Cancelar</Boton>
              </div>
            </div>
          )}
          {modo === 'ver' && (
            <div className="grid grid-cols-[1fr_1fr_2fr] gap-2.5">
              <Boton className="min-h-[52px] text-error" {...ed} disabled={ocupado || ed.disabled} onClick={() => setModo('rechazar')}>No se puede</Boton>
              <Boton className="min-h-[52px]" {...ed} disabled={ocupado || ed.disabled} onClick={() => setModo('cambiar')}>Cambiar algo</Boton>
              <Boton principal className="min-h-[52px] text-[16px]" {...ed} disabled={ocupado || ed.disabled} onClick={() => void confirmar()}>Confirmar y mandar a la cocina</Boton>
            </div>
          )}
        </>
      )}

      {r.estado === 'en_cocina' && (
        <div className="flex flex-wrap gap-2.5" data-ayuda="pedidos-carta-mas">
          <Boton className="min-h-[52px]" disabled={ocupado} onClick={() => void reimprimir()}><Printer size={15} aria-hidden="true" />Reimprimir comanda</Boton>
          <MenuMas disabled={ocupado} opciones={[{ texto: 'Ya está en la mesa', disabled: ed.disabled, onClick: () => setModo('servir') }]} />
        </div>
      )}
      <Dialogo abierto={r.estado === 'en_cocina' && modo === 'servir'} titulo={titulo} onCerrar={() => setModo('ver')} acciones={<>
        <Boton onClick={() => setModo('ver')} disabled={ocupado}>Volver</Boton>
        <Boton principal {...ed} disabled={ocupado || ed.disabled} onClick={() => void servida()}>Sí, ya está</Boton>
      </>}>
        <div className="flex flex-col gap-2 text-[14px] leading-normal">
          <span>{confirmarServida(r.numero)}</span>
          {faltan.length > 0 && <span className="rounded-[12px] bg-alerta-suave px-3.5 py-2.5 text-[13px]">Todavía no tocaron Listo en {listaNombres(faltan)}. Si llegó solo una parte, tocá «En la mesa» en esa comanda, en Comandas en vivo.</span>}
        </div>
      </Dialogo>
    </div>
  )
}
