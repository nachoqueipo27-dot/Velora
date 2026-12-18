// Configuración ordenada (42d): nada se pierde (cada sección de antes tiene su lugar y sus pantallas),
// el buscador encuentra lo correcto, "Cosas para completar" se calcula (ARCA con el simulador) y
// cada rol ve lo que le toca sin sacarle nada a los roles que el comercio ya había configurado.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { prepararMaster } from '../../src/db/master'
import { AJUSTES, GRUPOS, SOLO_DUENO_FABRICA, buscarAjustes, cosasParaCompletar, resolverSeccion, ajustePorId, ajusteSeVe, type AjusteId } from '../../src/lib/configuracion/ajustes'
import { MODULOS } from '../../src/lib/rubros'
import { ajustesDeRol, guardarAjustesRol, nivelesDeRol } from '../../src/lib/permisos'
import { useAuthGlobalStore } from '../../src/store/authGlobalStore'
import { usePermisosStore } from '../../src/lib/permisos'
import { usarSimulacion, dummy, puntosDeVenta, sirveParaVelora } from '../../src/lib/arca/servicio'
import { guardarConexion, guardarFacturacion, guardarFiscal, leerConexion, useArca, CONEXION_VACIA, FACTURACION_FABRICA } from '../../src/lib/arca/config'
import { leerEstadoInicio } from '../../src/modules/configuracion/estadoInicio'

const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }

// ── Estructura ──────────────────────────────────────────────────────────────
ok(AJUSTES.length === 33 && GRUPOS.length === 10, '33 ajustes en 9 grupos y la franja Sistema (61: Opciones de los platos pasó a la carta; 59: Tu negocio, Más funciones, Online y Balanza)')
const conModulo: Record<string, string[]> = { plano: ['salon'], 'carta-online': ['carta'], estaciones: ['comandas'], agenda: ['agenda'], fidelidad: ['fide'], catalogo: ['tienda'], mayorista: ['mayor'], reservas: ['reservas'], balanza: ['peso'], 'pantalla-cliente': ['doble'], ot: ['ot'], stock: ['stock'] }
ok(Object.entries(conModulo).every(([id, ms]) => ajustePorId(id)!.modulos?.join() === ms.join()), 'cada ajuste de un módulo, solo con su módulo prendido')
ok(AJUSTES.filter(a => a.grupo === 'gastronomia').every(a => a.modulos?.length) && !AJUSTES.filter(a => ['negocio', 'plata', 'equipo', 'sistema'].includes(a.grupo)).some(a => a.modulos), 'Gastronomía, solo con sus módulos; Mi negocio, Plata, Equipo y Sistema, siempre')
ok(AJUSTES.filter(a => ajusteSeVe(a, [])).every(a => !a.modulos) && AJUSTES.every(a => ajusteSeVe(a, MODULOS.map(m => m.id))), 'sin módulos quedan los de siempre; con todos, todos')
ok(GRUPOS.every(g => AJUSTES.some(a => a.grupo === g.id)), 'ningún grupo vacío')

