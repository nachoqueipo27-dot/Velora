import { useEffect, useState } from 'react'
import { cn } from '../../../lib/utils'
import { toast } from '../../../store/toastStore'
import { tokens } from '../../../lib/tokens'
import { formatearPesos } from '../../../lib/dinero'
import { useAuthGlobalStore } from '../../../store/authGlobalStore'
import { formatoCuit } from '../../../lib/arca/cuit'
import { ALICUOTAS, NOMBRE_CONDICION, PROXIMAMENTE, TIPOS_DE, codigo3, tipoCbte } from '../../../lib/arca/tipos'
import { guardarFacturacion, tipoPorDefecto, tiposHabilitados, useArca, type Facturacion, type QueEntregar } from '../../../lib/arca/config'
import { colaArca, corregirYReintentar, descartar, procesarCola, ultimosComprobantes, type Comprobante } from '../../../lib/arca/emitir'
import { imprimirComprobante } from '../../../lib/arca/facturar'
import { pdfComprobante } from '../../../lib/arca/pdf'
import { BotonesNota } from '../../punto-venta/NotaManual'
import { CATEGORIAS } from '../../../lib/arca/monotributo'
import { nombreComprobante } from '../../../lib/arca/ticket'
import { diasParaVencer, estadoCertificado, fechaVence, type EstadoCertificado } from '../../../lib/arca/certificado'
import { dummy, ticketDeAcceso, ultimoAutorizado } from '../../../lib/arca/servicio'
import { Boton, campo, panel } from '../../../components/ui/kit'
import { AsistenteArca } from './AsistenteArca'

// Configuración → Facturación (ArcaConfig.dc.html): qué entrega Velora (ticket o factura), cuándo
// facturar, la conexión con ARCA, la cola de pendientes y cómo se arma cada factura.
// Conectar o cambiar la configuración de ARCA: solo el dueño.

const MEDIOS: [string, string][] = [['efectivo', 'Efectivo'], ['tarjeta', 'Tarjeta'], ['qr', 'QR Mercado Pago'], ['transferencia', 'Transferencia'], ['cuenta_corriente', 'Cuenta corriente']]
const TXT_CUANDO: Record<Facturacion['cuando'], string> = {
  siempre: 'Cada venta se factura sola al cobrar. Si no hay internet, la factura queda en cola y se emite al volver.',
  preguntar: 'Al cobrar aparece el desplegable «Comprobante», con la factura elegida. Un toque para cambiar a ticket de Velora.',
  pide: 'Se entrega el ticket de Velora salvo que el cajero elija la factura al cobrar. También se puede facturar después desde la venta.',
  medios: 'Elegí qué entregar según cómo paga el cliente.',
}

const Opcion = ({ titulo, ayuda, children }: { titulo: string; ayuda: string; children: React.ReactNode }) => (
  <div className="flex flex-col gap-1.5 border-t border-borde py-3 first:border-0 first:pt-0">
    <div className="flex flex-wrap items-center justify-between gap-3"><span className="text-seccion font-medium">{titulo}</span>{children}</div>
    <p className="text-[12.5px] text-texto-2">{ayuda}</p>
  </div>
)

