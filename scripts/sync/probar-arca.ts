// Facturación de ARCA (40) contra un ARCA simulado (sin certificado de homologación): numeración
// correlativa, importes que cierran al centavo, QR, cola sin internet, rechazo y reintento, nota de
// crédito, respuesta perdida (no se factura dos veces), punto de venta repetido y "Ticket de Velora".
import { abrirBase } from './baseNode'
import { prepararBase } from '../../src/db/index'
import { usePermisosStore } from '../../src/lib/permisos'
import { useAuthGlobalStore } from '../../src/store/authGlobalStore'
import { useSessionStore } from '../../src/store/sessionStore'
import { usarSimulacion, armarTRA } from '../../src/lib/arca/servicio'
import { calcularImportes, repartir } from '../../src/lib/arca/armar'
import { cuitValido } from '../../src/lib/arca/cuit'
import { jsonQR, urlQR } from '../../src/lib/arca/qr'
import { guardarConexion, guardarFacturacion, guardarFiscal, factura, leerConexion, leerFacturacion, CONEXION_VACIA, FACTURACION_FABRICA } from '../../src/lib/arca/config'
import { colaArca, comprobanteDeVenta, corregirYReintentar, encolar, leerComprobante, procesarCola, quienUsa, tomarPuntoVenta, validar, RECEPTOR_CF } from '../../src/lib/arca/emitir'
import { facturarVenta, notaDeCreditoDeDevolucion } from '../../src/lib/arca/facturar'
import { armarTicketFiscal } from '../../src/lib/arca/ticket'
import { texto, bloques } from '../../src/lib/arca/xml'
import { instalarDisparadores } from '../../src/sync/disparadores'
import { aplicarLote, serializar } from '../../src/sync/filas'

const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }

// ── ARCA simulado ───────────────────────────────────────────────────────────
const ultimos = new Map<string, number>()
const emitidos = new Map<string, { total: number; doc: string; fecha: string; cae: string }>()
let sinInternet = false
let perderRespuesta = false
let cae = 76482913050000
const sobre = (cuerpo: string) => `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>${cuerpo}</soap:Body></soap:Envelope>`
const num = (x: string | null) => Number(x ?? 0)
const TASA: Record<number, number> = { 3: 0, 4: 10.5, 5: 21, 6: 27, 8: 5, 9: 2.5 }

