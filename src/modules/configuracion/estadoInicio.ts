import { getVersion } from '@tauri-apps/api/app'
import { getDb } from '../../db'
import { getMasterDb } from '../../db/master'
import { useMPStore } from '../../lib/mercadopago'
import { useArca } from '../../lib/arca/config'
import { leerConectores } from '../../lib/conectores/datos'
import { cotizacionMasReciente, etiquetaCasa, leerDolarPreferido } from '../../lib/finanzas/cotizaciones'
import { CLAVE_AVISOS_WHATSAPP } from '../../lib/whatsapp/plantillas'
import { CLAVE_BACKUP_ERROR } from '../../lib/backup'
import { useLicenciaStore } from '../../lib/licencia'
import { useActualizacion } from '../../lib/actualizador'
import type { AjusteId, EstadoParaCompletar } from '../../lib/configuracion/ajustes'

// Estados de la pantalla de inicio de Configuración (42d, ConfigNueva.dc.html): el chip de cada
// ajuste cuando tiene sentido, la franja Sistema y los datos de "Cosas para completar".
// Cada dato se lee por separado: si uno falla (sin internet, sin tabla), los demás siguen.

export type Tono = 'ok' | 'falta' | 'neutro'
export interface Chip { texto: string; tono: Tono }
export interface EstadoInicio {
  chips: Partial<Record<AjusteId, Chip>>
  completar: EstadoParaCompletar
}

const intentar = async <T,>(f: () => Promise<T>, siFalla: T): Promise<T> => { try { return await f() } catch { return siFalla } }
const contar = async (sql: string, p: unknown[] = []) => Number((await (await getDb()).select<{ n: number }[]>(sql, p))[0]?.n ?? 0)
const fechaCorta = (iso: string) => new Date(iso).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })
const plural = (n: number, s: string, p = `${s}s`) => `${n} ${n === 1 ? s : p}`

export async function leerEstadoInicio(): Promise<EstadoInicio> {
  const chips: Partial<Record<AjusteId, Chip>> = {}

  const mp = await intentar(async () => { const s = useMPStore.getState(); if (!s.cargada) await s.cargar(); return useMPStore.getState().cuenta.conectada }, false)
  chips.cobro = mp ? { texto: 'Conectado', tono: 'ok' } : { texto: 'Sin conectar', tono: 'neutro' }

  const arca = await intentar(async () => { if (!useArca.getState().listo) await useArca.getState().cargar(); const a = useArca.getState(); return { elegido: a.facturacion.modo === 'arca', conectado: a.conexion.conectado } }, { elegido: false, conectado: false })
  if (arca.elegido) chips.facturacion = arca.conectado ? { texto: 'Conectada', tono: 'ok' } : { texto: 'Falta conectar', tono: 'falta' }

  const premios = await intentar(() => contar("SELECT COUNT(*) AS n FROM fidelidad_programas WHERE estado = 'activo'"), 0)
  if (premios) chips.fidelidad = { texto: plural(premios, 'activo'), tono: 'ok' }

  const avisos = await intentar(async () => (await contar('SELECT COUNT(*) AS n FROM configuracion WHERE clave = ?', [CLAVE_AVISOS_WHATSAPP])) > 0, true)
  if (!avisos) chips.avisos = { texto: 'Elegir', tono: 'falta' }

  const online = await intentar(async () => (await leerConectores()).some(c => c.estado === 'activo'), false)
  chips.online = online ? { texto: 'Conectado', tono: 'ok' } : { texto: 'Sin conectar', tono: 'neutro' }

  const dolar = await intentar(async () => { const casa = await leerDolarPreferido(); const c = await cotizacionMasReciente(casa); return c ? `${etiquetaCasa(casa)} $ ${Math.round(c.venta).toLocaleString('es-AR')}` : null }, null)
  if (dolar) chips.dolar = { texto: dolar, tono: 'neutro' }

  const usuarios = await intentar(async () => Number((await (await getMasterDb()).select<{ n: number }[]>('SELECT COUNT(*) AS n FROM usuarios_master'))[0]?.n ?? 0), 0)
  if (usuarios) chips.usuarios = { texto: plural(usuarios, 'usuario'), tono: 'neutro' }

  // Sistema: el último backup, la versión y el soporte.
  const ultimoBackup = await intentar(async () => (await (await getDb()).select<{ f: string | null }[]>('SELECT MAX(creado_en) AS f FROM backups'))[0]?.f ?? null, null)
  const backupError = await intentar(async () => (await (await getDb()).select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE_BACKUP_ERROR]))[0]?.valor ?? null, null)
  const conError = !!backupError && (!ultimoBackup || backupError > ultimoBackup)
  chips.backup = conError ? { texto: `falló el ${fechaCorta(backupError!)}`, tono: 'falta' }
    : ultimoBackup ? { texto: `${fechaCorta(ultimoBackup)} ✓`, tono: 'ok' } : { texto: 'todavía ninguna', tono: 'neutro' }
  const version = await intentar(() => getVersion(), '')
  const act = useActualizacion.getState()
  chips.actualizar = act.fase === 'lista' && act.proxima ? { texto: `${act.proxima.version} lista`, tono: 'falta' }
    : { texto: version ? `al día (${version})` : 'al día', tono: 'ok' }
  const lic = useLicenciaStore.getState().estado
  const hasta = lic?.tipo === 'activa' ? lic.datos.soporte_hasta : null
  const diasSoporte = hasta ? Math.floor((new Date(`${hasta}T23:59:59`).getTime() - Date.now()) / 86400000) : null
  chips.licencia = !hasta ? { texto: 'sin soporte', tono: 'neutro' }
    : diasSoporte! < 0 ? { texto: 'soporte vencido', tono: 'falta' }
    : { texto: `soporte hasta ${hasta.slice(5, 7)}/${hasta.slice(0, 4)}`, tono: diasSoporte! < 15 ? 'falta' : 'neutro' }

  return { chips, completar: { arcaElegido: arca.elegido, arcaConectado: arca.conectado, avisosConfigurados: avisos, backupConError: conError, diasSoporte } }
}
