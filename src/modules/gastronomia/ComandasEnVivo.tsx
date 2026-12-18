import { useCallback, useEffect, useMemo, useState } from 'react'
import { Clock, Settings } from 'lucide-react'
import { cn } from '../../lib/utils'
import { tokens } from '../../lib/tokens'
import { toast } from '../../store/toastStore'
import { useNavigationStore } from '../../store/navigationStore'
import { puede, useEdicion } from '../../lib/permisos'
import { leerPlano, type Plano } from '../../lib/gastronomia/plano'
import { leerEstacionesPC, colorEstacion, type EstacionesPC } from '../../lib/gastronomia/estaciones'
import { textoOpcion } from '../../lib/gastronomia/comandas'
import type { EstacionCarta } from '../../lib/gastronomia/cartaOnline'
import {
  FOTO_VACIA, ahoraServidor, cosasDe, horaCorta, leerFoto, marcarComanda, mensajeSalon, mirarSalon, useSalon, type Foto, type RondaCarta,
} from '../../lib/gastronomia/salon'
import {
  inicioDelDia, mmss, ordenarTarjetas, platosDeEstacion, promediosDeHoy, relojComanda, relojConfirmar, segundosDesde, servidasRecien,
  type ComandaCarta, type Nivel, type Reloj,
} from '../../lib/gastronomia/cronometro'
import { Boton } from '../../components/ui/kit'
import { useCabecera } from './comun'

// Gastronomía → Comandas en vivo (58, ComandasEnVivo.dc.html): para la caja y los mozos (la cocina y la
// barra siguen con la comanda en papel). Arriba, los promedios de hoy por estación y "Del pedido a la
// mesa", y las rondas esperando que el mozo las confirme (tocar una abre Pedidos de la carta). Después,
// las pestañas: Todas (una columna por estación) y una por estación. Cada tarjeta es una ronda en una
// estación, con su reloj de la etapa (en la estación o lista para llevar) en verde, amarillo o rojo, y
// los botones Listo y En la mesa (responden al instante; se corrigen con lo que trae Supabase). Abajo,
// las últimas servidas de hoy. Un solo reloj de 1 s; todo cuenta con la hora del servidor.

const MAX_SERVIDAS = 5

