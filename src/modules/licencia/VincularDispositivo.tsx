import { useEffect, useState, type ReactNode } from 'react'
import { Check } from 'lucide-react'
import { cn } from '../../lib/utils'
import { aceptarSincronizacion, desvincularEstaPC, terminarActivacion } from '../../lib/licencia'
import { ErrorDispositivos, cambiarLocal, crearLocal, elegirLocalDeEstaPC, listarDispositivos, type ListaDispositivos } from '../../lib/dispositivos'
import { aplicarPreset, guardarPendiente, resumenCorto, type Valores } from '../../lib/compartir'
import { cupo, motivoParaNoVincular, textoCupoAlVincular } from '../../lib/vincular'
import { marcarVinculando, terminarVinculando, useVinculandoStore } from '../../lib/vinculando'
import { useSyncStore } from '../../sync/motor'
import { Logo } from '../../components/marca/Logo'
import { ModulosCompartir } from '../../components/ui/ModulosCompartir'

// Vincular un dispositivo nuevo (46, docs/diseno/VincularDispositivo.dc.html): lo que aparece en la
// PC nueva al activarla con una clave que ya tiene dispositivos, en vez del onboarding de cero.
//  1 · Qué es: otra caja de un local que ya tengo, o un local nuevo; nombre; PIN del dueño (lo
//      verifica el servidor, como al cambiar una PC de local).
//  2 · Qué comparte: los 9 módulos (una caja comparte todo con su local, sin elegir).
//  3 · Listo: baja lo compartido con el avance real (VinculoListo, ya dentro de la app).

const campo = 'h-[46px] rounded-[12px] border border-borde-fuerte bg-superficie px-3.5 text-[15px] text-texto outline-none focus:border-texto'
const lbl = 'flex flex-col gap-1.5 text-[13px] text-texto-2'
const botonOscuro = 'h-[50px] rounded-pastilla bg-texto text-[15px] font-medium text-superficie hover:opacity-90 disabled:opacity-40'

const Pasos = ({ paso }: { paso: 1 | 2 | 3 }) => (
  <ol className="m-0 flex list-none gap-1.5 p-0 text-[12.5px]">
    {['1 · Qué es', '2 · Qué comparte', '3 · Listo'].map((t, i) => (
      <li key={t} aria-current={paso === i + 1 ? 'step' : undefined}
        className={cn('rounded-pastilla px-2.5 py-1.5', paso === i + 1 ? 'bg-texto text-superficie' : paso > i + 1 ? 'bg-ok-suave text-ok' : 'bg-superficie-suave text-texto-3')}>{t}</li>
    ))}
  </ol>
)

export const MarcoVincular = ({ paso, children }: { paso: 1 | 2 | 3; children: ReactNode }) => (
  <div className="flex min-h-screen items-start justify-center overflow-y-auto bg-superficie-suave px-5 py-12 font-sans text-texto">
    <section className="flex w-[640px] max-w-full flex-col gap-[22px] rounded-panel border border-borde bg-superficie p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5"><Logo tamano={26} /><span className="text-[18px] font-semibold">Velora</span></div>
        <Pasos paso={paso} />
      </div>
      {children}
    </section>
  </div>
)

type Tipo = 'caja' | 'local'

const BotonTipo = ({ sel, titulo, texto, onClick, disabled }: { sel: boolean; titulo: string; texto: string; onClick: () => void; disabled?: boolean }) => (
  <button type="button" onClick={onClick} aria-pressed={sel} disabled={disabled}
    className={cn('flex min-h-11 w-full items-start gap-3.5 rounded-[14px] px-[18px] py-4 text-left text-texto disabled:cursor-not-allowed disabled:opacity-50',
      sel ? 'border-2 border-acento bg-acento-suave' : 'border border-borde bg-superficie hover:bg-superficie-suave')}>
    <span aria-hidden="true" className={cn('mt-0.5 h-5 w-5 shrink-0 rounded-full', sel ? 'border-[6px] border-acento' : 'border-2 border-texto-3')} />
    <span className="flex flex-col gap-1"><span className="text-[16px] font-semibold">{titulo}</span><span className="text-[13.5px] leading-[1.45] text-texto-2">{texto}</span></span>
  </button>
)

interface Props {
  lista: ListaDispositivos
  /** Si el paso 2 no aplica (no hay otros dispositivos): el paso de siempre. */
  onSinOtros: () => void
}

