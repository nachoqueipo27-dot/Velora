// Licencia mensual (47): la regla de vencimiento (pura, sin red) y un simulador de la licencia: el
// servidor (vence y pagos, con la misma regla que nuevo_vence() en Supabase) y una PC que cada
// 10 minutos hace lo que hace la app (iniciarValidacionPeriodica): anota la última vez que se usó,
// decide si toca validar (tocaValidar) y si está vencida (vencimiento + ahoraConfiable).
import {
  DIAS_AVISO, PRECIO_MENSUAL, REVISAR_CADA_MS, ahoraConfiable, cadaCuantoValidar, diaLocal, nuevoVence, textoAviso, tocaValidar, vencimiento,
  type DatosPlan,
} from '../../src/lib/vencimiento'
import { armarAvisos, SIN_DATOS, type VeModulos } from '../../src/lib/paraAtender'
import { formatearPesos } from '../../src/lib/dinero'

const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }
const MIN = 60_000
const HORA = 60 * MIN
const DIA = 24 * HORA
/** Hora local de la PC (las pruebas corren en cualquier zona: se arma con la hora local). */
const en = (iso: string, h = 10, m = 0) => new Date(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10), h, m).getTime()
const precio = formatearPesos(PRECIO_MENSUAL, { sinCentavosSiCero: true })

// ── Reglas puras ──────────────────────────────────────────────────────────────
ok(nuevoVence('2026-12-20', '2026-12-15', 1) === '2027-01-19', 'pago adelantado: los 30 días se suman desde el vencimiento (20/12 → 19/1)')
ok(nuevoVence('2026-12-15', '2026-12-15', 1) === '2027-01-14', 'pago el mismo día del vencimiento: todavía no venció, suma desde ahí')
ok(nuevoVence('2026-12-10', '2026-12-15', 1) === '2027-01-14', 'pago con la licencia vencida: cuenta desde hoy (15/12 → 14/1)')
ok(nuevoVence('2026-12-10', '2026-12-15', 3) === '2027-03-15', 'tres meses: 90 días')

const token: DatosPlan = { plan_pago: 'mensual', vence: '2026-12-12', plan: 'una_pc', emitido: new Date(en('2026-12-01')).toISOString() }
ok(!vencimiento(token, en('2026-12-12', 23, 59)).vencida && vencimiento(token, en('2026-12-12')).dias === 0, 'el día del vencimiento todavía se usa (faltan 0 días)')
ok(vencimiento(token, en('2026-12-13', 0, 1)).vencida, 'sin internet desde antes de vencer: el 13 se bloquea igual (la fecha viaja firmada)')
const vista = new Date(en('2026-12-14')).toISOString()
ok(vencimiento(token, ahoraConfiable(en('2026-12-05'), vista, token.emitido)).vencida, 'reloj atrasado al 5/12 después de usarla el 14/12: sigue vencida (vale la fecha más nueva)')
ok(vencimiento(token, ahoraConfiable(en('2026-11-01'), null, new Date(en('2026-12-13')).toISOString())).vencida, 'reloj atrasado y sin "última vez": vale la hora del servidor del token')
ok(tocaValidar(token, vencimiento(token, en('2026-12-05')), en('2026-12-06'), en('2026-12-05')), 'reloj por detrás de la última validación: se valida igual')

const completa: DatosPlan = { plan_pago: 'unico', vence: null, plan: 'una_pc' }
const deAntes: DatosPlan = { plan: 'una_pc' }
ok(!vencimiento(completa, en('2030-01-01')).vencida && !vencimiento(deAntes, en('2030-01-01')).vencida, 'pago único (completa, y los tokens de antes): nunca vence, aunque el soporte esté vencido')
ok(cadaCuantoValidar(completa, vencimiento(completa, en('2030-01-01'))) === 7 * DIA, 'pago único: valida cada 7 días, como hoy')
ok(textoAviso(vencimiento(completa, en('2030-01-01')), precio, true) === null, 'pago único: sin aviso de vencimiento en el Inicio')