function responder(accion: string, req: string): string {
  const m = accion.split('/').pop()!
  if (m === '' || /loginCms/.test(req)) {
    const ta = `<loginTicketResponse><header><expirationTime>${new Date(Date.now() + 12 * 3600000).toISOString()}</expirationTime></header><credentials><token>TOKEN</token><sign>SIGN</sign></credentials></loginTicketResponse>`
    return sobre(`<loginCmsResponse><loginCmsReturn>${ta.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</loginCmsReturn></loginCmsResponse>`)
  }
  if (m === 'FEDummy') return sobre('<FEDummyResponse><FEDummyResult><AppServer>OK</AppServer><DbServer>OK</DbServer><AuthServer>OK</AuthServer></FEDummyResult></FEDummyResponse>')
  if (m === 'FEParamGetPtosVenta') return sobre('<FEParamGetPtosVentaResult><ResultGet><PtoVenta><Nro>3</Nro><EmisionTipo>CAE</EmisionTipo><Bloqueado>N</Bloqueado><FchBaja>NULL</FchBaja></PtoVenta><PtoVenta><Nro>5</Nro><EmisionTipo>CAE</EmisionTipo><Bloqueado>S</Bloqueado><FchBaja>NULL</FchBaja></PtoVenta></ResultGet></FEParamGetPtosVentaResult>')
  if (m === 'FECompUltimoAutorizado') {
    const k = `${num(texto(req, 'PtoVta'))}-${num(texto(req, 'CbteTipo'))}`
    return sobre(`<FECompUltimoAutorizadoResult><PtoVta>${texto(req, 'PtoVta')}</PtoVta><CbteTipo>${texto(req, 'CbteTipo')}</CbteTipo><CbteNro>${ultimos.get(k) ?? 0}</CbteNro></FECompUltimoAutorizadoResult>`)
  }
  if (m === 'FECompConsultar') {
    const k = `${num(texto(req, 'PtoVta'))}-${num(texto(req, 'CbteTipo'))}-${num(texto(req, 'CbteNro'))}`
    const e = emitidos.get(k)
    return sobre(e ? `<FECompConsultarResult><ResultGet><CbteFch>${e.fecha}</CbteFch><ImpTotal>${(e.total / 100).toFixed(2)}</ImpTotal><DocNro>${e.doc}</DocNro><CodAutorizacion>${e.cae}</CodAutorizacion><FchVto>20991231</FchVto></ResultGet></FECompConsultarResult>`
      : '<FECompConsultarResult><Errors><Err><Code>602</Code><Msg>No existen datos</Msg></Err></Errors></FECompConsultarResult>')
  }
  if (m === 'FECAESolicitar') {
    const pv = num(texto(req, 'PtoVta')), tipo = num(texto(req, 'CbteTipo')), nro = num(texto(req, 'CbteDesde'))
    const k = `${pv}-${tipo}`
    const errs: string[] = []
    if (!texto(req, 'CondicionIVAReceptorId')) errs.push('<Err><Code>10242</Code><Msg>El campo CondicionIVAReceptorId es obligatorio</Msg></Err>')
    if (nro !== (ultimos.get(k) ?? 0) + 1) errs.push(`<Err><Code>10016</Code><Msg>El numero o fecha del comprobante no se corresponde con el proximo a autorizar</Msg></Err>`)
    const c = (n: string) => Math.round(Number(texto(req, n) ?? 0) * 100)
    const total = c('ImpTotal'), neto = c('ImpNeto'), iva = c('ImpIVA'), ex = c('ImpOpEx'), conc = c('ImpTotConc')
    if (total !== neto + iva + ex + conc) errs.push('<Err><Code>10048</Code><Msg>ImpTotal no coincide con la suma</Msg></Err>')
    const alic = bloques(req, 'AlicIva').map(b => ({ id: num(texto(b, 'Id')), base: c.call(null, '') + Math.round(Number(texto(b, 'BaseImp')) * 100), imp: Math.round(Number(texto(b, 'Importe')) * 100) }))
    if ([11, 12, 13, 15].includes(tipo) && alic.length) errs.push('<Err><Code>10071</Code><Msg>Para comprobantes tipo C el objeto IVA no debe informarse</Msg></Err>')
    if (alic.reduce((t, a) => t + a.imp, 0) !== iva) errs.push('<Err><Code>10070</Code><Msg>La suma de Importe de AlicIva no coincide con ImpIVA</Msg></Err>')
    for (const a of alic) if (Math.abs(a.imp - Math.round(a.base * TASA[a.id] / 100)) > 1) errs.push(`<Err><Code>10051</Code><Msg>Importe de AlicIva ${a.id} mal calculado</Msg></Err>`)
    const doc = texto(req, 'DocNro') ?? '0'
    if (num(texto(req, 'DocTipo')) === 80 && !cuitValido(doc)) errs.push('<Err><Code>10015</Code><Msg>El campo DocNro es invalido</Msg></Err>')
    if (errs.length) return sobre(`<FECAESolicitarResult><FeCabResp><Resultado>R</Resultado></FeCabResp><FeDetResp><FECAEDetResponse><Resultado>R</Resultado><CAE></CAE></FECAEDetResponse></FeDetResp><Errors>${errs.join('')}</Errors></FECAESolicitarResult>`)
    ultimos.set(k, nro)
    const codigo = String(++cae)
    emitidos.set(`${k}-${nro}`, { total, doc, fecha: texto(req, 'CbteFch')!, cae: codigo })
    if (perderRespuesta) { perderRespuesta = false; throw new Error('se cortó la conexión') }
    return sobre(`<FECAESolicitarResult><FeCabResp><Resultado>A</Resultado></FeCabResp><FeDetResp><FECAEDetResponse><Resultado>A</Resultado><CbteDesde>${nro}</CbteDesde><CAE>${codigo}</CAE><CAEFchVto>20991231</CAEFchVto></FECAEDetResponse></FeDetResp></FECAESolicitarResult>`)
  }
  return sobre(`<${m}Result><Errors><Err><Code>1</Code><Msg>método simulado no implementado: ${m}</Msg></Err></Errors></${m}Result>`)
}
usarSimulacion(async (_url, accion, cuerpo) => {
  if (sinInternet) throw new Error('sin_conexion: la PC no tiene internet')
  return { status: 200, cuerpo: responder(accion, cuerpo) }
}, async () => 'CMS-FIRMADO')

