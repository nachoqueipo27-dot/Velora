import type { SalidaAudio } from './tipos'

// Salida de audio de la pantalla externa (38c).
//  - La lista sale de la ventana de la pantalla (no de la del cajero): cada ventana de WebView2
//    tiene su propia carpeta de datos y Chromium le da otros ids a los mismos parlantes, así que
//    se usan los ids de la ventana que reproduce. Los nombres los compara la del cajero.
//  - Chromium oculta los nombres hasta tener permiso de micrófono: la ventana de la pantalla lo
//    tiene concedido (pantalla.rs) y abre el micrófono UNA vez para leerlos (lo cierra enseguida;
//    después el permiso queda guardado y no se vuelve a abrir). Sin micrófono o sin permiso, los
//    parlantes se llaman "Salida 1, Salida 2…".
//  - Al elegir se guarda { id, nombre }. Si el id ya no existe (Chromium lo cambia, o se copió la
//    configuración de otra PC) se busca por nombre; si tampoco está, suena la predeterminada.

/** ids que Chromium agrega además de los parlantes reales. */
const PSEUDO = new Set(['default', 'communications'])

async function enumerar(): Promise<MediaDeviceInfo[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return []
  try { return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audiooutput' && !PSEUDO.has(d.deviceId)) } catch { return [] }
}

let pidioNombres = false

/** Los parlantes de esta PC, con nombre si se puede. */
export async function listarSalidas(): Promise<{ salidas: SalidaAudio[]; conNombres: boolean }> {
  let lista = await enumerar()
  if (lista.length && !lista.some(d => d.label) && !pidioNombres && navigator.mediaDevices?.getUserMedia) {
    // Solo para que Chromium muestre los nombres: se abre y se cierra, nunca se graba.
    pidioNombres = true
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true })
      s.getTracks().forEach(t => t.stop())
    } catch { /* sin micrófono o sin permiso: quedan sin nombre */ }
    lista = await enumerar()
  }
  const conNombres = lista.some(d => d.label)
  return { conNombres, salidas: lista.map((d, i) => ({ id: d.deviceId, nombre: d.label || `Salida ${i + 1}` })) }
}

/** El id a usar para lo elegido ('' = la predeterminada de Windows). */
export function resolverSalida(elegida: SalidaAudio | null, salidas: SalidaAudio[]): { id: string; noEsta: boolean } {
  if (!elegida?.id && !elegida?.nombre) return { id: '', noEsta: false }
  const porId = salidas.find(s => s.id === elegida.id)
  if (porId) return { id: porId.id, noEsta: false }
  const porNombre = elegida.nombre ? salidas.find(s => s.nombre === elegida.nombre) : undefined
  if (porNombre) return { id: porNombre.id, noEsta: false }
  return { id: '', noEsta: true }
}

// No vale "High Definition Audio" solo: así se llaman también los parlantes de la PC (Realtek).
const DE_PANTALLA = /hdmi|display ?audio|displayport|nvidia high definition|amd high definition|\btv\b/i

/**
 * La salida que parece el parlante de esa pantalla: la que tiene en el nombre el modelo del monitor
 * ("LG TV (NVIDIA High Definition Audio)"); si Windows no da el modelo, la única que parece de un
 * monitor (HDMI, Display Audio…). null si no hay una clara.
 */
export function salidaSugerida(salidas: SalidaAudio[], modeloMonitor: string | null | undefined): string | null {
  const modelo = (modeloMonitor ?? '').trim().toLowerCase()
  // Con el modelo conocido, solo la que lo nombra: si no, sería el parlante de OTRO monitor
  // (ej. un Samsung sin parlantes junto a un Philips que sí tiene).
  if (modelo.length >= 2) return salidas.find(x => x.nombre.toLowerCase().includes(modelo))?.id ?? null
  const deMonitor = salidas.filter(x => DE_PANTALLA.test(x.nombre))
  return deMonitor.length === 1 ? deMonitor[0].id : null
}

type ConSalida = { setSinkId?: (id: string) => Promise<void> }

/** Manda un <video> o un AudioContext a esa salida ('' = la predeterminada). Nunca lanza. */
export async function usarSalida(destino: unknown, id: string): Promise<boolean> {
  const d = destino as ConSalida
  if (!d?.setSinkId) return false
  try { await d.setSinkId(id); return true } catch { return false }
}