// ── Simulador ─────────────────────────────────────────────────────────────────
class Servidor {
  validaciones = 0
  constructor(public vence: string) {}
  pagar(meses: number, ahora: number) { this.vence = nuevoVence(this.vence, diaLocal(ahora), meses) }
  validar(ahora: number): DatosPlan { this.validaciones++; return { plan_pago: 'mensual', vence: this.vence, plan: 'una_pc', emitido: new Date(ahora).toISOString() } }
}

class PC {
  ultimaValidacion: number | null
  vista: string | null = null
  estado: 'activa' | 'vencida' = 'activa'
  constructor(public token: DatosPlan, ahora: number) { this.ultimaValidacion = ahora; this.recalcular(ahora) }
  private ahora(reloj: number) { return ahoraConfiable(reloj, this.vista, this.token.emitido) }
  private recalcular(reloj: number) { this.estado = vencimiento(this.token, this.ahora(reloj)).vencida ? 'vencida' : 'activa' }
  /** Lo que hace la app cada 10 minutos. */
  tick(reloj: number, s: Servidor, conInternet: boolean) {
    if (!this.vista || Date.parse(this.vista) < reloj) this.vista = new Date(reloj).toISOString()
    this.recalcular(reloj)
    const v = vencimiento(this.token, this.ahora(reloj))
    if (conInternet && tocaValidar(this.token, v, this.ultimaValidacion, reloj)) this.validar(reloj, s)
  }
  /** "Ya pagué, verificar" o una validación que tocaba. */
  validar(reloj: number, s: Servidor) { this.token = s.validar(reloj); this.ultimaValidacion = reloj; this.recalcular(reloj) }
  vencimiento(reloj: number) { return vencimiento(this.token, this.ahora(reloj)) }
}

const DUENO: VeModulos = { caja: true, agenda: true, inventario: true, proveedores: true, ot: true, presupuestos: true, finanzas: true, configuracion: true, licencia: 'dueno' }
const avisoInicio = (pc: PC, reloj: number, ve: VeModulos = DUENO) => {
  const v = pc.vencimiento(reloj)
  const texto = textoAviso(v, precio, ve.licencia === 'dueno')
  return armarAvisos({ ...SIN_DATOS, licencia: texto && v.dias !== null && v.dias <= DIAS_AVISO ? { texto, dias: v.dias } : null }, ve).find(a => a.clave === 'licencia')
}

// Licencia activada el 1/12 que vence el 12/12 (para acortar la prueba). La PC queda abierta.
const s = new Servidor('2026-12-12')
let reloj = en('2026-12-01')
const pc = new PC(s.validar(reloj), reloj)

ok(!avisoInicio(pc, en('2026-12-06')), '6 días antes: todavía no hay aviso en el Inicio')
ok(avisoInicio(pc, en('2026-12-07'))?.texto === `Tu licencia vence el ${['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'][new Date(en('2026-12-12')).getDay()]} 12. Transferí ${precio} para seguir`,
  '5 días antes: la tarjeta en "Para atender" ("Tu licencia vence el … 12. Transferí $ 50.000 para seguir")')
const enc = avisoInicio(pc, en('2026-12-07'), { ...DUENO, licencia: 'encargado' })
ok(!!enc && enc.texto.includes('Avisale al dueño'), 'al encargado también le aparece (le dice que avise al dueño)')
ok(!avisoInicio(pc, en('2026-12-07'), { ...DUENO, licencia: null }), 'al cajero no le aparece')
ok(avisoInicio(pc, en('2026-12-11'))!.tono === 'error' && avisoInicio(pc, en('2026-12-11'))!.texto.startsWith('Tu licencia vence mañana'), 'un día antes: "vence mañana", en rojo')