// ── Base ────────────────────────────────────────────────────────────────────
const db = abrirBase(':memory:')
;(globalThis as any).__baseVelora = db
;(globalThis as any).window = { confirm: () => true }
await prepararBase(db as any)
usePermisosStore.setState({ niveles: Object.fromEntries(Object.keys(usePermisosStore.getState().niveles).map(k => [k, 'editar'])) as any, listo: true })
useAuthGlobalStore.setState({ usuario: { nombre: 'Ignacio', dni: '1', rol: 'admin_master', esAdminGeneral: true, empleadoId: null } as any })
useSessionStore.setState({ usuario: { id: 1, nombre: 'Ignacio' } as any })
const ahora = new Date().toISOString()
const id = async (sql: string, p: unknown[] = []) => Number((await db.execute(sql, p)).lastInsertId)

// ── Cálculos puros ──────────────────────────────────────────────────────────
ok(cuitValido('20-12345678-6') && cuitValido('30-71583920-9') && cuitValido('30715839209') && !cuitValido('20-12345678-5'), 'CUIT con dígito verificador')
ok(repartir([1000, 2000, 3001], 5000).reduce((a, b) => a + b, 0) === 5000, 'el descuento se reparte sin perder centavos')
const mezcla = calcularImportes([
  { nombre: 'Yerba', cantidad: 1, subtotal: 12999, alicuota: '21', servicio: false },
  { nombre: 'Pan', cantidad: 3, subtotal: 2333, alicuota: '10.5', servicio: false },
  { nombre: 'Libro', cantidad: 1, subtotal: 1700, alicuota: 'exento', servicio: false },
], 16032, 'A')
ok(mezcla.impTotal === 16032 && mezcla.impNeto + mezcla.impIva + mezcla.impOpEx === 16032 && mezcla.iva.length === 2,
  `21 % y 10,5 % en la misma factura: neto ${mezcla.impNeto} + IVA ${mezcla.impIva} + exento ${mezcla.impOpEx} = ${mezcla.impTotal} (los centavos de Velora)`)
const c0 = calcularImportes([{ nombre: 'Corte', cantidad: 1, subtotal: 1200000, alicuota: '21', servicio: true }], 1200000, 'C')
ok(c0.iva.length === 0 && c0.impIva === 0 && c0.impNeto === 1200000 && c0.concepto === 2, 'clase C: sin IVA, ImpIVA 0 y concepto servicios')
ok(/<service>wsfe<\/service>/.test(armarTRA('wsfe')) && /-03:00/.test(armarTRA('wsfe')), 'el TRA lleva el servicio y la hora de Argentina')

// ── 7. Licencia de 1 PC con "Ticket de Velora": nada cambia ─────────────────
ok(!factura(await leerConexion(), await leerFacturacion()), 'con el Ticket de Velora (de fábrica) no se factura nada')

// ── Configurar un monotributista en homologación, punto de venta 3 ───────────
await guardarFiscal({ cuit: '20123456786', razonSocial: 'Fernández Lucía Andrea', fantasia: 'Peluquería Lucía', condicion: 'mono', iibb: '20123456786', inicioActividades: '2019-03-01', domicilio: 'Av. Corrientes 1234, CABA' })
await guardarConexion({ ...CONEXION_VACIA, entorno: 'homologacion', ptoVta: 3, conectado: true })
await guardarFacturacion({ ...FACTURACION_FABRICA, modo: 'arca', cuando: 'siempre' })
await tomarPuntoVenta(3, 'la Caja 1')
ok(factura(await leerConexion(), await leerFacturacion()), 'conectado: esta PC factura con ARCA')

