// Link de Google para reseñas (Datos del negocio, desde 2.8.0). Se imprime como QR al pie del ticket.

/** null si el link sirve; si no, qué tiene de malo. */
export function problemaLinkResenas(link: string): string | null {
  const t = link.trim()
  if (!t) return null
  let u: URL
  try { u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`) } catch { return 'No parece un link. Copialo entero desde Google.' }
  const host = u.hostname.toLowerCase().replace(/^www\./, '')
  const deGoogle =
    (host === 'g.page' && /^\/r\//.test(u.pathname)) ||
    host === 'maps.app.goo.gl' || (host === 'goo.gl' && u.pathname.startsWith('/maps')) ||
    (/^google\.[a-z.]+$/.test(host) && u.pathname.startsWith('/maps')) ||
    host === 'search.google.com' || host === 'maps.google.com' || host === 'g.co'
  return deGoogle ? null : 'Ese link no es de Google. Usá el de «Pedir reseñas» de tu Perfil de Empresa (g.page/r/…/review).'
}

/** El link listo para el QR (con https://). */
export function linkResenas(link: string): string {
  const t = link.trim()
  return /^https?:\/\//i.test(t) ? t : `https://${t}`
}
