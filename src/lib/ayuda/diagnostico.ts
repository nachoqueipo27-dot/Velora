import { limpiarTexto } from '../registroErrores'

// Diagnóstico de soporte (42b): un .txt con el estado de la PC para que soporte entienda el caso.
// Este archivo es PURO (lo prueban los tests): recibe los datos ya juntados y arma el texto.
// NUNCA lleva datos de clientes, ventas, CUIT, claves ni tokens: solo estados (sí/no, cantidades,
// nombres de la PC, del local y de las impresoras) y los últimos errores ya limpiados.

export interface DatosDiagnostico {
  fecha: Date
  version: string
  windows: string
  pc: string | null
  local: string | null
  licencia: string | null
  plan: string | null
  sync: { fase: string; pendientes: number; ultima: string | null; error: string | null }
  arca: { conectado: boolean; entorno: string; ptoVta: number | null; certVence: string | null; enCola: number }
  mp: { conectada: boolean; alias: boolean }
  impresora: { elegida: string | null; ancho: number; modo: string; instaladas: string[] | null }
  errores: { fecha: string; texto: string }[]
}

/** "VLRA-••••-••••-7F2K": solo los últimos 4 caracteres de la clave (VLRA-XXXX-XXXX-XXXX). */
export const licenciaEnmascarada = (claveFinal: string | null | undefined) =>
  claveFinal ? `VLRA-••••-••••-${claveFinal.toUpperCase()}` : 'sin licencia activa'

const siNo = (b: boolean) => (b ? 'sí' : 'no')
const hora = (iso: string | null) => (iso ? new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—')

export function armarDiagnostico(d: DatosDiagnostico): string {
  const l: string[] = []
  l.push('DIAGNÓSTICO DE VELORA')
  l.push(`Fecha: ${d.fecha.toLocaleString('es-AR')}`)
  l.push('Sin datos de clientes, ventas, CUIT ni claves.')
  l.push('')
  l.push(`Versión: ${d.version}`)
  l.push(`Windows: ${d.windows}`)
  l.push(`PC: ${limpiarTexto(d.pc ?? '—')}`)
  l.push(`Local: ${limpiarTexto(d.local ?? '—')}`)
  l.push(`Licencia: ${d.licencia ?? '—'}${d.plan ? ` (${d.plan})` : ''}`)
  l.push('')
  l.push('SINCRONIZACIÓN')
  l.push(`Estado: ${d.sync.fase} · pendientes: ${d.sync.pendientes} · última: ${hora(d.sync.ultima)}`)
  if (d.sync.error) l.push(`Último error: ${limpiarTexto(d.sync.error)}`)
  l.push('')
  l.push('ARCA')
  l.push(`Conectado: ${siNo(d.arca.conectado)} · entorno: ${d.arca.entorno} · punto de venta: ${d.arca.ptoVta ?? '—'}`)
  l.push(`Certificado vence: ${d.arca.certVence ?? '—'} · comprobantes en cola: ${d.arca.enCola}`)
  l.push('')
  l.push('MERCADO PAGO')
  l.push(`Conectado: ${siNo(d.mp.conectada)} · alias cargado: ${siNo(d.mp.alias)}`)
  l.push('')
  l.push('IMPRESORA DE TICKETS')
  l.push(`Elegida: ${d.impresora.elegida ?? 'ninguna'} · ${d.impresora.ancho} mm · ${d.impresora.modo}`)
  if (d.impresora.instaladas) {
    l.push(`Instaladas en Windows (${d.impresora.instaladas.length}): ${d.impresora.instaladas.join(', ') || 'ninguna'}`)
    if (d.impresora.elegida) l.push(`La elegida está instalada: ${siNo(d.impresora.instaladas.includes(d.impresora.elegida))}`)
  } else l.push('No se pudo leer la lista de impresoras de Windows.')
  l.push('')
  l.push(`ÚLTIMOS ERRORES (${d.errores.length})`)
  if (!d.errores.length) l.push('Ninguno desde que se abrió Velora.')
  for (const e of d.errores) l.push(`${hora(e.fecha)}  ${limpiarTexto(e.texto)}`)
  return l.join('\r\n') + '\r\n'
}