const venta = async (total: number, items: { n: string; t: number; iva?: string }[]) => {
  const v = await id(`INSERT INTO ventas_pos (numero, subtotal, descuento, total_final, forma_pago, fecha, creado_en) VALUES (?, ?, 0, ?, 'efectivo', ?, ?)`, [Math.floor(Math.random() * 1e6), total, total, ahora, ahora])
  for (const it of items) {
    const p = await id(`INSERT INTO productos (nombre, tipo, precio, precio_costo, stock, stock_minimo, creado_en, actualizado_en, alicuota_iva) VALUES (?, 'simple', ?, 0, 10, 0, ?, ?, ?)`, [it.n, it.t, ahora, ahora, it.iva ?? null])
    await db.execute(`INSERT INTO items_venta_pos (venta_id, producto_id, tipo_item, nombre, cantidad, precio_unitario, subtotal) VALUES (?, ?, 'simple', ?, 1, ?, ?)`, [v, p, it.n, it.t, it.t])
  }
  return v
}

// ── 2. Factura C a consumidor final ─────────────────────────────────────────
const v1 = await venta(3400000, [{ n: 'Color', t: 2600000 }, { n: 'Corte', t: 800000 }])
const f1 = await facturarVenta(v1, 11)
const v2 = await venta(1200000, [{ n: 'Corte', t: 1200000 }])
const f2 = await facturarVenta(v2, 11)
ok(f1.estado === 'autorizado' && !!f1.cae && f1.numero === 1 && f2.numero === 2, `Factura C a consumidor final: CAE ${f1.cae}, números 0003-00000001 y 0003-00000002 correlativos`)
const url = urlQR('https://www.arca.gob.ar/fe/qr/?p=', { fecha: f1.fecha, cuit: '20123456786', ptoVta: 3, tipoCmp: 11, nroCmp: 1, importe: f1.impTotal, tipoDocRec: f1.docTipo, nroDocRec: f1.docNro, cae: f1.cae! })
const qr = JSON.parse(Buffer.from(url.split('?p=')[1], 'base64').toString('utf8'))
ok(qr.ver === 1 && qr.cuit === 20123456786 && qr.ptoVta === 3 && qr.tipoCmp === 11 && qr.nroCmp === 1 && qr.importe === 34000 && qr.moneda === 'PES' && qr.ctz === 1 && qr.tipoCodAut === 'E' && qr.codAut === Number(f1.cae) && /^\d{4}-\d{2}-\d{2}$/.test(qr.fecha),
  `el QR decodifica al JSON de ARCA: ${JSON.stringify(qr)}`)
const tk = armarTicketFiscal(f1, { cuit: '20123456786', razonSocial: 'Fernández Lucía Andrea', fantasia: 'Peluquería Lucía', condicion: 'mono', iibb: '20123456786', inicioActividades: '2019-03-01', domicilio: 'Av. Corrientes 1234' }, { qr: url })
const txt = JSON.stringify(tk)
ok(txt.includes('A CONSUMIDOR FINAL') && txt.includes('FACTURA C · COD. 011') && txt.includes(`CAE ${f1.cae}`) && tk.some(b => b.tipo === 'qr') && !/velora/i.test(txt) && !txt.includes('Transparencia'),
  'el ticket fiscal: A CONSUMIDOR FINAL, letra y código, CAE y QR, sin Velora y sin Transparencia (monotributo)')

// ── 4. Nota de crédito C asociada, por una devolución parcial ───────────────
const dev = await id(`INSERT INTO devoluciones (numero, tipo, venta_pos_id, motivo, total_devuelto, procesado_por, fecha, creado_en) VALUES (1, 'venta', ?, 'Cambio', 800000, 'Ignacio', ?, ?)`, [v1, ahora, ahora]).catch(async () =>
  id(`INSERT INTO devoluciones (numero, tipo, venta_pos_id, motivo, observacion, total_devuelto, procesado_por, fecha, creado_en) VALUES (1, 'venta', ?, 'Cambio', '', 800000, 'Ignacio', ?, ?)`, [v1, ahora, ahora]))
