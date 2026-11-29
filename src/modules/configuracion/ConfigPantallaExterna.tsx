import { useEffect, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Film, Image as ImagenIcono, Info, MonitorUp, Speaker, Trash2, TriangleAlert, Volume2 } from 'lucide-react'
import { cn } from '../../lib/utils'
import { toast } from '../../store/toastStore'
import { useEdicion } from '../../lib/permisos'
import {
  agregarArchivos, carpetaPantalla, identificarPantallas, moverArchivo, numerar, probarPantalla, probarSonidoPantalla, quitarArchivo, urlArchivo, usePantallaStore,
} from '../../lib/pantalla/monitores'
import { salidaSugerida } from '../../lib/pantalla/audio'
import { useClienteStore } from '../../lib/pantalla/cliente'
import { sonarDingDing } from '../../lib/pantalla/sonido'
import { OPCIONES_POR_DEFECTO, ejemploCliente, type MonitorInfo, type Momento, type OpcionesMonitor, type UsoMonitor } from '../../lib/pantalla/tipos'
import { ClienteVista, Escalado, lienzo } from '../../components/pantalla/ClienteVista'
import { Boton, Segmentado, campo, panel } from '../../components/ui/kit'

// Configuración → Punto de venta → Pantalla externa (PantallaExterna.dc.html). Los monitores
// extra se detectan solos; cada uno se usa para Pagos (la venta al cliente), Videos o nada.

type Monitor = MonitorInfo & { numero: number }