export const VincularDispositivo = ({ lista: inicial, onSinOtros }: Props) => {
  const [lista, setLista] = useState(inicial)
  const [paso, setPaso] = useState<1 | 2>(1)
  const locales = lista.locales
  const esta = lista.dispositivos.find(d => d.es_esta)
  const otros = lista.dispositivos.filter(d => !d.es_esta)
  const c = cupo(lista.dispositivos, lista.licencia.max_equipos)
  const [tipo, setTipo] = useState<Tipo>(locales.length ? 'caja' : 'local')
  const [localId, setLocalId] = useState(locales[0]?.id ?? '')
  const [nombreCaja, setNombreCaja] = useState(`Caja ${otros.length + 1}`)
  const [nombreLocal, setNombreLocal] = useState('')
  const [dni, setDni] = useState('')
  const [pin, setPin] = useState('')
  const [valores, setValores] = useState<Valores>(() => aplicarPreset(m => m === 'productos'))
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // El local nuevo se crea una sola vez (si el PIN falla, se reintenta con el mismo).
  const [localCreado, setLocalCreado] = useState<{ id: string; nombre: string } | null>(null)

  useEffect(() => { if (!otros.length) onSinOtros() }, [otros.length]) // eslint-disable-line react-hooks/exhaustive-deps

  const esCaja = tipo === 'caja'
  const nombre = (esCaja ? nombreCaja : nombreLocal).trim()
  const nombreDelLocal = esCaja ? locales.find(l => l.id === localId)?.nombre ?? 'su local' : nombre
  const bloqueo = motivoParaNoVincular(otros)
  // 47: mientras la otra PC sube sus datos (plan mensual recién pasado a sincronizar, o una PC que
  // todavía no abrió Velora), se revisa sola cada 15 segundos.
  useEffect(() => {
    if (!bloqueo) return
    const t = setInterval(() => { listarDispositivos().then(setLista).catch(() => {}) }, 15_000)
    return () => clearInterval(t)
  }, [bloqueo])

  const refrescar = async () => {
    setOcupado(true); setError(null)
    try { setLista(await listarDispositivos()) } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo leer la licencia.') }
    setOcupado(false)
  }

  /** Paso 1 → 2: el PIN del dueño lo verifica el servidor al pasar esta PC a su local. */
  const continuar = async () => {
    if (ocupado || !esta) return
    if (!nombre) { setError(esCaja ? 'Poné un nombre para esta caja.' : 'Poné el nombre del local.'); return }
    if (esCaja && !localId) { setError('Elegí de qué local es esta caja.'); return }
    if (!/^\d{6,9}$/.test(dni.replace(/\D/g, '')) || !/^\d{4,8}$/.test(pin)) { setError('Poné el DNI y el PIN del dueño.'); return }
    setOcupado(true); setError(null)
    try {
      let destino = localId
      if (!esCaja) {
        const nuevo = localCreado ?? (await crearLocal(nombre, '')).local
        setLocalCreado({ id: nuevo.id, nombre: nuevo.nombre })
        destino = nuevo.id
      }
      await cambiarLocal(esta.id, destino, { dni: dni.replace(/\D/g, ''), pin })
      setLocalId(destino)
      setPin('')
      setPaso(2)
    } catch (e) {
      setError(e instanceof ErrorDispositivos || e instanceof Error ? e.message : 'No se pudo verificar. Probá de nuevo.')
    } finally { setOcupado(false) }
  }

  /** Paso 2 → 3: nombre y número de caja; lo elegido se guarda cuando termine de bajar lo compartido. */
  const vincular = async () => {
    if (ocupado) return
    setOcupado(true); setError(null)
    try {
      await elegirLocalDeEstaPC({ localId }, nombre)
      if (!esCaja) await guardarPendiente(localId, valores)
      await marcarVinculando({ nombre, resumen: esCaja ? `todo, con las otras cajas de ${nombreDelLocal}` : resumenCorto(valores), usados: Math.min(c.max, otros.length + 1), max: c.max })
      terminarActivacion()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo vincular. Probá de nuevo.')
      setOcupado(false)
    }
  }

  const Error_ = error ? <p role="alert" className="m-0 rounded-control bg-acento-suave px-3 py-2.5 text-[13px] text-error">{error}</p> : null

  if (bloqueo) {
    return (
      <MarcoVincular paso={1}>
        <div>
          <h1 className="m-0 text-[26px] font-semibold tracking-[-0.02em]">Falta un paso en la otra computadora</h1>
          <p className="mt-1.5 text-[14px] leading-normal text-texto-2">{bloqueo}</p>
          <p className="mt-1.5 text-[13px] leading-normal text-texto-3">Si esa computadora está abierta con internet, empieza sola en unos minutos (o tocá ahí Configuración › Licencia › Verificar ahora). Esta pantalla se revisa sola.</p>
        </div>
        {Error_}
        <button type="button" onClick={() => void refrescar()} disabled={ocupado} className={botonOscuro}>{ocupado ? 'Revisando…' : 'Ya lo hice: revisar'}</button>
      </MarcoVincular>
    )
  }

  if (paso === 1) {
    return (
      <MarcoVincular paso={1}>
        <div className="flex flex-col gap-5">
          <div>
            <h1 className="m-0 text-[26px] font-semibold tracking-[-0.02em]">¿Qué va a ser esta computadora?</h1>
            <p className="mt-1.5 text-[14px] leading-normal text-texto-2">{textoCupoAlVincular(otros.length, c.max)}</p>
          </div>
          <div className="flex flex-col gap-2.5">
            <BotonTipo sel={esCaja} onClick={() => setTipo('caja')} disabled={!locales.length} titulo="Otra caja de un local que ya tengo"
              texto="Vende con el mismo inventario, clientes y precios. Tiene su propia caja y su propio cierre." />
            <BotonTipo sel={!esCaja} onClick={() => setTipo('local')} titulo="Un local nuevo"
              texto="Otro punto de venta. Elegís qué comparte con los demás y qué lleva por separado." />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className={lbl}>{esCaja ? 'Nombre de esta caja' : 'Nombre del local'}
              {esCaja
                ? <input value={nombreCaja} onChange={e => setNombreCaja(e.target.value)} maxLength={40} className={campo} />
                : <input value={nombreLocal} onChange={e => setNombreLocal(e.target.value)} maxLength={60} placeholder="Local Palermo" className={campo} disabled={!!localCreado} />}
            </label>
            {esCaja && (
              <label className={lbl}>¿De qué local?
                <select value={localId} onChange={e => setLocalId(e.target.value)} className={cn(campo, 'px-3')}>
                  {locales.map(l => <option key={l.id} value={l.id}>{l.nombre}</option>)}
                </select>
              </label>
            )}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className={lbl}>DNI del dueño
              <input value={dni} onChange={e => setDni(e.target.value.replace(/[^\d.]/g, ''))} inputMode="numeric" maxLength={12} autoComplete="off" className={cn(campo, 'font-mono')} />
            </label>
            <label className={lbl}>PIN del dueño para autorizar
              <input type="password" value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, ''))} inputMode="numeric" maxLength={8} autoComplete="off"
                onKeyDown={e => { if (e.key === 'Enter') void continuar() }}
                className={cn(campo, 'w-[180px] max-w-full font-mono text-[18px] tracking-[0.3em]')} />
            </label>
          </div>
          {Error_}
          <button type="button" onClick={() => void continuar()} disabled={ocupado} className={botonOscuro}>{ocupado ? 'Verificando…' : 'Continuar'}</button>
        </div>
      </MarcoVincular>
    )
  }

  return (
    <MarcoVincular paso={2}>
      <div className="flex flex-col gap-4">
        <div>
          <h1 className="m-0 text-[26px] font-semibold tracking-[-0.02em]">{esCaja ? 'Las cajas de un local comparten todo' : '¿Qué comparte con los demás locales?'}</h1>
          <p className="mt-1.5 text-[14px] leading-normal text-texto-2">
            {esCaja ? `${nombre} va a trabajar con lo mismo que las otras cajas de ${nombreDelLocal}.` : `Prendé lo que ${nombre} usa en común con tus otros locales.`}
          </p>
        </div>
        <ModulosCompartir valores={valores} onCambiar={setValores} esCaja={esCaja} />
        {Error_}
        <div className="flex gap-2.5">
          <button type="button" onClick={() => setPaso(1)} disabled={ocupado}
            className="h-[50px] rounded-pastilla border border-borde-fuerte bg-superficie px-[22px] text-[15px] text-texto hover:bg-superficie-suave">Atrás</button>
          <button type="button" onClick={() => void vincular()} disabled={ocupado} className={cn(botonOscuro, 'flex-1')}>{ocupado ? 'Vinculando…' : `Vincular ${nombre}`}</button>
        </div>
      </div>
    </MarcoVincular>
  )
}

