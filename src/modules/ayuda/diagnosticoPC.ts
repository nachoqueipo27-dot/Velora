import { getVersion } from '@tauri-apps/api/app'
import { getDb } from '../../db'
import { datosLicencia, obtenerNombreEquipo } from '../../lib/licencia'
import { leerInfoCajas, nombreLocal } from '../../lib/miCaja'
import { useSyncStore } from '../../sync/motor'
import { useArca } from '../../lib/arca/config'
import { useMPStore } from '../../lib/mercadopago'
import { ticketConfig } from '../../lib/ticket/config'
import { listarImpresoras } from '../../lib/ticket/impresora'
import { ultimosErrores } from '../../lib/registroErrores'
import { licenciaEnmascarada, type DatosDiagnostico } from '../../lib/ayuda/diagnostico'

// Junta los datos del diagnóstico de soporte (42b). Solo estados: nada de clientes, ventas, CUIT ni
// tokens. El texto lo arma lib/ayuda/diagnostico.ts.

/** "Windows 11" o "Windows 10" (WebView2 informa la versión real con userAgentData). */
export async function versionWindows(): Promise<string> {
  try {
    const uad = (navigator as Navigator & { userAgentData?: { getHighEntropyValues: (h: string[]) => Promise<{ platform?: string; platformVersion?: string }> } }).userAgentData
    const v = await uad?.getHighEntropyValues(['platformVersion'])
    if (v?.platform === 'Windows' && v.platformVersion) return Number(v.platformVersion.split('.')[0]) >= 13 ? 'Windows 11' : 'Windows 10'
  } catch { /* sin el dato */ }
  return /Windows NT 10/.test(navigator.userAgent) ? 'Windows 10 u 11' : /Windows/.test(navigator.userAgent) ? 'Windows' : navigator.platform
}

/** "Caja 2 · Local Centro" (multi-local) o el nombre de la PC. */
export async function dondeEstaLaPC(): Promise<{ pc: string | null; local: string | null }> {
  const [info, nombre] = await Promise.all([leerInfoCajas().catch(() => null), obtenerNombreEquipo()])
  const caja = info?.nroCaja ? `Caja ${info.nroCaja}` : null
  return { pc: [caja, nombre || null].filter(Boolean).join(' · ') || null, local: info ? nombreLocal(info, info.localId) : null }
}

export async function juntarDiagnostico(): Promise<DatosDiagnostico> {
  const lic = datosLicencia()
  if (!useArca.getState().listo) await useArca.getState().cargar().catch(() => {})
  if (!useMPStore.getState().cargada) await useMPStore.getState().cargar().catch(() => {})
  const { conexion } = useArca.getState()
  const cuenta = useMPStore.getState().cuenta
  const s = useSyncStore.getState()
  const cfg = await ticketConfig()
  const cola = await (await getDb()).select<{ n: number }[]>("SELECT COUNT(*) AS n FROM comprobantes_arca WHERE estado = 'pendiente'").catch(() => [{ n: 0 }])
  const { pc, local } = await dondeEstaLaPC()
  return {
    fecha: new Date(),
    version: await getVersion().catch(() => '?'),
    windows: await versionWindows(),
    pc, local,
    licencia: licenciaEnmascarada(lic?.clave_final),
    plan: lic ? (lic.plan === 'multilocal' ? 'multi-local' : '1 PC') : null,
    sync: { fase: s.fase, pendientes: s.pendientes, ultima: s.ultimaSync, error: s.error },
    arca: { conectado: conexion.conectado, entorno: conexion.entorno, ptoVta: conexion.ptoVta, certVence: conexion.certVence ? new Date(conexion.certVence * 1000).toLocaleDateString('es-AR') : null, enCola: Number(cola[0]?.n ?? 0) },
    mp: { conectada: cuenta.conectada, alias: !!cuenta.alias?.trim() },
    impresora: { elegida: cfg.impresora, ancho: cfg.ancho, modo: cfg.modo === 'ventana' ? 'con la ventana de Windows' : 'directo a la térmica', instaladas: await listarImpresoras().catch(() => null) },
    errores: ultimosErrores(15),
  }
}
