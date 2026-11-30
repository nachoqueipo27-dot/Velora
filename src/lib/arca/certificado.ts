import { invoke } from '@tauri-apps/api/core'
import { save, open } from '@tauri-apps/plugin-dialog'
import { readFile, writeFile } from '@tauri-apps/plugin-fs'

// El certificado de ARCA de esta PC (40): la clave y el certificado viven en la PC (Rust,
// src-tauri/src/arca.rs). La clave privada nunca llega a JavaScript: acá solo se ve el pedido
// (CSR, que es público) y los datos del certificado.

export interface EstadoCertificado {
  hay_clave: boolean
  hay_pedido: boolean
  hay_certificado: boolean
  cuit: string | null
  vence: number | null
  sujeto: string | null
}

export const estadoCertificado = () => invoke<EstadoCertificado>('arca_estado')
/** Genera la clave nueva (queda como pedido) y devuelve el CSR. */
export const generarPedido = (cuit: string, razonSocial: string, alias: string) => invoke<string>('arca_generar_pedido', { cuit, razonSocial, alias })
export const pedidoActual = () => invoke<string | null>('arca_pedido')
export const cargarCertificado = (contenido: string, cuit: string) => invoke<EstadoCertificado>('arca_cargar_certificado', { contenido, cuit })
export const borrarCertificado = () => invoke<void>('arca_borrar')

/** Guarda el .csr donde elija el usuario. */
export async function guardarPedido(csr: string, alias: string): Promise<boolean> {
  const ruta = await save({ defaultPath: `pedido-certificado-${alias || 'velora'}.csr`, filters: [{ name: 'Pedido de certificado', extensions: ['csr'] }] })
  if (!ruta) return false
  await writeFile(ruta, new TextEncoder().encode(csr))
  return true
}

/** Elige el .crt en la PC y devuelve su contenido. */
export async function elegirCertificado(): Promise<{ nombre: string; contenido: string } | null> {
  const ruta = await open({ multiple: false, filters: [{ name: 'Certificado de ARCA', extensions: ['crt', 'pem', 'cer'] }] })
  if (!ruta || Array.isArray(ruta)) return null
  return { nombre: String(ruta).split(/[\\/]/).pop() ?? 'certificado.crt', contenido: contenidoDe(await readFile(String(ruta))) }
}

/** PEM tal cual; un .cer binario (DER) va en base64. */
export function contenidoDe(bytes: Uint8Array): string {
  const t = new TextDecoder().decode(bytes)
  if (t.includes('-----BEGIN')) return t
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin)
}

/** "29/11/2028". */
export const fechaVence = (s: number | null) => (s ? new Date(s * 1000).toLocaleDateString('es-AR') : '—')
/** Días que faltan para que venza (negativo: ya venció). */
export const diasParaVencer = (s: number | null) => (s ? Math.floor((s * 1000 - Date.now()) / 86400000) : null)