export const ConfigFacturacion = () => {
  const soyDueno = useAuthGlobalStore(s => s.usuario?.esAdminGeneral ?? false)
  const { fiscal, conexion, facturacion: fact, cargar, listo } = useArca()
  const [asistente, setAsistente] = useState<number | null>(null)
  const [cert, setCert] = useState<EstadoCertificado | null>(null)
  const [cola, setCola] = useState<{ pendientes: Comprobante[]; rechazados: Comprobante[] }>({ pendientes: [], rechazados: [] })
  const [ultima, setUltima] = useState<string | null>(null)
  const [verCola, setVerCola] = useState(false)
  const [ultimos, setUltimos] = useState<Comprobante[]>([])
  const [ocupado, setOcupado] = useState(false)

  const recargar = async () => {
    await cargar()
    setCert(await estadoCertificado().catch(() => null))
    setCola(await colaArca())
    setUltimos(await ultimosComprobantes())
  }
  useEffect(() => { void recargar() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  if (asistente !== null) return <AsistenteArca pasoInicial={asistente} onSalir={() => { setAsistente(null); void recargar() }} />
  if (!listo) return null

  const bloqueado = !soyDueno
  const cambiar = async (c: Partial<Facturacion>) => {
    try { await guardarFacturacion({ ...fact, ...c }); toast.success('Guardado') } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar') }
  }
  const posibles = TIPOS_DE[fiscal.condicion]
  const habilitados = tiposHabilitados(fiscal, fact)
  const dias = diasParaVencer(cert?.vence ?? conexion.certVence)
  const probar = async () => {
    setOcupado(true)
    try {
      await ticketDeAcceso(conexion.entorno)
      const d = await dummy(conexion.entorno)
      const tipo = tipoPorDefecto(fiscal, fact)
      const u = await ultimoAutorizado({ entorno: conexion.entorno, cuit: fiscal.cuit }, conexion.ptoVta!, tipo)
      setUltima(`${tipoCbte(tipo)?.letra ?? ''} ${String(conexion.ptoVta).padStart(4, '0')}-${String(u).padStart(8, '0')}`)
      toast.success(d.app === 'OK' ? 'La conexión con ARCA anda bien' : 'ARCA respondió con problemas')
    } catch (e) { toast.error(e instanceof Error ? e.message : String(e)) } finally { setOcupado(false) }
  }
  const reintentar = async () => {
    setOcupado(true)
    try { const r = await procesarCola(); toast[r.error ? 'error' : 'success'](r.error ?? `${r.emitidos.length} emitido${r.emitidos.length === 1 ? '' : 's'}`) } finally { setOcupado(false); setCola(await colaArca()) }
  }
  const viejo = cola.pendientes[0] ? Math.round((Date.now() - Date.parse(cola.pendientes[0].creadoEn)) / 60000) : 0
  const sel = (v: string, on: (v: string) => void, op: [string, string][], ancho = 'w-64') => (
    <select value={v} onChange={e => on(e.target.value)} disabled={bloqueado} className={cn(campo, ancho)}>{op.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
  )

  return (
    <div className="flex max-w-3xl flex-col gap-5 text-cuerpo text-texto">
      <header>
        <h2 className="text-lg font-semibold text-texto">Facturación</h2>
        <p className="text-[12px] text-texto-3">El ticket de Velora o la factura electrónica de ARCA, a nombre de tu comercio.{bloqueado ? ' Solo el dueño cambia esta configuración.' : ''}</p>
      </header>

      <section className={cn(panel, 'flex flex-col px-5 py-4')}>
        <Opcion titulo="Qué comprobante entrega Velora" ayuda={fact.modo === 'velora' ? 'Se imprime el ticket de siempre, con la leyenda «Documento no válido como factura». Velora no se conecta con ARCA.' : TXT_CUANDO[fact.cuando]}>
          {sel(fact.modo, v => { if (v === 'arca' && !conexion.conectado) { setAsistente(1); return } void cambiar({ modo: v as Facturacion['modo'] }) }, [['velora', 'Ticket de Velora (no fiscal)'], ['arca', 'Factura electrónica de ARCA']])}
        </Opcion>
        {fact.modo === 'arca' && (
          <Opcion titulo="Cuándo facturar" ayuda="Si se factura cada venta, si se pregunta, o solo cuando el cliente la pide.">
            {sel(fact.cuando, v => void cambiar({ cuando: v as Facturacion['cuando'] }), [['siempre', 'En todas las ventas'], ['preguntar', 'Preguntar en cada venta'], ['pide', 'Solo cuando el cliente la pide'], ['medios', 'Según el medio de pago']])}
          </Opcion>
        )}
        {fact.modo === 'arca' && fact.cuando === 'medios' && MEDIOS.map(([k, n]) => (
          <Opcion key={k} titulo={n} ayuda={`Qué se entrega cuando pagan con ${n.toLowerCase()}.`}>
            {sel(fact.porMedio[k] ?? 'preguntar', v => void cambiar({ porMedio: { ...fact.porMedio, [k]: v as QueEntregar } }), [['factura', 'Factura'], ['preguntar', 'Preguntar'], ['ticket', 'Ticket de Velora']], 'w-48')}
          </Opcion>
        ))}
        {fact.modo === 'arca' && (
          <Opcion titulo="Ventas online (Tiendanube y Mercado Libre)" ayuda="Facturar: cada venta online se factura sola al registrarse (en la PC que procesa el conector). Preguntar: quedan en Inicio para facturarlas o no, una por una.">
            {sel(fact.online ?? 'preguntar', v => void cambiar({ online: v as Facturacion['online'] }), [['factura', 'Facturar'], ['preguntar', 'Preguntar'], ['no', 'No facturar']], 'w-48')}
          </Opcion>
        )}
      </section>

      {conexion.conectado ? (
        <section className={cn(panel, 'flex flex-col gap-3 px-5 py-4')}>
          <h3 className="text-seccion font-semibold">Conectado con ARCA{conexion.entorno === 'homologacion' ? ' · Homologación (pruebas)' : ''}</h3>
          <dl className="grid grid-cols-[140px_1fr] gap-y-1.5 text-[13px]">
            <dt className="text-texto-3">CUIT</dt><dd className="font-mono">{formatoCuit(fiscal.cuit)}</dd>
            <dt className="text-texto-3">Condición</dt><dd>{NOMBRE_CONDICION[fiscal.condicion]} · {fiscal.condicion === 'ri' ? 'Facturas A y B' : 'Factura C'}</dd>
            <dt className="text-texto-3">Punto de venta</dt><dd className="font-mono">{String(conexion.ptoVta ?? 0).padStart(4, '0')}</dd>
            {ultima && <><dt className="text-texto-3">Última factura</dt><dd className="font-mono">{ultima}</dd></>}
            <dt className="text-texto-3">Certificado</dt><dd>vence {fechaVence(cert?.vence ?? conexion.certVence)}</dd>
          </dl>
          {dias !== null && dias <= 30 && (
            <p className="rounded-control border px-3 py-2 text-[13px]" style={{ background: tokens.agenda.libre.fondo, borderColor: tokens.agenda.libre.borde }}>
              {dias < 0 ? 'El certificado venció: sin renovarlo no se puede facturar.' : `El certificado vence en ${dias} día${dias === 1 ? '' : 's'}.`} <button type="button" className="font-medium underline" disabled={bloqueado} onClick={() => setAsistente(2)}>Renovar</button>
            </p>
          )}
          <div className="flex gap-2">
            <Boton onClick={() => void probar()} disabled={ocupado}>Probar conexión</Boton>
            <Boton onClick={() => setAsistente(1)} disabled={bloqueado}>Cambiar datos</Boton>
          </div>
        </section>
      ) : (
        <section className={cn(panel, 'flex items-center justify-between gap-3 px-5 py-4')}>
          <div><h3 className="text-seccion font-semibold">Factura electrónica de ARCA</h3><p className="text-[12.5px] text-texto-2">Conectá esta PC con ARCA para emitir facturas a nombre de tu comercio. Tu certificado queda solo en esta PC.</p></div>
          <Boton principal onClick={() => setAsistente(1)} disabled={bloqueado}>Conectar con ARCA</Boton>
        </section>
      )}

      {conexion.conectado && (
        <section className={cn(panel, 'flex flex-col gap-3 px-5 py-4')}>
          <h3 className="text-seccion font-semibold">Pendientes de ARCA</h3>
          <p className="text-[12.5px] text-texto-2">Ventas cobradas sin internet o con ARCA caído. Se emiten solas al volver, en orden.</p>
          <div className="flex items-center justify-between gap-3">
            <span className="text-[13px]"><strong className="font-mono text-[18px]">{cola.pendientes.length}</strong> factura{cola.pendientes.length === 1 ? '' : 's'} en cola{cola.pendientes.length ? ` · la más vieja hace ${viejo} min` : ''}{cola.rechazados.length ? ` · ${cola.rechazados.length} rechazada${cola.rechazados.length === 1 ? '' : 's'}` : ''}</span>
            <span className="flex gap-2">
              <Boton onClick={() => void reintentar()} disabled={ocupado || !cola.pendientes.length}>Reintentar ahora</Boton>
              <Boton onClick={() => setVerCola(!verCola)} disabled={!cola.pendientes.length && !cola.rechazados.length}>{verCola ? 'Ocultar' : 'Ver detalle'}</Boton>
            </span>
          </div>
          {verCola && [...cola.rechazados, ...cola.pendientes].map(c => (
            <div key={c.id} className="flex flex-col gap-1 border-t border-borde pt-2 text-[13px]">
              <div className="flex items-center justify-between gap-2">
                <span>{tipoCbte(c.tipoCbte)?.nombre} · {formatearPesos(c.impTotal)} · {new Date(c.creadoEn).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })}</span>
                <span className={cn('font-medium', c.estado === 'rechazado' ? 'text-error' : 'text-texto-2')}>{c.estado === 'rechazado' ? 'Rechazada' : `En cola · ${c.intentos} intento${c.intentos === 1 ? '' : 's'}`}</span>
              </div>
              {c.estado === 'rechazado' && c.errores && <>
                <span className="text-error">{JSON.parse(c.errores).texto}</span>
                <details className="text-[12px] text-texto-3"><summary className="cursor-pointer">Detalle técnico</summary><pre className="whitespace-pre-wrap font-mono">{JSON.stringify(JSON.parse(c.errores).detalle, null, 2)}</pre></details>
                <span className="flex gap-2">
                  <Boton className="h-8" onClick={() => void corregirYReintentar(c.id, null).then(reintentar).catch(e => toast.error(e instanceof Error ? e.message : String(e)))}>Reintentar</Boton>
                  <Boton className="h-8" onClick={() => { if (window.confirm('¿Descartar este comprobante? La venta queda con el ticket de Velora; se puede facturar después.')) void descartar(c.id).then(recargar) }}>Descartar</Boton>
                </span>
              </>}
              {c.estado === 'pendiente' && c.observaciones && <span className="text-[12px] text-texto-3">Último intento: {c.observaciones}</span>}
            </div>
          ))}
        </section>
      )}

      {conexion.conectado && ultimos.length > 0 && (
        <section className={cn(panel, 'flex flex-col gap-2 px-5 py-4')}>
          <h3 className="text-seccion font-semibold">Últimos comprobantes</h3>
          <p className="text-[12.5px] text-texto-2">Los autorizados por ARCA en esta caja, para reimprimirlos o mandar el PDF (también los que salieron de la cola).</p>
          {ultimos.map(c => (
            <div key={c.id} className="flex items-center justify-between gap-2 border-t border-borde pt-2 text-[13px]">
              <span>{nombreComprobante(c)} · {formatearPesos(c.impTotal)} · {c.receptorNombre ?? 'Consumidor final'}</span>
              <span className="flex gap-2">
                <Boton className="h-8" onClick={() => void imprimirComprobante(c, { reimpresion: true }).then(r => { if (!r.ok) toast.error(r.mensaje) })}>Reimprimir</Boton>
                <Boton className="h-8" onClick={() => void pdfComprobante(c)}>PDF</Boton>
                <BotonesNota c={c} onListo={() => void recargar()} />
              </span>
            </div>
          ))}
        </section>
      )}

      {conexion.conectado && (
        <section className={cn(panel, 'flex flex-col px-5 py-4')}>
          <h3 className="mb-2 text-seccion font-semibold">Cómo se arma cada factura</h3>
          <div className="flex flex-col gap-1.5 pb-3">
            <span className="text-[12.5px] text-texto-2">Comprobantes que aparecen al cobrar · según tu condición en ARCA ({NOMBRE_CONDICION[fiscal.condicion]})</span>
            {posibles.map(t => {
              const prox = PROXIMAMENTE.has(t)
              return (
                <label key={t} className={cn('flex items-center gap-2 text-[13px]', prox && 'text-texto-3')}>
                  <input type="checkbox" disabled={bloqueado || prox} checked={!prox && habilitados.includes(t)}
                    onChange={e => void cambiar({ tipos: e.target.checked ? [...new Set([...habilitados, t])] : habilitados.filter(x => x !== t) })} />
                  <strong className="font-medium">{tipoCbte(t)?.nombre}</strong> <span className="font-mono text-texto-3">cód. {codigo3(t)}</span>{prox && ' · Próximamente'}
                </label>
              )
            })}
          </div>
          {fiscal.condicion === 'mono' && (
            <Opcion titulo="Categoría del Monotributo" ayuda="La que tenés hoy. Con ella, Reportes → Facturación ARCA muestra cuánto te queda hasta el tope y cuándo lo alcanzás.">
              {sel(fact.categoriaMono, v => void cambiar({ categoriaMono: v }), [['', 'Elegí…'], ...CATEGORIAS.map(c => [c, `Categoría ${c}`] as [string, string])], 'w-40')}
            </Opcion>
          )}
          <Opcion titulo="Comprobante por defecto" ayuda="El que aparece elegido al cobrar.">
            {sel(String(tipoPorDefecto(fiscal, fact)), v => void cambiar({ porDefecto: Number(v) }), habilitados.map(t => [String(t), `${tipoCbte(t)?.nombre} · cód. ${codigo3(t)}`]))}
          </Opcion>
          <Opcion titulo="IVA por defecto de los productos" ayuda="La alícuota de los productos y servicios que no tienen una propia.">
            {sel(fact.ivaDefecto, v => void cambiar({ ivaDefecto: v as Facturacion['ivaDefecto'] }), ALICUOTAS.map(a => [a.id, a.t]), 'w-40')}
          </Opcion>
          <Opcion titulo="Cliente por defecto" ayuda="Consumidor final, o pedir siempre los datos del cliente al facturar.">
            {sel(fact.clienteDefecto, v => void cambiar({ clienteDefecto: v as Facturacion['clienteDefecto'] }), [['cf', 'Consumidor final'], ['datos', 'Pedir siempre los datos']])}
          </Opcion>
          <Opcion titulo="Al devolver una venta facturada" ayuda="La nota de crédito por lo devuelto: la hace Velora sola o pregunta antes.">
            {sel(fact.ncDevolucion, v => void cambiar({ ncDevolucion: v as Facturacion['ncDevolucion'] }), [['sola', 'Hacer la nota de crédito sola'], ['preguntar', 'Preguntar antes']])}
          </Opcion>
          <Opcion titulo="Concepto de los servicios" ayuda="Lo que se informa a ARCA: productos, servicios o ambos. Con servicios van las fechas del servicio (la de la venta).">
            {sel(fact.concepto, v => void cambiar({ concepto: v as Facturacion['concepto'] }), [['auto', 'Productos y servicios (según la venta)'], ['productos', 'Solo productos'], ['servicios', 'Solo servicios']])}
          </Opcion>
          <Opcion titulo="Señas de la agenda" ayuda="Cuándo se factura la seña de un turno. Si la seña ya se facturó, el turno factura solo el saldo.">
            {sel(fact.senas, v => void cambiar({ senas: v as Facturacion['senas'] }), [['turno', 'Facturar al cobrar el turno'], ['sena', 'Facturar al cobrar la seña']])}
          </Opcion>
          <Opcion titulo="Enviar la factura" ayuda="Cómo le llega al cliente: impresa en la térmica, impresa y por WhatsApp, o solo por WhatsApp en PDF.">
            {sel(fact.envio, v => void cambiar({ envio: v as Facturacion['envio'] }), [['imprimir', 'Imprimirla en la térmica'], ['imprimir_whatsapp', 'Imprimir y ofrecer WhatsApp'], ['whatsapp', 'Solo por WhatsApp (PDF)']])}
          </Opcion>
        </section>
      )}
    </div>
  )
}