const miles = (n: number) => n.toLocaleString('es-AR')

/** Paso 3 · Listo (ya con la licencia activa): baja lo compartido y después, a iniciar sesión. */
export const VinculoListo = () => {
  const datos = useVinculandoStore(s => s.datos)
  const { fase, progreso, bajadas, totalBajar, error } = useSyncStore()
  if (!datos) return null
  const listo = fase === 'ok' && progreso === null
  const pct = listo ? 100 : Math.max(3, progreso ?? 0)
  return (
    <MarcoVincular paso={3}>
      <div className="flex flex-col items-start gap-[18px]">
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-ok-suave"><Check size={28} strokeWidth={2.4} className="text-ok" aria-hidden="true" /></span>
        <div>
          <h1 className="m-0 text-[26px] font-semibold tracking-[-0.02em]">{datos.nombre} quedó vinculado</h1>
          <p className="mt-1.5 text-[14px] leading-normal text-texto-2">El dueño ya lo ve en Inicio y en Dispositivos. Ahora son {datos.usados} de {datos.max}.</p>
        </div>
        <div role="status" aria-live="polite" className="flex w-full flex-col gap-2 rounded-[12px] bg-superficie-suave px-4 py-3.5">
          <div className="flex justify-between text-[13.5px]">
            <span>{listo ? 'Lo compartido ya está en esta PC' : 'Bajando lo compartido'}</span>
            <span className="font-mono">{totalBajar ? `${miles(Math.min(bajadas, totalBajar))} de ${miles(totalBajar)}` : listo ? 'Listo' : `${miles(bajadas)}`}</span>
          </div>
          <div className="h-2 rounded-[4px] bg-borde"><div className="h-2 rounded-[4px] bg-acento transition-all duration-500" style={{ width: `${pct}%` }} /></div>
          <div className="text-[12.5px] text-texto-3">Comparte: {datos.resumen}</div>
          {fase === 'sin_conexion' && <div className="text-[12.5px] text-alerta">Sin conexión: sigue cuando vuelva internet.</div>}
          {fase === 'error' && error && <div className="text-[12.5px] text-error">{error} · Se vuelve a intentar solo.</div>}
        </div>
        <p className="m-0 text-[12.5px] leading-normal text-texto-3">
          El ticket, la impresora y los demás ajustes son de cada PC: para traer los de otra, entrá a Configuración › Dispositivos › Copiar su configuración a esta PC.
        </p>
        <button type="button" disabled={!listo} onClick={() => void terminarVinculando()} className={cn(botonOscuro, 'w-full')}>
          {listo ? 'Empezar a usar Velora' : 'Bajando…'}
        </button>
      </div>
    </MarcoVincular>
  )
}

