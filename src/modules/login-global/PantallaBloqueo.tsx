import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { useNegocioStore } from '../../store/negocioStore'
import { usePosStore } from '../../store/posStore'
import { loginLocal, obtenerUsuarioMaster } from '../../db/master'
import { listarUsuariosIngreso, pideContrasena, type UsuarioIngreso } from '../../db/acceso'
import {
  estadoPin, verificarPin, guardarPin, claveVerificadaHoy, registrarClaveHoy, verificarCodigoPin, MINUTOS_BLOQUEO, MAX_INTENTOS_CODIGO,
} from '../../db/pin'
import { dniConPuntos, problemaDelPin, PIN_MAX } from '../../lib/pin'
import { registrarActividad } from '../../lib/registrarActividad'
import { dejarEnEspera } from '../../lib/ventasEnEspera'
import { fichajeActivo } from '../../lib/empleados/fichaje'
import { cn, iniciales } from '../../lib/utils'
import { Boton, Dialogo, campo } from '../../components/ui/kit'
import { ToastContainer } from '../../components/ui/ToastContainer'
import { OlvideContrasena } from './OlvideContrasena'

// Pantalla de bloqueo (Bloqueo.dc.html): "¿Quién está atendiendo?" → PIN secreto en el teclado
// de la pantalla (o el del equipo). El dueño y los encargados ponen además su contraseña la
// primera vez del día en esta PC. Tapa la app sin cerrarla: la venta en curso sigue ahí.
//
// Pasos después de elegir a la persona: pin → (crear → confirmar) → (clave) → entrar.
// "crear" aparece si le restablecieron el PIN, si es nuevo o si su PIN migrado era el de otro.
// Restablecido o nuevo (2.8.0): antes de crear el PIN va el código temporal de 6 números que se le
// mostró a quien lo restableció. Sin código vigente, el dueño o un encargado entra con su
// contraseña; un cajero o técnico no puede (tienen que restablecerlo de nuevo).

type Paso = 'quien' | 'pin' | 'clave' | 'crear' | 'confirmar' | 'codigo'
type Pendiente = 'clave' | 'crear' | 'codigo'

const SIN_CODIGO = 'Tu PIN se restableció y no tenés un código vigente. Pedile al dueño o a un encargado que lo restablezca de nuevo: te va a dar un código de 6 números.'

interface Persona { dni: string; nombre: string; rol: string }

const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const fechaLarga = (d: Date) => `${DIAS[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}`
const horaCorta = (d: Date) => d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })
const primerNombre = (n: string) => n.trim().split(/\s+/)[0] ?? n

