import { useEffect, useState } from 'react'
import { ArrowLeft, Check, ExternalLink, FileDown, Upload } from 'lucide-react'
import { openUrl } from '@tauri-apps/plugin-opener'
import { cn } from '../../../lib/utils'
import { toast } from '../../../store/toastStore'
import { tokens } from '../../../lib/tokens'
import { useNegocioStore } from '../../../store/negocioStore'
import { leerInfoCajas } from '../../../lib/miCaja'
import { cuitValido, formatoCuit, soloDigitos } from '../../../lib/arca/cuit'
import { CONEXION_VACIA, FISCAL_VACIO, guardarConexion, guardarFacturacion, guardarFiscal, leerConexion, leerFacturacion, leerFiscal, type Conexion, type DatosFiscales } from '../../../lib/arca/config'
import { cargarCertificado, contenidoDe, elegirCertificado, estadoCertificado, fechaVence, generarPedido, guardarPedido, pedidoActual, type EstadoCertificado } from '../../../lib/arca/certificado'
import { dummy, puntosDeVenta, sirveParaVelora, ticketDeAcceso, ultimoAutorizado, type PuntoVenta } from '../../../lib/arca/servicio'
import { quienUsa, tomarPuntoVenta } from '../../../lib/arca/emitir'
import { Boton, campo, etiqueta, panel } from '../../../components/ui/kit'

// Conectar con ARCA (ArcaAsistente.dc.html): 5 pasos. Se hace una sola vez; el certificado queda
// guardado en esta PC y las facturas salen a nombre del comercio (Velora no aparece en ninguna).

const PASOS = [['Datos fiscales', 'CUIT y condición'], ['Pedir certificado', 'En ARCA, con tu clave'], ['Cargar certificado', 'El archivo .crt'], ['Punto de venta', 'Tipo web services'], ['Probar conexión', 'Y listo']] as const
const TXT_COND = {
  mono: 'Como monotributista vas a emitir Factura C. No se discrimina IVA.',
  ri: 'Como responsable inscripto vas a emitir Factura A a otros inscriptos y Factura B a consumidores finales, con el IVA discriminado y la leyenda de Transparencia Fiscal.',
  exento: 'Como exento vas a emitir Factura C.',
}
const pv4 = (n: number) => String(n).padStart(4, '0')
const ARCA_LOGIN = 'https://auth.afip.gob.ar/contribuyente_/login.xhtml'

type Check = { t: string; d: string; estado: 'espera' | 'ok' | 'error' }