export const ComandasEnVivo = ({ onVerRonda, onVerSalon }: { onVerRonda: (id: string) => void; onVerSalon?: () => void }) => {
  const version = useSalon(s => s.version)
  const config = useSalon(s => s.config)
  const activa = useSalon(s => s.activa)
  const error = useSalon(s => s.error)
  const enVivo = useSalon(s => s.timbre)
  const cabecera = useCabecera()
  const ed = useEdicion('gastronomia')
  const [foto, setFoto] = useState<Foto>(FOTO_VACIA)
  const [plano, setPlano] = useState<Plano | null>(null)
  const [pc, setPc] = useState<EstacionesPC | null>(null)
  const [vista, setVista] = useState<string>('todas')
  /** Lo tocado recién (Listo, En la mesa), hasta que se vuelve a leer la copia. */
  const [tocadas, setTocadas] = useState<Record<string, ComandaCarta>>({})
  const [, setTic] = useState(0)

  useEffect(() => mirarSalon(), [])
  useEffect(() => { const t = setInterval(() => setTic(x => x + 1), 1_000); return () => clearInterval(t) }, [])
  useEffect(() => { void leerEstacionesPC().then(setPc).catch(() => {}) }, [])
  const leer = useCallback(async () => {
    const [f, p] = await Promise.all([leerFoto(), leerPlano().catch(() => null)])
    setFoto(f); setPlano(p); setTocadas({})
  }, [])
  useEffect(() => { void leer().catch(e => console.error('comandas en vivo', e)) }, [leer, version])

  const ahora = ahoraServidor()
  const estaciones = config.estaciones
  const desde = inicioDelDia(ahora)
  const comandas = useMemo(() => foto.comandas.map(c => tocadas[c.id] ?? c), [foto.comandas, tocadas])
  const ronda = (id: string) => foto.rondas.find(r => r.id === id)
  const sesion = (id: string) => foto.sesiones.find(s => s.id === id)
  const salonDe = (uid: string | null | undefined) => plano?.salones.find(s => s.uid === uid)?.nombre ?? null
  const est = (uid: string) => estaciones.find(e => e.uid === uid) ?? estaciones[0]
  const color = (uid: string) => colorEstacion(uid, pc, estaciones)

  // Las tarjetas: solo en la estación o listas para llevar.
  const tarjetas = comandas.flatMap(c => {
    const reloj = relojComanda(c, config, ahora)
    return reloj && reloj.estacion ? [{ c, reloj, estacion: reloj.estacion }] : []
  })
  const deEstacion = (uid: string) => ordenarTarjetas(tarjetas.filter(t => t.estacion === uid))
  const vistaOk = vista === 'todas' || estaciones.some(e => e.uid === vista) ? vista : 'todas'

  const prom = promediosDeHoy(comandas, foto.rondas, estaciones, desde)
  const espera = foto.rondas.filter(r => r.estado === 'enviada').flatMap(r => {
    const reloj = relojConfirmar(r, config, ahora)
    return reloj ? [{ r, reloj }] : []
  }).sort((a, b) => b.reloj.seg - a.reloj.seg)
  const servidas = servidasRecien(foto.rondas, comandas, estaciones, desde, MAX_SERVIDAS)

  const marcar = async (c: ComandaCarta, que: 'listo' | 'servido') => {
    const t = new Date(ahoraServidor()).toISOString()
    setTocadas(x => ({ ...x, [c.id]: que === 'listo' ? { ...c, estado: 'listo', listo_en: t } : { ...c, estado: 'servido', servido_en: t, listo_en: c.listo_en ?? t } }))
    try { await marcarComanda(c, que) } catch (e) {
      setTocadas(x => { const n = { ...x }; delete n[c.id]; return n })
      toast.error(mensajeSalon(e))
    }
  }

  const infoRonda = (r: RondaCarta | undefined, sesionId: string) => {
    const s = sesion(sesionId)
    return { mesa: s?.mesas?.numero ?? '?', salon: salonDe(s?.mesas?.salon_uid), mozo: s?.mozo?.split(' ')[0] ?? null, numero: r?.numero ?? 0 }
  }

  const tarjeta = (t: { c: ComandaCarta; reloj: Reloj; estacion: string }) => {
    const { c, reloj } = t
    const e = est(t.estacion)
    const r = ronda(c.ronda_id)
    const i = infoRonda(r, c.sesion_id)
    const pc3 = tokens.cronometro[reloj.nivel]
    const listo = reloj.etapa === 'listo'
    const aviso = reloj.nivel === 2
      ? (listo ? 'Está listo hace rato: llevalo a la mesa' : `Pasó los ${e.rojo} min de ${e.nombre.toLowerCase()}: avisale a la mesa`)
      : reloj.nivel === 1 ? 'Se está por demorar' : null
    const pidieron = segundosDesde(c.pedida_en ?? r?.enviada_en, ahora)
    return (
      <div key={c.id} className={cn('flex flex-col gap-3 rounded-[16px] bg-superficie p-4', !reloj.nivel && 'border border-borde')}
        style={reloj.nivel ? { border: `2px solid ${pc3.borde}` } : undefined}>
        <div className="flex flex-col gap-0.5">
          <b className="text-[17px]">Mesa {i.mesa} · Ronda {i.numero}</b>
          <span className="text-[12.5px] text-texto-2">{[i.salon, i.mozo, `pidieron hace ${mmss(pidieron)}`].filter(Boolean).join(' · ')}</span>
        </div>
        <div className="flex items-center justify-between gap-2.5 rounded-[12px] px-3.5 py-3 transition-colors duration-300" style={{ background: pc3.fondo, color: pc3.texto }}>
          <span className="flex flex-col gap-0.5">
            <span className="text-[12px] font-bold uppercase tracking-[0.06em] opacity-85">{listo ? 'Para llevar a la mesa' : enLa(e)}</span>
            <span className="text-[12px] opacity-85">{listo ? 'desde que está listo' : 'desde que salió la comanda'}</span>
          </span>
          <b className="font-mono text-[38px] font-bold leading-none tracking-[-0.02em]" aria-label={`${mmss(reloj.seg)} en esta etapa`}>{mmss(reloj.seg)}</b>
        </div>
        {aviso && <span className={cn('text-[12.5px] font-semibold', reloj.nivel === 2 ? 'text-error' : 'text-alerta')}>{aviso}</span>}
        <div className="flex flex-col gap-2">
          {platosDeEstacion(r, t.estacion, estaciones).map(p => (
            <div key={p.id} className="flex gap-2.5">
              <b className="w-6 shrink-0 font-mono text-[15px]">{Number(p.cantidad)}×</b>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <b className="text-[14.5px]">{p.nombre}</b>
                {!!p.opciones?.length && <span className="text-[12.5px] text-texto-2">{p.opciones.map(textoOpcion).join(' · ')}</span>}
                {p.observacion?.trim() && <span className="self-start rounded-[6px] bg-alerta-suave px-2 py-0.5 text-[12px] font-semibold text-alerta">«{p.observacion.trim()}»</span>}
              </span>
            </div>
          ))}
          {!r && <span className="text-[12.5px] text-texto-2">Trayendo los platos…</span>}
        </div>
        <div className="flex gap-2">
          {!listo && <Boton principal {...ed} disabled={ed.disabled} className="h-[46px] flex-1 text-[15px]" onClick={() => void marcar(c, 'listo')}>Listo</Boton>}
          <Boton {...ed} disabled={ed.disabled} onClick={() => void marcar(c, 'servido')}
            className={cn('h-[46px] flex-1 text-[15px] font-semibold', listo ? 'border-ok bg-ok text-superficie hover:bg-ok hover:opacity-90' : '')}>En la mesa</Boton>
        </div>
      </div>
    )
  }

  const columna = (e: EstacionCarta, grilla: boolean) => {
    const cards = deEstacion(e.uid)
    return (
      <div key={e.uid} className="flex min-w-0 flex-col gap-3">
        <div className="flex items-center gap-2 px-1">
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-pastilla" style={{ background: color(e.uid) }} />
          <b className="flex-1 text-[16px]">{e.nombre}</b>
          <span className="text-[12.5px] text-texto-2">amarillo {e.amarillo} · rojo {e.rojo} min</span>
        </div>
        <div className={grilla ? 'grid items-start gap-3 md:grid-cols-2 2xl:grid-cols-3' : 'flex flex-col gap-3'}>
          {cards.map(tarjeta)}
        </div>
        {!cards.length && <div className="rounded-[16px] border-[1.5px] border-dashed border-borde-fuerte px-4 py-6 text-center text-[13.5px] text-texto-2">Nada pendiente en {e.nombre}</div>}
      </div>
    )
  }

  const promedioTarjeta = (clave: string, nombre: string, punto: string, seg: number | null, detalle: string) => (
    <div key={clave} className="flex flex-col gap-1 rounded-[16px] border border-borde bg-superficie px-4 py-3.5">
      <span className="flex items-center gap-2 text-[13px] font-semibold text-texto-2"><span aria-hidden="true" className="h-2.5 w-2.5 rounded-pastilla" style={{ background: punto }} />{nombre}</span>
      <span className="flex items-baseline gap-1.5"><b className="font-mono text-[28px]">{seg == null ? '—' : mmss(seg)}</b><span className="text-[13px] text-texto-2">promedio de hoy</span></span>
      <span className="text-[12px] text-texto-2">{detalle}</span>
    </div>
  )

  const fondoNivel = (n: Nivel) => ({ background: tokens.cronometro[n].fondo, color: tokens.cronometro[n].texto })

  return (
    <div className="flex flex-col gap-[18px]" data-ayuda="comandas-pantalla">
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div className="flex flex-col gap-1.5">
          <span className="flex flex-wrap items-center gap-2.5 text-[13px] text-texto-2">
            <span>{cabecera} · {horaCorta(new Date(ahora).toISOString())}</span>
            <span className="inline-flex items-center gap-1.5 text-[12px]" title={enVivo ? 'Llega al instante cuando cambia algo' : 'Sin conexión en vivo: se trae lo nuevo cada 20 segundos'}>
              <span aria-hidden="true" className={cn('h-2 w-2 rounded-pastilla', enVivo ? 'bg-ok' : 'bg-borde-fuerte')} />{enVivo ? 'En vivo' : 'Se actualiza cada 20 s'}
            </span>
          </span>
          <h2 className="text-[34px] font-semibold leading-none tracking-[-0.03em]">Comandas en <span className="text-acento">vivo</span></h2>
        </div>
        <div className="flex items-center gap-2.5">
          {puede('configuracion', 'ver') && (
            <Boton onClick={() => useNavigationStore.getState().pedir({ modulo: 'configuracion', seccion: 'estaciones' })}><Settings size={15} aria-hidden="true" />Estaciones y tiempos</Boton>
          )}
          {onVerSalon && <Boton onClick={onVerSalon}>Ver el salón</Boton>}
        </div>
      </div>
      <div className="rounded-[14px] bg-acento-suave px-[18px] py-3 text-[13.5px] leading-normal">
        La cocina y la barra siguen con la comanda en papel. Esta pantalla es para la caja y los mozos: tocá <b>Listo</b> cuando avisan que salió, y <b>En la mesa</b> cuando lo llevaste.
      </div>
      {!activa && (
        <div className="rounded-tarjeta border border-alerta/30 bg-alerta-suave px-4 py-3 text-[13px]">
          <b>La carta online está apagada.</b> <span className="text-texto-2">Las comandas en vivo son las de las rondas que piden las mesas desde el QR. Se prende en Configuración → Gastronomía → Carta QR.</span>
        </div>
      )}
      {error && activa && <div role="status" className="rounded-tarjeta border border-borde bg-superficie-suave px-4 py-2.5 text-[13px] text-texto-2">{error}</div>}

      <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(200px,1fr))]" data-ayuda="comandas-promedios">
        {estaciones.map(e => {
          const p = prom.estaciones.find(x => x.uid === e.uid)
          return promedioTarjeta(e.uid, e.nombre, color(e.uid), p?.seg ?? null, `${p?.n ?? 0} ${p?.n === 1 ? 'plato' : 'platos'} · objetivo: menos de ${e.amarillo} min`)
        })}
        {promedioTarjeta('mesa', 'Del pedido a la mesa', tokens.colores.texto, prom.mesa.seg, `${prom.mesa.n} ${prom.mesa.n === 1 ? 'ronda servida' : 'rondas servidas'} hoy`)}
      </div>

      <div className="flex flex-wrap items-center gap-3.5 rounded-[16px] border border-borde bg-superficie px-[18px] py-4" data-ayuda="comandas-esperando">
        <span className="flex shrink-0 flex-col gap-0.5"><b className="text-[15px]">Esperando confirmar</b><span className="text-[12.5px] text-texto-2">Todavía no salió la comanda</span></span>
        <div className="flex min-w-0 flex-1 gap-2.5 overflow-x-auto">
          {!espera.length && <span className="text-[13px] text-texto-2">{config.pedidos.mozo_confirma ? 'No hay rondas esperando.' : 'Las rondas van directo a la cocina: no se confirman.'}</span>}
          {espera.map(({ r, reloj }) => {
            const i = infoRonda(r, r.sesion_id)
            const n = cosasDe(r)
            return (
              <button key={r.id} type="button" onClick={() => onVerRonda(r.id)}
                className="flex min-h-[52px] shrink-0 items-center gap-4 rounded-[12px] px-3.5 py-2 text-left"
                style={{ ...fondoNivel(reloj.nivel), border: reloj.nivel ? undefined : `1px solid ${tokens.cronometro[0].borde}` }}>
                <span className="flex flex-col gap-px">
                  <b className="text-[14px]">Mesa {i.mesa} · Ronda {i.numero}</b>
                  <span className="text-[12px] opacity-85">{[i.mozo, i.salon, `${n} ${n === 1 ? 'cosa' : 'cosas'}`].filter(Boolean).join(' · ')}</span>
                </span>
                <b className="font-mono text-[24px]">{mmss(reloj.seg)}</b>
              </button>
            )
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div role="tablist" aria-label="Estaciones" className="flex flex-wrap gap-1 rounded-[12px] bg-superficie-suave p-1" data-ayuda="comandas-pestanas">
          {[{ uid: 'todas', nombre: 'Todas', n: tarjetas.length }, ...estaciones.map(e => ({ uid: e.uid, nombre: e.nombre, n: tarjetas.filter(t => t.estacion === e.uid).length }))].map(t => (
            <button key={t.uid} type="button" role="tab" aria-selected={vistaOk === t.uid} onClick={() => setVista(t.uid)}
              className={cn('inline-flex min-h-[42px] items-center gap-2 rounded-[9px] px-3.5 text-[14px] font-semibold', vistaOk === t.uid ? 'bg-superficie text-texto shadow-sm' : 'text-texto-2')}>
              {t.nombre}
              <span className="inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-pastilla bg-borde px-1.5 text-[12px] font-bold text-texto-2">{t.n}</span>
            </button>
          ))}
        </div>
        <span className="flex-1" />
        <span className="inline-flex flex-wrap items-center gap-3.5 text-[12.5px] text-texto-2">
          {(['A tiempo', 'Amarillo', 'Rojo'] as const).map((n, i) => (
            <span key={n} className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="h-3 w-3 rounded-[4px]" style={{ background: tokens.cronometro[i].fondo, border: `1.5px solid ${tokens.cronometro[i].borde}` }} />{n}
            </span>
          ))}
        </span>
      </div>

      {vistaOk === 'todas'
        ? <div className="grid items-start gap-4 [grid-template-columns:repeat(auto-fit,minmax(280px,1fr))]" data-ayuda="comandas-columnas">{estaciones.map(e => columna(e, false))}</div>
        : <div data-ayuda="comandas-columnas">{columna(est(vistaOk), true)}</div>}

      <div className="flex flex-col gap-1 rounded-[16px] border border-borde bg-superficie px-[18px] py-4" data-ayuda="comandas-servidas">
        <b className="mb-1 text-[15px]">Servidas recién</b>
        {!servidas.length && <span className="border-t border-borde py-3 text-[13px] text-texto-2">Todavía no se sirvió ninguna ronda hoy.</span>}
        {servidas.map(v => {
          const i = infoRonda(v.ronda, v.ronda.sesion_id)
          return (
            <div key={v.ronda.id} className="flex min-h-11 items-center gap-3 border-t border-borde">
              <span className="w-11 shrink-0 font-mono text-[13px] font-semibold text-texto-2">{horaCorta(v.en)}</span>
              <b className="shrink-0 text-[14px]">Mesa {i.mesa} · Ronda {i.numero}</b>
              <span className="min-w-0 flex-1 truncate text-[13px] text-texto-2">{v.estaciones} · {v.platos}</span>
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-pastilla px-2.5 py-1 text-[12.5px] font-bold" style={fondoNivel(v.nivel)}>
                <Clock size={14} aria-hidden="true" />Llegó en {v.min} min
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** "En la cocina", "En la barra"; las otras, "En Postres". */
function enLa(e: EstacionCarta): string {
  return e.uid === 'cocina' || e.uid === 'barra' ? `En la ${e.nombre.toLowerCase()}` : `En ${e.nombre}`
}