function cuentaRegresiva(hasta: string, ahora: number): string {
  const s = Math.max(0, Math.ceil((new Date(hasta).getTime() - ahora) / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

const TECLAS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'borrar', '0', 'entrar'] as const

export const PantallaBloqueo = ({ sola = false, sinUsuarios = false }: { sola?: boolean; sinUsuarios?: boolean }) => {
  const entrar = useAuthGlobalStore(s => s.entrar)
  const nombreNegocio = useNegocioStore(s => s.datos.nombreNegocio)
  const { cargado: negocioCargado, cargar: cargarNegocio } = useNegocioStore()

  const [usuarios, setUsuarios] = useState<UsuarioIngreso[]>([])
  const [ahora, setAhora] = useState(() => Date.now())
  const [sel, setSel] = useState<Persona | null>(null)
  const [dniEscrito, setDniEscrito] = useState('')
  const [paso, setPaso] = useState<Paso>('quien')
  const [pin, setPin] = useState('')
  const [pinNuevo, setPinNuevo] = useState('')
  const [clave, setClave] = useState('')
  const [claveUsada, setClaveUsada] = useState<string | undefined>()
  const [sinPinPropio, setSinPinPropio] = useState(false)
  const [pide, setPide] = useState(false)
  const [cola, setCola] = useState<Pendiente[]>([])
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [bloqueadoHasta, setBloqueadoHasta] = useState<string | null>(null)
  const [procesando, setProcesando] = useState(false)
  const [ventaDe, setVentaDe] = useState<string | null>(null)
  const [recuperar, setRecuperar] = useState(false)
  const [ficha, setFicha] = useState(false)
  const claveRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    listarUsuariosIngreso().then(setUsuarios).catch(e => console.error('usuarios para ingresar', e))
    fichajeActivo().then(setFicha).catch(() => setFicha(false))
    if (!negocioCargado) cargarNegocio().catch(e => console.error('cargarNegocio', e))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => { const t = setInterval(() => setAhora(Date.now()), 1000); return () => clearInterval(t) }, [])
  useEffect(() => {
    if (bloqueadoHasta && new Date(bloqueadoHasta).getTime() <= ahora) { setBloqueadoHasta(null); setError(null) }
  }, [ahora, bloqueadoHasta])
  useEffect(() => { if (paso === 'clave') claveRef.current?.focus() }, [paso])

  const volver = useCallback(() => {
    setSel(null); setPaso('quien'); setPin(''); setPinNuevo(''); setClave(''); setClaveUsada(undefined)
    setCola([]); setError(null); setAviso(null); setBloqueadoHasta(null); setSinPinPropio(false)
  }, [])

  const elegir = async (p: Persona) => {
    volver()
    setSel(p)
    try {
      const [estado, usaClave] = await Promise.all([estadoPin(p.dni), pideContrasena(p.dni)])
      if (!estado.existe) { setError('No hay un usuario con ese DNI en esta PC.'); return }
      setPide(usaClave)
      setBloqueadoHasta(estado.bloqueadoHasta)
      if (estado.debeCrear) {
        // PIN restablecido o cuenta nueva: primero prueba quién es (código temporal o contraseña).
        const pasos = await pasosParaCrear(p.dni, estado.tieneCodigo, usaClave)
        if (!pasos) { volver(); setError(SIN_CODIGO); return }
        setAviso(estado.tieneCodigo ? 'Para crear tu PIN, primero el código temporal que te dieron.' : 'Creá tu PIN secreto para entrar.')
        seguir(pasos)
        return
      }
      setSinPinPropio(!estado.tienePin)
      setPaso('pin')
    } catch (e) {
      console.error('elegir usuario', e)
      setError('No se pudo leer ese usuario. Probá de nuevo.')
    }
  }

  const buscarDni = async () => {
    const dni = dniEscrito.replace(/\D/g, '')
    if (dni.length < 7) { setError('Escribí tu DNI completo.'); return }
    const enLista = usuarios.find(u => u.dni === dni)
    if (enLista) { void elegir(enLista); return }
    const u = await obtenerUsuarioMaster(dni).catch(() => null)
    if (!u) { volver(); setError('No hay un usuario con ese DNI en esta PC.'); return }
    void elegir({ dni, nombre: u.nombre, rol: '' })
  }

  /** Cómo prueba quién es antes de crear el PIN; null si no puede (sin código y sin contraseña). */
  const pasosParaCrear = async (dni: string, tieneCodigo: boolean, usaClave: boolean): Promise<Pendiente[] | null> => {
    if (tieneCodigo) return usaClave && !(await claveVerificadaHoy(dni)) ? ['codigo', 'crear', 'clave'] : ['codigo', 'crear']
    return usaClave ? ['clave', 'crear'] : null
  }

  // Avanza al próximo paso pendiente; sin pendientes, entra.
  const seguir = (pendientes: Pendiente[]) => {
    setPin(''); setClave(''); setError(null)
    const [prox, ...resto] = pendientes
    setCola(resto)
    if (!prox) { void terminar(); return }
    setPaso(prox)
  }

  const terminar = async () => {
    if (!sel) return
    // Otra persona desbloquea con una venta sin terminar: ¿seguirla o dejarla en espera?
    const { usuario, ultimo } = useAuthGlobalStore.getState()
    const antes = usuario ?? ultimo
    if (antes && antes.dni !== sel.dni && usePosStore.getState().carrito.length > 0 && ventaDe === null) {
      setVentaDe(antes.nombre)
      return
    }
    await entrarYa()
  }

  const entrarYa = async () => {
    if (!sel) return
    setProcesando(true)
    const r = await entrar(sel.dni, { claveUsada })
    setProcesando(false)
    if (!r.ok) { setError(r.mensaje); setPaso('pin'); return }
    volver()
  }

  const enviarPin = async () => {
    if (!sel || procesando || bloqueadoHasta) return
    if (paso === 'codigo') {
      if (pin.length !== 6) { setError('El código tiene 6 números.'); return }
      setProcesando(true)
      try {
        const r = await verificarCodigoPin(sel.dni, pin)
        setPin('')
        if (r.ok) { setAviso('Listo. Ahora elegí tu PIN secreto.'); seguir(cola); return }
        if (r.motivo === 'incorrecto') { setError(`Código incorrecto. Te ${r.restantes === 1 ? 'queda 1 intento' : `quedan ${r.restantes} intentos`}.`); return }
        const msj = r.motivo === 'vencido' ? 'Ese código venció (vale 24 horas).'
          : r.motivo === 'agotado' ? `Código incorrecto ${MAX_INTENTOS_CODIGO} veces: ya no vale.` : 'No tenés un código vigente.'
        await registrarActividad({
          modulo: 'Seguridad', accion: r.motivo === 'agotado' ? 'Anuló un código de PIN por intentos fallidos' : 'Código de PIN vencido',
          detalle: `${sel.nombre} (DNI ${dniConPuntos(sel.dni)}). Hay que restablecer el PIN de nuevo.`,
        })
        volver(); setError(`${msj} Pedile al dueño o a un encargado que restablezca tu PIN de nuevo.`)
      } catch (e) {
        console.error('código temporal', e)
        setError('No se pudo verificar el código. Probá de nuevo.')
      } finally { setProcesando(false) }
      return
    }
    if (paso === 'crear') {
      const problema = problemaDelPin(pin)
      if (problema) { setError(problema); setPin(''); return }
      setPinNuevo(pin); setPin(''); setError(null); setPaso('confirmar')
      return
    }
    if (paso === 'confirmar') {
      if (pin !== pinNuevo) { setError('Los dos PIN no coinciden. Empezá de nuevo.'); setPin(''); setPinNuevo(''); setPaso('crear'); return }
      setProcesando(true)
      try {
        await guardarPin(sel.dni, pin)
        setAviso(null)
        seguir(cola)
      } catch (e) {
        setError(e instanceof Error ? e.message : 'No se pudo guardar el PIN.')
        setPin(''); setPinNuevo(''); setPaso('crear')
      } finally { setProcesando(false) }
      return
    }
    if (pin.length < 4) { setError('El PIN tiene de 4 a 6 números.'); return }
    setProcesando(true)
    try {
      const r = await verificarPin(sel.dni, pin)
      if (r.ok) {
        const pendientes: Pendiente[] = []
        if (r.crearPin) { setAviso('Ese PIN lo usa otra persona: elegí uno nuevo, solo tuyo.'); pendientes.push('crear') }
        if (pide && !(await claveVerificadaHoy(sel.dni))) pendientes.push('clave')
        seguir(pendientes)
        return
      }
      setPin('')
      if (r.motivo === 'bloqueado') { setBloqueadoHasta(r.hasta); setError(null); return }
      if (r.motivo === 'sin_pin') {
        const e = await estadoPin(sel.dni)
        const pasos = await pasosParaCrear(sel.dni, e.tieneCodigo, pide)
        if (!pasos) { volver(); setError(SIN_CODIGO); return }
        setAviso('Para crear tu PIN, primero probá quién sos.'); seguir(pasos); return
      }
      if (r.recienBloqueado) {
        setBloqueadoHasta(r.recienBloqueado); setError(null)
        await registrarActividad({
          modulo: 'Seguridad', accion: 'Bloqueó un DNI por PIN incorrecto',
          detalle: `${sel.nombre} (DNI ${dniConPuntos(sel.dni)}): 5 PIN incorrectos seguidos. Bloqueado ${MINUTOS_BLOQUEO} minutos.`,
        })
        return
      }
      setError(`PIN incorrecto. Te ${r.restantes === 1 ? 'queda 1 intento' : `quedan ${r.restantes} intentos`}.`)
    } catch (e) {
      console.error('verificar PIN', e)
      setError('No se pudo verificar el PIN. Probá de nuevo.')
    } finally { setProcesando(false) }
  }

  const enviarClave = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (!sel || procesando || clave === '') return
    setProcesando(true)
    try {
      const ok = await loginLocal(sel.dni, clave)
      if (!ok) { setError('Contraseña incorrecta.'); setClave(''); return }
      if (pide) await registrarClaveHoy(sel.dni)
      setClaveUsada(clave)
      seguir(cola)
    } catch (err) {
      console.error('contraseña', err)
      setError('No se pudo verificar la contraseña. Probá de nuevo.')
    } finally { setProcesando(false) }
  }

  const tecla = useCallback((t: typeof TECLAS[number]) => {
    if (t === 'entrar') { void enviarPin(); return }
    setError(null)
    if (t === 'borrar') setPin(p => p.slice(0, -1))
    else setPin(p => (p + t).slice(0, PIN_MAX))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enviarPin])

  // Teclado del equipo: números, borrar, Enter y Esc (si no se está escribiendo en un campo).
  const conTeclado = paso === 'pin' || paso === 'crear' || paso === 'confirmar' || paso === 'codigo'
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (ventaDe !== null || recuperar) return
      if (e.key === 'Escape' && paso !== 'quien') { e.preventDefault(); volver(); return }
      if (!conTeclado || document.activeElement instanceof HTMLInputElement) return
      if (/^\d$/.test(e.key)) { e.preventDefault(); tecla(e.key as typeof TECLAS[number]) }
      else if (e.key === 'Backspace') { e.preventDefault(); tecla('borrar') }
      else if (e.key === 'Enter') { e.preventDefault(); tecla('entrar') }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [conTeclado, paso, tecla, volver, ventaDe, recuperar])

  const elegirVenta = async (dejar: boolean) => {
    const de = ventaDe
    if (dejar && de) {
      try { await dejarEnEspera(de) } catch (e) { console.error('venta en espera', e); setError('No se pudo dejar la venta en espera.'); return }
    }
    setVentaDe(null)
    await entrarYa()
  }

  const fecha = new Date(ahora)
  const puntos = paso === 'codigo' ? 6 : Math.max(4, pin.length)
  const titulo = paso === 'codigo' ? 'Ingresá tu código temporal' : paso === 'crear' ? 'Creá tu PIN secreto' : paso === 'confirmar' ? 'Repetí tu PIN nuevo' : sel ? `Hola, ${primerNombre(sel.nombre)}` : 'Hola'
  const subtitulo = paso === 'codigo' ? 'Los 6 números que te dio el dueño o el encargado. Vale 24 horas.'
    : paso === 'crear' ? 'De 4 a 6 números, sin repetidos ni seguidos (como 1111 o 1234).'
    : paso === 'confirmar' ? 'Ingresalo otra vez para confirmarlo.'
    : paso === 'clave' ? (cola.includes('crear') ? 'Primero ingresá tu contraseña.' : 'Ingresá tu contraseña: se pide la primera vez del día en esta PC.')
    : 'Ingresá tu PIN secreto'

  return (
    <div className={cn('flex flex-col gap-7 overflow-y-auto bg-fondo px-10 py-8 text-cuerpo text-texto', sola ? 'h-screen w-screen' : 'fixed inset-0 z-[990]')}
      role="dialog" aria-modal="true" aria-label="Velora bloqueada">
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" className="text-acento">
            <path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6L5.6 18.4" />
          </svg>
          <span className="text-[18px] font-semibold">{nombreNegocio || 'Velora'}</span>
        </div>
        <div className="text-right">
          <div className="text-[28px] font-semibold tracking-[-0.02em] tabular-nums">{horaCorta(fecha)}</div>
          <div className="text-[13px] text-texto-2">{fechaLarga(fecha)}</div>
        </div>
      </header>

      <div className="flex flex-1 flex-wrap items-center justify-center gap-8">
        <section className="max-w-[560px] flex-[1_1_460px]">
          <h1 className="mb-4 text-[26px] font-semibold tracking-[-0.02em]">¿Quién está atendiendo?</h1>
          <div className="grid grid-cols-2 gap-3">
            {usuarios.map(u => {
              const on = sel?.dni === u.dni
              return (
                <button key={u.dni} type="button" aria-pressed={on} onClick={() => void elegir(u)}
                  className={cn('flex items-center gap-3 rounded-panel border-2 bg-superficie p-3.5 text-left text-texto', on ? 'border-texto' : 'border-borde hover:border-borde-fuerte')}>
                  <span className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[15px] font-semibold', on ? 'bg-acento text-superficie' : 'bg-superficie-suave text-texto-2')}>
                    {iniciales(u.nombre)}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-semibold">{u.nombre}</span>
                    <span className="mt-0.5 block truncate text-[12px] text-texto-3">{u.rol}{u.ausente ? ` · ${u.ausente.toLowerCase()}` : ''}</span>
                  </span>
                </button>
              )
            })}
          </div>
          <form className="mt-4 flex flex-col gap-1.5 text-[13px] text-texto-2" onSubmit={e => { e.preventDefault(); void buscarDni() }}>
            <label htmlFor="dni-bloqueo">¿No aparecés? Escribí tu DNI</label>
            <div className="flex gap-2">
              <input id="dni-bloqueo" type="text" inputMode="numeric" placeholder="30.123.456" autoComplete="off"
                value={dniConPuntos(dniEscrito)} onChange={e => { setDniEscrito(e.target.value.replace(/\D/g, '').slice(0, 9)); setError(null) }}
                className={cn(campo, 'h-11 rounded-tarjeta font-mono text-[15px]')} />
              <Boton type="submit" className="h-11" disabled={dniEscrito.length < 7}>Seguir</Boton>
            </div>
          </form>
          {sinUsuarios && (
            <div role="alert" className="mt-4 rounded-control border border-alerta/30 bg-alerta-suave px-3 py-2 text-[12px] text-alerta">
              Esta PC tiene los datos de un comercio pero ningún usuario para ingresar. Contactá a soporte.
            </div>
          )}
        </section>

        <section aria-label={paso === 'clave' ? 'Ingresar contraseña' : 'Ingresar PIN'}
          className="flex w-[340px] max-w-full flex-col items-center gap-[18px] rounded-panel border border-borde bg-superficie p-7">
          {!sel ? (
            <div className="py-16 text-center">
              <div className="text-[17px] font-semibold">Elegí tu nombre</div>
              <div className="mt-1 text-[13px] text-texto-3">o escribí tu DNI para ingresar tu PIN.</div>
              {error && <p role="alert" className="mt-4 text-[13px] text-error">{error}</p>}
            </div>
          ) : (
            <>
              <div className="text-center">
                <div className="text-[17px] font-semibold">{titulo}</div>
                <div className="mt-1 text-[13px] text-texto-3">{subtitulo}</div>
              </div>
              {aviso && <p className="-mt-1 rounded-control bg-acento-suave px-3 py-2 text-center text-[12px] text-acento-texto">{aviso}</p>}

              {paso === 'clave' ? (
                <form onSubmit={e => void enviarClave(e)} className="flex w-full flex-col gap-3">
                  <input ref={claveRef} type="password" value={clave} onChange={e => { setClave(e.target.value); setError(null) }}
                    placeholder="Contraseña" aria-label="Contraseña" autoComplete="current-password" className={cn(campo, 'h-11')} />
                  {error && <p role="alert" className="text-center text-[13px] text-error">{error}</p>}
                  <Boton principal type="submit" className="h-12 rounded-tarjeta" disabled={procesando || clave === ''}>{procesando ? 'Verificando…' : 'Entrar'}</Boton>
                  <button type="button" onClick={() => setRecuperar(true)} className="self-center text-[12px] text-texto-3 hover:text-texto">¿Olvidaste tu contraseña?</button>
                </form>
              ) : (
                <>
                  <div className="flex gap-3" aria-live="polite" aria-label={`${pin.length} números ingresados`}>
                    {Array.from({ length: puntos }, (_, i) => (
                      <span key={i} className={cn('h-3.5 w-3.5 rounded-full border-2 border-texto', i < pin.length ? 'bg-texto' : 'bg-transparent')} />
                    ))}
                  </div>
                  {bloqueadoHasta ? (
                    <p role="alert" className="text-center text-[13px] text-error">
                      Demasiados intentos. Probá de nuevo en <span className="font-mono">{cuentaRegresiva(bloqueadoHasta, ahora)}</span>
                    </p>
                  ) : error && <p role="alert" className="text-center text-[13px] text-error">{error}</p>}
                  <div className="grid grid-cols-[repeat(3,72px)] gap-2.5">
                    {TECLAS.map(t => (
                      <button key={t} type="button" onClick={() => tecla(t)} disabled={procesando || !!bloqueadoHasta}
                        aria-label={t === 'borrar' ? 'Borrar' : t === 'entrar' ? 'Entrar' : t}
                        className={cn('h-14 rounded-tarjeta font-medium disabled:opacity-40',
                          t === 'entrar' ? 'bg-texto text-[14px] text-superficie hover:opacity-90'
                            : 'border border-borde bg-fondo text-[20px] text-texto hover:bg-superficie-suave', t === 'borrar' && 'text-[16px]')}>
                        {t === 'borrar' ? '←' : t === 'entrar' ? 'Entrar' : t}
                      </button>
                    ))}
                  </div>
                  {paso === 'pin' && sinPinPropio && (
                    <div className="text-center text-[12px] text-texto-3">
                      ¿Todavía no tenés PIN? Si tu contraseña era de números, usala acá.{' '}
                      <button type="button" className="text-texto underline-offset-2 hover:underline"
                        onClick={() => { setAviso('Después de la contraseña vas a crear tu PIN.'); seguir(['clave', 'crear']) }}>
                        Entrar con mi contraseña
                      </button>
                    </div>
                  )}
                </>
              )}
              {ficha && sel.rol !== 'Dueño' && paso === 'pin' && <div className="text-center text-[12px] text-texto-3">Al entrar se registra tu fichaje de entrada.</div>}
              <button type="button" onClick={volver} className="text-[12px] text-texto-3 hover:text-texto">No soy {primerNombre(sel.nombre)}</button>
            </>
          )}
        </section>
      </div>

      <Dialogo abierto={ventaDe !== null} titulo="Venta sin terminar" onCerrar={() => { setVentaDe(null); volver() }}
        acciones={<>
          <Boton onClick={() => void elegirVenta(true)} disabled={procesando}>Dejarla en espera</Boton>
          <Boton principal onClick={() => void elegirVenta(false)} disabled={procesando}>Seguirla</Boton>
        </>}>
        <p className="pb-1 text-[13px] text-texto-2">
          Hay una venta sin terminar de <span className="font-medium text-texto">{ventaDe}</span>. ¿Seguirla o dejarla en espera?
          En espera queda tal como está y se retoma desde el Punto de venta.
        </p>
      </Dialogo>
      {sel && <OlvideContrasena open={recuperar} dni={sel.dni} nombre={sel.nombre} onClose={() => setRecuperar(false)} />}
      {sola && <ToastContainer />}
    </div>
  )
}
