import { useCallback, useEffect, useMemo, useState } from 'react'
import { Bell, Clock, Pencil, QrCode } from 'lucide-react'
import { cn } from '../../lib/utils'
import { formatearPesos } from '../../lib/dinero'
import { toast } from '../../store/toastStore'
import { useNavigationStore } from '../../store/navigationStore'
import { puede, useEdicion } from '../../lib/permisos'
import { autorizar } from '../../lib/autorizacion'
import { leerPlano, type MesaPlano, type Plano } from '../../lib/gastronomia/plano'
import { NEGRO } from '../../lib/gastronomia/qrCarta'
import { leerGuardadoCarta, type GuardadoCarta } from '../../lib/gastronomia/cartaOnline'
import {
  BOTON_AVISO, FOTO_VACIA, abrirMesa, cerrarSinCobrar, cuentaDeSesion, detalleAviso, faltaRegistrar, filasFeed, haceCuanto, horaCorta, importeItem,
  ahoraServidor, infoMesa, leerFoto, marcarAviso, marcarLimpia, mensajeSalon, mirarSalon, mozosDisponibles, nombreComensal, tituloAviso, traerSalon, useSalon,
  type AvisoCarta, type Foto, type InfoMesa, type RondaCarta, type SesionCarta,
} from '../../lib/gastronomia/salon'
import { Boton, Dialogo, Pastilla, campo, etiqueta } from '../../components/ui/kit'
import { LeyendaEstados, NOMBRE_ESTADO, PlanoVista } from '../configuracion/gastronomia/PlanoVista'
import { VentanaQrMesas } from '../configuracion/gastronomia/VentanaQrMesas'
import { mmss, relojDeMesa } from '../../lib/gastronomia/cronometro'
import { inicial, useCabecera, useCobrarMesa } from './comun'

// Gastronomía → El salón (55, Salon.dc.html): las mesas en vivo. Pestañas por salón (con las ocupadas
// y un número rojo de novedades), el plano para mirar con el color de cada mesa, y al tocar una mesa,
// su panel: abrirla, la cuenta por ronda, los pagos, cobrarla, cambiar el mozo, cerrarla sin cobrar
// o marcarla limpia. Debajo, "Lo último de los pedidos" (con las demoras en rojo); a la derecha, los
// avisos de la carta, los pedidos por confirmar y cómo se reparten los mozos. Los datos salen de la
// copia local que trae salon.ts (cada 20 s con esta pantalla abierta y al sonar el timbre).
// 58: cada mesa abierta muestra el reloj de su ronda más atrasada (esperando confirmar, en una
// estación o lista para llevar), con el color de su límite; cuenta con la hora del servidor.

type Mozo = { id: number; nombre: string; uid: string | null }
const ESTADOS_LEYENDA = ['libre', 'abierta', 'cuenta', 'llama', 'pagada', 'limpiar'] as const
const NOMBRE_RONDA: Record<RondaCarta['estado'], string> = { enviada: 'Por confirmar', en_cocina: 'En la cocina', servida: 'En la mesa', rechazada: 'Rechazada' }
const TONO_RONDA: Record<RondaCarta['estado'], 'acento' | 'info' | 'ok' | 'neutro'> = { enviada: 'acento', en_cocina: 'info', servida: 'ok', rechazada: 'neutro' }