// Corre la PC hasta el 10/12 con internet, y del 10 al 13 sin internet.
for (; reloj < en('2026-12-10'); reloj += REVISAR_CADA_MS) pc.tick(reloj, s, true)
ok(pc.estado === 'activa', 'hasta el 10/12: activa')
let bloqueo: number | null = null
for (; reloj < en('2026-12-13', 9); reloj += REVISAR_CADA_MS) { pc.tick(reloj, s, false); if (pc.estado === 'vencida' && bloqueo === null) bloqueo = reloj }
ok(bloqueo !== null && bloqueo >= en('2026-12-13', 0, 0) && bloqueo < en('2026-12-13', 0, 10), 'sin internet: se bloquea a la medianoche del 13 (antes de 10 minutos)')

// Vuelve internet: sigue bloqueada y valida cada 10 minutos. Ignacio registra el pago a las 9:03.
const antes = s.validaciones
for (let i = 0; i < 6; i++, reloj += REVISAR_CADA_MS) pc.tick(reloj, s, true)
ok(pc.estado === 'vencida' && s.validaciones - antes >= 5, 'bloqueada con internet: valida cada 10 minutos')
const pago = reloj + 3 * MIN
s.pagar(1, pago)
let desbloqueo: number | null = null
for (reloj = pago; reloj < pago + HORA; reloj += MIN) {
  if ((reloj - en('2026-12-13', 9)) % REVISAR_CADA_MS === 0) pc.tick(reloj, s, true)
  if (pc.estado === 'activa') { desbloqueo = reloj; break }
}
ok(desbloqueo !== null && desbloqueo - pago <= 10 * MIN, `pago registrado → se desbloquea sola en ${desbloqueo ? Math.round((desbloqueo - pago) / MIN) : '—'} minutos (menos de 10)`)
ok(pc.token.vence === nuevoVence('2026-12-12', '2026-12-13', 1), 'pagó con la licencia vencida: 30 días desde el día del pago')

// Otra vez vencida y "Ya pagué, verificar": al instante.
const s2 = new Servidor('2026-12-12')
const pc2 = new PC(s2.validar(en('2026-12-01')), en('2026-12-01'))
pc2.tick(en('2026-12-14'), s2, false)
ok(pc2.estado === 'vencida', 'otra PC vencida')
s2.pagar(1, en('2026-12-14', 10, 5))
pc2.validar(en('2026-12-14', 10, 5), s2)
ok(pc2.estado === 'activa', '«Ya pagué, verificar» con el pago registrado: se desbloquea al instante')

// Pago adelantado: suma desde el vencimiento y la PC lo ve en la validación diaria.
const s3 = new Servidor('2026-12-12')
const pc3 = new PC(s3.validar(en('2026-12-01')), en('2026-12-01'))
s3.pagar(1, en('2026-12-09'))
for (reloj = en('2026-12-09'); reloj < en('2026-12-10', 12); reloj += REVISAR_CADA_MS) pc3.tick(reloj, s3, true)
ok(pc3.token.vence === '2027-01-11' && !avisoInicio(pc3, en('2026-12-10')), 'pago adelantado el 9/12: vence el 11/1 y el aviso del Inicio desaparece solo')

// Reloj atrasado en la PC del simulador: usada hasta el 14/12, con el reloj al 5/12 no se desbloquea.
const s4 = new Servidor('2026-12-12')
const pc4 = new PC(s4.validar(en('2026-12-01')), en('2026-12-01'))
pc4.tick(en('2026-12-14'), s4, false)
pc4.tick(en('2026-12-05'), s4, false)
ok(pc4.estado === 'vencida', 'reloj atrasado a mano (14/12 → 5/12): sigue bloqueada')

// Pago único con el soporte vencido: la PC simulada anda igual que hoy.
const pc5 = new PC({ plan_pago: 'unico', vence: null, plan: 'una_pc', emitido: new Date(en('2025-01-01')).toISOString() }, en('2025-01-01'))
pc5.tick(en('2027-06-01'), s, false)
ok(pc5.estado === 'activa', 'licencia completa con el soporte vencido hace meses: sigue andando')

console.log('\nLicencia mensual: todo OK')
