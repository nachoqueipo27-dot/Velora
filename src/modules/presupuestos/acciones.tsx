import { conCaja } from '../../lib/numeracion'
import { useEffect, useState } from 'react'
import { Download, FolderOpen, MessageCircle } from 'lucide-react'
import { revealItemInDir } from '@tauri-apps/plugin-opener'
import { usePresupuestosStore } from '../../store/presupuestosStore'
import { useNavigationStore } from '../../store/navigationStore'
import { toast } from '../../store/toastStore'
import { getDb } from '../../db'
import { usePDF } from '../../hooks/usePDF'
import { useNegocio } from '../../hooks/useNegocio'
import { PDFPresupuesto } from '../../lib/pdf/documentos/PDFPresupuesto'
import { abrirWhatsApp, linkWhatsApp } from '../../lib/whatsapp'
import { mensajeDePresupuesto, textoMensaje, type Mensaje } from '../../lib/whatsapp/mensajes'
import { useConfigAvisosStore } from '../../lib/whatsapp/plantillas'
import { registrarAviso } from '../../lib/whatsapp/registro'
import { guardarPDFEnDescargas } from '../../lib/pdf/generarPDF'
import { TelefonoInvalido, corregirCliente } from '../../components/whatsapp/TelefonoInvalido'
import { formatearPesos } from '../../lib/dinero'
import { useEdicion } from '../../lib/permisos'
import { cn } from '../../lib/utils'
import { MOTIVOS_RECHAZO, type ItemPresupuesto, type Presupuesto } from '../../types/presupuestos'
import { Boton, Dialogo, Pastilla, campo, etiqueta } from '../../components/ui/kit'
import { registrarEventoDoc } from '../../lib/documentos/eventos'

// Piezas compartidas por la lista y el detalle de Presupuestos (Presupuestos.dc.html).

export const numeroPresupuesto = (n: number) => `#${conCaja(n, 4)}` // "#2-0015" con multi-local
const fechaCorta = (iso: string) => new Date(iso).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })

/** Estado que se muestra: "vencido" no se guarda, sale de la vigencia (enviado y ya pasado). */
export type EstadoVisible = Presupuesto['estado'] | 'vencido'
export const estadoVisible = (p: Presupuesto): EstadoVisible => (p.vencido && p.estado === 'enviado' ? 'vencido' : p.estado)

const PASTILLA: Record<EstadoVisible, { label: string; tono: 'neutro' | 'ok' | 'info' | 'error' | 'acento' }> = {
  borrador: { label: 'Borrador', tono: 'neutro' },
  enviado: { label: 'Enviado', tono: 'info' },
  aprobado: { label: 'Aprobado', tono: 'ok' },
  rechazado: { label: 'Rechazado', tono: 'neutro' },
  convertido: { label: 'Pasado a orden', tono: 'acento' },
  vencido: { label: 'Vencido', tono: 'error' },
}
export const ETIQUETA_ESTADO = Object.fromEntries(Object.entries(PASTILLA).map(([k, v]) => [k, v.label])) as Record<EstadoVisible, string>

export const PastillaPresupuesto = ({ p }: { p: Presupuesto }) => {
  const d = PASTILLA[estadoVisible(p)]
  return <Pastilla tono={d.tono}>{d.label}</Pastilla>
}

/** Texto y barra de la columna Vigencia: cuánto del plazo ya pasó. */
export function vigenciaDe(p: Presupuesto): { texto: string; pct: number; tono: 'normal' | 'alerta' | 'error' } {
  const est = estadoVisible(p)
  if (est === 'borrador') return { texto: 'Sin enviar', pct: 0, tono: 'normal' }
  if (est === 'aprobado' || est === 'convertido') return { texto: `Aprobado el ${fechaCorta(p.actualizadoEn)}`, pct: 100, tono: 'normal' }
  if (est === 'rechazado') return { texto: `Rechazado el ${fechaCorta(p.actualizadoEn)}`, pct: 100, tono: 'normal' }
  if (!p.fechaVigencia) return { texto: '—', pct: 0, tono: 'normal' }
  const fin = new Date(p.fechaVigencia).getTime()
  if (est === 'vencido') return { texto: `Venció el ${fechaCorta(p.fechaVigencia)}`, pct: 100, tono: 'error' }
  const total = Math.max(1, p.vigenciaDias) * 86400000
  const pct = Math.min(100, Math.max(0, Math.round((1 - (fin - Date.now()) / total) * 100)))
  const dias = Math.ceil((fin - Date.now()) / 86400000)
  const texto = dias <= 0 ? 'Vence hoy' : `Vence en ${dias} día${dias === 1 ? '' : 's'}`
  return { texto, pct, tono: dias <= 3 ? 'alerta' : 'normal' }
}

