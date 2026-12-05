import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Info, Printer, RefreshCw, Vault } from 'lucide-react'
import { cn } from '../../lib/utils'
import { useEdicion } from '../../lib/permisos'
import { toast } from '../../store/toastStore'
import { useNegocioStore } from '../../store/negocioStore'
import { useNavigationStore } from '../../store/navigationStore'
import { useTicketStore, type TicketConfig } from '../../lib/ticket/config'
import { armarTicketCambio, armarTicketVenta, ventaDeEjemplo, type NegocioTicket } from '../../lib/ticket/contenido'
import { negocioParaTicket } from '../../lib/ticket/logo'
import { listarImpresoras, mensajeDeError } from '../../lib/ticket/impresora'
import { abrirCajon, imprimirPrueba } from '../../lib/ticket/imprimir'
import { leerDiasDevolucion } from '../../lib/plazoDevolucion'
import { problemaLinkResenas } from '../../lib/ticket/resenas'
import type { Bloque } from '../../lib/ticket/escpos'
import { VistaTicket } from '../../components/ticket/VistaTicket'
import { Boton, Segmentado, campo, panel } from '../../components/ui/kit'
import { HOJAS, type TipoHoja } from '../../lib/ticket/hoja'
import { AjusteHoja } from './AjusteHoja'

// Configuración → Ticket (Ticket.dc.html): impresora, qué sale en el ticket y la vista previa en
// vivo a escala real, armada con la misma lógica que lo que se imprime.

const Ayuda = ({ children, sangria }: { children: ReactNode; sangria?: boolean }) => (
  <div className={cn('flex items-start gap-2 rounded-control bg-superficie-suave px-3 py-2.5 text-[12.5px] leading-normal text-texto-2', sangria && 'ml-[30px]')}>
    <Info size={14} className="mt-0.5 shrink-0 text-texto-3" aria-hidden="true" /><span>{children}</span>
  </div>
)

const Seccion = ({ titulo, children }: { titulo: string; children: ReactNode }) => (
  <section className={cn(panel, 'flex flex-col gap-3 px-5 py-[18px]')}>
    <h2 className="text-[15px] font-semibold">{titulo}</h2>
    {children}
  </section>
)

const Tilde = ({ titulo, desc, activo, onChange, disabled, title }: { titulo: string; desc: string; activo: boolean; onChange: (v: boolean) => void; disabled?: boolean; title?: string }) => (
  <label className={cn('flex items-start gap-3 text-[14px]', disabled ? 'opacity-60' : 'cursor-pointer')} title={title}>
    <input type="checkbox" checked={activo} disabled={disabled} onChange={e => onChange(e.target.checked)} className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-texto" />
    <span className="flex-1"><span className="block font-medium">{titulo}</span><span className="mt-0.5 block text-[13px] text-texto-2">{desc}</span></span>
  </label>
)

/** Número chico (%, días, meses): se guarda al salir del campo. */
const Numero = ({ valor, onGuardar, etiqueta, disabled }: { valor: number; onGuardar: (n: number) => void; etiqueta: string; disabled?: boolean }) => {
  const [t, setT] = useState(String(valor))
  useEffect(() => setT(String(valor)), [valor])
  return (
    <input value={t} disabled={disabled} inputMode="numeric" aria-label={etiqueta}
      onChange={e => setT(e.target.value.replace(/\D/g, '').slice(0, 3))}
      onBlur={() => { const n = Number(t); if (n > 0 && n !== valor) onGuardar(n); else setT(String(valor)) }}
      onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
      className="h-8 w-14 rounded-control border border-borde-fuerte bg-superficie px-2 text-center font-mono text-[13px] outline-none focus:border-texto disabled:opacity-50" />
  )
}

const BASE = ['Logo y datos del negocio', 'Número, fecha y cajero', 'Productos y totales', 'Forma de pago y vuelto', 'Código para cambios', 'Mensaje del día', 'No válido como factura']

