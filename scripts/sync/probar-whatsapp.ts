// Avisos por WhatsApp (39): teléfonos argentinos al formato de wa.me.
import { normalizarTelefono, mostrarTelefono } from '../../src/lib/whatsapp/telefono'
import { linkWhatsApp, linkSinNumero } from '../../src/lib/whatsapp'

const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }

// ── 1. Teléfonos ─────────────────────────────────────────────────────────────
const CASOS: [string, string | null][] = [
  ['011 15-1234-5678', '5491112345678'],
  ['+54 9 11 1234-5678', '5491112345678'],
  ['+54 11 15 1234 5678', '5491112345678'],
  ['5491112345678', '5491112345678'],
  ['0054 9 11 1234 5678', '5491112345678'],
  ['11-1234-5678', '5491112345678'],
  ['(011) 4555-1234', '5491145551234'],
  ['9 11 1234 5678', '5491112345678'],
  ['351 155 123456', '5493515123456'],
  ['(0351) 15-512-3456', '5493515123456'],
  ['0351 4123456', '5493514123456'],
  ['+54 351 4123456', '5493514123456'],
  ['0221 15 512 3456', '5492215123456'],
  ['2965 15 123456', '5492965123456'],
  ['02965-15-123456', '5492965123456'],
  ['+54 9 2965 12-3456', '5492965123456'],
  ['341.155.123.456', '5493415123456'],
  ['+598 99 123 456', '59899123456'],
  ['15 1234 5678', null],
  ['1234', null],
  ['', null],
  ['011 1234', null],
  ['abc', null],
  ['0800 333 1234', null],
]
for (const [entrada, esperado] of CASOS) {
  const r = normalizarTelefono(entrada)
  ok(r === esperado, `«${entrada}» → ${r ?? 'no válido'}${r !== esperado ? ` (esperaba ${esperado ?? 'no válido'})` : ''}`)
}
ok(CASOS.filter(([, e]) => e).length >= 15, 'al menos 15 formatos distintos que valen')
ok(mostrarTelefono('5491112345678') === '+54 9 11 1234-5678', 'se muestra como +54 9 11 1234-5678')

// ── 2. Links ─────────────────────────────────────────────────────────────────
ok(linkWhatsApp('011 15-1234-5678', 'Hola Juan, ¿todo bien?') === 'https://wa.me/5491112345678?text=Hola%20Juan%2C%20%C2%BFtodo%20bien%3F', 'link con número y texto')
ok(linkWhatsApp('15 1234 5678', 'x') === null, 'sin un celular válido no hay link (se ofrece corregir o elegir el contacto)')
ok(linkSinNumero('Hola') === 'https://wa.me/?text=Hola', 'link sin número para elegir el contacto')

console.log('WhatsApp: teléfonos y links ok')