export const BarraVigencia = ({ p, className }: { p: Presupuesto; className?: string }) => {
  const v = vigenciaDe(p)
  const color = v.tono === 'error' ? 'text-error' : v.tono === 'alerta' ? 'text-alerta' : 'text-texto-2'
  const barra = v.tono === 'error' ? 'bg-error' : v.tono === 'alerta' ? 'bg-alerta' : 'bg-texto-2'
  return (
    <div className={className}>
      <div className={cn('text-[12px]', color)}>{v.texto}</div>
      <div className="mt-1.5 h-1 rounded bg-superficie-suave"><div className={cn('h-1 rounded', barra)} style={{ width: `${v.pct}%` }} /></div>
    </div>
  )
}

/** Teléfono del cliente del presupuesto (para WhatsApp). */
export async function telefonoDeCliente(clienteId: number): Promise<string> {
  const db = await getDb()
  const f = await db.select<{ telefono: string | null }[]>('SELECT telefono FROM clientes WHERE id = ?', [clienteId])
  return f[0]?.telefono ?? ''
}

async function itemsDe(presupuestoId: number): Promise<ItemPresupuesto[]> {
  await usePresupuestosStore.getState().cargarItems(presupuestoId)
  return usePresupuestosStore.getState().items
}

/**
 * Enviar (borrador) o recordar (enviado) por WhatsApp (39: con la plantilla de Configuración →
 * Avisos por WhatsApp). WhatsApp no deja adjuntar por link: al abrirlo, el PDF queda en Descargas
 * para arrastrarlo al chat. Enviar un borrador lo pasa a "Enviado" y la vigencia empieza hoy.
 */