export const ConfigTicket = () => {
  const { config, cargado, cargar, guardar } = useTicketStore()
  const ed = useEdicion('configuracion')
  const bloqueado = 'disabled' in ed
  const link = useNegocioStore(s => s.datos.linkResenas ?? '')
  const pedirNav = useNavigationStore(s => s.pedir)
  const [impresoras, setImpresoras] = useState<string[] | null>(null)
  const [neg, setNeg] = useState<NegocioTicket | null>(null)
  const [plazo, setPlazo] = useState(30)
  const [mensaje, setMensaje] = useState(config.mensajeDia)
  const [probando, setProbando] = useState(false)

  useEffect(() => { if (!cargado) cargar().catch(e => console.error('ticket config', e)) }, [cargado, cargar])
  useEffect(() => setMensaje(config.mensajeDia), [config.mensajeDia])
  useEffect(() => { leerDiasDevolucion().then(setPlazo).catch(() => {}) }, [])
  useEffect(() => { negocioParaTicket(config.ancho).then(setNeg).catch(e => console.error('negocio ticket', e)) }, [config.ancho])

  const buscarImpresoras = useCallback(() => {
    setImpresoras(null)
    listarImpresoras().then(setImpresoras).catch(e => { setImpresoras([]); toast.error(mensajeDeError(e)) })
  }, [])
  useEffect(() => { buscarImpresoras() }, [buscarImpresoras])

  const cambiar = (c: Partial<TicketConfig>) => { guardar(c).catch(e => toast.error(e instanceof Error ? e.message : 'No se pudo guardar')) }

  const linkValido = !!link.trim() && !problemaLinkResenas(link)
  const bloques: Bloque[] = useMemo(() => {
    if (!neg) return []
    const v = ventaDeEjemplo(config)
    const ex = { plazoCambioDias: plazo }
    // En la vista previa el QR de reseña sale si está prendido (aunque la venta de ejemplo no toque).
    const cfgVista = { ...config, resenaCada: 1, resena: config.resena && linkValido }
    const b = armarTicketVenta(v, cfgVista, neg, ex)
    if (config.regalo !== 'no') b.push({ tipo: 'corte' }, ...armarTicketCambio(v, config, neg, ex))
    return b
  }, [config, neg, plazo, linkValido])

  const probar = async () => {
    setProbando(true)
    const r = await imprimirPrueba(config)
    setProbando(false)
    if (r.ok) toast.success(config.modo === 'ventana' ? 'Se abrió el ticket de prueba' : 'Ticket de prueba enviado')
    else toast.error(r.mensaje)
  }
  const probarCajon = async () => {
    const r = await abrirCajon(config)
    if (r.ok) toast.success('Señal enviada al cajón'); else toast.error(r.mensaje)
  }

  const sinImpresora = config.modo === 'directa' && !config.impresora
  // 4.0.4: con una hoja común (A4, carta…) en vez del rollo de la térmica.
  const enHoja = config.hoja !== 'rollo'

  return (
    <div className="flex flex-col gap-4 text-cuerpo text-texto">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-titulo font-semibold">Ticket de venta</h2>
          <p className="text-[12px] text-texto-3">Qué se imprime al cobrar y en qué impresora.</p>
        </div>
        <Boton onClick={() => void probar()} disabled={probando || sinImpresora} title={sinImpresora ? 'Primero elegí la impresora' : undefined}>
          <Printer size={14} />{probando ? 'Imprimiendo…' : 'Imprimir prueba'}
        </Boton>
      </header>

      <div className="flex flex-wrap items-start gap-4">
        <fieldset disabled={bloqueado} title={ed.title} className="m-0 flex min-w-0 flex-[999_1_420px] flex-col gap-4 border-0 p-0">
          <Seccion titulo="Impresora">
            <div className="flex flex-wrap items-center gap-2">
              <select value={config.impresora ?? ''} onChange={e => cambiar({ impresora: e.target.value || null })} aria-label="Impresora"
                className={cn(campo, 'min-w-0 flex-1')}>
                <option value="">{impresoras === null ? 'Buscando impresoras…' : 'Elegí la impresora de tickets…'}</option>
                {config.impresora && impresoras && !impresoras.includes(config.impresora) && <option value={config.impresora}>{config.impresora} (no conectada)</option>}
                {impresoras?.map(n => <option key={n} value={n}>{n}</option>)}
              </select>
              <Boton className="h-10 px-3" onClick={buscarImpresoras} title="Volver a buscar"><RefreshCw size={14} />Actualizar</Boton>
            </div>
            <Ayuda>
              La impresora de tickets, tal como se llama en Windows: una térmica de rollo o una común de hojas. Si no aparece, instalala con
              el programa que trae (o en Configuración de Windows → Impresoras y escáneres) y tocá Actualizar.
            </Ayuda>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-[14px] font-medium">Tipo de hoja</span>
              <select value={config.hoja} onChange={e => cambiar({ hoja: e.target.value as TipoHoja })} aria-label="Tipo de hoja" data-ayuda="tipo-hoja"
                className={cn(campo, 'h-9 w-auto min-w-[220px]')}>
                <option value="rollo">Rollo de térmica</option>
                {(Object.keys(HOJAS) as (keyof typeof HOJAS)[]).map(h => <option key={h} value={h}>Hoja {HOJAS[h].nombre} ({HOJAS[h].ancho} × {HOJAS[h].alto} mm)</option>)}
              </select>
            </div>
            <Ayuda>
              «Rollo de térmica» es la impresora de tickets de siempre. Si imprimís en una impresora común, elegí la hoja que usás: al lado vas a
              poder agrandar o achicar el ticket y ubicarlo donde quieras dentro de la hoja.
            </Ayuda>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-[14px] font-medium">{enHoja ? 'Ancho del ticket' : 'Ancho del papel'}</span>
              <Segmentado etiqueta="Ancho del papel" chico valor={String(config.ancho) as '58' | '80'} onCambiar={v => cambiar({ ancho: v === '58' ? 58 : 80 })}
                opciones={[{ id: '58', label: '58 mm' }, { id: '80', label: '80 mm' }]} />
            </div>
            {enHoja ? (
              <Ayuda>El ticket se arma como en un rollo de este ancho (58 mm es más angosto y largo) y después se agranda o achica en la hoja.</Ayuda>
            ) : (
              <Ayuda>
                Es el ancho del rollo de tu impresora térmica. Si no sabés cuál tenés, medí el rollo: 58 mm es el chico (como el del posnet)
                y 80 mm el más común en comercios. Si elegís mal, el ticket sale cortado o con mucho margen.
              </Ayuda>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-[14px] font-medium">Cómo imprime</span>
              <Segmentado etiqueta="Cómo imprime" chico valor={config.modo} onCambiar={v => cambiar({ modo: v })}
                opciones={[{ id: 'directa', label: enHoja ? 'Directo a la impresora' : 'Directo a la térmica' }, { id: 'ventana', label: 'Con la ventana de Windows' }]} />
            </div>
            {enHoja ? (
              <Ayuda>
                «Directo» imprime la hoja sin preguntar nada, con el ticket donde lo ubicaste. «Con la ventana de Windows» abre la hoja en PDF
                para imprimirla desde ahí: elegí «Tamaño real» (no «Ajustar a la página») para que el ticket quede en su lugar.
              </Ayuda>
            ) : (
              <Ayuda>
                «Directo» manda el ticket a la térmica sin preguntar nada. Si tu impresora no es térmica, elegí una hoja en «Tipo de hoja».
                Si la impresión directa falla, usá «Con la ventana de Windows»: el ticket se abre como PDF del ancho del papel y lo imprimís desde ahí.
              </Ayuda>
            )}

            {!enHoja && <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-[14px] font-medium">Acentos y eñe</span>
              <Segmentado etiqueta="Página de códigos" chico valor={config.pagina} onCambiar={v => cambiar({ pagina: v })}
                opciones={[{ id: 'pc858', label: 'PC858' }, { id: 'pc850', label: 'PC850' }]} />
            </div>
            <Ayuda>La mayoría de las térmicas imprimen bien con PC858. Si en la prueba los acentos o la ñ salen como otros signos, probá con PC850.</Ayuda>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-[14px] font-medium">Códigos QR</span>
              <Segmentado etiqueta="Códigos QR" chico valor={config.qrNativo ? 'nativo' : 'imagen'} onCambiar={v => cambiar({ qrNativo: v === 'nativo' })}
                opciones={[{ id: 'nativo', label: 'De la impresora' }, { id: 'imagen', label: 'Como imagen' }]} />
            </div>
            <Ayuda>Casi todas las térmicas dibujan el QR solas. Si en la prueba el QR no sale (o sale texto raro), elegí «Como imagen».</Ayuda>

            <Tilde titulo="Abrir el cajón de dinero al cobrar en efectivo" desc="Solo si hay un cajón conectado a la impresora." activo={config.cajon} onChange={v => cambiar({ cajon: v })} />
            <Ayuda sangria>
              Si tu cajón de dinero está enchufado a la impresora, Velora le manda una señal para que se abra solo cuando cobrás en efectivo.
              Con tarjeta o transferencia queda cerrado. Si no tenés cajón, dejalo apagado.
            </Ayuda>
            {config.cajon && (
              <Boton className="ml-[30px] h-9 self-start px-3" onClick={() => void probarCajon()} disabled={!config.impresora}><Vault size={14} />Abrir cajón (prueba)</Boton>
            )}
            </>}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-[14px] font-medium">Al confirmar la venta</span>
              <Segmentado etiqueta="Al confirmar la venta" chico valor={config.alConfirmar} onCambiar={v => cambiar({ alConfirmar: v })}
                opciones={[{ id: 'siempre', label: 'Imprimir siempre' }, { id: 'preguntar', label: 'Preguntar' }, { id: 'no', label: 'No imprimir' }]} />
            </div>
            <Ayuda>
              «Imprimir siempre» saca el ticket solo al cobrar. «Preguntar» muestra el botón para imprimirlo si el cliente lo quiere.
              Con «No imprimir» igual podés reimprimirlo después desde la Caja.
            </Ayuda>
          </Seccion>

          <Seccion titulo="Siempre incluido">
            <div className="flex flex-wrap gap-2">
              {BASE.map(b => <span key={b} className="rounded-pastilla bg-superficie-suave px-[11px] py-[5px] text-[12px] text-texto-2">{b}</span>)}
            </div>
            <Ayuda>
              Estos datos salen en todos los tickets y no se pueden quitar. La leyenda «Documento no válido como factura» es obligatoria
              porque Velora no emite facturas de ARCA.
            </Ayuda>
            <label className="mt-1 flex flex-col gap-1.5 text-[13px] text-texto-2">Mensaje del día
              <input value={mensaje} maxLength={120} onChange={e => setMensaje(e.target.value)} onBlur={() => { if (mensaje !== config.mensajeDia) cambiar({ mensajeDia: mensaje }) }}
                placeholder="Este sábado abrimos de 9 a 13" className={campo} />
            </label>
            <Ayuda>Una línea que se imprime al pie de cada ticket hasta que la cambies. Sirve para avisar horarios especiales, promociones o un saludo para las fiestas.</Ayuda>
          </Seccion>

          <section className={cn(panel, 'px-5 py-1.5')}>
            <h2 className="mb-1 mt-3 text-[15px] font-semibold">Opcionales</h2>

            <div className="flex flex-col gap-2.5 border-t border-borde py-3.5">
              <Tilde titulo="Ticket de cambio o regalo" desc="Imprime una copia sin precios para quien recibe el regalo." activo={config.regalo !== 'no'} onChange={v => cambiar({ regalo: v ? 'preguntar' : 'no' })} />
              {config.regalo !== 'no' && (
                <div className="ml-[30px]"><Segmentado etiqueta="Cuándo" chico valor={config.regalo} onCambiar={v => cambiar({ regalo: v })}
                  opciones={[{ id: 'preguntar', label: 'Preguntar en cada venta' }, { id: 'siempre', label: 'Siempre' }]} /></div>
              )}
              <Ayuda sangria>
                Sale un segundo ticket con los productos pero sin precios. Por ejemplo, alguien compra un perfume para regalar: el regalo va con
                este ticket y quien lo recibe puede cambiarlo sin ver cuánto costó. Con «Preguntar», al cobrar aparece el botón «Ticket de cambio».
              </Ayuda>
            </div>

            <div className="flex flex-col gap-2.5 border-t border-borde py-3.5">
              <Tilde titulo="Garantía impresa" desc="Para productos con número de serie: muestra la serie y el vencimiento." activo={config.garantia} onChange={v => cambiar({ garantia: v })} />
              {config.garantia && (
                <label className="ml-[30px] flex items-center gap-2 text-[13px] text-texto-2">Garantía de
                  <Numero valor={config.garantiaMeses} etiqueta="Meses de garantía" onGuardar={n => cambiar({ garantiaMeses: n })} /> meses
                </label>
              )}
              <Ayuda sangria>
                Solo aparece en productos que tienen trazabilidad «Por serie» en el inventario: al cobrar se anota el número de serie de cada uno.
                Si el cliente vuelve con un reclamo, escaneás el ticket y ves al instante si la garantía sigue vigente.
              </Ayuda>
            </div>

            <div className="flex flex-col gap-2.5 border-t border-borde py-3.5">
              <Tilde titulo="Cupón para la próxima compra" desc={`${config.cuponPct}% con vigencia de ${config.cuponDias} días y código escaneable.`} activo={config.cupon} onChange={v => cambiar({ cupon: v })} />
              {config.cupon && (
                <div className="ml-[30px] flex flex-wrap items-center gap-2 text-[13px] text-texto-2">
                  <Numero valor={config.cuponPct} etiqueta="Porcentaje del cupón" onGuardar={n => cambiar({ cuponPct: n })} />% de descuento, vale
                  <Numero valor={config.cuponDias} etiqueta="Días de vigencia" onGuardar={n => cambiar({ cuponDias: n })} /> días
                </div>
              )}
              <Ayuda sangria>
                Imprime un descuento con código para que el cliente vuelva. En su próxima compra escaneás el cupón en el punto de venta y el
                descuento se aplica solo. Cada cupón se usa una sola vez y vence a los {config.cuponDias} días.
              </Ayuda>
            </div>

            <div className="flex flex-col gap-2.5 border-t border-borde py-3.5">
              <Tilde titulo="QR para reseña en Google" desc="Usa el link de tu negocio en Google." activo={config.resena && linkValido} onChange={v => cambiar({ resena: v })}
                disabled={!linkValido} title={linkValido ? undefined : 'Primero cargá el link en Datos del negocio'} />
              {config.resena && linkValido && (
                <div className="ml-[30px] flex flex-wrap items-center gap-2 text-[13px] text-texto-2">
                  <Segmentado etiqueta="En qué ventas" chico valor={config.resenaCada === 1 ? 'todas' : 'cada'} onCambiar={v => cambiar({ resenaCada: v === 'todas' ? 1 : 5 })}
                    opciones={[{ id: 'todas', label: 'En todas las ventas' }, { id: 'cada', label: 'Una de cada N' }]} />
                  {config.resenaCada > 1 && <><span>una de cada</span><Numero valor={config.resenaCada} etiqueta="Cada cuántas ventas" onGuardar={n => cambiar({ resenaCada: Math.max(2, n) })} /><span>ventas</span></>}
                </div>
              )}
              <Ayuda sangria>
                Imprime un QR que lleva a la página de tu negocio en Google para dejar una reseña. Más reseñas te ayudan a aparecer primero en
                Google Maps. {!linkValido && <>Antes cargá el link en <button type="button" className="font-medium text-texto underline-offset-2 hover:underline" onClick={() => pedirNav({ modulo: 'configuracion', seccion: 'negocio' })}>Datos del negocio</button>.</>}
              </Ayuda>
            </div>

            <div className="flex flex-col gap-2.5 border-t border-borde py-3.5">
              <Tilde titulo="Ticket de cierre de caja" desc="Imprime el resumen del día al cerrar la caja." activo={config.cierre} onChange={v => cambiar({ cierre: v })} />
              <Ayuda sangria>
                Al cerrar la caja se imprime un resumen: ventas por forma de pago, gastos, efectivo que debería haber y lugar para anotar la
                diferencia. Sirve para guardarlo junto con la plata o dejárselo al dueño.
              </Ayuda>
            </div>

            <div className="flex flex-col gap-2.5 border-t border-borde py-3.5">
              <Tilde titulo="«Sistema velora» al pie" desc="Una línea chica al final de cada ticket." activo={config.sistemaVelora} onChange={v => cambiar({ sistemaVelora: v })} />
              <Ayuda sangria>
                Imprime «Sistema velora» en letra chica debajo de todo, para que quien lo lea sepa con qué programa se hizo el ticket. Viene
                apagado: el ticket es de tu negocio y arriba siempre va tu nombre y tu logo.
              </Ayuda>
            </div>
          </section>
        </fieldset>

        <aside aria-label="Vista previa" data-ayuda="vista-previa-ticket" className="sticky top-0 flex min-w-0 flex-[1_1_360px] flex-col items-center gap-3 rounded-panel bg-superficie-suave p-6">
          {enHoja ? <AjusteHoja bloques={bloques} config={config} cambiar={cambiar} bloqueado={bloqueado} /> : <>
            <div className="font-mono text-[11px] tracking-[0.08em] text-texto-2">VISTA PREVIA · {config.ancho} MM · TAMAÑO REAL</div>
            {bloques.length ? <VistaTicket bloques={bloques} ancho={config.ancho} /> : <div className="py-20 text-[13px] text-texto-3">Armando la vista previa…</div>}
          </>}
        </aside>
      </div>
    </div>
  )
}
