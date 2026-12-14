import { useEffect, useState } from 'react'
import { toast } from './store/toastStore'
import { useThemeStore } from './store/themeStore'
import { useAuthGlobalStore } from './store/authGlobalStore'
import { useOnboardingStore } from './store/onboardingStore'
import { useSessionStore } from './store/sessionStore'
import { existeUsuarioMaster } from './db/master'
import { hayDatosDelComercio } from './db/acceso'
import { describirError, type ErrorInitDb } from './hooks/useInitDb'
import { Layout } from './components/layout/Layout'
import { PantallaErrorBase } from './components/layout/PantallaErrorBase'
import { Onboarding } from './modules/onboarding/Onboarding'
import { PantallaBloqueo } from './modules/login-global/PantallaBloqueo'
import { CambiarClave } from './modules/login-global/CambiarClave'
import { DevPanel } from './components/dev/DevPanel'
import { Logo } from './components/marca/Logo'
import { evaluarLicencia, iniciarValidacionPeriodica, useLicenciaStore } from './lib/licencia'
import { usePresencia } from './lib/dispositivos'
import { useSincronizacion } from './sync/app'
import { enviar as enviarAportesPendientes } from './lib/codigosCompartidos'
import { Activacion } from './modules/licencia/Activacion'
import { VinculoListo } from './modules/licencia/VincularDispositivo'
import { leerVinculando, useVinculandoStore } from './lib/vinculando'
import { LicenciaBloqueada } from './modules/licencia/LicenciaBloqueada'
import { LicenciaVencida } from './modules/licencia/LicenciaVencida'
import { AvisoVencimiento } from './modules/licencia/AvisoVencimiento'
import { useAlVencerYRenovar } from './modules/licencia/alVencer'
import { usePantallaCompletaF12 } from './lib/pantallaCompleta'
import { AvisoPantallaCompleta } from './components/layout/AvisoPantallaCompleta'
import { useRegistroErrores } from './lib/registroErrores'

// limpia: sin usuarios y sin datos → onboarding. sin-usuarios: hay datos pero se perdió
// velora_master.db → login (nadie se hace dueño de un comercio que ya existe).
type Inicio = 'limpia' | 'lista' | 'sin-usuarios'

async function determinarInicio(): Promise<Inicio> {
  if (await existeUsuarioMaster()) return 'lista'
  return (await hayDatosDelComercio()) ? 'sin-usuarios' : 'limpia'
}