// ── Nada se pierde: cada sección de antes → su lugar nuevo, con la misma pantalla ──
const fuente = readFileSync(join(process.cwd(), 'src', 'modules', 'configuracion', 'index.tsx'), 'utf8')
const pantallasDe = (id: AjusteId) => (new RegExp(`^  '?${id}'?: \\(\\) => \\[(.*)\\],$`, 'm').exec(fuente)?.[1] ?? '')
const ANTES: [string, string, string][] = [ // [id de antes, título de antes, componente]
  ['negocio', 'Datos del negocio', 'DatosNegocio'], ['funciones', 'Funciones', 'MasFunciones'], ['general', 'General', 'ConfigGeneral'],
  ['apariencia', 'Apariencia', 'ConfigApariencia'], ['avisos', 'Avisos por WhatsApp', 'ConfigAvisos'], ['agenda', 'Agenda', 'ConfigAgenda'],
  ['fidelidad', 'Fidelidad', 'ConfigFidelidad'], ['punto-venta', 'Punto de venta', 'ConfigPuntoVenta'], ['facturacion', 'Facturación', 'ConfigFacturacion'],
  ['motivos', 'Motivos de cancelación', 'MotivosCancelacion'], ['pantalla', 'Pantalla externa', 'ConfigPantallaExterna'],
  ['conectores', 'Conectores (Excel)', 'VentasOnline'], ['mercadopago', 'Conectores (Mercado Pago)', 'FormasDeCobro'],
  ['inventario', 'Inventario', 'ConfigInventario'], ['categorias', 'Categorías de productos', 'Categorias'], ['alertas', 'Alertas', 'AlertasGlobales'],
  ['finanzas', 'Finanzas', 'ConfigFinanzas'], ['multimoneda', 'Monedas y cotización', 'Multimoneda'], ['cat-gastos', 'Categorías de gastos', 'CategoriasGastos'],
  ['usuarios', 'Usuarios y permisos', 'UsuariosRoles'], ['empleados', 'Empleados', 'ConfigEmpleados'], ['historial', 'Historial de actividad', 'HistorialActividad'],
  ['ticket', 'Ticket de venta', 'ConfigTicket'], ['etiquetas', 'Etiquetas de OT', 'EtiquetasOT'], ['plantillas', 'Plantillas de OT', 'PlantillasOT'],
  ['backup', 'Copias de seguridad', 'Backup'], ['licencia', 'Licencia y soporte', 'Licencia'], ['actualizar', 'Actualizar sistema', 'ActualizarSistema'],
  ['dispositivos', 'Dispositivos', 'Dispositivos'],
]
const lista: string[] = []
for (const [id, titulo, comp] of ANTES) {
  const nuevo = resolverSeccion(id)
  ok(!!nuevo && nuevo !== 'documentos/diseno', `«${titulo}» (${id}) tiene lugar nuevo`)
  const a = ajustePorId(nuevo as string)!
  ok(pantallasDe(a.id).includes(`<${comp} />`), `…y su pantalla (${comp}) está en «${a.titulo}»`)
  lista.push(`${titulo} → ${GRUPOS.find(g => g.id === a.grupo)!.titulo} → ${a.titulo}`)
}
ok(resolverSeccion('pdf') === 'documentos/diseno', 'Diseño de los documentos (pdf) → Documentos → Diseño')
lista.push('Diseño de los documentos (Editor de PDFs) → Documentos → Diseño (link en Ticket e impresora)')
ok(/ticket: \(\) => \[<><LinkDiseno \/>/.test(fuente), 'Ticket e impresora tiene el link a Documentos → Diseño')
ok(pantallasDe('pantalla-sonido').includes('<PantallaCompletaF12 />'), 'Pantalla y sonido suma lo de F12')
ok(AJUSTES.every(a => pantallasDe(a.id).length > 0), 'cada ajuste nuevo tiene su pantalla')
ok(resolverSeccion('facturacion') === 'facturacion' && resolverSeccion('pantalla') === 'pantalla-cliente' && resolverSeccion('dispositivos') === 'locales' && resolverSeccion('actualizar') === 'actualizar',
  'los pedidos de otras pantallas (facturación, pantalla externa, dispositivos, actualizar) siguen andando')

// ── Buscador ─────────────────────────────────────────────────────────────────
const todos = AJUSTES.map(a => a.id)
const primero = (q: string) => { const r = buscarAjustes(q, todos)[0]; return r?.tipo === 'ajuste' ? r.ajuste.id : r?.pantalla.ruta }
ok(primero('impresora') === 'ticket', '"impresora" → Ticket e impresora')
ok(buscarAjustes('impresora', todos).some(r => r.tipo === 'pantalla' && r.pantalla.ruta === 'inventario/etiquetas'), '…y "Otra pantalla": Productos y precios → Etiquetas')
ok(primero('dolar') === 'dolar', '"dolar" (sin acento) → Dólar y precios')
ok(primero('seña') === 'agenda', '"seña" → Agenda')
ok(primero('cancelacion') === 'punto-venta', '"cancelacion" → Punto de venta (los motivos de cancelación)')
ok(primero('cajon') === 'ticket' && primero('cuit') === 'facturacion' && primero('qr') === 'carta-online', '"cajón", "CUIT" y "QR" (con la Carta QR prendida, es lo primero) también')
const sinCarta = buscarAjustes('qr', todos.filter(id => id !== 'carta-online'))[0]
ok(sinCarta?.tipo === 'ajuste' && sinCarta.ajuste.id === 'cobro', '"QR" sin la Carta QR → Formas de cobro')
ok(primero('rubro') === 'tu-negocio' && primero('balanza') === 'balanza' && primero('mayorista') === 'mayorista' && primero('tienda') === 'catalogo', '"rubro", "balanza", "mayorista" y "tienda" también')
ok(!buscarAjustes('etiquetas', todos, ['stock']).some(r => r.tipo === 'pantalla' && r.pantalla.ruta === 'inventario/etiquetas'), 'las otras pantallas, solo con su módulo prendido')
ok(!buscarAjustes('dolar', todos.filter(id => !SOLO_DUENO_FABRICA.has(id))).some(r => r.tipo === 'ajuste' && r.ajuste.id === 'dolar'), 'el buscador no muestra lo que el rol no ve')

// ── Base de prueba ──────────────────────────────────────────────────────────
const db = abrirBase(':memory:'), master = abrirBase(':memory:')
;(globalThis as any).__baseVelora = db
;(globalThis as any).__baseMaster = master
;(globalThis as any).window = { confirm: () => true }
await prepararBase(db as any)
await prepararMaster(master as any)
usePermisosStore.setState({ niveles: Object.fromEntries(Object.keys(usePermisosStore.getState().niveles).map(k => [k, 'editar'])) as any, listo: true })
useAuthGlobalStore.setState({ usuario: { nombre: 'Ignacio', dni: '1', rol: 'admin_master', esAdminGeneral: true, empleadoId: null } as any })

// ── Cosas para completar: ARCA elegido y sin conectar, con el simulador ─────
const sobre = (c: string) => `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>${c}</soap:Body></soap:Envelope>`
usarSimulacion(async (_url, accion, cuerpo) => {
  const m = accion.split('/').pop()!
  if (m === '' || /loginCms/.test(cuerpo)) {
    const ta = `<loginTicketResponse><header><expirationTime>${new Date(Date.now() + 12 * 3600000).toISOString()}</expirationTime></header><credentials><token>T</token><sign>S</sign></credentials></loginTicketResponse>`
    return { status: 200, cuerpo: sobre(`<loginCmsResponse><loginCmsReturn>${ta.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</loginCmsReturn></loginCmsResponse>`) }
  }
  if (m === 'FEDummy') return { status: 200, cuerpo: sobre('<FEDummyResponse><FEDummyResult><AppServer>OK</AppServer><DbServer>OK</DbServer><AuthServer>OK</AuthServer></FEDummyResult></FEDummyResponse>') }
  return { status: 200, cuerpo: sobre('<FEParamGetPtosVentaResult><ResultGet><PtoVenta><Nro>3</Nro><EmisionTipo>CAE</EmisionTipo><Bloqueado>N</Bloqueado><FchBaja>NULL</FchBaja></PtoVenta></ResultGet></FEParamGetPtosVentaResult>') }
}, async () => 'CMS-FIRMADO')
await guardarFiscal({ cuit: '30715839209', razonSocial: 'Peluquería Lucía SRL', fantasia: '', condicion: 'mono', iibb: '', inicioActividades: '', domicilio: 'Santa Fe 2100' } as any)
await guardarFacturacion({ ...FACTURACION_FABRICA, modo: 'velora' })
let e = await leerEstadoInicio()
ok(!cosasParaCompletar(e.completar).some(p => p.ajuste === 'facturacion') && !e.chips.facturacion, 'con el ticket de Velora, ARCA no aparece para completar')
ok(cosasParaCompletar(e.completar).some(p => p.ajuste === 'avisos') && e.chips.avisos?.texto === 'Elegir', 'avisos nunca configurados: "Elegir" y para completar')
await guardarFacturacion({ ...FACTURACION_FABRICA, modo: 'arca' })
e = await leerEstadoInicio()
let pend = cosasParaCompletar(e.completar)
ok(pend[0]?.ajuste === 'facturacion' && e.chips.facturacion?.texto === 'Falta conectar', 'ARCA elegido y sin conectar: aparece primero ("Completar" lleva ahí) y el chip dice "Falta conectar"')
// "Probar la conexión" del asistente, contra el ARCA simulado.
const app = await dummy('homologacion')
const pvs = await puntosDeVenta({ entorno: 'homologacion', cuit: '30715839209' })
const pv = pvs.find(sirveParaVelora)!
ok(app.app === 'OK' && pv.numero === 3, 'el simulador responde la prueba de conexión y el punto de venta 3')
await guardarConexion({ ...(await leerConexion()), entorno: 'homologacion', ptoVta: pv.numero, conectado: true })
await useArca.getState().cargar()
e = await leerEstadoInicio()
pend = cosasParaCompletar(e.completar)
ok(!pend.some(p => p.ajuste === 'facturacion') && e.chips.facturacion?.texto === 'Conectada', 'conectada: desaparece de "Cosas para completar" y el chip dice "Conectada"')
await db.execute(`INSERT INTO configuracion (clave, valor) VALUES ('avisos_whatsapp', '{}')`)
await db.execute(`INSERT INTO configuracion (clave, valor) VALUES ('backup_ultimo_error', ?)`, [new Date().toISOString()])
e = await leerEstadoInicio()
pend = cosasParaCompletar(e.completar)
ok(!pend.some(p => p.ajuste === 'avisos') && pend.some(p => p.ajuste === 'backup'), 'avisos elegidos: no aparecen; el último backup con error, sí')
ok(cosasParaCompletar({ arcaElegido: false, arcaConectado: false, avisosConfigurados: true, backupConError: false, diasSoporte: 10 }).map(p => p.ajuste).join() === 'licencia'
  && cosasParaCompletar({ arcaElegido: false, arcaConectado: false, avisosConfigurados: true, backupConError: false, diasSoporte: 40 }).length === 0, 'soporte por vencer (menos de 15 días): aparece; con más, no')
void CONEXION_VACIA

// ── Quién ve qué ─────────────────────────────────────────────────────────────
const rol = async (n: string) => (await db.select<{ id: number }[]>('SELECT id FROM roles WHERE nombre = ?', [n]))[0].id
const enc = await ajustesDeRol(await rol('Encargado'))
ok([...SOLO_DUENO_FABRICA].every(id => !enc.has(id)), 'Encargado de fábrica: no ve los ajustes del dueño')
ok(['punto-venta', 'ticket', 'agenda', 'backup', 'stock', 'fichaje'].every(id => enc.has(id as AjusteId)), '…y sí el resto, incluida Copias de seguridad')
const cajero = await nivelesDeRol({ id: await rol('Cajero'), nombre: 'Cajero' })
ok(cajero.configuracion === 'sin_acceso', 'el Cajero no entra a Configuración')
// Un comercio que ya había personalizado su Encargado antes de 42d: no pierde nada.
const tecnico = await rol('Técnico')
await db.execute(`INSERT INTO permisos (rol_id, modulo, nivel) VALUES (?, 'configuracion', 'editar'), (?, 'punto-venta', 'editar')`, [tecnico, tecnico])
const legado = await ajustesDeRol(tecnico)
ok(['negocio', 'tu-negocio', 'mas-funciones', 'cobro', 'facturacion', 'online', 'dolar', 'usuarios', 'actualizar'].every(id => legado.has(id as AjusteId)),
  'un rol que el comercio ya había configurado sigue viendo lo que veía (datos del negocio, ARCA, usuarios…)')
ok(!legado.has('licencia') && !legado.has('locales'), '…menos Licencia y Dispositivos, que ya eran solo del dueño')
// Se puede cambiar por rol.
await guardarAjustesRol(await rol('Encargado'), new Set<AjusteId>([...enc, 'dolar']))
ok((await ajustesDeRol(await rol('Encargado'))).has('dolar'), 'el dueño le puede dar "Dólar y precios" al Encargado')
const sinDolar = new Set<AjusteId>(legado); sinDolar.delete('dolar')
await guardarAjustesRol(tecnico, sinDolar)
ok(!(await ajustesDeRol(tecnico)).has('dolar') && (await ajustesDeRol(tecnico)).has('negocio'), 'y sacarle uno a un rol configurado, sin tocar el resto')

console.log('\n--- Antes → ahora ---\n' + lista.join('\n'))
console.log('\nConfiguración: todo OK')