export const DialogoEnviar = ({ presupuesto: p, onCerrar }: { presupuesto: Presupuesto | null; onCerrar: () => void }) => {
  const { reenviar } = usePresupuestosStore()
  const ed = useEdicion('presupuestos')
  const negocio = useNegocio()
  const { descargar, generando } = usePDF()
  const cargarCfg = useConfigAvisosStore(s => s.cargar)
  const [m, setM] = useState<Mensaje | null>(null)
  const [texto, setTexto] = useState('')
  const [abriendo, setAbriendo] = useState(false)
  /** Ya se abrió WhatsApp: dónde quedó el PDF (null si no se pudo guardar). */
  const [listo, setListo] = useState<{ pdf: string | null } | null>(null)
  useEffect(() => {
    setM(null); setTexto(''); setListo(null)
    if (!p) return
    const tipo = p.estado === 'enviado' ? 'presupuesto_vence' : 'presupuesto'
    Promise.all([cargarCfg(), mensajeDePresupuesto(p.id, tipo)])
      .then(([cfg, r]) => { setM(r); setTexto(r ? textoMensaje(r, cfg) : '') })
      .catch(e => { console.error('presupuesto: mensaje', e); toast.error('No se pudo preparar el mensaje') })
  }, [p, cargarCfg])
  if (!p) return null
  const recordar = p.estado === 'enviado'
  const titulo = recordar ? 'Recordar presupuesto' : 'Enviar presupuesto'
  const wa = m ? linkWhatsApp(m.telefono, texto) : null
  const nombrePDF = `Presupuesto-${conCaja(p.numero, 4)}.pdf`

  const marcarEnviado = async () => { if (p.estado === 'borrador') await reenviar(p.id) }
  const enviado = async () => {
    await marcarEnviado()
    if (m) await registrarAviso(m, 'enviado', texto).catch(e => console.error('presupuesto: registrar', e))
  }
  const porWhatsApp = async () => {
    if (!wa) return
    setAbriendo(true)
    try {
      const items = await itemsDe(p.id)
      const ruta = await guardarPDFEnDescargas(<PDFPresupuesto presupuesto={p} items={items} negocio={negocio} />, nombrePDF)
      await abrirWhatsApp(wa)
      await enviado()
      void registrarEventoDoc('presupuesto', p.id, 'enviado_whatsapp', m?.telefono ? `A ${m.telefono}` : null)
      setListo({ pdf: ruta })
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo abrir WhatsApp') }
    finally { setAbriendo(false) }
  }
  const pdf = async () => {
    try {
      const items = await itemsDe(p.id)
      if (await descargar(<PDFPresupuesto presupuesto={p} items={items} negocio={negocio} />, nombrePDF)) void registrarEventoDoc('presupuesto', p.id, 'guardado_pdf')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo generar el PDF') }
  }

  if (listo) {
    return (
      <Dialogo abierto titulo={titulo} onCerrar={onCerrar}
        acciones={<>
          {listo.pdf && <Boton onClick={() => void revealItemInDir(listo.pdf!).catch(() => toast.error('No se pudo abrir la carpeta'))}><FolderOpen size={14} />Mostrar el PDF</Boton>}
          <Boton principal onClick={onCerrar}>Listo</Boton>
        </>}>
        <div className="flex flex-col gap-2 pb-1 text-[13px] text-texto-2">
          <p className="text-texto">Se abrió WhatsApp con el mensaje para {p.clienteNombre}.</p>
          {listo.pdf
            ? <p>El PDF quedó en Descargas (<span className="font-mono text-texto">{nombrePDF}</span>), arrastralo al chat.</p>
            : <p className="text-alerta">No se pudo guardar el PDF en Descargas: usá «Descargar PDF» y adjuntalo en el chat.</p>}
        </div>
      </Dialogo>
    )
  }

  return (
    <Dialogo abierto titulo={titulo} onCerrar={onCerrar} ancho="w-[520px]"
      acciones={<>
        <Boton onClick={onCerrar}>Cerrar</Boton>
        {p.estado === 'borrador' && <Boton onClick={() => void marcarEnviado().then(onCerrar)} {...ed}>Marcar como enviado</Boton>}
      </>}>
      <div className="flex flex-col gap-3 pb-1">
        <p className="text-[13px] text-texto-2">
          {numeroPresupuesto(p.numero)} · {p.clienteNombre} · <span className="font-mono text-texto">{formatearPesos(p.totalFinal)}</span>
        </p>
        {m && !wa && <TelefonoInvalido nombre={p.clienteNombre} telefono={m.telefono} texto={texto}
          onCorregir={() => { onCerrar(); corregirCliente(p.clienteId) }} onAbierto={() => void enviado()} />}
        <textarea value={texto} onChange={e => setTexto(e.target.value)} rows={4} aria-label="Mensaje"
          className={cn(campo, 'h-auto resize-y py-2 text-[13px] leading-relaxed')} />
        <div className="flex flex-wrap gap-2">
          <Boton principal onClick={() => void porWhatsApp()} disabled={!wa || abriendo} {...(wa ? ed : {})}><MessageCircle size={14} />{abriendo ? 'Abriendo…' : 'Abrir WhatsApp'}</Boton>
          <Boton onClick={() => void pdf()} disabled={generando}><Download size={14} />{generando ? 'Generando…' : 'Descargar PDF'}</Boton>
        </div>
        <span className="text-[12px] text-texto-3">
          WhatsApp no deja adjuntar por link: al abrirlo, el PDF queda en Descargas para arrastrarlo al chat. Lo que cambies en el texto vale solo para este envío.
          {p.estado === 'borrador' && ' Al enviarlo pasa a "Enviado" y la vigencia empieza a contar desde hoy.'}
        </span>
      </div>
    </Dialogo>
  )
}

/** Rechazar con motivo. */
export const DialogoRechazo = ({ presupuesto: p, onCerrar }: { presupuesto: Presupuesto | null; onCerrar: () => void }) => {
  const { cambiarEstado } = usePresupuestosStore()
  const ed = useEdicion('presupuestos')
  const [motivo, setMotivo] = useState(MOTIVOS_RECHAZO[0])
  const [otro, setOtro] = useState('')
  useEffect(() => { setMotivo(MOTIVOS_RECHAZO[0]); setOtro('') }, [p])
  if (!p) return null
  const confirmar = async () => {
    const m = motivo === 'Otro' ? (otro.trim() || 'Otro') : motivo
    try { await cambiarEstado(p.id, 'rechazado', m); onCerrar() } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo rechazar') }
  }
  return (
    <Dialogo abierto titulo={`Rechazar presupuesto ${numeroPresupuesto(p.numero)}`} onCerrar={onCerrar}
      acciones={<><Boton onClick={onCerrar}>Cancelar</Boton><Boton peligro onClick={() => void confirmar()} {...ed}>Rechazar</Boton></>}>
      <div className="flex flex-col gap-3 pb-1">
        <label className={etiqueta}>Motivo
          <select value={motivo} onChange={e => setMotivo(e.target.value)} className={campo}>
            {MOTIVOS_RECHAZO.map(m => <option key={m} value={m}>{m}</option>)}
          </select>
          <span className="text-[12px] text-texto-3">Queda guardado en el presupuesto y en los reportes de presupuestos.</span>
        </label>
        {motivo === 'Otro' && (
          <label className={etiqueta}>¿Cuál?
            <input value={otro} onChange={e => setOtro(e.target.value)} autoFocus className={campo} />
          </label>
        )}
      </div>
    </Dialogo>
  )
}

/** Convertir en OT. Al terminar ofrece abrir la orden. */
export const DialogoConvertir = ({ presupuesto: p, onCerrar }: { presupuesto: Presupuesto | null; onCerrar: () => void }) => {
  const { convertirAOT } = usePresupuestosStore()
  const ed = useEdicion('presupuestos', 'ordenes-trabajo')
  const [convirtiendo, setConvirtiendo] = useState(false)
  useEffect(() => setConvirtiendo(false), [p])
  if (!p) return null
  const confirmar = async () => {
    setConvirtiendo(true)
    try {
      const otId = await convertirAOT(p.id)
      onCerrar()
      if (otId) {
        toast.success('Orden de trabajo creada')
        useNavigationStore.getState().pedir({ modulo: 'ordenes-trabajo', seccion: 'ficha', id: otId })
      } else toast.error('El presupuesto quedó como pasado a orden, pero no se pudo crear la OT.')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo convertir')
      setConvirtiendo(false)
    }
  }
  return (
    <Dialogo abierto titulo="Pasar a orden de trabajo" onCerrar={onCerrar}
      acciones={<><Boton onClick={onCerrar} disabled={convirtiendo}>Cancelar</Boton>
        <Boton principal onClick={() => void confirmar()} disabled={convirtiendo} {...ed}>{convirtiendo ? 'Creando…' : 'Crear la orden'}</Boton></>}>
      <div className="flex flex-col gap-2 pb-1 text-[13px] text-texto-2">
        <p>Se crea una orden de trabajo para <span className="text-texto">{p.clienteNombre}</span> por <span className="font-mono text-texto">{formatearPesos(p.totalFinal)}</span>, con el primer ítem del presupuesto como producto.</p>
        <p className="text-[12px] text-texto-3">El presupuesto queda como "Pasado a orden" y se abre la OT para asignarle técnico y seguirla.</p>
      </div>
    </Dialogo>
  )
}

/** Renovar un vencido con los precios de hoy: actualiza precios y vuelve a contar la vigencia. */
export async function renovarConPreciosDeHoy(p: Presupuesto): Promise<void> {
  const st = usePresupuestosStore.getState()
  const items = await itemsDe(p.id)
  const db = await getDb()
  const precios = new Map((await db.select<{ id: number; precio: number }[]>('SELECT id, precio FROM productos')).map(r => [r.id, r.precio]))
  await st.actualizarPresupuesto(p.id, {
    clienteId: p.clienteId, descripcion: p.descripcion, vigenciaDias: p.vigenciaDias, descuento: p.descuento, tipoDescuento: p.tipoDescuento,
    items: items.map(i => ({ productoId: i.productoId, tipoItem: i.tipoItem, nombre: i.nombre, cantidad: i.cantidad,
      precioUnitario: precios.get(i.productoId) ?? i.precioUnitario, descuentoItem: i.descuentoItem })),
  })
  await st.reenviar(p.id)
}

/** Duplicar (por ejemplo, uno rechazado): un borrador nuevo con los mismos ítems. */
export async function duplicarPresupuesto(p: Presupuesto): Promise<void> {
  const st = usePresupuestosStore.getState()
  const items = await itemsDe(p.id)
  await st.crearPresupuesto({
    clienteId: p.clienteId, descripcion: p.descripcion, vigenciaDias: p.vigenciaDias, descuento: p.descuento, tipoDescuento: p.tipoDescuento,
    items: items.map(i => ({ productoId: i.productoId, tipoItem: i.tipoItem, nombre: i.nombre, cantidad: i.cantidad,
      precioUnitario: i.precioUnitario, descuentoItem: i.descuentoItem })),
  })
}
