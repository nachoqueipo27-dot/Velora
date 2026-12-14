import { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { openUrl } from '@tauri-apps/plugin-opener'
import { Copy, Download, ExternalLink, Printer, X } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { tokens } from '../../../lib/tokens'
import { toast } from '../../../store/toastStore'
import { useEdicion } from '../../../lib/permisos'
import { useNavigationStore } from '../../../store/navigationStore'
import { leerPlano, type MesaPlano, type Plano } from '../../../lib/gastronomia/plano'
import { cerrarMesaRemoto, mesasRemoto, type MesaRemota } from '../../../lib/gastronomia/cartaOnline'
import { FORMAS } from '../../../lib/gastronomia/plano'
import { guardarPng, leerImpresos, porNumero, pngQrGeneral, textoImpreso } from '../../../lib/gastronomia/qrCarta'
import { registrarActividad } from '../../../lib/registrarActividad'
import { Boton } from '../../../components/ui/kit'
import { LeyendaEstados, NOMBRE_ESTADO, PlanoVista, type EstadoMesa } from './PlanoVista'
import { ModalQrMesas } from './ModalQrMesas'
import { QrSvg, type MarcaLocal } from './QrSvg'

// Ventana «QR de las mesas» (54, QRMesas.dc.html). Velora no abre ventanas aparte con la base de
// datos (las de la pantalla externa no la tienen): es un modal grande, a pantalla completa.
// Pestañas por salón; el plano dibujado como en el editor (sin mover nada) y la grilla de los QR:
// tocar una mesa marca su QR y al revés. El estado de cada mesa sale de carta-pc `mesas` y se
// actualiza cada 30 s mientras está abierta. El detalle: el QR grande con su link real, el estado,
// Reimprimir, Descargar PNG, Ver como cliente y Cerrar la sesión de la mesa.

const estadoDe = (r: MesaRemota | undefined): EstadoMesa => {
  const s = r?.sesion
  if (!s || s.estado === 'cerrada') return 'libre'
  if (s.estado === 'cuenta' || s.estado === 'pagada') return 'cuenta'
  return 'abierta'
}
const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })

