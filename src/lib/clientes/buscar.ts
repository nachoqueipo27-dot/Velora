// Búsqueda de clientes por nombre, email, teléfono o DNI/CUIT (desde 2.4.0).
// Teléfono y documento se comparan solo por los dígitos: "20-30.123.456-7" encuentra "30123456".

export const soloDigitos = (s: string) => s.replace(/\D/g, '')

export function coincideCliente(
  c: { nombre: string; telefono?: string; email?: string; documento?: string },
  texto: string,
): boolean {
  const q = texto.trim().toLowerCase()
  if (!q) return true
  if (c.nombre.toLowerCase().includes(q) || (c.email ?? '').toLowerCase().includes(q)) return true
  const d = soloDigitos(q)
  if (d.length < 3) return false
  return soloDigitos(c.telefono ?? '').includes(d) || soloDigitos(c.documento ?? '').includes(d)
}
