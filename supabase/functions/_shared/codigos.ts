// Base compartida de códigos (desde 3.4.0): validaciones comunes de buscar-codigo y aportar-codigos.
// Lo mismo valida la app (src/lib/codigosCompartidos.ts).

export const MAX_BUSQUEDAS_DIA = 1500
export const MAX_APORTES_DIA = 5000
export const MAX_POR_PEDIDO = 200

function verificadorValido(codigo: string): boolean {
  let suma = 0
  const cuerpo = codigo.slice(0, -1)
  for (let i = 0; i < cuerpo.length; i++) {
    const d = cuerpo.charCodeAt(cuerpo.length - 1 - i) - 48
    suma += i % 2 === 0 ? d * 3 : d
  }
  return (10 - (suma % 10)) % 10 === codigo.charCodeAt(codigo.length - 1) - 48
}

/**
 * Código de fabricante: EAN-13, EAN-8 o UPC-A con dígito verificador válido, sin los prefijos de uso
 * interno (20–29: balanza y códigos propios; 02 y 04: circulación restringida; EAN-8 con 0 o 2).
 */
export function esCodigoFabricante(codigo: string): boolean {
  if (!/^(\d{8}|\d{12}|\d{13})$/.test(codigo) || !verificadorValido(codigo)) return false
  if (codigo.length === 8) return !/^[02]/.test(codigo)
  const ean = codigo.length === 12 ? '0' + codigo : codigo
  return !/^(2\d|02|04)/.test(ean)
}

/** Nombre limpio para compartir, o null si no sirve (vacío, muy corto, borrador de Velora). */
export function nombreLimpio(v: unknown): string | null {
  if (typeof v !== 'string') return null
  // Sin caracteres de control.
  const n = v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)
  if (n.length < 3 || n.startsWith('Producto sin nombre')) return null
  return n
}
