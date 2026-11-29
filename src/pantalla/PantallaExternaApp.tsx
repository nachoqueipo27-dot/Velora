import { useEffect, useRef, useState } from 'react'
import { cn } from '../lib/utils'
import { listarSalidas, resolverSalida } from '../lib/pantalla/audio'
import { emit, listen } from '@tauri-apps/api/event'
import { ClienteVista, Escalado, lienzo } from '../components/pantalla/ClienteVista'
import { Videos } from '../components/pantalla/Videos'
import { sonarDingDing, sonarPrueba } from '../lib/pantalla/sonido'
import {
  ESTADO_VACIO, EV_AUDIO, EV_CONFIG, EV_DEMO, EV_ESTADO, EV_PEDIR, EV_PEDIR_AUDIO, EV_PROBAR_SONIDO, MOMENTOS_DE_COBRO, OPCIONES_POR_DEFECTO, ejemploCliente,
  type ConfigPublica, type EstadoAudio, type EstadoCliente, type Momento, type SalidaAudio,
} from '../lib/pantalla/tipos'
import '../components/pantalla/pantalla.css'

// Ventana externa (desde 3.3.0): una por monitor en uso. Solo ESCUCHA a la ventana del cajero
// (estado de la venta y configuración): no tiene acceso a la base ni a los stores con datos.
// Al abrir pide el estado actual, por si la venta ya estaba empezada.
// 38c: lista los parlantes (con los ids de ESTA ventana), usa el elegido para los videos y el ding
// y se lo cuenta a la del cajero (EV_AUDIO). Si se desenchufa o cambia una salida (devicechange),
// vuelve a resolver sin cortar el video.

const ruta = () => {
  const [camino, q] = window.location.hash.replace(/^#/, '').split('?')
  return { camino, params: new URLSearchParams(q ?? '') }
}

/** "Identificar": el número gigante de esta pantalla. */
const Numero = ({ n }: { n: string }) => (
  <div className="vlr-externa flex h-screen w-screen items-center justify-center bg-texto font-sans text-[50vh] font-semibold leading-none text-superficie">{n}</div>
)

const useVentanaVertical = () => {
  const [v, setV] = useState(() => window.innerHeight > window.innerWidth)
  useEffect(() => { const f = () => setV(window.innerHeight > window.innerWidth); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f) }, [])
  return v
}