const USOS: { id: UsoMonitor; label: string }[] = [{ id: 'pagos', label: 'Pagos' }, { id: 'videos', label: 'Videos' }, { id: 'off', label: 'Sin usar' }]
const nombreSistema = (m: MonitorInfo) => m.modelo || m.nombre.replace(/^\\\\\.\\/, '') || 'Pantalla'
const resolucion = (m: MonitorInfo) => `${m.ancho} × ${m.alto}`
const duracion = (s: number | null) => (s == null ? '' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`)

const Ayuda = ({ children }: { children: ReactNode }) => (
  <div className="flex items-start gap-2 rounded-control bg-fondo px-3 py-2.5 text-[12.5px] leading-normal text-texto-2">
    <Info size={14} className="mt-0.5 shrink-0 text-texto-3" aria-hidden="true" /><span>{children}</span>
  </div>
)

/** Casilla con su línea de ayuda debajo. */
const Opcion = ({ titulo, ayuda, activo, onCambiar, disabled }: { titulo: string; ayuda: string; activo: boolean; onCambiar: (v: boolean) => void; disabled?: boolean }) => (
  <label className={cn('flex items-start gap-3 pt-3 text-[14px]', disabled ? 'opacity-60' : 'cursor-pointer')}>
    <input type="checkbox" checked={activo} disabled={disabled} onChange={e => onCambiar(e.target.checked)} className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-texto" />
    <span className="flex-1"><span className="block">{titulo}</span><span className="mt-0.5 block text-[12.5px] text-texto-2">{ayuda}</span></span>
  </label>
)

const Orientacion = ({ op, cambiar, disabled }: { op: OpcionesMonitor; cambiar: (c: Partial<OpcionesMonitor>) => void; disabled: boolean }) => (
  <label className="flex flex-col gap-1.5 pt-3 text-[13px] text-texto-2">Orientación de la pantalla
    <select value={op.orientacion} onChange={e => cambiar({ orientacion: e.target.value as OpcionesMonitor['orientacion'] })} disabled={disabled} className={cn(campo, 'w-48')}>
      <option value="horizontal">Horizontal</option><option value="vertical">Vertical</option>
    </select>
    <span className="text-[12.5px]">Vertical: para una pantalla colgada parada. Si Windows ya la muestra vertical, se acomoda sola; si no, Velora gira el contenido.</span>
  </label>
)

/** Selector de uso (Pagos / Videos / Sin usar). */
const Uso = ({ m, op, cambiar, disabled }: { m: Monitor; op: OpcionesMonitor; cambiar: (c: Partial<OpcionesMonitor>) => void; disabled: boolean }) => (
  <div className={cn(disabled && 'pointer-events-none opacity-60')}>
    <Segmentado etiqueta={`Uso de la pantalla ${m.numero}`} chico valor={op.uso} onCambiar={uso => cambiar({ uso })} opciones={USOS} />
  </div>
)

const Aviso = ({ children }: { children: ReactNode }) => (
  <p className="mt-1 flex items-start gap-2 rounded-control border border-alerta/30 bg-alerta-suave px-3 py-2 text-[12.5px]">
    <TriangleAlert size={14} className="mt-0.5 shrink-0 text-alerta" aria-hidden="true" /><span>{children}</span>
  </p>
)

const PREDETERMINADA = ''
const FALTA = '__falta'

/**
 * Sonido de una pantalla (38c): con o sin sonido (Videos), por qué parlante sale, el volumen de
 * los videos y "Probar sonido". La lista la manda la ventana de esa pantalla (con sus propios ids).
 */
const BloqueSonido = ({ m, op, cambiar, disabled, videos, volumenCobro }: {
  m: Monitor; op: OpcionesMonitor; cambiar: (c: Partial<OpcionesMonitor>) => void; disabled: boolean; videos: boolean; volumenCobro: number
}) => {
  const estado = usePantallaStore(s => s.audio[m.clave])
  const salidas = estado?.salidas ?? []
  const elegida = op.salidaAudio
  const actual = !elegida ? PREDETERMINADA : (salidas.find(x => x.id === elegida.id) ?? salidas.find(x => x.nombre === elegida.nombre))?.id ?? FALTA
  const sugerida = salidaSugerida(salidas, m.modelo)
  const vol = op.volumen ?? volumenCobro
  const [volumen, setVolumen] = useState(vol)
  useEffect(() => setVolumen(vol), [vol])
  const mudo = videos && op.sinSonido
  return (
    <div className="mt-3 flex flex-col gap-2 border-t border-borde pt-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-[14px] font-medium"><Speaker size={15} className="text-texto-3" aria-hidden="true" />Sonido</span>
        {videos && (
          <div className={cn(disabled && 'pointer-events-none opacity-60')}>
            <Segmentado etiqueta={`Sonido de los videos de la pantalla ${m.numero}`} chico valor={op.sinSonido ? 'sin' : 'con'}
              onCambiar={v => cambiar({ sinSonido: v === 'sin' })} opciones={[{ id: 'con', label: 'Con sonido' }, { id: 'sin', label: 'Sin sonido' }]} />
          </div>
        )}
      </div>
      {videos && <span className="text-[12.5px] text-texto-2">Sin sonido, los videos se pasan mudos (recomendado si la pantalla está cerca de la caja). Con sonido, salen por el parlante de abajo.</span>}
      <label className={cn('flex flex-col gap-1.5 pt-1 text-[13px] text-texto-2', mudo && 'opacity-60')}>Salida de audio
        <select value={actual} disabled={disabled || mudo} className={campo}
          onChange={e => {
            const v = e.target.value
            if (v === FALTA) return
            const s = salidas.find(x => x.id === v)
            cambiar({ salidaAudio: s ? { id: s.id, nombre: s.nombre } : null })
          }}>
          <option value={PREDETERMINADA}>La salida predeterminada de Windows</option>
          {salidas.map(x => <option key={x.id} value={x.id}>{x.nombre}{x.id === sugerida ? ' · Sugerida: parece el parlante de esta pantalla' : ''}</option>)}
          {actual === FALTA && elegida && <option value={FALTA}>{elegida.nombre} (no está conectado)</option>}
        </select>
        <span className="text-[12.5px]">
          {videos ? 'Por dónde salen los videos y el «ding» del cobro de esta pantalla.' : 'Por dónde sale el «ding» del cobro en esta pantalla.'} Si es una tele por HDMI, elegí la de la tele para que no suene en los parlantes del cajero.
        </span>
      </label>
      {!estado && <span className="text-[12.5px] text-texto-3">Esperando a la pantalla para leer sus parlantes…</span>}
      {estado && !estado.conNombres && salidas.length > 0 && <Aviso>Windows no dio los nombres de los parlantes: aparecen como «Salida 1, Salida 2…». Elegí una y tocá «Probar sonido» para ver cuál es.</Aviso>}
      {estado?.elegidaNoEsta && <Aviso>El parlante elegido no está conectado: suena por la salida predeterminada de Windows. Vuelve solo cuando se conecte.</Aviso>}
      {videos && !op.sinSonido && estado?.bloqueado && <Aviso>Windows bloqueó el sonido de los videos: {estado.bloqueado}. Los videos siguen pasando, sin sonido.</Aviso>}
      {videos && (
        <div className={cn('flex flex-col gap-1 pt-1', mudo && 'opacity-60')}>
          <div className="flex items-center gap-3">
            <Volume2 size={16} className="text-texto-3" aria-hidden="true" />
            <input type="range" min={0} max={100} step={5} value={volumen} disabled={disabled || mudo} aria-label={`Volumen de los videos de la pantalla ${m.numero}`}
              onChange={e => setVolumen(Number(e.target.value))}
              onPointerUp={() => cambiar({ volumen })} onKeyUp={() => cambiar({ volumen })} className="flex-1 accent-texto" />
            <span className="w-10 text-right font-mono text-[13px]">{volumen}</span>
          </div>
          <span className="text-[12.5px] text-texto-2">Volumen de los videos de esta pantalla. Mientras muestra el cobro, baja solo y después vuelve.</span>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Boton className="h-9" onClick={() => void probarSonidoPantalla(m.clave).catch(() => {})} disabled={!estado}>Probar sonido</Boton>
        <span className="text-[12px] text-texto-3">Un tono corto por la salida elegida, para confirmar que es la correcta.</span>
      </div>
    </div>
  )
}

const Cabecera = ({ m, op, cambiar, disabled, detalle }: { m: Monitor; op: OpcionesMonitor; cambiar: (c: Partial<OpcionesMonitor>) => void; disabled: boolean; detalle: string }) => (
  <div className="flex flex-wrap items-center gap-3 py-3">
    <span className="min-w-[160px] flex-1">
      <span className="block text-[15px] font-semibold">Pantalla {m.numero}</span>
      <span className="mt-0.5 block text-[12px] text-texto-2">{nombreSistema(m)} · {resolucion(m)} · {detalle}</span>
    </span>
    <Uso m={m} op={op} cambiar={cambiar} disabled={disabled} />
  </div>
)

export const ConfigPantallaExterna = () => {
  const { config, monitores, cargada, cargar, refrescar, opciones, cambiar } = usePantallaStore()
  const ultimo = useClienteStore(s => s.ultimo)
  const ed = useEdicion('configuracion')
  const bloq = 'disabled' in ed
  const [carpeta, setCarpeta] = useState('')
  const [agregando, setAgregando] = useState(false)
  const [vista, setVista] = useState<'vivo' | Momento>('vivo')
  const [segundos, setSegundos] = useState(String(config.segundosImagen))

  useEffect(() => { if (!cargada) void cargar(); void refrescar().catch(() => {}); void carpetaPantalla().then(setCarpeta) }, [cargada, cargar, refrescar])
  useEffect(() => setSegundos(String(config.segundosImagen)), [config.segundosImagen])

  const lista = numerar(monitores)
  const extras = lista.filter(m => !m.principal)
  const op = (m: MonitorInfo): OpcionesMonitor => ({ ...OPCIONES_POR_DEFECTO, ...(config.monitores[m.clave] ?? config.predeterminadas ?? {}) })
  const cambiador = (m: MonitorInfo) => (c: Partial<OpcionesMonitor>) => { void opciones(m.clave, c).catch(e => toast.error(e instanceof Error ? e.message : 'No se pudo guardar')) }
  const pagos = extras.filter(m => op(m).uso === 'pagos')
  const videos = extras.filter(m => op(m).uso === 'videos')
  const sinUsar = extras.filter(m => op(m).uso === 'off')
  const desconectadas = Object.entries(config.monitores).filter(([k, o]) => o.uso !== 'off' && !monitores.some(m => m.clave === k))
  const maxAncho = Math.max(1, ...lista.map(m => m.ancho))

  const identificar = () => { void identificarPantallas().catch(e => toast.error(e instanceof Error ? e.message : 'No se pudo identificar')) }
  const agregar = async () => {
    setAgregando(true)
    try {
      const r = await agregarArchivos()
      if (r.agregados) toast.success(r.agregados === 1 ? 'Archivo agregado' : `${r.agregados} archivos agregados`)
      if (r.errores.length) toast.error(r.errores.join(' · '))
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo agregar') }
    finally { setAgregando(false) }
  }
  const guardarSegundos = () => {
    const n = Math.round(Number(segundos))
    if (!Number.isFinite(n) || n < 2 || n > 120) { setSegundos(String(config.segundosImagen)); return }
    if (n !== config.segundosImagen) void cambiar(c => ({ ...c, segundosImagen: n }))
  }

  const previa = vista === 'vivo' ? ultimo : ejemploCliente(vista, ultimo)
  const pPrevia = pagos[0] ? op(pagos[0]) : OPCIONES_POR_DEFECTO
  const tam = lienzo(false, pPrevia.letraGrande)

  return (
    <div className="flex flex-col gap-4 text-cuerpo text-texto">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-titulo font-semibold">Pantalla externa</h2>
          <p className="text-[12px] text-texto-3">
            {lista.length} pantalla{lista.length === 1 ? '' : 's'} detectada{lista.length === 1 ? '' : 's'} · se revisa sola cada pocos segundos, sin internet.
          </p>
        </div>
        <Boton onClick={identificar} disabled={!lista.length}><MonitorUp size={14} />Identificar pantallas</Boton>
      </header>

      {/* Las pantallas como están conectadas (la 1 es la del cajero). */}
      <section aria-label="Pantallas conectadas" className="flex flex-wrap items-end justify-center gap-5 rounded-panel bg-superficie-suave p-5">
        {lista.map(m => {
          const uso = m.principal ? null : op(m).uso
          const w = Math.round(110 + 90 * (m.ancho / maxAncho))
          const h = Math.round(w * Math.min(1.8, m.alto / m.ancho))
          return (
            <div key={m.clave} className="flex flex-col items-center gap-2">
              <div style={{ width: w, height: h }} className={cn('flex flex-col items-center justify-center gap-1 rounded-[8px] border-[3px] border-texto',
                m.principal ? 'bg-texto text-superficie' : uso === 'pagos' ? 'bg-acento-suave text-acento-texto' : uso === 'videos' ? 'bg-info/10 text-info' : 'bg-superficie text-texto-3')}>
                <span className="text-[30px] font-semibold leading-none">{m.numero}</span>
                <span className="text-[11px] font-medium">{m.principal ? 'Cajero' : USOS.find(u => u.id === uso)?.label}</span>
              </div>
              <div className="h-2.5 w-3.5 bg-texto" aria-hidden="true" />
              <div className="text-center text-[12px] text-texto-2">Pantalla {m.numero}<br /><span className="text-texto-3">{m.principal ? 'La del cajero' : resolucion(m)}</span></div>
            </div>
          )
        })}
      </section>

      <Ayuda>
        En Windows, las pantallas tienen que estar en modo <strong className="font-semibold text-texto">Extender</strong> (Windows + P). «Duplicar venta» en Velora no es el
        «Duplicar» de Windows: muestra solo la venta en curso, nunca lo que ve el cajero. Las pantallas externas no toman el teclado: el lector sigue escribiendo en Velora.
      </Ayuda>

      {extras.length === 0 && (
        <p className="rounded-panel border border-dashed border-borde-fuerte p-5 text-center text-[13px] text-texto-2">
          No hay pantallas extra conectadas. Conectá un monitor o una tele (HDMI) y ponela en modo Extender: aparece acá sola.
        </p>
      )}

      <div className="flex flex-wrap items-start gap-4">
        {/* ── Pagos ── */}
        <section className="flex min-w-0 flex-[1_1_420px] flex-col gap-3">
          <div className="flex items-center gap-2.5 px-1"><span className="h-2.5 w-2.5 rounded-[3px] bg-acento" /><h3 className="text-[15px] font-semibold">Pagos</h3><span className="text-[13px] text-texto-2">· muestran la venta al cliente</span></div>
          {pagos.map(m => {
            const o = op(m); const c = cambiador(m)
            return (
              <article key={m.clave} className={cn(panel, 'px-[18px] pb-4 pt-1.5')}>
                <Cabecera m={m} op={o} cambiar={c} disabled={bloq} detalle={o.duplicar ? 'duplicando la venta' : 'en pausa'} />
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-borde py-3">
                  <span className="text-[14px] font-medium">Duplicar venta en esta pantalla</span>
                  <Boton principal={o.duplicar} aria-pressed={o.duplicar} onClick={() => c({ duplicar: !o.duplicar })} disabled={bloq} className="h-9">{o.duplicar ? 'Duplicando' : 'Duplicar'}</Boton>
                </div>
                <Ayuda>El cliente ve cada producto que escaneás, el total, el QR de Mercado Pago al cobrar y el vuelto. Nunca muestra costos, márgenes ni datos de la caja. En pausa, queda en reposo (promociones y la hora).</Ayuda>
                <Opcion titulo="Mostrar el QR de Mercado Pago grande al cobrar" ayuda="El mismo QR que ve el cajero, grande para escanearlo desde lejos. Apagado, sale más chico." activo={o.qrGrande} onCambiar={v => c({ qrGrande: v })} disabled={bloq} />
                <Opcion titulo="Mostrar cupón y QR de reseña al terminar" ayuda="En el «Gracias»: el descuento para la próxima compra y el QR para dejar una reseña en Google (si están activados en Configuración → Ticket)." activo={o.cuponResena} onCambiar={v => c({ cuponResena: v })} disabled={bloq} />
                <Opcion titulo="Letra grande (pantalla lejos del mostrador)" ayuda="Agranda todo para que se lea desde más lejos." activo={o.letraGrande} onCambiar={v => c({ letraGrande: v })} disabled={bloq} />
                <Orientacion op={o} cambiar={c} disabled={bloq} />
                <BloqueSonido m={m} op={o} cambiar={c} disabled={bloq} videos={false} volumenCobro={config.volumen} />
                <div className="flex flex-wrap items-center gap-2 pt-3.5">
                  <Boton className="h-9" onClick={() => void probarPantalla(m.clave)}>Probar con una venta de ejemplo</Boton>
                  <span className="text-[12px] text-texto-3">Muestra unos segundos cada momento (productos, QR, transferencia, gracias) en esa pantalla.</span>
                </div>
              </article>
            )
          })}
          {pagos.length === 0 && <div className="rounded-panel border-[1.5px] border-dashed border-borde-fuerte p-5 text-center text-[13px] text-texto-2">Ninguna pantalla para pagos. Elegí «Pagos» en una pantalla para mostrarle la venta al cliente.</div>}
        </section>

        <div className="hidden w-px self-stretch bg-borde-fuerte lg:block" aria-hidden="true" />

        {/* ── Videos ── */}
        <section className="flex min-w-0 flex-[1_1_420px] flex-col gap-3">
          <div className="flex items-center gap-2.5 px-1"><span className="h-2.5 w-2.5 rounded-[3px] bg-info" /><h3 className="text-[15px] font-semibold">Videos</h3><span className="text-[13px] text-texto-2">· pasan contenido sin parar</span></div>
          {videos.map(m => {
            const o = op(m); const c = cambiador(m)
            return (
              <article key={m.clave} className={cn(panel, 'px-[18px] pb-4 pt-1.5')}>
                <Cabecera m={m} op={o} cambiar={c} disabled={bloq} detalle={`${config.archivos.length} archivo${config.archivos.length === 1 ? '' : 's'}`} />
                <div className="border-t border-borde" />
                <Opcion titulo="Repetir en bucle" ayuda="Al terminar la lista vuelve a empezar. Apagado, se queda en negro al final." activo={o.bucle} onCambiar={v => c({ bucle: v })} disabled={bloq} />
                <Opcion titulo="Pasar a Pagos durante el cobro" ayuda="Mientras se cobra muestra el QR o el alias con el total; el video sigue atrás con el volumen bajo y después vuelve." activo={o.pasarAPagos} onCambiar={v => c({ pasarAPagos: v })} disabled={bloq} />
                <Orientacion op={o} cambiar={c} disabled={bloq} />
                <BloqueSonido m={m} op={o} cambiar={c} disabled={bloq} videos volumenCobro={config.volumen} />
              </article>
            )
          })}
          {videos.length === 0 && <div className="rounded-panel border-[1.5px] border-dashed border-borde-fuerte p-5 text-center text-[13px] text-texto-2">Ninguna pantalla con videos. Elegí «Videos» en una pantalla para pasar contenido.</div>}

          {/* La lista de videos e imágenes (la misma para todas las pantallas de Videos). */}
          <article className={cn(panel, 'flex flex-col gap-1 px-[18px] py-4')}>
            <span className="text-[14px] font-medium">Videos e imágenes</span>
            {config.archivos.length === 0 && <span className="py-2 text-[13px] text-texto-3">Todavía no hay archivos.</span>}
            {config.archivos.map((a, i) => (
              <div key={a.archivo} className="flex items-center gap-3 border-b border-borde py-2 text-[13px] last:border-0">
                <span className="flex h-[34px] w-[60px] shrink-0 items-center justify-center overflow-hidden rounded-[6px] bg-texto text-superficie">
                  {carpeta && !a.error ? (a.tipo === 'imagen'
                    ? <img src={urlArchivo(carpeta, a)} alt="" className="h-full w-full object-cover" />
                    : <video src={`${urlArchivo(carpeta, a)}#t=1`} muted preload="metadata" className="h-full w-full object-cover" />)
                    : a.tipo === 'imagen' ? <ImagenIcono size={14} /> : <Film size={14} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{a.nombre}</span>
                  <span className={cn('block text-[12px]', a.error ? 'text-error' : 'text-texto-3')}>
                    {a.error ?? (a.tipo === 'imagen' ? `Imagen · ${config.segundosImagen} segundos` : `Video${a.duracion != null ? ` · ${duracion(a.duracion)}` : ''}`)}
                  </span>
                </span>
                <button type="button" aria-label="Subir" title="Subir" disabled={bloq || i === 0} onClick={() => void moverArchivo(i, -1)} className="rounded-control p-1.5 text-texto-3 hover:bg-superficie-suave hover:text-texto disabled:opacity-30"><ArrowUp size={14} /></button>
                <button type="button" aria-label="Bajar" title="Bajar" disabled={bloq || i === config.archivos.length - 1} onClick={() => void moverArchivo(i, 1)} className="rounded-control p-1.5 text-texto-3 hover:bg-superficie-suave hover:text-texto disabled:opacity-30"><ArrowDown size={14} /></button>
                <button type="button" aria-label={`Quitar ${a.nombre}`} title="Quitar" disabled={bloq} onClick={() => void quitarArchivo(a)} className="rounded-control p-1.5 text-texto-3 hover:bg-superficie-suave hover:text-error disabled:opacity-30"><Trash2 size={14} /></button>
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Boton className="h-9" onClick={() => void agregar()} disabled={bloq || agregando}>{agregando ? 'Copiando…' : 'Agregar video o imagen'}</Boton>
              <label className="flex items-center gap-2 text-[13px] text-texto-2">Cada imagen dura
                <input value={segundos} onChange={e => setSegundos(e.target.value.replace(/\D/g, ''))} onBlur={guardarSegundos} disabled={bloq} inputMode="numeric" aria-label="Segundos por imagen" className={cn(campo, 'h-8 w-14 text-center font-mono')} /> segundos
              </label>
            </div>
            <Ayuda>
              Los videos e imágenes se copian a la PC y se pasan en este orden, sin internet. Formatos: MP4 (H.264) o WebM para video; JPG, PNG o WebP para imágenes.
              Si un archivo no se puede reproducir, se saltea y queda marcado en rojo. Entran en el backup manual (no en los automáticos).
            </Ayuda>
          </article>

          {sinUsar.length > 0 && (
            <div className={cn(panel, 'flex flex-col gap-2.5 px-[18px] py-3.5')}>
              <div className="font-mono text-etiqueta text-texto-3">SIN USAR</div>
              {sinUsar.map(m => (
                <div key={m.clave} className="flex flex-wrap items-center gap-3">
                  <span className="flex-1 text-[14px] font-medium">Pantalla {m.numero} <span className="font-normal text-texto-2">· {resolucion(m)}</span></span>
                  <Uso m={m} op={op(m)} cambiar={cambiador(m)} disabled={bloq} />
                </div>
              ))}
            </div>
          )}
          {desconectadas.length > 0 && (
            <p className="px-1 text-[12px] text-texto-3">
              {desconectadas.length === 1 ? 'Una pantalla configurada está desconectada' : `${desconectadas.length} pantallas configuradas están desconectadas`}: se vuelven a abrir solas al conectarlas.
            </p>
          )}
        </section>
      </div>

      {/* Sonido y vista previa */}
      <div className="flex flex-wrap items-start gap-4">
        <section className={cn(panel, 'flex min-w-0 flex-[1_1_320px] flex-col gap-3 p-5')}>
          <span className="text-[14px] font-medium">Sonido del cobro</span>
          <div className="flex items-center gap-3">
            <Volume2 size={16} className="text-texto-3" aria-hidden="true" />
            <input type="range" min={0} max={100} step={5} value={config.volumen} disabled={bloq || config.silencio} aria-label="Volumen"
              onChange={e => usePantallaStore.setState(s => ({ config: { ...s.config, volumen: Number(e.target.value) } }))}
              onPointerUp={e => void cambiar(c => ({ ...c, volumen: Number((e.target as HTMLInputElement).value) }))}
              onKeyUp={e => void cambiar(c => ({ ...c, volumen: Number((e.target as HTMLInputElement).value) }))}
              className="flex-1 accent-texto" />
            <span className="w-10 text-right font-mono text-[13px]">{config.volumen}</span>
          </div>
          <Opcion titulo="Silenciar" ayuda="Sin el «ding-ding» de «Gracias» y «Recibimos tu transferencia»." activo={config.silencio} onCambiar={v => void cambiar(c => ({ ...c, silencio: v }))} disabled={bloq} />
          <div className="flex items-center gap-2 pt-1">
            <Boton className="h-9" onClick={() => sonarDingDing(config.silencio ? 0 : config.volumen)}>Probar sonido</Boton>
            <span className="text-[12px] text-texto-3">Suena en esta ventana. Para el parlante de cada pantalla, usá «Probar sonido» en su tarjeta.</span>
          </div>
          <Ayuda>Dos notas cortas que genera Velora (sin archivos) cuando entra el pago. Respeta «reducir animaciones» de Windows para las animaciones, no para el sonido.</Ayuda>
        </section>

        <section className={cn(panel, 'flex min-w-0 flex-[2_1_480px] flex-col gap-3 p-5')}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[14px] font-medium">Vista previa de la pantalla del cliente</span>
            <select value={vista} onChange={e => setVista(e.target.value as typeof vista)} aria-label="Qué mostrar" className={cn(campo, 'h-8 w-56 text-[12.5px]')}>
              <option value="vivo">En vivo (la venta actual)</option>
              <option value="escaneando">Ejemplo: escaneando</option>
              <option value="cobrando">Ejemplo: cobrando con QR</option>
              <option value="transferencia">Ejemplo: transferencia</option>
              <option value="transferencia-recibida">Ejemplo: transferencia recibida</option>
              <option value="procesando">Ejemplo: procesando</option>
              <option value="rechazado">Ejemplo: rechazado</option>
              <option value="gracias">Ejemplo: gracias</option>
              <option value="reposo">Ejemplo: reposo</option>
            </select>
          </div>
          <div className="aspect-video w-full overflow-hidden rounded-tarjeta border border-borde">
            <Escalado ancho={tam.ancho} alto={tam.alto}>
              <ClienteVista estado={previa} opciones={pPrevia} ancho={tam.ancho} alto={tam.alto} />
            </Escalado>
          </div>
          <span className="text-[12px] text-texto-3">En vivo muestra lo mismo que ve el cliente ahora (con las opciones de la primera pantalla de Pagos).</span>
        </section>
      </div>
    </div>
  )
}