/**
 * 47 · Plan mensual que hasta ahora tenía 1 PC (todo local): antes de vincular la segunda, el dueño
 * acepta que los datos se sincronicen por internet. Va dentro del paso 1 del vinculador. "No" libera
 * esta PC (no queda ocupando un lugar de la licencia).
 */
export const AvisoSincronizar = ({ otros, onAceptado, onCancelado }: { otros: number; onAceptado: () => void; onCancelado: () => void }) => {
  const [acepto, setAcepto] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const aceptar = async () => {
    setOcupado(true); setError(null)
    const r = await aceptarSincronizacion()
    setOcupado(false)
    if (r.ok) onAceptado()
    else setError(r.mensaje)
  }
  const cancelar = async () => {
    setOcupado(true); setError(null)
    const r = await desvincularEstaPC()
    setOcupado(false)
    if (r.ok) onCancelado()
    else setError(r.mensaje)
  }
  return (
    <MarcoVincular paso={1}>
      <div className="flex flex-col gap-5">
        <div>
          <h1 className="m-0 text-[26px] font-semibold tracking-[-0.02em]">Sumar esta computadora</h1>
          <p className="mt-1.5 text-[14px] leading-normal text-texto-2">
            Tu licencia ya tiene {otros} dispositivo{otros === 1 ? '' : 's'}. Hasta ahora tus datos quedaban solo en {otros === 1 ? 'esa computadora' : 'esas computadoras'}.
          </p>
        </div>
        <div className="flex flex-col gap-2 rounded-[14px] border-2 border-acento bg-acento-suave px-[18px] py-4">
          <span className="text-[16px] font-semibold">Para compartir datos entre tus cajas o locales, Velora los sincroniza por internet, cifrados.</span>
          <span className="text-[13.5px] leading-[1.45] text-texto-2">
            Lo que compartan tus dispositivos se guarda cifrado en la nube de Velora, sin acceso público, para que cada uno tenga lo mismo.
            Cada computadora sigue funcionando sin internet: lo que se hace sin conexión se sincroniza al volver.
          </span>
        </div>
        <label className="flex items-start gap-3 text-[14px]">
          <input type="checkbox" checked={acepto} onChange={e => setAcepto(e.target.checked)} className="mt-1 h-4 w-4 accent-acento" />
          <span>Entiendo y acepto que mis datos se sincronicen entre mis dispositivos.</span>
        </label>
        {error && <p role="alert" className="m-0 rounded-control bg-acento-suave px-3 py-2.5 text-[13px] text-error">{error}</p>}
        <button type="button" onClick={() => void aceptar()} disabled={!acepto || ocupado} className={botonOscuro}>{ocupado ? 'Un momento…' : 'Aceptar y seguir'}</button>
        <button type="button" onClick={() => void cancelar()} disabled={ocupado} className="self-center text-[13px] text-texto-2 hover:text-texto">No, no sumar esta computadora</button>
      </div>
    </MarcoVincular>
  )
}