await db.execute(`INSERT INTO items_devolucion (devolucion_id, producto_id, nombre, cantidad_original, cantidad_devuelta, precio_unitario, subtotal_devuelto) VALUES (?, 0, 'Corte', 1, 1, 800000, 800000)`, [dev])
const nc = await notaDeCreditoDeDevolucion(v1, dev, 800000)
ok(nc?.estado === 'autorizado' && nc.tipoCbte === 13 && nc.impTotal === 800000 && nc.asociadoId === f1.id && nc.numero === 1, `nota de crédito C 0003-00000001 por lo devuelto (${nc?.impTotal}), asociada a la factura`)
ok((await comprobanteDeVenta(v1))?.id === f1.id, 'la venta sigue mostrando su factura (la nota de crédito va aparte)')

// ── 5. Sin internet: 3 ventas en cola que salen en orden y sin saltos ───────
sinInternet = true
const enCola = []
for (const t of [100000, 200000, 300000]) enCola.push(await facturarVenta(await venta(t, [{ n: 'Shampoo', t }]), 11))
ok(enCola.every(c => c.estado === 'pendiente') && (await colaArca()).pendientes.length === 3, 'sin internet: las 3 ventas se cobraron y sus facturas quedan en cola')
sinInternet = false
const r = await procesarCola()
const salieron = await Promise.all(enCola.map(c => leerComprobante(c.id)))
ok(r.emitidos.length === 3 && salieron.map(c => c!.numero).join(',') === '3,4,5', `al volver salen en orden y sin saltos: ${salieron.map(c => c!.numero).join(', ')}`)

// ── Respuesta perdida: ARCA autorizó pero no llegó; no se factura dos veces ──
perderRespuesta = true
const v6 = await venta(55500, [{ n: 'Peine', t: 55500 }])
const f6 = await facturarVenta(v6, 11)
ok(f6.estado === 'pendiente', 'se cortó justo al recibir la respuesta: queda en cola')
await procesarCola()
const f6b = await leerComprobante(f6.id)
ok(f6b?.estado === 'autorizado' && f6b.numero === 6 && ultimos.get('3-11') === 6, 'al reintentar consulta a ARCA y toma el mismo número 6 (no emite otra factura)')

// ── 3. Responsable inscripto: B con Transparencia y A con 21 % y 10,5 % ─────
await guardarFiscal({ cuit: '30715839209', razonSocial: 'Estudio Gómez SRL', fantasia: '', condicion: 'ri', iibb: '', inicioActividades: '', domicilio: 'Av. Santa Fe 2100' })
const v7 = await venta(3400000, [{ n: 'Servicio', t: 3400000, iva: '21' }])
const fb = await facturarVenta(v7, 6)
const tkB = JSON.stringify(armarTicketFiscal(fb, { cuit: '30715839209', razonSocial: 'Estudio Gómez SRL', fantasia: '', condicion: 'ri', iibb: '', inicioActividades: '', domicilio: '' }, { qr: 'x' }))
ok(fb.estado === 'autorizado' && fb.tipoCbte === 6 && fb.impIva === 590083 && tkB.includes('Transparencia Fiscal') && tkB.includes('IVA contenido'),
  `Factura B a consumidor final con Transparencia Fiscal: IVA contenido ${fb.impIva / 100}`)
const v8 = await venta(16032, [{ n: 'Yerba', t: 12999, iva: '21' }, { n: 'Pan', t: 3033, iva: '10.5' }])
const receptorA = { docTipo: 80, docNro: '20123456786', condicionIva: 1, nombre: 'Lucía Fernández', domicilio: 'Corrientes 1234' }
ok(await validar(1, { ...receptorA, docNro: '' }, 16032, { cuit: '30715839209', razonSocial: 'x', fantasia: '', condicion: 'ri', iibb: '', inicioActividades: '', domicilio: '' }, null) !== null, 'Factura A sin CUIT del cliente: no deja')
const fa = await facturarVenta(v8, 1, receptorA)
ok(fa.estado === 'autorizado' && fa.iva.length === 2 && fa.impNeto + fa.impIva === 16032 && fa.items.every(i => i.neto + i.ivaImporte === i.total),
  `Factura A con IVA 21 % y 10,5 %: ${fa.iva.map(v => `${v.alicuota} % base ${v.base} iva ${v.importe}`).join(' · ')} — cierra con ${fa.impTotal}`)

