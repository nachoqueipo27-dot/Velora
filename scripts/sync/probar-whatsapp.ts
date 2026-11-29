// Avisos por WhatsApp (39): teléfonos argentinos al formato de wa.me.
import { normalizarTelefono, mostrarTelefono } from '../../src/lib/whatsapp/telefono'
import { linkWhatsApp, linkSinNumero } from '../../src/lib/whatsapp'
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { useAuthGlobalStore } from '../../src/store/authGlobalStore'
import { useNegocioStore, DATOS_NEGOCIO_VACIOS } from '../../src/store/negocioStore'
import {
  AVISOS, DEF, completar, estaActivo, guardarConfigAvisos, leerConfigAvisos, textoDe, textoHorario, valoresDelNegocio, variablesDesconocidas,
} from '../../src/lib/whatsapp/plantillas'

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

// ── 3. Plantillas ────────────────────────────────────────────────────────────
const db = abrirBase(':memory:')
;(globalThis as any).__baseVelora = db
await prepararBase(db as any)
useAuthGlobalStore.setState({ usuario: { nombre: 'Ignacio', dni: '1', rol: 'admin_master', esAdminGeneral: true, empleadoId: null } })
useNegocioStore.setState({ datos: { ...DATOS_NEGOCIO_VACIOS, nombreNegocio: 'Taller Sol', direccion: 'San Martín 100', horario: { dias: [1, 2, 3, 4, 5, 6], desde: '09:00', hasta: '18:30' }, linkResenas: 'https://g.page/sol' } })
ok(textoHorario({ dias: [1, 2, 3, 4, 5, 6], desde: '09:00', hasta: '18:30' }) === 'lunes a sábado de 9 a 18:30 h', 'horario: «lunes a sábado de 9 a 18:30 h»')
ok(textoHorario({ dias: [1, 3, 5], desde: '10:00', hasta: '14:00' }) === 'lunes, miércoles y viernes de 10 a 14 h', 'horario con días salteados')
const negocio = await valoresDelNegocio()
ok(negocio.negocio === 'Taller Sol' && negocio.direccion === 'San Martín 100', 'datos del negocio para {negocio} y {dirección}')
const v = { ...negocio, cliente: 'Juan', equipo: 'Notebook Lenovo', numero: '#0012' }
const lista = completar(DEF.ot_lista.texto, v)
ok(lista === 'Hola Juan, ya podés pasar a retirar tu Notebook Lenovo (orden #0012). Te esperamos de lunes a sábado de 9 a 18:30 h. Saludos, Taller Sol.', `OT lista: «${lista}»`)
ok(AVISOS.every(a => /\{negocio\}\.?$/.test(a.texto.trim())), 'todos los textos de fábrica terminan con el nombre del negocio')
ok(completar('Pasá por {dirección} y dejanos una reseña en {link_reseña}. {Cliente}', { ...negocio, cliente: 'Ana' }) === 'Pasá por San Martín 100 y dejanos una reseña en https://g.page/sol. Ana', 'variables con tilde, eñe y mayúscula')
ok(completar('Hola {cliente}, {inventada}', { cliente: 'Ana' }) === 'Hola Ana, {inventada}', 'una variable que no existe queda como se escribió')
ok(variablesDesconocidas('Hola {cliente} {inventada} {dirección}').join() === '{inventada}', 'la vista previa avisa la variable que no existe')
ok(completar('Hola {cliente} , tu saldo es {saldo} .', { cliente: 'Ana' }) === 'Hola Ana, tu saldo es.', 'una variable sin dato no deja espacios de más')

// Editar, guardar y restaurar.
let cfg = await leerConfigAvisos()
ok(textoDe(cfg, 'turno') === DEF.turno.texto && cfg.diasSaldo === 30 && !estaActivo(cfg, 'garantia') && estaActivo(cfg, 'saldo'), 'de fábrica: textos originales, saldo a 30 días, garantía apagada')
await guardarConfigAvisos({ ...cfg, textos: { turno: '{cliente}: mañana {fecha} {hora} en {dirección}. {negocio}' }, activos: { garantia: true }, diasSaldo: 45 })
cfg = await leerConfigAvisos()
ok(textoDe(cfg, 'turno').startsWith('{cliente}: mañana') && estaActivo(cfg, 'garantia') && cfg.diasSaldo === 45, 'la plantilla editada, la garantía prendida y 45 días quedan guardados')
ok(completar(textoDe(cfg, 'turno'), { ...negocio, cliente: 'Ana', fecha: 'jueves 3/12', hora: '10:30' }) === 'Ana: mañana jueves 3/12 10:30 en San Martín 100. Taller Sol', 'la vista previa de la plantilla editada sale bien')
const { turno: _t, ...resto } = cfg.textos
await guardarConfigAvisos({ ...cfg, textos: resto })
cfg = await leerConfigAvisos()
ok(textoDe(cfg, 'turno') === DEF.turno.texto, '«Restaurar texto original» vuelve al texto de fábrica')
useAuthGlobalStore.setState({ usuario: { nombre: 'Caja', dni: '2', rol: 'Cajero', esAdminGeneral: false, empleadoId: null } })
let rechazo = ''
try { await guardarConfigAvisos(cfg) } catch (e) { rechazo = e instanceof Error ? e.message : String(e) }
ok(rechazo.includes('dueño o el encargado'), 'un Cajero no puede editar las plantillas')
useAuthGlobalStore.setState({ usuario: { nombre: 'Ignacio', dni: '1', rol: 'admin_master', esAdminGeneral: true, empleadoId: null } })

console.log('WhatsApp: teléfonos, links y plantillas ok')