export const VentanaQrMesas = ({ marca, onCerrar }: { marca: MarcaLocal; onCerrar: () => void }) => {
  const ed = useEdicion('configuracion')
  const [plano, setPlano] = useState<Plano | null>(null)
  const [salon, setSalon] = useState('')
  const [elegida, setElegida] = useState<string | null>(null)
  const [remotas, setRemotas] = useState<Map<string, MesaRemota>>(new Map())
  const [sinConexion, setSinConexion] = useState<string | null>(null)
  const [impresos, setImpresos] = useState<Map<string, { en: string; formato: string | null }>>(new Map())
  const [imprimir, setImprimir] = useState<{ salon?: string; mesas?: string[] } | null>(null)
  const [copiado, setCopiado] = useState(false)
  const [cerrando, setCerrando] = useState(false)

  const traerEstado = useCallback(async () => {
    try {
      const l = await mesasRemoto()
      setRemotas(new Map(l.map(m => [m.uid, m])))
      setSinConexion(null)
    } catch (e) { setSinConexion(e instanceof Error ? e.message : 'No se pudo traer el estado de las mesas.') }
  }, [])

  useEffect(() => {
    void Promise.all([leerPlano(), leerImpresos()]).then(([p, i]) => {
      setPlano(p); setImpresos(i)
      setSalon(p.salones[0].uid)
      setElegida([...p.mesas].filter(m => m.salonUid === p.salones[0].uid).sort(porNumero)[0]?.uid ?? null)
    }).catch(e => { console.error('plano', e); toast.error('No se pudo leer el plano.') })
    void traerEstado()
    const t = setInterval(() => void traerEstado(), 30_000)
    return () => clearInterval(t)
  }, [traerEstado])

  // Esc cierra la ventana (si no hay un modal encima).
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !imprimir) onCerrar() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [imprimir, onCerrar])

  const salonActual = plano?.salones.find(s => s.uid === salon)
  const mesas = useMemo(() => (plano?.mesas ?? []).filter(m => m.salonUid === salon).sort(porNumero), [plano, salon])
  const estado = (m: MesaPlano) => estadoDe(remotas.get(m.uid))
  const urlDe = (m: MesaPlano) => remotas.get(m.uid)?.url ?? m.qrUrl
  const m = mesas.find(x => x.uid === elegida) ?? mesas[0]

  const elegirSalon = (uid: string) => {
    setSalon(uid)
    setElegida((plano?.mesas ?? []).filter(x => x.salonUid === uid).sort(porNumero)[0]?.uid ?? null)
  }

  const copiar = async (url: string) => {
    try { await navigator.clipboard.writeText(url); setCopiado(true); setTimeout(() => setCopiado(false), 1500) } catch { toast.error('No se pudo copiar el link') }
  }
  const png = async (x: MesaPlano, url: string) => {
    try {
      const b = await pngQrGeneral({ url, nombre: marca.nombre, texto: '', color: marca.color, logo: null, formato: 'solo' })
      if (await guardarPng(b, `QR mesa ${x.numero}`)) toast.success('QR guardado')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar el QR') }
  }
  const cerrarSesion = async (x: MesaPlano) => {
    if (!window.confirm(`¿Cerrar la sesión de la mesa ${x.numero}? Los que están pidiendo en la mesa ${x.numero} ya no van a poder pedir.`)) return
    setCerrando(true)
    try {
      const ok = await cerrarMesaRemoto(x.uid)
      await registrarActividad({ modulo: 'Configuración', accion: 'Cerró la sesión de una mesa desde el QR', detalle: `Mesa ${x.numero}` })
      toast.success(ok ? `Sesión de la mesa ${x.numero} cerrada` : `La mesa ${x.numero} ya estaba libre`)
      await traerEstado()
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo cerrar la sesión.') }
    finally { setCerrando(false) }
  }

  const editarPlano = () => { onCerrar(); useNavigationStore.getState().pedir({ modulo: 'configuracion', seccion: 'plano' }) }

  const detalle = (x: MesaPlano) => {
    const url = urlDe(x)
    const e = estado(x)
    const s = remotas.get(x.uid)?.sesion
    const c = tokens.salon.estados[e]
    const ahora = e === 'libre'
      ? ['Libre · solo ver la carta', 'Si alguien escanea, ve la carta pero no puede pedir hasta que abran la mesa.']
      : e === 'cuenta'
        ? ['Pidió la cuenta', 'Ya no se pueden sumar rondas. Cuando pagan todo, la mesa se libera sola si así lo elegiste.']
        : [`Abierta desde las ${s ? hora(s.abierta_en) : '—'} · se puede pedir`, `${s?.personas ? `${s.personas} personas. ` : ''}${s?.mozo ? `La atiende ${s.mozo}. ` : ''}Al cerrar la mesa se cierra la sesión.`]
    const imp = impresos.get(x.uid)
    return (
      <div className="flex flex-col gap-4">
        <div className="flex items-start justify-between gap-2">
          <span className="flex flex-col gap-0.5">
            <b className="text-[26px] font-semibold leading-none">Mesa <span className="font-mono">{x.numero}</span></b>
            <span className="text-[12.5px] text-texto-2">{salonActual?.nombre} · {x.personas} personas · {(FORMAS.find(f => f.id === x.forma)?.nombre ?? x.forma).toLowerCase()}</span>
          </span>
          <span className="shrink-0 rounded-pastilla border px-2.5 py-1 text-[12px] font-bold" style={{ background: c.fondo, color: c.texto, borderColor: c.borde }}>{NOMBRE_ESTADO[e]}</span>
        </div>
        <div className="flex justify-center rounded-[14px] bg-superficie-suave p-4">
          {url ? <QrSvg datos={url} lado={200} color={marca.color} etiqueta={`QR de la mesa ${x.numero}`} />
            : <span className="py-16 text-center text-[13px] text-texto-2">Sin QR todavía: guardá el plano con internet para crearlo.</span>}
        </div>
        {url && (
          <div className="flex items-center gap-2">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-[12px] text-texto-3">Lleva a</span>
              <span className="truncate font-mono text-[12.5px]" title={url}>{url.replace(/^https?:\/\//, '')}</span>
            </span>
            <Boton className={cn('h-9 px-3', copiado && 'border-ok/30 bg-ok-suave text-ok')} onClick={() => void copiar(url)}><Copy size={14} aria-hidden="true" />{copiado ? 'Copiado' : 'Copiar'}</Boton>
          </div>
        )}
        <div className="flex flex-col gap-1 rounded-[12px] bg-fondo px-3.5 py-3">
          <b className="text-[13.5px]">{sinConexion ? 'Sin conexión: no se ve el estado ahora' : ahora[0]}</b>
          <span className="text-[12.5px] text-texto-2">{sinConexion ?? ahora[1]}</span>
        </div>
        <div className="flex flex-col gap-2">
          <Boton principal disabled={!url} onClick={() => setImprimir({ mesas: [x.uid] })} {...ed}><Printer size={15} aria-hidden="true" />Reimprimir este QR</Boton>
          <div className="grid grid-cols-2 gap-2">
            <Boton disabled={!url} onClick={() => url && void png(x, url)}><Download size={15} aria-hidden="true" />Descargar PNG</Boton>
            <Boton disabled={!url} onClick={() => url && void openUrl(url)}><ExternalLink size={15} aria-hidden="true" />Ver como cliente</Boton>
          </div>
          {e !== 'libre' && !sinConexion && (
            <Boton disabled={cerrando} onClick={() => void cerrarSesion(x)} className="border-error/40 text-error" {...ed}>Cerrar la sesión de la mesa ahora</Boton>
          )}
        </div>
        <span className="text-[12.5px] text-texto-2">
          {imp ? `${textoImpreso(imp.en, imp.formato)} ` : 'Todavía no se imprimió. '}Reimprimilo solo si se rompe o se pierde: el QR nuevo es igual al anterior.
        </span>
      </div>
    )
  }

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="QR de las mesas" className="fixed inset-0 z-[90] flex flex-col overflow-hidden bg-fondo text-cuerpo text-texto animate-overlay-in">
      <div className="flex shrink-0 flex-wrap items-end justify-between gap-4 border-b border-borde px-8 pb-4 pt-6">
        <span className="flex flex-col gap-1">
          <span className="text-[13px] text-texto-2">Configuración · Carta online</span>
          <h1 className="text-[30px] font-semibold leading-none tracking-[-0.02em]">QR de las mesas</h1>
        </span>
        <span className="flex flex-wrap items-center gap-2.5">
          {plano && plano.salones.length > 1 && (
            <span role="tablist" aria-label="Salones" className="flex gap-1 rounded-[12px] bg-superficie-suave p-1">
              {plano.salones.map(s => (
                <button key={s.uid} type="button" role="tab" aria-selected={s.uid === salon} onClick={() => elegirSalon(s.uid)}
                  className={cn('min-h-10 min-w-[110px] rounded-[9px] px-3.5 text-[13px] font-semibold', s.uid === salon ? 'bg-superficie text-texto shadow' : 'text-texto-2')}>
                  {s.nombre} · {plano.mesas.filter(x => x.salonUid === s.uid).length}
                </button>
              ))}
            </span>
          )}
          <Boton principal disabled={!mesas.some(x => x.qrUrl)} onClick={() => setImprimir({ salon })} {...ed}><Printer size={15} aria-hidden="true" />Imprimir todos</Boton>
          <Boton onClick={onCerrar}><X size={15} aria-hidden="true" />Cerrar ventana</Boton>
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-8 py-5">
        <p className="mb-4 text-[13px] text-texto-2">
          Cada mesa del plano tiene su QR fijo. Tocá una mesa o un QR y se marcan los dos. Si movés una mesa en el plano o le cambiás el número, su QR sigue siendo el mismo.{' '}
          <button type="button" onClick={editarPlano} className="font-semibold text-acento-texto hover:underline">Editar el plano</button>
        </p>
        {sinConexion && <p role="status" className="mb-3 text-[13px] text-alerta">{sinConexion}</p>}
        {!plano || !salonActual ? <p className="text-[13px] text-texto-2">Cargando…</p> : (
          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
            <div className="flex min-w-0 flex-col gap-5">
              <section className="flex flex-col gap-3 rounded-[18px] border border-borde bg-superficie p-4" data-ayuda="qr-mesas-plano">
                <div className="flex items-baseline justify-between gap-2">
                  <b className="text-[15px]">Plano · {salonActual.nombre}</b>
                  <span className="text-[12.5px] text-texto-2">Tocá una mesa para ver su QR</span>
                </div>
                <PlanoVista salon={salonActual} mesas={mesas} estado={estado} elegida={m?.uid ?? null} onElegir={setElegida} />
                <LeyendaEstados />
              </section>
              <section className="flex flex-col gap-3 rounded-[18px] border border-borde bg-superficie p-4" data-ayuda="qr-mesas-grilla">
                <div className="flex items-baseline justify-between gap-2">
                  <b className="text-[15px]">Todos los QR · {salonActual.nombre}</b>
                  <span className="text-[12.5px] text-texto-2">{mesas.length} mesas · {mesas.filter(x => urlDe(x)).length} QR</span>
                </div>
                {!mesas.length ? <span className="text-[13px] text-texto-2">Este salón no tiene mesas.</span> : (
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-2.5">
                    {mesas.map(x => {
                      const url = urlDe(x)
                      const e = estado(x)
                      const sel = x.uid === m?.uid
                      return (
                        <button key={x.uid} type="button" aria-pressed={sel} onClick={() => setElegida(x.uid)}
                          className={cn('flex flex-col items-center gap-1.5 rounded-[14px] px-1.5 py-2.5', sel ? 'border-2 border-texto bg-fondo' : 'border border-borde bg-superficie')}>
                          {url ? <QrSvg datos={url} lado={84} color={marca.color} etiqueta={`QR de la mesa ${x.numero}`} /> : <span className="flex h-[84px] items-center text-[11px] text-texto-3">Sin QR</span>}
                          <b className="text-[13px]">Mesa {x.numero}</b>
                          <span className="flex items-center gap-1.5 text-[11.5px] text-texto-2">
                            <span aria-hidden="true" className="h-2 w-2 rounded-pastilla" style={{ background: tokens.salon.estados[e].punto }} />{NOMBRE_ESTADO[e]}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                )}
              </section>
            </div>
            <aside className="flex flex-col rounded-[18px] border border-borde bg-superficie p-5 xl:sticky xl:top-0" data-ayuda="qr-mesas-detalle">
              {m ? detalle(m) : <span className="text-[13px] text-texto-2">Elegí una mesa.</span>}
            </aside>
          </div>
        )}
      </div>

      {imprimir && (
        <ModalQrMesas marca={marca} salonInicial={imprimir.salon} mesasIniciales={imprimir.mesas}
          onCerrar={() => setImprimir(null)} onImpreso={() => void leerImpresos().then(setImpresos)} />
      )}
    </div>,
    document.body,
  )
}
