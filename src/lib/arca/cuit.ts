// CUIT / CUIL (40): dígito verificador (módulo 11, como lo calcula ARCA) y formato 20-12345678-6.

export const soloDigitos = (v: string) => (v ?? '').replace(/\D/g, '')

export function cuitValido(v: string): boolean {
  const d = soloDigitos(v)
  if (d.length !== 11 || !/^(20|23|24|25|26|27|30|33|34)/.test(d)) return false
  const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2]
  const suma = pesos.reduce((t, p, i) => t + p * Number(d[i]), 0)
  const r = 11 - (suma % 11)
  const dv = r === 11 ? 0 : r === 10 ? 9 : r
  return dv === Number(d[10])
}

export const formatoCuit = (v: string) => {
  const d = soloDigitos(v)
  return d.length === 11 ? `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}` : v
}

/** DNI de 7 u 8 números. */
export const dniValido = (v: string) => /^\d{7,8}$/.test(soloDigitos(v))