export const Salon = ({ onVerRonda, onVerPedidos, onVerComandas }: { onVerRonda: (id: string) => void; onVerPedidos: () => void; onVerComandas?: () => void }) => {
  const version = useSalon(s => s.version)
  const config = useSalon(s => s.config)
  const activa = useSalon(s => s.activa)
  const error = useSalon(s => s.error)
  const ultimo = useSalon(s => s.ultimo)
  const cabecera = useCabecera()
  const { cobrar, dialogo } = useCobrarMesa()
  const [plano, setPlano] = useState<Plano | null>(null)
  const [foto, setFoto] = useState<Foto>(FOTO_VACIA)
  const [guardado, setGuardado] = useState<GuardadoCarta | null>(null)
  const [mozos, setMozos] = useState<Mozo[]>([])
  const [salonUid, setSalonUid] = useState('')
  const [elegida, setElegida] = useState<string | null>(null)
  const [todos, setTodos] = useState(false)
  const [qr, setQr] = useState(false)
  const [visto, setVisto] = useState(0)
  const [, setTic] = useState(0)

  useEffect(() => mirarSalon(), [])
  // Un solo reloj de 1 s para los cronómetros de las mesas.
  useEffect(() => { const t = setInterval(() => setTic(x => x + 1), 1_000); return () => clearInterval(t) }, [])
  const leer = useCallback(async () => {
    const [p, f, g, m] = await Promise.all([leerPlano(), leerFoto(), leerGuardadoCarta(), mozosDisponibles()])
    setPlano(p); setFoto(f); setGuardado(g); setMozos(m)
    setSalonUid(s => (p.salones.some(x => x.uid === s) ? s : p.salones[0]?.uid ?? ''))
  }, [])
  useEffect(() => { void leer().catch(e => console.error('salón', e)) }, [leer, version])
  // El aviso de lo que pasó en el salón que no se está mirando.
  useEffect(() => { if (ultimo && ultimo.salonUid === salonUid) setVisto(ultimo.n) }, [ultimo, salonUid])

  const ahora = ahoraServidor()
  const info = useMemo(() => new Map((plano?.mesas ?? []).map(m => [m.uid, infoMesa(m, foto, ahora)])), [plano, foto, ahora])
  const salones = plano?.salones ?? []
  const mesasDe = (uid: string) => (plano?.mesas ?? []).filter(m => m.salonUid === uid)
  const salon = salones.find(s => s.uid === salonUid) ?? null
  const mesas = salon ? mesasDe(salon.uid) : []
  const nombreSalon = (uid: string | null | undefined) => salones.find(s => s.uid === uid)?.nombre ?? ''
  const novedades = (uid: string) =>
    foto.avisos.filter(a => a.estado === 'nuevo' && a.mesas?.salon_uid === uid).length
    + foto.rondas.filter(r => r.estado === 'enviada' && foto.sesiones.find(s => s.id === r.sesion_id)?.mesas?.salon_uid === uid).length
  const ocupadas = (uid: string) => mesasDe(uid).filter(m => ['abierta', 'cuenta', 'llama', 'pagada'].includes(info.get(m.uid)?.estado ?? 'libre')).length
  const cuenta = (e: string) => mesas.filter(m => info.get(m.uid)?.estado === e).length
  const resumen = [
    `${cuenta('abierta') + cuenta('llama')} abierta${cuenta('abierta') + cuenta('llama') === 1 ? '' : 's'}`,
    cuenta('cuenta') ? `${cuenta('cuenta')} pidió la cuenta` : null,
    cuenta('pagada') ? `${cuenta('pagada')} pagada${cuenta('pagada') === 1 ? '' : 's'} online` : null,
    cuenta('limpiar') ? `${cuenta('limpiar')} por limpiar` : null,
    `${cuenta('libre')} libre${cuenta('libre') === 1 ? '' : 's'}`,
    'el reloj es la ronda más atrasada',
  ].filter(Boolean).join(' · ')
  const relojMesa = (m: MesaPlano) => {
    const i = info.get(m.uid)
    if (!i?.sesion || !['abierta', 'cuenta', 'llama'].includes(i.estado)) return null
    const r = relojDeMesa(i.sesion.id, foto.rondas, foto.comandas, config, ahora)
    return r ? { texto: mmss(r.seg), nivel: r.nivel } : null
  }

  const feed = filasFeed(foto, config, guardado?.avisosDemora !== false, ahora)
  const feedVisible = feed.filter(r => todos || r.salonUid === salonUid).slice(0, 12)
  const demoras = feedVisible.filter(r => r.demora).length
  const avisos = foto.avisos.filter(a => a.estado !== 'atendido' && (a.tipo !== 'pagada' || foto.sesiones.some(s => s.id === a.sesion_id && faltaRegistrar(s, foto))))
    .sort((a, b) => b.creado_en.localeCompare(a.creado_en))
  const hechos = foto.avisos.filter(a => a.estado === 'atendido').sort((a, b) => b.creado_en.localeCompare(a.creado_en)).slice(0, 3)
  const porConfirmar = foto.rondas.filter(r => r.estado === 'enviada')
  const mesaElegida = plano?.mesas.find(m => m.uid === elegida) ?? null

  const resolverAviso = async (a: AvisoCarta) => {
    const mesa = plano?.mesas.find(m => m.uid === a.mesas?.uid)
    const s = foto.sesiones.find(x => x.id === a.sesion_id)
    try {
      if (a.tipo === 'mozo') {
        if (a.estado === 'avisado') await marcarAviso(a, 'atendido')
        else useSalon.setState(st => ({ masTarde: { ...st.masTarde, [a.id]: 0 } })) // el cartel lo muestra ya
        return
      }
      if (a.tipo === 'pagada') { if (s) await cobrar(s.id); return }
      if (mesa) { setSalonUid(mesa.salonUid); setElegida(mesa.uid) }
      if (a.tipo === 'cuenta' && s) await cobrar(s.id)
      // "Se abrió desde el QR" y "Llegaron": quedan hasta que se asigna el mozo o se abre la mesa.
      if (a.tipo === 'cuenta' || a.tipo === 'pagar_en_mesa') await marcarAviso(a, 'atendido')
    } catch (e) { toast.error(mensajeSalon(e)); void traerSalon() }
  }

  const marca = { nombre: guardado?.local?.nombre_publico || 'Tu local', color: guardado?.local?.color || NEGRO, logoUrl: guardado?.local?.logo_url ?? null }
  const otroSalon = ultimo && ultimo.n > visto && ultimo.salonUid && ultimo.salonUid !== salonUid ? ultimo : null
  const puedeConfig = puede('configuracion', 'ver')

  return (
    <div className="relative flex flex-col gap-5" data-ayuda="salon-pantalla">
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] text-texto-2">{cabecera}</span>
          <h2 className="text-[34px] font-semibold leading-none tracking-[-0.03em]">El <span className="text-acento">salón</span></h2>
        </div>
        <div className="flex items-center gap-2.5">
          {onVerComandas && <Boton principal onClick={onVerComandas}><Clock size={16} aria-hidden="true" />Comandas en vivo</Boton>}
          {puedeConfig && (
            <>
              <Boton onClick={() => useNavigationStore.getState().pedir({ modulo: 'configuracion', seccion: 'plano' })}><Pencil size={15} aria-hidden="true" />Editar el plano</Boton>
              <Boton onClick={() => setQr(true)} disabled={!plano?.mesas.length}><QrCode size={14} aria-hidden="true" />QR de las mesas</Boton>
            </>
          )}
        </div>
      </div>

      {!activa && (
        <div className="rounded-tarjeta border border-alerta/30 bg-alerta-suave px-4 py-3 text-[13px]">
          <b>La carta online está apagada.</b> <span className="text-texto-2">Podés abrir y cobrar mesas, pero desde el QR no pueden pedir ni llamar al mozo. Se prende en Configuración → Gastronomía → Carta QR.</span>
        </div>
      )}
      {error && activa && <div role="status" className="rounded-tarjeta border border-borde bg-superficie-suave px-4 py-2.5 text-[13px] text-texto-2">{error}</div>}

      {!plano ? null : !salones.length || !plano.mesas.length ? (
        <div className="rounded-[18px] border border-dashed border-borde-fuerte bg-superficie p-8 text-center text-[14px] text-texto-2">
          Todavía no hay mesas en el plano. Dibujalo en Configuración → Gastronomía → Salón y mesas y las mesas aparecen acá.
        </div>
      ) : (
        <div className="grid items-start gap-[18px] xl:grid-cols-[minmax(0,1fr)_380px]">
          <div className="flex min-w-0 flex-col gap-[18px]">
            <section className="flex flex-col gap-3.5 rounded-[18px] border border-borde bg-superficie p-5" data-ayuda="salon-plano">
              <div className="flex flex-wrap items-center gap-3">
                <div role="tablist" aria-label="Salones" className="flex flex-wrap gap-1 rounded-[12px] bg-superficie-suave p-1">
                  {salones.map(s => {
                    const on = s.uid === salonUid
                    const n = novedades(s.uid)
                    return (
                      <button key={s.uid} type="button" role="tab" aria-selected={on} onClick={() => { setSalonUid(s.uid); setElegida(null) }}
                        className={cn('inline-flex min-h-[42px] items-center gap-2 rounded-[9px] px-3.5 text-[14px] font-semibold', on ? 'bg-superficie text-texto shadow-sm' : 'text-texto-2')}>
                        <span>{s.nombre}</span>
                        <span className="text-[12px] font-medium opacity-75">{ocupadas(s.uid)}/{mesasDe(s.uid).length}</span>
                        {n > 0 && !on && <span aria-label={`${n} novedades`} className="inline-flex h-5 min-w-5 items-center justify-center rounded-pastilla bg-error px-1.5 text-[11.5px] font-bold text-white">{n}</span>}
                      </button>
                    )
                  })}
                </div>
                <span className="flex-1" />
                <span className="text-[12.5px] text-texto-2">{resumen}</span>
              </div>
              {salon && (
                <PlanoVista salon={salon} mesas={mesas} elegida={elegida} onElegir={uid => setElegida(e => (e === uid ? null : uid))}
                  estado={m => info.get(m.uid)?.estado ?? 'libre'} sub={m => info.get(m.uid)?.sub ?? `${m.personas}p`} reloj={relojMesa} />
              )}
              <LeyendaEstados estados={[...ESTADOS_LEYENDA]} />
            </section>

            <section className="flex flex-col gap-1.5 rounded-[18px] border border-borde bg-superficie p-5" data-ayuda="salon-feed">
              <div className="mb-1 flex items-center gap-3">
                <b className="text-[16px]">Lo último de los pedidos</b>
                {demoras > 0 && <span className="rounded-pastilla bg-error px-2.5 py-0.5 text-[12px] font-bold text-white">{demoras} demorad{demoras === 1 ? 'o' : 'os'}</span>}
                <span className="flex-1" />
                <div className="flex gap-1 rounded-[10px] bg-superficie-suave p-1">
                  {([['Este salón', false], ['Todos', true]] as const).map(([n, v]) => (
                    <button key={n} type="button" aria-pressed={todos === v} onClick={() => setTodos(v)}
                      className={cn('min-h-[34px] rounded-[7px] px-3 text-[12.5px] font-semibold', todos === v ? 'bg-superficie text-texto shadow-sm' : 'text-texto-2')}>{n}</button>
                  ))}
                </div>
              </div>
              {!feedVisible.length && <p className="border-t border-borde py-4 text-[13px] text-texto-2">Todavía no pasó nada {todos ? 'en las mesas' : 'en este salón'} hoy.</p>}
              {feedVisible.map(r => (
                <div key={r.clave} className="-mx-2 flex min-h-12 items-center gap-2.5 rounded-[10px] border-t border-borde px-2 py-1.5">
                  <span className="w-11 shrink-0 font-mono text-[13px] font-semibold text-texto-2">{horaCorta(r.en)}</span>
                  {todos && <span className="shrink-0 rounded-[6px] bg-superficie-suave px-2 py-0.5 text-[11.5px] font-bold text-texto-2">{nombreSalon(r.salonUid)}</span>}
                  <b className="shrink-0 text-[14px]">Mesa {r.mesa}</b>
                  <span className="min-w-0 flex-1 text-[13.5px] text-texto-2">{r.texto}</span>
                  {r.demora
                    ? <span className="shrink-0 whitespace-nowrap rounded-pastilla bg-error px-2 py-0.5 text-[11.5px] font-bold text-white">{r.estado}</span>
                    : <Pastilla tono={r.tono}>{r.estado}</Pastilla>}
                  {r.ronda && <button type="button" onClick={() => onVerRonda(r.ronda!.id)} className="min-h-8 shrink-0 rounded-[8px] border border-texto px-2.5 text-[12.5px] font-semibold">Ver</button>}
                </div>
              ))}
            </section>
          </div>

          <div className="flex flex-col gap-[18px]">
            {mesaElegida && (
              <PanelMesa key={mesaElegida.uid} mesa={mesaElegida} salon={nombreSalon(mesaElegida.salonUid)} info={info.get(mesaElegida.uid)!} foto={foto} mozos={mozos}
                onCerrar={() => setElegida(null)} onCobrar={id => void cobrar(id)} onVerRonda={onVerRonda} />
            )}

            <section className="flex flex-col gap-1 rounded-[18px] border border-borde bg-superficie p-5" data-ayuda="salon-avisos">
              <div className="mb-1.5 flex items-center gap-2.5">
                <b className="flex-1 text-[16px]">Avisos de la carta</b>
                <span className={cn('rounded-pastilla px-2.5 py-0.5 text-[12px] font-bold', avisos.length ? 'bg-error text-white' : 'bg-ok-suave text-ok')}>{avisos.length ? `${avisos.length} sin atender` : 'Todo atendido'}</span>
              </div>
              {!avisos.length && !hechos.length && <p className="border-t border-borde py-3 text-[13px] text-texto-2">Cuando una mesa llame al mozo, pida la cuenta o se abra desde el QR, aparece acá.</p>}
              {[...avisos, ...hechos].map(a => {
                const hecho = a.estado === 'atendido'
                const llama = a.tipo === 'mozo' && !hecho
                const s = foto.sesiones.find(x => x.id === a.sesion_id)
                const boton = a.tipo === 'mozo' ? (a.estado === 'avisado' ? 'Ya fue' : 'Atender') : BOTON_AVISO[a.tipo]
                return (
                  <div key={a.id} className={cn('flex items-start gap-3 border-t border-borde py-3', hecho && 'opacity-60')}>
                    <span className={cn('inline-flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-pastilla',
                      llama ? 'bg-error text-white' : a.tipo === 'cuenta' || a.tipo === 'pagar_en_mesa' ? 'bg-alerta-suave text-alerta' : a.tipo === 'pagada' ? 'bg-ok-suave text-ok' : 'bg-acento-suave text-acento-texto')}>
                      <Bell size={17} aria-hidden="true" />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <b className="text-[14px]">Mesa {a.mesas?.numero ?? '?'} · {tituloAviso(a)}</b>
                      <span className="text-[12.5px] leading-snug text-texto-2">{nombreSalon(a.mesas?.salon_uid)} · {detalleAviso(a, s)}</span>
                      <span className={cn('text-[12px] font-semibold', hecho ? 'text-ok' : llama ? 'text-error' : 'text-texto-3')}>
                        {hecho ? `✓ Atendido${a.a_quien ? ` · ${a.a_quien}` : ''}` : a.estado === 'avisado' ? `Avisado a ${a.a_quien ?? 'los mozos'} · ${haceCuanto(a.creado_en, ahora)}` : haceCuanto(a.creado_en, ahora)}
                      </span>
                    </span>
                    {!hecho && <Boton className="h-9 shrink-0 px-3 text-[12.5px]" principal onClick={() => void resolverAviso(a)}>{boton}</Boton>}
                  </div>
                )
              })}
            </section>

            <section className="flex flex-col gap-2.5 rounded-[18px] border border-borde bg-superficie p-5" data-ayuda="salon-por-confirmar">
              <div className="flex items-center gap-2.5">
                <b className="flex-1 text-[16px]">Pedidos por confirmar</b>
                {config.pedidos.mozo_confirma && <span className="rounded-pastilla bg-acento px-2.5 py-0.5 text-[12px] font-bold text-white">{porConfirmar.length}</span>}
              </div>
              {config.pedidos.mozo_confirma ? (
                <>
                  <span className="text-[13px] leading-normal text-texto-2">
                    {porConfirmar.length
                      ? porConfirmar.slice(0, 4).map(r => { const s = foto.sesiones.find(x => x.id === r.sesion_id); return `Mesa ${s?.mesas?.numero ?? '?'} (${nombreSalon(s?.mesas?.salon_uid).toLowerCase()})` }).join(' · ')
                      : 'No hay rondas esperando. Cuando una mesa envíe una, suena y aparece acá.'}
                  </span>
                  <Boton principal onClick={onVerPedidos}>Ver y confirmar</Boton>
                </>
              ) : (
                <span className="text-[13px] leading-normal text-texto-2">Las rondas van directo a la cocina: no hace falta confirmarlas y la comanda sale sola. Se cambia en Configuración → Gastronomía → Carta QR.</span>
              )}
            </section>

            <div className="flex flex-col gap-1 rounded-[16px] bg-superficie-suave px-[18px] py-4">
              <b className="text-[13px]">{config.mozo.a_quien === 'mesa' ? 'Cada mesa tiene su mozo' : 'Va cualquier mozo disponible'}</b>
              <span className="text-[12.5px] leading-snug text-texto-2">
                {config.mozo.a_quien === 'mesa' ? 'Al llamar, la caja elige si va el mozo de la mesa o cualquiera disponible.' : 'Los avisos le llegan a todos los mozos del turno y va el primero que lo toma.'} Se cambia en Configuración → Gastronomía → Carta QR.
              </span>
            </div>
          </div>
        </div>
      )}

      {otroSalon && (
        <div role="status" className="fixed right-10 top-6 z-30 flex w-[400px] gap-3.5 rounded-[18px] bg-texto p-4 text-fondo shadow-xl animate-fade-slide-down">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-pastilla bg-acento text-white"><Bell size={18} aria-hidden="true" /></span>
          <span className="flex flex-1 flex-col gap-1">
            <span className="text-[12px] font-semibold uppercase tracking-[0.06em] text-acento-suave">En {nombreSalon(otroSalon.salonUid)} · no lo estás viendo</span>
            <b className="text-[15px]">{otroSalon.titulo}</b>
            <span className="text-[13px] opacity-80">{otroSalon.detalle}</span>
            <span className="mt-1.5 flex gap-2">
              <button type="button" onClick={() => { setSalonUid(otroSalon.salonUid!); setElegida(null); setVisto(otroSalon.n) }} className="min-h-9 rounded-[10px] bg-fondo px-3 text-[13px] font-semibold text-texto">Ver {nombreSalon(otroSalon.salonUid)}</button>
              <button type="button" onClick={() => setVisto(otroSalon.n)} className="min-h-9 rounded-[10px] border border-texto-2 px-3 text-[13px] font-semibold">Cerrar</button>
            </span>
          </span>
        </div>
      )}

      {qr && <VentanaQrMesas marca={marca} onCerrar={() => { setQr(false); void leer() }} />}
      {dialogo}
    </div>
  )
}

