import { openUrl } from '@tauri-apps/plugin-opener'
import { getDb } from '../../db'
import { useSessionStore } from '../../store/sessionStore'
import { normalizarTelefono } from './telefono'

// WhatsApp (39): el único lugar que arma y abre los links. Sin API paga: todo va por
// https://wa.me/<número>?text=…, que abre WhatsApp Desktop si está instalado o WhatsApp Web en el
// navegador. Velora nunca manda nada sola: abre el chat con el texto y la persona aprieta Enviar.

export { normalizarTelefono, mostrarTelefono } from './telefono'

/** Link con el número y el texto; null si el teléfono no parece un celular válido. */
export function linkWhatsApp(telefono: string | null | undefined, texto: string): string | null {
  const n = normalizarTelefono(telefono)
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(texto)}` : null
}

/** Link sin número: WhatsApp abre el texto y la persona elige el contacto. */
export const linkSinNumero = (texto: string) => `https://wa.me/?text=${encodeURIComponent(texto)}`

/** Abre el link (en el navegador o en WhatsApp Desktop). Lanza si no se pudo abrir. */
export async function abrirWhatsApp(url: string): Promise<void> {
  await openUrl(url)
}

export const responsableActual = () => useSessionStore.getState().usuario?.nombre ?? 'Administrador'

/**
 * Deja el mensaje en las comunicaciones del cliente ("WhatsApp · OT lista para retirar"): se ve
 * en su ficha. No pide permiso de Clientes: mandar avisos lo puede hacer cualquiera. Nunca lanza.
 */
export async function anotarEnFicha(clienteId: number | null | undefined, resumen: string, medio = 'WhatsApp'): Promise<void> {
  if (!clienteId) return
  try {
    const db = await getDb()
    const ahora = new Date().toISOString()
    await db.execute('INSERT INTO log_comunicaciones (cliente_id, fecha, responsable, resumen, creado_en) VALUES (?, ?, ?, ?, ?)',
      [clienteId, ahora, responsableActual(), `${medio} · ${resumen}`, ahora])
  } catch (e) { console.error('whatsapp: anotar en la ficha', e) }
}