const Externa = ({ clave }: { clave: string }) => {
  const [estado, setEstado] = useState<EstadoCliente>(ESTADO_VACIO)
  const [config, setConfig] = useState<ConfigPublica | null>(null)
  const [demo, setDemo] = useState<EstadoCliente | null>(null)
  const ventanaVertical = useVentanaVertical()
  const ultimo = useRef(estado)
  ultimo.current = estado
  const configRef = useRef(config)
  configRef.current = config

  useEffect(() => {
    const quitar = [
      listen<EstadoCliente>(EV_ESTADO, e => setEstado(e.payload)),
      listen<ConfigPublica>(EV_CONFIG, e => setConfig(e.payload)),
      // "Probar con una venta de ejemplo": unos segundos de cada momento y vuelve a lo real.
      listen<{ clave: string }>(EV_DEMO, e => {
        if (e.payload.clave !== clave) return
        const pasos: [Momento, number][] = [['escaneando', 0], ['cobrando', 4000], ['transferencia', 8000], ['gracias', 12000]]
        for (const [m, ms] of pasos) setTimeout(() => setDemo(ejemploCliente(m, ultimo.current)), ms)
        setTimeout(() => setDemo(null), 18000)
      }),
    ]
    // Pide el estado y la configuración (y otra vez si todavía no llegaron).
    const pedir = () => { void emit(EV_PEDIR).catch(() => {}) }
    void Promise.all(quitar).then(pedir)
    const t = setInterval(() => { if (!configRef.current) pedir() }, 3000)
    return () => { clearInterval(t); quitar.forEach(p => void p.then(f => f())) }
  }, [clave])

  const op = { ...OPCIONES_POR_DEFECTO, ...(config?.monitores[clave] ?? {}) }

  // ── Sonido (38c) ──
  const [salidas, setSalidas] = useState<{ salidas: SalidaAudio[]; conNombres: boolean } | null>(null)
  const [bloqueado, setBloqueado] = useState<string | null>(null)
  useEffect(() => {
    let vivo = true
    const leer = () => { void listarSalidas().then(r => { if (vivo) setSalidas(r) }) }
    leer()
    navigator.mediaDevices?.addEventListener?.('devicechange', leer)
    return () => { vivo = false; navigator.mediaDevices?.removeEventListener?.('devicechange', leer) }
  }, [])
  const resuelta = salidas ? resolverSalida(op.salidaAudio, salidas.salidas) : { id: '', noEsta: false }
  const volVideos = op.volumen ?? config?.volumen ?? 60
  const audio = useRef({ resuelta, volVideos, salidas, bloqueado })
  audio.current = { resuelta, volVideos, salidas, bloqueado }
  const contar = () => {
    const a = audio.current
    if (!a.salidas) return
    const e: EstadoAudio = { clave, salidas: a.salidas.salidas, conNombres: a.salidas.conNombres, usada: a.resuelta.id, elegidaNoEsta: a.resuelta.noEsta, bloqueado: a.bloqueado }
    void emit(EV_AUDIO, e).catch(() => {})
  }
  useEffect(contar, [salidas, resuelta.id, resuelta.noEsta, bloqueado]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const quitar = [
      listen(EV_PEDIR_AUDIO, () => contar()),
      listen<{ clave: string }>(EV_PROBAR_SONIDO, e => { if (e.payload.clave === clave) sonarPrueba(audio.current.volVideos, audio.current.resuelta.id) }),
    ]
    return () => quitar.forEach(p => void p.then(f => f()))
  }, [clave]) // eslint-disable-line react-hooks/exhaustive-deps
  const real = demo ?? estado
  const mostrar: EstadoCliente = op.uso === 'pagos' && !op.duplicar && !demo ? { ...real, momento: 'reposo', items: [] } : real
  const enVideos = op.uso === 'videos' && !demo && !(op.pasarAPagos && MOMENTOS_DE_COBRO.includes(mostrar.momento))

  // "Ding-ding" al entrar en "Gracias" o "Recibimos tu transferencia" (si la pantalla muestra el cobro).
  const previo = useRef<Momento>(mostrar.momento)
  useEffect(() => {
    const m = enVideos ? 'reposo' : mostrar.momento
    if (m !== previo.current && (m === 'gracias' || m === 'transferencia-recibida') && config && !config.silencio) sonarDingDing(config.volumen, resuelta.id)
    previo.current = m
  }, [mostrar.momento, enVideos, config])

  const vertical = op.orientacion === 'vertical'
  const rotar = vertical !== ventanaVertical
  const { ancho, alto } = lienzo(vertical, op.letraGrande)
  if (op.uso === 'videos') {
    // Mientras se muestra el cobro, el video sigue atrás con el volumen bajo y vuelve después.
    const w = rotar ? window.innerHeight : window.innerWidth
    const h = rotar ? window.innerWidth : window.innerHeight
    return (
      <div className="vlr-externa relative h-screen w-screen bg-texto">
        <div className={cn('absolute inset-0', !enVideos && 'opacity-0')}>
          <Escalado ancho={w} alto={h} rotar={rotar}>
            {config && <Videos carpeta={config.carpeta} archivos={config.archivos} segundosImagen={config.segundosImagen} bucle={op.bucle} sinSonido={op.sinSonido}
              volumen={volVideos} salidaId={resuelta.id} atenuado={!enVideos} onBloqueado={setBloqueado} />}
          </Escalado>
        </div>
        {!enVideos && (
          <div className="absolute inset-0 bg-superficie-suave">
            <Escalado ancho={ancho} alto={alto} rotar={rotar}>
              <ClienteVista estado={mostrar} opciones={op} ancho={ancho} alto={alto} />
            </Escalado>
          </div>
        )}
      </div>
    )
  }
  return (
    <div className="vlr-externa h-screen w-screen bg-superficie-suave">
      <Escalado ancho={ancho} alto={alto} rotar={rotar}>
        <ClienteVista estado={mostrar} opciones={op} ancho={ancho} alto={alto} />
      </Escalado>
    </div>
  )
}

export const PantallaExternaApp = () => {
  const { camino, params } = ruta()
  useEffect(() => {
    // Nunca se puede seleccionar ni arrastrar nada ni abrir el menú del navegador.
    const no = (e: Event) => e.preventDefault()
    window.addEventListener('contextmenu', no)
    return () => window.removeEventListener('contextmenu', no)
  }, [])
  if (camino === '/pantalla/numero') return <Numero n={params.get('n') ?? '?'} />
  return <Externa clave={params.get('monitor') ?? ''} />
}