// ── El panel de la mesa elegida ─────────────────────────────────────────────

const PanelMesa = ({ mesa, salon, info, foto, mozos, onCerrar, onCobrar, onVerRonda }: {
  mesa: MesaPlano; salon: string; info: InfoMesa; foto: Foto; mozos: Mozo[]
  onCerrar: () => void; onCobrar: (sesionId: string) => void; onVerRonda: (id: string) => void
}) => {
  const ed = useEdicion('gastronomia')
  const s = info.sesion
  const [personas, setPersonas] = useState(String(s?.personas ?? mesa.personas))
  const [mozoId, setMozoId] = useState<string>(() => {
    const actual = mozos.find(m => (s?.mozo_uid && m.uid === s.mozo_uid) || m.nombre === s?.mozo)
    return actual ? String(actual.id) : mozos.length === 1 ? String(mozos[0].id) : ''
  })
  // "Se abrió desde el QR" sin atender: el panel abre listo para asignar el mozo.
  const [cambiando, setCambiando] = useState(() => foto.avisos.some(x => x.mesas?.uid === mesa.uid && x.tipo === 'abrio' && x.estado !== 'atendido'))
  const [cerrar, setCerrar] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  // Sin sesión abierta en el panel, al abrirse sola (QR) o al cambiar, se toma lo nuevo.
  useEffect(() => { if (!cambiando) setPersonas(String(s?.personas ?? mesa.personas)) }, [s?.personas, mesa.personas, cambiando])

  const rondas = s ? foto.rondas.filter(r => r.sesion_id === s.id).sort((a, b) => a.numero - b.numero) : []
  const pagos = s ? foto.pagos.filter(p => p.sesion_id === s.id && p.estado !== 'cancelado') : []
  const c = cuentaDeSesion(rondas, pagos)
  const avisosMesa = s ? foto.avisos.filter(a => a.sesion_id === s.id && a.estado !== 'atendido') : []

  const correr = async (f: () => Promise<void>, ok?: string) => {
    setOcupado(true)
    try { await f(); if (ok) toast.success(ok) } catch (e) { toast.error(mensajeSalon(e)); void traerSalon() } finally { setOcupado(false) }
  }
  const mozo = mozos.find(m => String(m.id) === mozoId) ?? null
  const abrir = () => correr(async () => {
    const n = Number(personas)
    await abrirMesa(mesa, Number.isInteger(n) && n > 0 ? Math.min(60, n) : null, mozo ? { nombre: mozo.nombre, uid: mozo.uid } : null)
    // "Se abrió desde el QR" y "Llegaron a la mesa" quedan atendidos con el mozo asignado.
    for (const a of foto.avisos.filter(x => x.mesas?.uid === mesa.uid && (x.tipo === 'abrio' || x.tipo === 'llegamos') && x.estado !== 'atendido')) await marcarAviso(a, 'atendido', mozo?.nombre ?? null).catch(() => {})
    setCambiando(false)
  }, s ? `Mesa ${mesa.numero}: ${mozo ? `la atiende ${mozo.nombre}` : 'actualizada'}` : `Mesa ${mesa.numero} abierta`)
  const cerrarSinCobro = async () => {
    setCerrar(false)
    const ok = await autorizar({ accion: 'anular_venta', titulo: `Cerrar la mesa ${mesa.numero} sin cobrar`, resumen: [`Mesa ${mesa.numero} · ${salon}`, formatearPesos(c.total)] })
    if (!ok) return
    await correr(() => cerrarSinCobrar(mesa, ok.autorizo), `Mesa ${mesa.numero} cerrada sin cobrar`)
  }

  const formMozo = (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-[110px_minmax(0,1fr)] gap-3">
        <label className={etiqueta}>Personas
          <input value={personas} onChange={e => setPersonas(e.target.value.replace(/\D/g, '').slice(0, 2))} inputMode="numeric" className={cn(campo, 'font-mono')} />
        </label>
        <label className={etiqueta}>Mozo
          <select value={mozoId} onChange={e => setMozoId(e.target.value)} className={campo}>
            <option value="">Sin mozo</option>
            {mozos.map(m => <option key={m.id} value={m.id}>{m.nombre}</option>)}
          </select>
        </label>
      </div>
      {!mozos.length && <span className="text-[12px] text-texto-3">No hay mozos: se marcan en Configuración → Gastronomía → General.</span>}
    </div>
  )

  return (
    <section className="flex flex-col gap-4 rounded-[18px] border-[1.5px] border-texto bg-superficie p-5" data-ayuda="salon-mesa">
      <div className="flex items-start gap-3">
        <span className="flex flex-1 flex-col gap-0.5">
          <span className="text-[12.5px] text-texto-2">{salon} · {mesa.personas} lugares</span>
          <b className="text-[26px] font-semibold leading-none tracking-[-0.02em]">Mesa {mesa.numero}</b>
        </span>
        <Pastilla tono={info.estado === 'llama' ? 'error' : info.estado === 'cuenta' ? 'alerta' : info.estado === 'pagada' ? 'ok' : info.estado === 'abierta' ? 'acento' : 'neutro'}>{NOMBRE_ESTADO[info.estado]}</Pastilla>
        <button type="button" onClick={onCerrar} aria-label="Cerrar el panel" className="text-[13px] font-semibold text-texto-2 underline">Cerrar</button>
      </div>

      {info.estado === 'libre' && (
        <>
          {formMozo}
          <Boton principal {...ed} disabled={ocupado || ed.disabled} onClick={() => void abrir()}>Abrir mesa</Boton>
        </>
      )}

      {info.estado === 'limpiar' && (
        <>
          <p className="text-[13px] text-texto-2">La mesa se cerró. Cuando esté limpia, marcala para que vuelva a libre.</p>
          <Boton principal onClick={() => void marcarLimpia(mesa.uid)}>Mesa limpia</Boton>
        </>
      )}

      {s && (
        <>
          {info.estado === 'pagada' && (
            <div className="flex flex-col gap-2 rounded-[12px] bg-ok-suave px-3.5 py-3 text-[13px] text-ok">
              <b>Pagada online · falta registrar la venta</b>
              <span className="text-texto-2">Pagaron todo con Mercado Pago desde el celular. Registrá la venta para que entre a la caja: Velora no la crea sola.</span>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2 text-[13px]">
            <span className="flex flex-col rounded-[12px] bg-fondo px-3 py-2"><span className="text-[12px] text-texto-2">La atiende</span><b>{s.mozo ?? 'Sin mozo'}</b></span>
            <span className="flex flex-col rounded-[12px] bg-fondo px-3 py-2"><span className="text-[12px] text-texto-2">Abierta {s.abierta_por === 'qr' ? 'desde el QR' : 'desde la caja'}</span><b>{horaCorta(s.abierta_en)} · {haceCuanto(s.abierta_en)}</b></span>
          </div>
          {!!s.mesa_comensales?.length && (
            <div className="flex flex-wrap items-center gap-1.5 text-[12.5px] text-texto-2">
              {s.mesa_comensales.map(x => (
                <span key={x.id} className="inline-flex items-center gap-1.5 rounded-pastilla bg-superficie-suave py-0.5 pl-0.5 pr-2.5">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-pastilla bg-borde text-[10.5px] font-bold text-texto">{inicial(x.nombre ?? '?')}</span>{x.nombre?.trim() || 'Sin nombre'}
                </span>
              ))}
            </div>
          )}
          {s.observaciones && <div className="rounded-[10px] bg-alerta-suave px-3 py-2 text-[13px]"><b>Para toda la mesa:</b> «{s.observaciones}»</div>}

          {avisosMesa.filter(a => a.tipo === 'mozo').map(a => (
            <div key={a.id} className="flex items-center gap-2 rounded-[10px] bg-error/10 px-3 py-2 text-[13px]">
              <span className="flex-1"><b>Llamó al mozo</b>{a.motivo ? ` · ${a.motivo}` : ''}{a.estado === 'avisado' ? ` · va ${a.a_quien ?? 'un mozo'}` : ''}</span>
              <Boton className="h-8 px-3 text-[12.5px]" onClick={() => void correr(() => marcarAviso(a, 'atendido'))}>Ya fue</Boton>
            </div>
          ))}

          <div className="flex flex-col gap-2.5">
            <b className="text-[14px]">La cuenta</b>
            {!rondas.length && <span className="text-[13px] text-texto-2">Todavía no pidieron nada desde la carta.</span>}
            {rondas.map(r => <RondaCuenta key={r.id} ronda={r} sesion={s} onVer={() => onVerRonda(r.id)} />)}
            <div className="flex flex-col gap-1 border-t border-borde pt-2.5 text-[13.5px]">
              <span className="flex justify-between"><span>Total</span><b className="font-mono">{formatearPesos(c.total)}</b></span>
              <span className="flex justify-between text-texto-2"><span>Pagado</span><span className="font-mono">{formatearPesos(c.pagado)}</span></span>
              <span className="flex justify-between"><span>Falta</span><b className="font-mono">{formatearPesos(c.falta)}</b></span>
            </div>
          </div>

          {!!pagos.length && (
            <div className="flex flex-col gap-1.5">
              {pagos.map(p => (
                <div key={p.id} className="flex items-center gap-2 text-[13px]">
                  <span className="flex-1">
                    {p.medio === 'mp'
                      ? p.estado === 'pagado' ? `${p.nombre ?? 'Alguien'} pagó ${formatearPesos(p.monto)} con Mercado Pago${p.propina ? ` (+ ${formatearPesos(p.propina)} de propina)` : ''}` : `${p.nombre ?? 'Alguien'} está pagando ${formatearPesos(p.monto)} con Mercado Pago`
                      : p.estado === 'pagado' ? `${p.nombre ?? 'Alguien'} pagó en la mesa ${formatearPesos(p.monto)}` : `${p.nombre ?? 'Alguien'} paga en la mesa ${formatearPesos(p.monto)}`}
                  </span>
                  {p.medio === 'mesa' && p.estado === 'pendiente' && <Boton className="h-8 px-3 text-[12.5px]" onClick={() => onCobrar(s.id)}>Ya cobré</Boton>}
                </div>
              ))}
            </div>
          )}

          {cambiando && formMozo}
          <div className="flex flex-col gap-2">
            <Boton principal disabled={ocupado} onClick={() => onCobrar(s.id)}>{info.estado === 'pagada' ? 'Registrar venta' : 'Cobrar la mesa'}</Boton>
            {info.estado !== 'pagada' && (
              <div className="grid grid-cols-2 gap-2">
                {cambiando
                  ? <Boton {...ed} disabled={ocupado || ed.disabled} onClick={() => void abrir()}>Guardar</Boton>
                  : <Boton {...ed} disabled={ocupado || ed.disabled} onClick={() => setCambiando(true)}>Cambiar mozo</Boton>}
                <Boton peligro disabled={ocupado} onClick={() => setCerrar(true)}>Cerrar sin cobrar</Boton>
              </div>
            )}
          </div>
        </>
      )}

      <Dialogo abierto={cerrar} titulo={`¿Cerrar la mesa ${mesa.numero} sin cobrar?`} onCerrar={() => setCerrar(false)}
        acciones={<><Boton onClick={() => setCerrar(false)}>Volver</Boton><Boton peligro onClick={() => void cerrarSinCobro()}>Cerrar sin cobrar</Boton></>}>
        <p className="pb-2 text-[13.5px] text-texto-2">
          La mesa se libera sin venta{c.total ? ` y no se cobran ${formatearPesos(c.total)}` : ''}. Los que están en la mesa ya no van a poder pedir. Necesita el permiso de anular ventas y queda en el Historial de actividad.
        </p>
      </Dialogo>
    </section>
  )
}

/** Una ronda en la cuenta de la mesa: hora, estado y los platos por persona. */
const RondaCuenta = ({ ronda: r, sesion, onVer }: { ronda: RondaCarta; sesion: SesionCarta; onVer: () => void }) => {
  const items = (r.mesa_items ?? []).filter(i => Number(i.cantidad) > 0 || i.pedida)
  const porPersona = new Map<string, typeof items>()
  for (const i of items) {
    const n = nombreComensal(sesion, i.comensal_id)
    porPersona.set(n, [...(porPersona.get(n) ?? []), i])
  }
  return (
    <div className={cn('flex flex-col gap-1 rounded-[12px] border border-borde px-3 py-2.5 text-[13px]', r.estado === 'rechazada' && 'opacity-60')}>
      <div className="flex items-center gap-2">
        <b className="flex-1">Ronda {r.numero} · {horaCorta(r.enviada_en)}</b>
        <Pastilla tono={TONO_RONDA[r.estado]}>{NOMBRE_RONDA[r.estado]}</Pastilla>
        <button type="button" onClick={onVer} className="text-[12px] font-semibold underline">Ver</button>
      </div>
      {[...porPersona].map(([n, l]) => (
        <div key={n} className="flex flex-col">
          <span className="text-[12px] text-texto-3">{n}</span>
          {l.map(i => (
            <span key={i.id} className={cn('flex justify-between gap-2', !Number(i.cantidad) && 'text-texto-3 line-through')}>
              <span className="min-w-0 truncate">{Number(i.cantidad) || i.pedida}× {i.nombre}</span>
              <span className="font-mono">{formatearPesos(importeItem(i))}</span>
            </span>
          ))}
        </div>
      ))}
      {r.estado === 'rechazada' && r.motivo && <span className="text-[12px] text-texto-2">No se pudo: {r.motivo}</span>}
    </div>
  )
}

