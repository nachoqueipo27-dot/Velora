// Prueba de la lógica de esperas de transferencia con varias cajas (37, prueba 8), con datos simulados.
import { cajaDeTransferencia, decidirReclamo, esperaParaPago, otrasEsperandoMismoMonto, ESPERA_MS, type Espera } from '../../supabase/functions/_shared/esperas'

const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }
const t0 = Date.parse('2026-11-29T15:00:00Z')
const iso = (ms: number) => new Date(ms).toISOString()
const espera = (id: number, caja: number, monto: number, inicio: number, estado: Espera['estado'] = 'abierta'): Espera =>
  ({ id, dispositivo_id: caja, monto, inicio: iso(inicio), vence: iso(inicio + ESPERA_MS), estado })

// Caja A (1) y caja B (2) esperan $ 5.000; caja C (3) espera $ 7.000.
const esperas = [espera(1, 1, 500000, t0), espera(2, 2, 500000, t0 + 30_000), espera(3, 3, 700000, t0 + 10_000)]
const ahora = t0 + 60_000

ok(esperaParaPago(esperas, 500000, ahora)?.id === 1, 'un pago de $ 5.000 va a la espera más antigua con ese monto (A)')
ok(esperaParaPago(esperas, 700000, ahora)?.dispositivo_id === 3, 'un pago de $ 7.000 va a C (otro monto no se confunde)')
ok(esperaParaPago(esperas, 123400, ahora) === null, 'un monto que nadie espera no va a ninguna espera')
ok(otrasEsperandoMismoMonto(esperas, 2, 500000, ahora) === 1, 'B ve que otra caja espera el mismo monto (aviso)')
ok(otrasEsperandoMismoMonto(esperas, 3, 700000, ahora) === 0, 'C no ve aviso: nadie más espera $ 7.000')

const a = decidirReclamo(esperas, 1, 500000, ahora, false)
ok(a.tipo === 'asignar' && a.espera?.id === 1, 'A toma el pago sin preguntar (es la más antigua)')
const b = decidirReclamo(esperas, 2, 500000, ahora, false)
ok(b.tipo === 'confirmar' && b.otraCaja === 1, 'B tiene que confirmar: A esperaba desde antes')
const bc = decidirReclamo(esperas, 2, 500000, ahora, true)
ok(bc.tipo === 'asignar' && bc.espera?.id === 2, 'B confirmó con un toque: se asigna a la espera de B')
ok(decidirReclamo(esperas, 3, 700000, ahora, false).tipo === 'asignar', 'C toma su pago sin preguntar')

// Después de que A tomó su pago, B queda primera.
const despuesDeA = esperas.map(e => (e.id === 1 ? { ...e, estado: 'asignada' as const } : e))
ok(decidirReclamo(despuesDeA, 2, 500000, ahora, false).tipo === 'asignar', 'con la de A asignada, B toma el siguiente sin preguntar')

// Vencen a los 10 minutos o al cancelar.
const tarde = t0 + ESPERA_MS + 1000
ok(esperaParaPago(esperas, 500000, tarde)?.id === 2, 'a los 10 min la espera de A venció; queda la de B')
ok(esperaParaPago(esperas.map(e => (e.id === 1 ? { ...e, estado: 'cancelada' as const } : e)), 500000, ahora)?.id === 2, 'una espera cancelada no recibe pagos')

// Cierre: de qué caja es una transferencia que nadie tomó.
ok(cajaDeTransferencia(esperas, 700000, iso(t0 + 120_000)) === 3, 'la transferencia de $ 7.000 que entró mientras C esperaba es de C')
ok(cajaDeTransferencia(esperas, 999900, iso(t0 + 120_000)) === null, 'la que nadie esperaba va a la lista común de Finanzas')
ok(cajaDeTransferencia(esperas, 700000, iso(t0 + ESPERA_MS + 60_000)) === null, 'la que entró después de que venció la espera va a la lista común')
console.log('✓ Esperas de transferencia: todo bien')