function App() {
  const { theme } = useThemeStore()
  const { usuario: usuarioGlobal, pendienteClave, revalidar, bloqueado } = useAuthGlobalStore()
  const { completado, relanzado } = useOnboardingStore()
  const { usuario: usuarioLocal, setUsuario, cerrarSesion } = useSessionStore()
  const [inicio, setInicio] = useState<Inicio | null>(null)
  const [errorInicio, setErrorInicio] = useState<ErrorInitDb | null>(null)
  const licencia = useLicenciaStore(s => s.estado)
  const { mostrarActivacion, setMostrarActivacion } = useLicenciaStore()
  const [errorLicencia, setErrorLicencia] = useState<ErrorInitDb | null>(null)
  // La sesión queda guardada entre aperturas: antes de usarla se confirma que la persona
  // siga activa y con qué rol.
  const [sesionVerificada, setSesionVerificada] = useState(() => useAuthGlobalStore.getState().usuario === null)
  // 42b: F12 (pantalla completa) en todas las pantallas, también en el bloqueo; y los últimos errores
  // para el diagnóstico de soporte.
  usePantallaCompletaF12()
  useRegistroErrores()

  useEffect(() => {
    if (!sesionVerificada) revalidar().finally(() => setSesionVerificada(true))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    document.documentElement.classList.toggle('light', theme === 'light')
  }, [theme])

  // 46: la PC que se vinculó a una licencia con dispositivos espera a bajar lo compartido.
  const vinculando = useVinculandoStore(s => s.datos)
  const vinculandoLeido = useVinculandoStore(s => s.leido)
  useEffect(() => { void leerVinculando() }, [])

  // Se vuelve a chequear cuando el onboarding se completa: recién ahí nace el
  // primer usuario (Admin General) en master.db. (46: y al terminar de vincular esta PC.)
  useEffect(() => {
    determinarInicio().then(setInicio).catch(e => {
      console.error('determinarInicio', e)
      setErrorInicio(describirError(e))
    })
  }, [completado, usuarioGlobal?.dni, vinculando])

  // Licencia: se evalúa una vez al abrir, antes del login. Necesita saber si la instalación
  // es nueva (sin usuarios ni datos) o de un comercio que ya usaba Velora.
  const inicioConocido = inicio !== null
  useEffect(() => {
    if (!inicioConocido || useLicenciaStore.getState().estado) return
    evaluarLicencia(inicio !== 'limpia').catch(e => {
      console.error('evaluarLicencia', e)
      setErrorLicencia(describirError(e))
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inicioConocido])

  // Con la licencia activa: validación en segundo plano (como mucho una vez cada 7 días; la mensual,
  // más seguido). 47: también vencida, para desbloquearse sola apenas se registra el pago.
  const licenciaActiva = licencia?.tipo === 'activa'
  const licenciaViva = licenciaActiva || licencia?.tipo === 'vencida'
  useEffect(() => (licenciaViva ? iniciarValidacionPeriodica() : undefined), [licenciaViva])
  // 47: al vencer, la venta a medio cobrar queda en espera; al renovarse, vuelve y se avisa.
  useAlVencerYRenovar(licencia)
  // Multi-local (3.6.0): latido de presencia para Configuración → Dispositivos. Con 1 PC no manda nada.
  usePresencia(licencia?.tipo === 'activa' && licencia.datos.plan === 'multilocal')
  // Multi-local (3.7.0): sincronización de datos entre las PCs de la licencia. En el modo capturas
  // (44, solo desarrollo) la licencia es de demostración y no se sincroniza nada.
  const capturas = import.meta.env.DEV && import.meta.env.VITE_CAPTURAS === '1'
  useSincronizacion(licenciaActiva, !capturas && licencia?.tipo === 'activa' && licencia.datos.plan === 'multilocal')
  // Facturación de ARCA (40): la cola de comprobantes pendientes se reintenta sola cada minuto. Cuando
  // sale el CAE de uno que estaba en cola, se avisa (se reimprime desde la venta o Configuración).
  useEffect(() => {
    if (!licenciaActiva || !sesionVerificada) return
    // 40b: el PDF de cada comprobante autorizado queda guardado en su venta.
    void import('./lib/arca/emitir').then(async m => { const { guardarPdfAdjunto } = await import('./lib/arca/pdf'); m.cuandoSeAutorice(guardarPdfAdjunto) })
    void import('./lib/arca/emitir').then(m => m.iniciarColaArca(r => {
      if (r.emitidos.length) toast.success(`ARCA autorizó ${r.emitidos.length === 1 ? 'la factura que estaba en cola' : `${r.emitidos.length} facturas que estaban en cola`}. Se reimprime desde Configuración → Facturación → Últimos comprobantes.`)
      if (r.rechazados.length) toast.error(`ARCA rechazó ${r.rechazados.length === 1 ? 'una factura' : `${r.rechazados.length} facturas`}: corregilas en Configuración → Facturación.`)
    }))
  }, [licenciaActiva, sesionVerificada])
  // Reservas online (48): publica lo que necesita la página de reservas y trae las reservas a la
  // Agenda (solo si están activadas). No en el modo capturas (licencia de demostración).
  useEffect(() => {
    if (!licenciaActiva || !sesionVerificada || capturas) return
    let parar: (() => void) | null = null
    let vivo = true
    void import('./lib/agenda/reservasOnline').then(m => { if (vivo) parar = m.iniciarReservasOnline() })
    return () => { vivo = false; parar?.() }
  }, [licenciaActiva, sesionVerificada, capturas])
  // Catálogo online (51): al abrir publica todo; después, lo que cambie (ver lib/catalogo/publicar.ts).
  useEffect(() => {
    if (!licenciaActiva || !sesionVerificada || capturas) return
    let parar: (() => void) | null = null
    let vivo = true
    void import('./lib/catalogo/publicar').then(m => { if (vivo) parar = m.iniciarCatalogoOnline() })
    return () => { vivo = false; parar?.() }
  }, [licenciaActiva, sesionVerificada, capturas])
  // Pedidos online (52): los trae al abrir y cada 60 s, con el catálogo prendido (lib/catalogo/pedidos.ts).
  useEffect(() => {
    if (!licenciaActiva || !sesionVerificada || capturas) return
    let parar: (() => void) | null = null
    let vivo = true
    void import('./lib/catalogo/pedidos').then(m => { if (vivo) parar = m.iniciarPedidosOnline() })
    return () => { vivo = false; parar?.() }
  }, [licenciaActiva, sesionVerificada, capturas])
  // Gastronomía (53): el plano que se guardó sin internet se publica al abrir y cada 5 minutos.
  useEffect(() => {
    if (!licenciaActiva || !sesionVerificada || capturas) return
    const publicar = () => void import('./lib/gastronomia/plano').then(m => m.publicarPlanoPendiente()).catch(e => console.error('plano pendiente', e))
    publicar()
    const i = setInterval(publicar, 5 * 60_000)
    return () => clearInterval(i)
  }, [licenciaActiva, sesionVerificada, capturas])
  // Carta online (54): al abrir publica la carta y lo agotado; a las 05:00 borra las sugerencias del día.
  useEffect(() => {
    if (!licenciaActiva || !sesionVerificada || capturas) return
    let parar: (() => void) | null = null
    let vivo = true
    void import('./lib/gastronomia/cartaPublicar').then(m => { if (vivo) parar = m.iniciarCartaOnline() })
    return () => { vivo = false; parar?.() }
  }, [licenciaActiva, sesionVerificada, capturas])
  // El salón en vivo (55): trae las mesas, rondas, avisos y pagos de la carta (cada 60 s y al sonar el
  // timbre), con Gastronomía y el modo "Salón con mesas" (lib/gastronomia/salon.ts).
  useEffect(() => {
    if (!licenciaActiva || !sesionVerificada || capturas) return
    let parar: (() => void) | null = null
    let vivo = true
    void import('./lib/gastronomia/salon').then(m => { if (vivo) parar = m.iniciarSalon() })
    return () => { vivo = false; parar?.() }
  }, [licenciaActiva, sesionVerificada, capturas])
  // Base compartida de códigos (3.4.0): los aportes que quedaron sin enviar (sin internet) salen al rato.
  useEffect(() => {
    if (!licenciaActiva) return
    const t = setTimeout(() => void enviarAportesPendientes(), 60_000)
    return () => clearTimeout(t)
  }, [licenciaActiva])

  // Sesión única: la sesión operativa refleja al usuario global (login único por DNI).
  // El dueño es Admin; el resto lleva el rol de su empleado. Si el global cierra, se limpia.
  useEffect(() => {
    if (!sesionVerificada) return
    if (usuarioGlobal) {
      const id = usuarioGlobal.empleadoId ?? 1
      const rol = usuarioGlobal.esAdminGeneral ? 'Admin' : usuarioGlobal.rol
      const { nombre } = usuarioGlobal
      if (!usuarioLocal || usuarioLocal.id !== id || usuarioLocal.rol !== rol || usuarioLocal.nombre !== nombre) {
        setUsuario({ id, nombre, rol, avatar: null })
      }
    } else if (!usuarioGlobal && usuarioLocal) {
      cerrarSesion()
    }
  }, [sesionVerificada, usuarioGlobal, usuarioLocal, setUsuario, cerrarSesion])

  if (errorInicio) return <PantallaErrorBase error={errorInicio} />
  if (errorLicencia) return <PantallaErrorBase error={errorLicencia} />

  if (inicio === null || !sesionVerificada || licencia === null || !vinculandoLeido) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-6 bg-fondo">
        <div className="animate-pulse">
          <Logo tamano={48} />
        </div>
      </div>
    )
  }

  // NIVEL 1: instalación limpia → Onboarding crea el primer usuario (Admin General).
  //          No depende de localStorage: si se borra, se va al login.
  // NIVEL 2: Auth global (login único del sistema): pantalla de bloqueo con DNI + PIN.
  //          Con la sesión abierta, el bloqueo tapa la app sin cerrarla (la venta sigue).
  //          con la contraseña por defecto, antes de entrar tiene que elegir otra
  // NIVEL 3: Onboarding de nuevo, solo si el dueño lo pidió desde Configuración
  // NIVEL 4: Sistema operativo (sesión = usuario global)
  // NIVEL 0: licencia. Sin activar (nueva, vencidos los 30 días, otra PC) → Activación;
  //          revocada o suspendida → bloqueo. En los 30 días de gracia se entra normal.
  const hayDatos = inicio !== 'limpia'
  const pantalla = licencia.tipo === 'bloqueada'
    ? <LicenciaBloqueada motivo={licencia.motivo} />
    // 47: licencia mensual vencida: solo la pantalla para pagar (y el backup).
    : licencia.tipo === 'vencida'
      ? <LicenciaVencida datos={licencia.datos} />
    : licencia.tipo === 'activar'
      ? <Activacion motivo={licencia.motivo} hayDatos={hayDatos} />
    : licencia.tipo === 'gracia' && mostrarActivacion
      ? <Activacion motivo="nueva" hayDatos={hayDatos} onVolver={() => setMostrarActivacion(false)} />
    // 46: vinculada a una licencia con dispositivos: "Listo" mientras baja lo compartido.
    : vinculando && licencia.tipo === 'activa'
      ? <VinculoListo />
    : inicio === 'limpia'
    ? <Onboarding />
    : pendienteClave
      ? <CambiarClave />
    : !usuarioGlobal
      ? <PantallaBloqueo sola sinUsuarios={inicio === 'sin-usuarios'} />
      : relanzado && usuarioGlobal.esAdminGeneral
        ? <Onboarding />
        : <><Layout />{bloqueado && <PantallaBloqueo />}<AvisoVencimiento /></>

  return (
    <>
      {pantalla}
      <AvisoPantallaCompleta />
      {/* Panel DEV (CTRL+K) — disponible en TODAS las pantallas, solo en desarrollo */}
      {import.meta.env.DEV && <DevPanel />}
    </>
  )
}

export default App
