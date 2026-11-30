import { openUrl } from '@tauri-apps/plugin-opener'
import { llamarConLicencia } from '../licencia'
import type { CambioOnline, EventoConector, FilaCatalogo, ResultadoCambio, TipoConector } from './tipos'

// Conectores (42): todo pasa por las Edge Functions con el token de licencia (los tokens de
// Tiendanube y Mercado Libre nunca llegan a la PC). Las pruebas cambian `llamar` por un simulador.

type Llamar = (funcion: string, cuerpo: Record<string, unknown>) => Promise<{ ok: boolean; error?: string; [k: string]: unknown }>
let llamar: Llamar = (f, c) => llamarConLicencia(f, c) as ReturnType<Llamar>

/** Solo para las pruebas (scripts/sync/probar-conectores). */
export const configurarApiConectores = (l: Llamar) => { llamar = l }

export function mensajeConector(error: string | undefined): string {
  switch (error) {
    case 'sin_conexion': return 'No hay conexión a internet. Lo pendiente sale solo al volver.'
    case 'sin_soporte': return 'Los conectores funcionan con el soporte al día. Renovalo en Configuración → Licencia.'
    case 'licencia_invalida': return 'Esta PC no tiene una licencia activa.'
    case 'no_conectado': return 'La cuenta no está conectada: volvé a conectarla.'
    case 'conector_sin_configurar': return 'Este conector todavía no está habilitado. Escribinos para activarlo.'
    case 'api_error': return 'La tienda online no respondió bien. Probá de nuevo en un rato.'
    case 'datos_invalidos': return 'Faltan datos o hay alguno mal escrito.'
    default: return 'No se pudo completar. Probá de nuevo.'
  }
}

export class ErrorConector extends Error {
  constructor(public codigo: string) { super(mensajeConector(codigo)) }
}

async function con<T>(accion: string, cuerpo: Record<string, unknown> = {}): Promise<T> {
  const r = await llamar('conectores', { accion, ...cuerpo })
  if (!r.ok) throw new ErrorConector(r.error ?? 'error_interno')
  return r as unknown as T
}

/** "Conectar": abre el navegador en la autorización de Tiendanube o Mercado Libre. */
export async function conectarCuenta(tipo: TipoConector): Promise<void> {
  const r = await llamar(tipo === 'tiendanube' ? 'tn-conectar' : 'ml-conectar', {})
  if (!r.ok) throw new ErrorConector(r.error ?? 'error_interno')
  await openUrl(String(r.url))
}

export interface CuentaRemota { tipo: TipoConector; nombre: string | null; url: string | null; conectado_en: string }
export const cuentasRemotas = async () => (await con<{ cuentas: CuentaRemota[] }>('estado')).cuentas
export const leerCatalogo = (tipo: TipoConector, cursor: string | null) => con<{ filas: FilaCatalogo[]; cursor: string | null; total: number }>('catalogo', { tipo, cursor })
export const publicarCambios = async (tipo: TipoConector, cambios: CambioOnline[]) => (await con<{ resultados: ResultadoCambio[] }>('publicar', { tipo, cambios })).resultados
export const eventosPendientes = async (tipo: TipoConector) => (await con<{ eventos: EventoConector[] }>('eventos', { tipo })).eventos
export const confirmarEventos = async (lista: { id: number; version: string }[]) => { if (lista.length) await con('confirmar', { lista }) }
export const sincronizarOrdenes = async (tipo: TipoConector, desde: string) => (await con<{ ordenes: number }>('sincronizar', { tipo, desde })).ordenes
export const desconectarCuenta = async (tipo: TipoConector) => { await con('desconectar', { tipo }) }