export const AsistenteArca = ({ pasoInicial = 1, onSalir }: { pasoInicial?: number; onSalir: () => void }) => {
  const negocio = useNegocioStore(s => s.datos)
  const [paso, setPaso] = useState(pasoInicial)
  const [f, setF] = useState<DatosFiscales>(FISCAL_VACIO)
  const [c, setC] = useState<Conexion>(CONEXION_VACIA)
  const [csr, setCsr] = useState<string | null>(null)
  const [cert, setCert] = useState<EstadoCertificado | null>(null)
  const [certNombre, setCertNombre] = useState<string | null>(null)
  const [pvs, setPvs] = useState<PuntoVenta[] | null>(null)
  const [pv, setPv] = useState<string>('')
  const [ultimo, setUltimo] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [checks, setChecks] = useState<Check[]>([])
  const [listo, setListo] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void (async () => {
      const [fi, co] = await Promise.all([leerFiscal(), leerConexion()])
      setF({ ...fi, fantasia: fi.fantasia || negocio.nombreNegocio, domicilio: fi.domicilio || negocio.direccion })
      setC(co)
      if (co.ptoVta) setPv(String(co.ptoVta))
      setCsr(await pedidoActual().catch(() => null))
      setCert(await estadoCertificado().catch(() => null))
    })()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const cred = () => ({ entorno: c.entorno, cuit: soloDigitos(f.cuit) })
  const tipoBase = f.condicion === 'ri' ? 6 : 11

  // ── Paso 4: puntos de venta ──
  const leerPuntos = async () => {
    setOcupado(true); setError(null)
    try { const l = await puntosDeVenta(cred()); setPvs(l); if (!pv && l.find(sirveParaVelora)) setPv(String(l.find(sirveParaVelora)!.numero)) }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); setPvs([]) } finally { setOcupado(false) }
  }
  useEffect(() => { if (paso === 4 && pvs === null) void leerPuntos() }, [paso]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setUltimo(null); setAviso(null)
    const n = Number(pv)
    if (paso !== 4 || !n) return
    void (async () => {
      const otro = await quienUsa(n)
      if (otro) { setAviso(`El ${pv4(n)} ya lo usa ${otro.nombre ?? 'otra caja'}. Cada caja necesita su punto de venta, así la numeración no choca.`); return }
      try { const u = await ultimoAutorizado(cred(), n, tipoBase); setUltimo(u ? `${f.condicion === 'ri' ? 'Factura B' : 'Factura C'} ${pv4(n)}-${String(u).padStart(8, '0')}` : `${f.condicion === 'ri' ? 'Factura B' : 'Factura C'} ${pv4(n)}-00000000 (nunca se usó)`) } catch { /* se ve al probar */ }
    })()
  }, [pv, paso]) // eslint-disable-line react-hooks/exhaustive-deps

  const elegido = pvs?.find(p => String(p.numero) === pv) ?? null

  // ── Seguir ──
  const seguir = async () => {
    setError(null)
    if (paso === 1) {
      if (!cuitValido(f.cuit)) { setError('El CUIT no es válido: revisá los números (el último es el dígito verificador).'); return }
      if (!f.razonSocial.trim() || !f.domicilio.trim()) { setError('Completá la razón social y el domicilio comercial.'); return }
      await guardarFiscal({ ...f, cuit: soloDigitos(f.cuit) })
      await guardarConexion({ ...c, conectado: false })
      if (!csr) {
        setOcupado(true)
        try { setCsr(await generarPedido(soloDigitos(f.cuit), f.razonSocial.trim(), c.alias || 'velora')) } catch (e) { setError(String(e)); setOcupado(false); return }
        setOcupado(false)
      }
      setPaso(2); return
    }
    if (paso === 2) { setPaso(3); return }
    if (paso === 3) { if (!cert?.hay_certificado) { setError('Cargá el certificado (.crt) que te dio ARCA.'); return } setPaso(4); return }
    if (paso === 4) {
      const n = Number(pv)
      if (!n || !elegido || !sirveParaVelora(elegido)) { setError('Elegí un punto de venta de tipo web services.'); return }
      if (aviso) { setError(aviso); return }
      setPaso(5); void probar(); return
    }
    if (paso === 5) { if (listo) onSalir(); else void probar() }
  }

  const regenerar = async () => {
    if (!cuitValido(f.cuit)) { setError('Revisá el CUIT en el paso 1.'); return }
    setOcupado(true)
    try { setCsr(await generarPedido(soloDigitos(f.cuit), f.razonSocial.trim(), c.alias || 'velora')); toast.success('Pedido nuevo generado') } catch (e) { setError(String(e)) } finally { setOcupado(false) }
  }

  const cargar = async (contenido: string, nombre: string) => {
    setError(null)
    try { const e = await cargarCertificado(contenido, soloDigitos(f.cuit)); setCert(e); setCertNombre(nombre); setCsr(null); await guardarConexion({ ...c, certVence: e.vence, conectado: false }) }
    catch (e) { setError(String(e)); setCertNombre(null) }
  }

  // ── Paso 5: probar ──
  const probar = async () => {
    setListo(false); setError(null)
    const n = Number(pv)
    const lista: Check[] = [
      { t: 'Certificado válido', d: '—', estado: 'espera' }, { t: 'Autorización de ARCA (WSAA)', d: '—', estado: 'espera' },
      { t: 'Servicio de facturación', d: '—', estado: 'espera' }, { t: `Punto de venta ${pv4(n)}`, d: '—', estado: 'espera' },
    ]
    const poner = (i: number, estado: Check['estado'], d: string) => { lista[i] = { ...lista[i], estado, d }; setChecks([...lista]) }
    setChecks([...lista])
    try {
      const e = await estadoCertificado()
      if (!e.hay_certificado || !e.vence || e.vence * 1000 < Date.now()) { poner(0, 'error', e.hay_certificado ? 'venció: renovalo' : 'falta cargarlo'); return }
      poner(0, 'ok', `vence ${fechaVence(e.vence)}`)
      try { await ticketDeAcceso(c.entorno); poner(1, 'ok', 'token por 12 h') } catch (x) { poner(1, 'error', x instanceof Error ? x.message : String(x)); return }
      try { const d = await dummy(c.entorno); if (d.app !== 'OK') throw new Error('ARCA no responde'); poner(2, 'ok', 'wsfev1 responde') } catch (x) { poner(2, 'error', x instanceof Error ? x.message : String(x)); return }
      try { const u = await ultimoAutorizado(cred(), n, tipoBase); poner(3, 'ok', `último número: ${u}`) } catch (x) { poner(3, 'error', x instanceof Error ? x.message : String(x)); return }
      const info = await leerInfoCajas().catch(() => null)
      const caja = info && info.yo !== 'local' ? (info.cajas.find(x => x.equipo === info.yo)?.nombre ?? (info.nroCaja ? `la Caja ${info.nroCaja}` : 'otra caja')) : 'esta PC'
      await tomarPuntoVenta(n, caja)
      await guardarConexion({ ...c, ptoVta: n, conectado: true, certVence: e.vence })
      const fact = await leerFacturacion()
      await guardarFacturacion({ ...fact, modo: 'arca' })
      setListo(true)
    } catch (x) { setError(x instanceof Error ? x.message : String(x)) }
  }

  const ir = (url: string) => void openUrl(url).catch(() => toast.error('No se pudo abrir el navegador'))
  const ok = (n: number) => n < paso || (n === 5 && listo)

  return (
    <div className="flex flex-col gap-5 text-cuerpo text-texto">
      <header>
        <button type="button" onClick={onSalir} className="flex items-center gap-1.5 text-[13px] text-texto-2 hover:text-texto"><ArrowLeft size={14} />Configuración · Facturación</button>
        <h2 className="mt-2 text-[24px] font-semibold tracking-[-0.02em]">Conectar con ARCA</h2>
        <p className="text-seccion text-texto-2">Se hace una sola vez. Tu certificado queda guardado en esta PC y las facturas salen a nombre de tu comercio.</p>
      </header>
      <div className="grid grid-cols-[260px_1fr] gap-5">
        <ol aria-label="Pasos" className="flex flex-col gap-1 rounded-panel bg-superficie-suave p-2">
          {PASOS.map(([t, sub], i) => {
            const n = i + 1, cur = n === paso
            return (
              <li key={t}>
                <button type="button" aria-current={cur ? 'step' : undefined} onClick={() => n <= Math.max(paso, cert?.hay_certificado ? 4 : 2) && setPaso(n)}
                  className={cn('flex w-full items-center gap-3 rounded-tarjeta px-3 py-2.5 text-left', cur && 'bg-superficie shadow-sm')}>
                  <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full text-[13px] font-semibold"
                    style={ok(n) ? { background: tokens.colores.ok, color: '#FFFFFF' } : cur ? { background: tokens.colores.acento, color: '#FFFFFF' } : { background: tokens.colores.borde, color: tokens.colores.texto2 }}>
                    {ok(n) ? <Check size={14} /> : n}
                  </span>
                  <span className="flex flex-col"><span className="text-[13.5px] font-medium">{t}</span><span className="text-[12px] text-texto-3">{sub}</span></span>
                </button>
              </li>
            )
          })}
        </ol>

        <section aria-label="Paso actual" className={cn(panel, 'flex flex-col gap-4 p-6')}>
          <div className="font-mono text-etiqueta uppercase text-texto-3">Paso {paso} de 5</div>
          {paso === 1 && <>
            <h3 className="text-[20px] font-semibold">Datos fiscales del comercio</h3>
            <p className="text-[13px] text-texto-2">Son los que van a salir impresos en cada factura. Velora no aparece en ningún comprobante.</p>
            <div className="grid grid-cols-2 gap-3">
              <label className={etiqueta}>CUIT<input value={f.cuit} onChange={e => setF({ ...f, cuit: e.target.value })} onBlur={() => setF({ ...f, cuit: formatoCuit(f.cuit) })} inputMode="numeric" placeholder="27-31458902-6" className={cn(campo, 'font-mono')} /></label>
              <label className={etiqueta}>Razón social<input value={f.razonSocial} onChange={e => setF({ ...f, razonSocial: e.target.value })} className={campo} /></label>
              <label className={etiqueta}>Condición frente al IVA
                <select value={f.condicion} onChange={e => setF({ ...f, condicion: e.target.value as DatosFiscales['condicion'] })} className={campo}>
                  <option value="mono">Monotributo</option><option value="ri">Responsable inscripto</option><option value="exento">IVA exento</option>
                </select>
              </label>
              <label className={etiqueta}>Ingresos brutos<input value={f.iibb} onChange={e => setF({ ...f, iibb: e.target.value })} placeholder="Número · Convenio local" className={campo} /></label>
              <label className={etiqueta}>Inicio de actividades<input type="date" value={f.inicioActividades} onChange={e => setF({ ...f, inicioActividades: e.target.value })} className={campo} /></label>
              <label className={etiqueta}>Domicilio comercial<input value={f.domicilio} onChange={e => setF({ ...f, domicilio: e.target.value })} className={campo} /></label>
              <label className={etiqueta}>Nombre de fantasía (opcional)<input value={f.fantasia} onChange={e => setF({ ...f, fantasia: e.target.value })} className={campo} /><span className="text-[12px] text-texto-3">Sale arriba de la razón social en el ticket.</span></label>
            </div>
            <p className="rounded-control bg-fondo px-3 py-2 text-[13px] text-texto-2">{TXT_COND[f.condicion]}</p>
            <details className="text-[13px]" open={c.avanzado}>
              <summary className="cursor-pointer text-texto-3" onClick={() => setC({ ...c, avanzado: !c.avanzado })}>Opciones avanzadas</summary>
              <label className={cn(etiqueta, 'mt-2 w-72')}>Entorno de ARCA
                <select value={c.entorno} onChange={e => { setC({ ...c, entorno: e.target.value as Conexion['entorno'] }); setPvs(null) }} className={campo}>
                  <option value="produccion">Producción (facturas reales)</option>
                  <option value="homologacion">Homologación (pruebas, con certificado de testing)</option>
                </select>
                <span className="text-[12px] text-texto-3">Homologación es el entorno de pruebas de ARCA: las facturas no valen. Necesita un certificado de testing (WSASS).</span>
              </label>
            </details>
          </>}

          {paso === 2 && <>
            <h3 className="text-[20px] font-semibold">Pedí tu certificado en ARCA</h3>
            <p className="text-[13px] text-texto-2">Velora ya preparó el pedido. Lo subís a ARCA con tu clave fiscal y ARCA te devuelve el certificado.</p>
            <div data-ayuda="pedido-certificado" className="flex items-center justify-between gap-3 rounded-tarjeta border border-borde bg-fondo p-4">
              <div className="flex flex-col"><span className="font-mono text-[13px] font-medium">pedido-certificado-{c.alias || 'velora'}.csr</span><span className="text-[12px] text-texto-3">Lo generó Velora en esta PC. La clave privada nunca sale de acá.</span></div>
              <span className="flex gap-2">
                {csr ? <Boton onClick={() => void guardarPedido(csr, c.alias).then(g => g && toast.success('Pedido guardado'))}><FileDown size={14} />Guardar archivo</Boton>
                  : <Boton onClick={() => void regenerar()} disabled={ocupado}>Generar el pedido</Boton>}
              </span>
            </div>
            <ol className="flex list-decimal flex-col gap-2 pl-5 text-[13.5px]">
              <li>Entrá a ARCA con tu clave fiscal (nivel 3) y abrí <strong>Administración de Certificados Digitales</strong>. Si no lo tenés, agregalo desde «Adherir servicio».</li>
              <li>Tocá <strong>Agregar alias</strong>, escribí <span className="font-mono">{c.alias || 'velora'}</span> y subí el archivo que guardaste.</li>
              <li>Descargá el certificado que te da ARCA (termina en .crt).</li>
              <li>En <strong>Administrador de Relaciones</strong>, asociá ese alias al servicio <strong>Facturación Electrónica</strong>.</li>
              <li className="text-texto-2">Opcional: asociá también el servicio de <strong>constancia de inscripción</strong> (ws_sr_constancia_inscripcion). Así, al cargar un CUIT, Velora completa sola la razón social, el domicilio y la condición de IVA.</li>
            </ol>
            <div className="flex gap-3 text-[13px]">
              <button type="button" className="flex items-center gap-1 text-acento-texto underline" onClick={() => ir(ARCA_LOGIN)}><ExternalLink size={13} />Abrir ARCA</button>
              {c.entorno === 'homologacion' && <span className="text-texto-3">Homologación: el certificado de testing se pide en «WSASS – Autogestión de certificados de homologación».</span>}
            </div>
            {cert?.hay_certificado && <button type="button" className="w-fit text-[12.5px] text-texto-3 underline" onClick={() => void regenerar()}>Renovar: generar un pedido nuevo</button>}
          </>}

          {paso === 3 && <>
            <h3 className="text-[20px] font-semibold">Cargá el certificado</h3>
            <p className="text-[13px] text-texto-2">El archivo .crt que te dio ARCA.</p>
            <div onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const fl = e.dataTransfer.files[0]; if (fl) void fl.arrayBuffer().then(b => cargar(contenidoDe(new Uint8Array(b)), fl.name)) }}
              className="flex flex-col items-center gap-2 rounded-tarjeta border-2 border-dashed border-borde-fuerte p-8 text-[13.5px] text-texto-2">
              <Upload size={20} />Arrastrá el archivo acá
              <Boton onClick={() => void elegirCertificado().then(x => x && cargar(x.contenido, x.nombre))}>o buscalo en la PC</Boton>
            </div>
            {cert?.hay_certificado && (
              <p className="rounded-control px-3 py-2 text-[13.5px]" style={{ background: tokens.colores.okSuave, color: tokens.colores.ok }}>
                <strong>{certNombre ?? 'Certificado cargado'}</strong> · a nombre de CUIT {formatoCuit(cert.cuit ?? '')} · vence el {fechaVence(cert.vence)}. Coincide con el pedido.
              </p>
            )}
          </>}

          {paso === 4 && <>
            <h3 className="text-[20px] font-semibold">Punto de venta</h3>
            <p className="text-[13px] text-texto-2">Tiene que ser uno de tipo «web services», distinto del que usás en la página de ARCA.</p>
            <label className={cn(etiqueta, 'max-w-xl')}>Punto de venta para Velora
              <select value={pv} onChange={e => setPv(e.target.value)} className={campo} disabled={ocupado}>
                <option value="">{pvs === null || ocupado ? 'Leyendo los puntos de venta…' : 'Elegí…'}</option>
                {(pvs ?? []).map(p => <option key={p.numero} value={p.numero}>{pv4(p.numero)} · {sirveParaVelora(p) ? `${p.tipo === 'CAE' ? 'RECE para aplicativo y web services' : p.tipo}` : `${p.tipo}${p.bloqueado ? ' · bloqueado' : ''}${p.baja ? ' · dado de baja' : ''} · no sirve para Velora`}</option>)}
                <option value="nuevo">Todavía no tengo uno…</option>
              </select>
            </label>
            {pv === 'nuevo' || (pvs && !pvs.some(sirveParaVelora)) ? (
              <p className="rounded-control border px-3 py-2 text-[13.5px]" style={{ background: tokens.agenda.libre.fondo, borderColor: tokens.agenda.libre.borde }}>Creá uno en ARCA → Administración de puntos de venta y domicilios → Agregar → «RECE para aplicativo y web services». Después tocá «Volver a leer».</p>
            ) : aviso ? <p className="rounded-control border border-error/30 bg-error/5 px-3 py-2 text-[13.5px] text-error">{aviso}</p>
              : elegido && (sirveParaVelora(elegido)
                ? <p className="rounded-control px-3 py-2 text-[13.5px]" style={{ background: tokens.colores.okSuave, color: tokens.colores.ok }}>Perfecto: el {pv4(elegido.numero)} es de tipo web services y está activo.</p>
                : <p className="rounded-control border px-3 py-2 text-[13.5px]" style={{ background: tokens.agenda.libre.fondo, borderColor: tokens.agenda.libre.borde }}>Ese punto de venta no sirve para facturar desde un sistema. Elegí otro o creá uno nuevo.</p>)}
            {ultimo && <p className="text-[13px] text-texto-2">Velora leyó tus puntos de venta de ARCA. Último comprobante en el {pv4(Number(pv))}: <strong>{ultimo}</strong>.</p>}
            <details className="rounded-tarjeta border border-borde bg-fondo p-4 text-[13.5px]" open>
              <summary className="cursor-pointer font-medium">¿Qué es el punto de venta?</summary>
              <div className="mt-2 flex flex-col gap-2 text-texto-2">
                <p>Es un número que ARCA le da a cada lugar o sistema desde el que facturás. Va adelante del número de factura: en <strong>Factura C 0003-00000419</strong>, el 0003 es el punto de venta y 00000419 es la factura número 419 de ese punto de venta.</p>
                <p><strong>Para qué sirve:</strong> cada punto de venta lleva su propia numeración, así las facturas no se pisan. Si facturás a mano desde la página de ARCA y también desde Velora, cada uno cuenta por separado.</p>
                <p><strong>Por qué Velora necesita uno propio:</strong> ARCA tiene tipos distintos. Los de <em>Factura en línea</em> o <em>Comprobantes en línea</em> son para facturar a mano en la página de ARCA (casi todos los comercios ya tienen el 0001 así). Para facturar desde un sistema hace falta uno de tipo <em>web services</em>, y ARCA no deja usar uno para el otro.</p>
                <p className="font-medium text-texto">Cómo se crea (2 minutos, una sola vez):</p>
                <ol className="list-decimal pl-5">
                  <li>Entrá a ARCA con tu clave fiscal.</li>
                  <li>Abrí <strong>Administración de puntos de venta y domicilios</strong>.</li>
                  <li>Tocá <strong>Agregar</strong>, elegí un número libre (por ejemplo el 3) y en el sistema elegí <strong>RECE para aplicativo y web services</strong>.</li>
                  <li>Elegí el domicilio del local y confirmá. Después tocá <strong>Volver a leer</strong> acá.</li>
                </ol>
                <p><strong>Con varios locales:</strong> lo ideal es uno por local o por caja (por ejemplo, 0003 para el Local Centro y 0004 para el Local Norte), así cada uno numera por separado.</p>
              </div>
            </details>
            <Boton className="w-fit" onClick={() => void leerPuntos()} disabled={ocupado}>Volver a leer los puntos de venta</Boton>
          </>}

          {paso === 5 && <>
            <h3 className="text-[20px] font-semibold">Probar la conexión</h3>
            <p className="text-[13px] text-texto-2">Velora pide autorización a ARCA sin emitir ninguna factura.</p>
            <div className="flex flex-col gap-2">
              {checks.map(k => (
                <div key={k.t} className="flex items-center gap-3 rounded-control border border-borde px-3 py-2.5 text-[13.5px]">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white"
                    style={k.estado === 'ok' ? { background: tokens.colores.ok } : k.estado === 'error' ? { background: tokens.colores.error } : { border: `2px solid ${tokens.colores.borde}` }}>
                    {k.estado === 'ok' ? <Check size={13} /> : k.estado === 'error' ? '!' : null}
                  </span>
                  <span className="flex-1 font-medium">{k.t}</span>
                  <span className={cn('text-[12.5px]', k.estado === 'error' ? 'text-error' : 'text-texto-2')}>{k.d}</span>
                </div>
              ))}
            </div>
            {listo && (
              <div className="flex items-center gap-3 rounded-tarjeta px-4 py-3" style={{ background: tokens.colores.okSuave }}>
                <Check size={18} style={{ color: tokens.colores.ok }} />
                <div><div className="font-semibold">Listo, ya podés facturar desde Velora</div>
                  <div className="text-[13px] text-texto-2">Vas a emitir <strong>{f.condicion === 'ri' ? 'Facturas A y B' : 'Facturas C'}</strong> desde el punto de venta {pv4(Number(pv))}. Elegí en Configuración cuándo facturar.</div></div>
              </div>
            )}
          </>}

          {error && <p className="rounded-control border border-error/30 bg-error/5 px-3 py-2 text-[13px] text-error">{error}</p>}
          <div className="mt-2 flex justify-between">
            <Boton onClick={() => (paso === 1 ? onSalir() : setPaso(paso - 1))}>Atrás</Boton>
            <Boton principal onClick={() => void seguir()} disabled={ocupado}>{paso === 5 ? (listo ? 'Terminar' : 'Probar de nuevo') : paso === 4 ? 'Probar la conexión' : 'Seguir'}</Boton>
          </div>
        </section>
      </div>
    </div>
  )
}
