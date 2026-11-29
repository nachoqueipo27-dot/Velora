// Teléfonos argentinos al formato de wa.me (39): 549 + característica + número, sin el 0 ni el 15.
// Puro (sin base ni Tauri): lo prueban los tests de scripts/sync/probar-whatsapp.ts.
//
//  - Acepta lo que la gente carga: "011 15-1234-5678", "+54 9 11 1234-5678", "351 155 123456",
//    "(0351) 15-512-3456", "0054 9 ...", "11-1234-5678"…
//  - Característica + número siempre suman 10 dígitos. El 15 de los celulares va después de la
//    característica (2 dígitos solo para el 11, si no 3 o 4): se saca solo cuando sobran 2 dígitos.
//  - Sin característica ("15 1234 5678") no se puede saber de dónde es: no es válido.
//  - Con + y otro código de país (+598…), se deja como está si tiene un largo razonable.

/** El número para wa.me (solo dígitos, "5491112345678"), o null si no parece un celular válido. */
export function normalizarTelefono(texto: string | null | undefined): string | null {
  const crudo = (texto ?? '').trim()
  if (!crudo) return null
  let d = crudo.replace(/\D/g, '')
  const internacional = crudo.startsWith('+') || d.startsWith('00')
  if (d.startsWith('00')) d = d.slice(2) // 0054…: prefijo internacional

  // Ninguna característica argentina empieza con 5: un 54 adelante es el código de país.
  if (d.startsWith('54')) {
    d = d.slice(2)
    if (d.startsWith('9')) d = d.slice(1)
  } else if (internacional) {
    // Otro país: se confía en lo que cargaron.
    return d.length >= 8 && d.length <= 15 ? d : null
  } else if (d.length === 11 && d.startsWith('9')) {
    d = d.slice(1) // "9 11 1234-5678" (el 9 sin el 54)
  }
  if (d.startsWith('0')) d = d.slice(1) // el 0 de larga distancia

  if (d.length === 12) d = sinQuince(d) ?? d
  if (d.length !== 10) return null
  // Las características empiezan con 1, 2 o 3; el 15 no es una característica.
  if (!/^[123]/.test(d) || d.startsWith('15')) return null
  return '549' + d
}

/** Saca el 15 que va después de la característica (11 → 2 dígitos; si no, 3 o 4). */
function sinQuince(d: string): string | null {
  if (d.startsWith('11')) return d.slice(2, 4) === '15' ? d.slice(0, 2) + d.slice(4) : null
  for (const largo of [3, 4]) if (d.slice(largo, largo + 2) === '15') return d.slice(0, largo) + d.slice(largo + 2)
  return null
}

/** "+54 9 11 1234-5678" para mostrar un número ya normalizado. */
export function mostrarTelefono(normalizado: string): string {
  if (!normalizado.startsWith('549') || normalizado.length !== 13) return `+${normalizado}`
  const n = normalizado.slice(3)
  const area = n.startsWith('11') ? 2 : 3
  const resto = n.slice(area)
  return `+54 9 ${n.slice(0, area)} ${resto.slice(0, resto.length - 4)}-${resto.slice(-4)}`
}