// ── 6. Rechazo forzado (CUIT inválido): mensaje entendible y reintento ───────
const v9 = await venta(50000, [{ n: 'Tijera', t: 50000 }])
const malo = await encolar({ tipo: 6, receptor: { docTipo: 96, docNro: '12345678', condicionIva: 5, nombre: 'X', domicilio: null }, items: [{ nombre: 'Tijera', cantidad: 1, subtotal: 50000, alicuota: '21', servicio: false }], total: 50000, origen: { ventaPosId: v9 } })
await db.execute(`UPDATE comprobantes_arca SET doc_tipo = 80, doc_nro = '20123456785' WHERE id = ?`, [malo]) // el que llega mal a ARCA
await procesarCola()
const rech = await leerComprobante(malo)
const msg = rech?.errores ? JSON.parse(rech.errores).texto : ''
ok(rech?.estado === 'rechazado' && /CUIT o el documento del cliente no es válido/.test(msg), `rechazo: «${msg}»`)
await db.execute(`UPDATE comprobantes_arca SET doc_tipo = 96, doc_nro = '12345678' WHERE id = ?`, [malo])
await corregirYReintentar(malo, { docTipo: 96, docNro: '12345678', condicionIva: 5, nombre: 'X', domicilio: null })
await procesarCola()
ok((await leerComprobante(malo))?.estado === 'autorizado', 'corregido el documento, se reintenta y sale')
ok(await validar(11, RECEPTOR_CF, 1000000000, { cuit: '20123456786', razonSocial: 'x', fantasia: '', condicion: 'mono', iibb: '', inicioActividades: '', domicilio: '' }, null) !== null, 'desde $ 10.000.000 pide identificar al consumidor final (umbral en parametros_fiscales)')

// ── 8. Multi-local: dos PCs con el mismo punto de venta no deja ─────────────
const A = db
const B = abrirBase(':memory:')
;(globalThis as any).__baseVelora = B
await prepararBase(B as any)
await A.execute(`UPDATE _sync_estado SET dispositivo_uid = 'caja-a', local_id = 'centro', inicializado = 1 WHERE id = 1`)
await B.execute(`UPDATE _sync_estado SET dispositivo_uid = 'caja-b', local_id = 'centro', inicializado = 1 WHERE id = 1`)
await A.execute(`UPDATE arca_puntos_venta SET equipo = 'caja-a'`)
await instalarDisparadores(A); await instalarDisparadores(B)
for (const rr of await A.select<{ r: number }[]>('SELECT rowid AS r FROM arca_puntos_venta')) await A.execute(`INSERT INTO _sync_salida (tabla, id_local, op) VALUES ('arca_puntos_venta', ?, 'guardar')`, [rr.r])
const filas = []
for (const s of await A.select<{ tabla: string; id_local: number }[]>('SELECT tabla, id_local FROM _sync_salida')) { const f = await serializar(A, s.tabla, s.id_local); if (f) filas.push({ ...f, equipo: 'caja-a', local_id: 'centro' }) }
await aplicarLote(B, null, filas, null)
let rechazado = ''
try { await tomarPuntoVenta(3, 'la Caja 2') } catch (e) { rechazado = (e as Error).message }
ok(/ya lo usa esta PC|ya lo usa/.test(rechazado) && !!(await quienUsa(3)), `la caja B no puede elegir el 0003: «${rechazado}»`)
await tomarPuntoVenta(4, 'la Caja 2')
ok((await quienUsa(4)) === null, 'con otro punto de venta (0004), sí')
void jsonQR
A.cerrar(); B.cerrar()
console.log('✓ Facturación de ARCA: todo bien')
