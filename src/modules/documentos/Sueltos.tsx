import { useEffect, useMemo, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { cn } from '../../lib/utils'
import { toast } from '../../store/toastStore'
import { aCentavos, formatearPesos } from '../../lib/dinero'
import { useEdicion } from '../../lib/permisos'
import { useClientesStore } from '../../store/clientesStore'
import { clientesConSaldo, emitirSuelto, proximoNumeroSuelto, ultimoSuelto, type DatosSuelto, type ItemSuelto, type Suelto, type TipoSuelto } from '../../lib/documentos/sueltos'
import { NOMBRE_SUELTO, numeroDoc, type ClaseDoc, type DocEmitido } from '../../lib/documentos/emitidos'
import { negocioPDF } from '../../lib/documentos/generar'
import { imprimirDoc } from '../../lib/documentos/acciones'
import { PDFRecibo } from '../../lib/pdf/documentos/PDFRecibo'
import { PDFDocumentoSuelto } from '../../lib/pdf/documentos/PDFDocumentoSuelto'
import { Boton, campo, panel } from '../../components/ui/kit'
import { Sigla, VistaPDF } from './comun'
import { EnviarWhatsApp } from './VerDocumento'
import type { Vista } from './index'

// Documentos sueltos (Documentos.dc.html, vistas "sueltos" y "suelto"): recibo de pago, remito sin
// OT, constancia de garantía, nota de pedido y constancia de recepción.

const TARJETAS: { tipo: TipoSuelto; clase: ClaseDoc; d: string }[] = [
  { tipo: 'recibo', clase: 'recibo', d: 'Para dejar constancia de un pago que no pasó por la caja.' },
  { tipo: 'remito', clase: 'remito', d: 'Entregás mercadería o un equipo y querés la firma de quien recibe.' },
  { tipo: 'garantia', clase: 'otros', d: 'Con el producto, el número de serie y hasta cuándo cubre.' },
  { tipo: 'pedido', clase: 'presupuesto', d: 'Lo que el cliente encargó, con la seña y la fecha de entrega.' },
  { tipo: 'recepcion', clase: 'ot', d: 'Recibiste un equipo para revisar: estado, accesorios y firma.' },
]

export const Sueltos = ({ ir }: { ir: (v: Vista) => void }) => {
  const [ultimos, setUltimos] = useState<Record<string, Suelto | null>>({})
  useEffect(() => { void Promise.all(TARJETAS.map(async t => [t.tipo, await ultimoSuelto(t.tipo)] as const)).then(x => setUltimos(Object.fromEntries(x))) }, [])
  return (
    <>
      <div className="px-1"><h1 className="text-[24px] font-semibold tracking-tight">Documentos sueltos</h1><p className="mt-1 text-[14px] text-texto-2">Los que no tienen una venta, un presupuesto o una OT detrás.</p></div>
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {TARJETAS.map(t => (
          <button key={t.tipo} type="button" onClick={() => ir({ v: 'suelto', tipo: t.tipo })} className={cn(panel, 'flex min-h-[170px] flex-col items-start gap-2 p-5 text-left hover:border-borde-fuerte hover:bg-superficie-suave/40')}>
            <Sigla clase={t.clase} grande />
            <span className="text-[16px] font-semibold">{NOMBRE_SUELTO[t.tipo]}</span>
            <span className="text-[13px] leading-snug text-texto-2">{t.d}</span>
            <span className="mt-auto text-[12.5px] text-texto-3">Último: {ultimos[t.tipo] ? numeroDoc(ultimos[t.tipo]!.numero) : 'ninguno todavía'}</span>
          </button>
        ))}
      </section>
    </>
  )
}

const MEDIOS = ['Efectivo', 'Transferencia', 'Mercado Pago', 'Cheque']
const hoyIso = () => new Date().toISOString().slice(0, 10)
const pesos = (s: string) => aCentavos(Number(s.replace(/\./g, '').replace(',', '.').replace(/[^\d.]/g, '')) || 0)

export const FormSuelto = ({ tipo, ir }: { tipo: TipoSuelto; ir: (v: Vista) => void }) => {
  const ed = useEdicion('documentos')
  const { clientes, cargarClientes } = useClientesStore()
  const [deudores, setDeudores] = useState<{ clienteId: number; nombre: string; saldo: number }[]>([])
  const [numero, setNumero] = useState<number | null>(null)
  const [cliente, setCliente] = useState<string>('')
  const [nombreOtro, setNombreOtro] = useState('')
  const [telefono, setTelefono] = useState('')
  const [importe, setImporte] = useState('')
  const [medio, setMedio] = useState('Efectivo')
  const [concepto, setConcepto] = useState('Pago a cuenta de cuenta corriente')
  const [descontar, setDescontar] = useState(true)
  const [caja, setCaja] = useState(false)
  const [items, setItems] = useState<ItemSuelto[]>([{ descripcion: '', cantidad: 1, precio: 0 }])
  const [obs, setObs] = useState('')
  const [sena, setSena] = useState('')
  const [entrega, setEntrega] = useState(hoyIso())
  const [g, setG] = useState({ producto: '', serie: '', hasta: new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10), condiciones: '' })
  const [rc, setRc] = useState({ equipo: '', estado: '', accesorios: '', falla: '' })
  const [emitiendo, setEmitiendo] = useState(false)
  const [enviar, setEnviar] = useState<DocEmitido | null>(null)
  useEffect(() => {
    void proximoNumeroSuelto(tipo).then(setNumero)
    if (!clientes.length) void cargarClientes()
    if (tipo === 'recibo') void clientesConSaldo().then(setDeudores)
  }, [tipo]) // eslint-disable-line react-hooks/exhaustive-deps

  const deudor = deudores.find(x => String(x.clienteId) === cliente)
  const clienteSel = clientes.find(c => String(c.id) === cliente)
  const nombre = cliente === 'otro' ? nombreOtro : deudor?.nombre ?? clienteSel?.nombre ?? ''
  const tel = cliente === 'otro' ? telefono : clienteSel?.telefono ?? ''
  const totalItems = items.reduce((t, i) => t + Math.round((i.precio ?? 0) * i.cantidad), 0)
  const total = tipo === 'recibo' ? pesos(importe) : tipo === 'pedido' ? totalItems : 0
  const datos: DatosSuelto = useMemo(() => {
    if (tipo === 'recibo') return { medio, concepto, saldoAnterior: descontar && deudor ? deudor.saldo : null, saldoActual: descontar && deudor ? deudor.saldo - total : null }
    if (tipo === 'remito') return { items: items.filter(i => i.descripcion.trim()), observacion: obs }
    if (tipo === 'pedido') return { items: items.filter(i => i.descripcion.trim()), sena: pesos(sena), entrega, observacion: obs }
    if (tipo === 'garantia') return g
    return rc
  }, [tipo, medio, concepto, descontar, deudor, total, items, obs, sena, entrega, g, rc])
  const borrador: Suelto = { id: 0, tipo, numero: numero ?? 0, clienteId: deudor?.clienteId ?? clienteSel?.id ?? null, clienteNombre: nombre || null, clienteTelefono: tel || null, total, datos, fecha: new Date().toISOString(), anulado: false }

  const emitir = async (despues: 'imprimir' | 'whatsapp') => {
    setEmitiendo(true)
    try {
      const s = await emitirSuelto({ tipo, clienteId: borrador.clienteId, clienteNombre: nombre, clienteTelefono: tel || null, total, datos, descontarCuenta: tipo === 'recibo' && descontar && !!deudor, entrarCaja: tipo === 'recibo' && caja })
      toast.success(`${NOMBRE_SUELTO[tipo]} ${numeroDoc(s.numero)} emitido`)
      const doc: DocEmitido = { clave: `suelto:${s.id}`, tipo: 'suelto', id: s.id, clase: tipo === 'recibo' ? 'recibo' : tipo === 'remito' ? 'remito' : 'otros', nombre: NOMBRE_SUELTO[tipo], numero: numeroDoc(s.numero),
        para: s.clienteNombre ?? '', cuit: null, telefono: s.clienteTelefono, clienteId: s.clienteId, fecha: s.fecha, importe: s.total || null, estado: 'Emitido', tono: 'ok', localId: null, enCola: false, anulado: false, enviado: false, ref: null, subtipo: tipo }
      if (despues === 'imprimir') { const r = await imprimirDoc(doc, 'a4'); if (!r.ok) toast.error(r.mensaje ?? 'No se pudo imprimir'); ir({ v: 'ver', doc }) }
      else setEnviar(doc)
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo emitir') } finally { setEmitiendo(false) }
  }
  const etq = 'flex flex-col gap-1.5 text-[13px] font-medium'
  const inp = cn(campo, 'font-normal')
  const itemsEditor = (conPrecio: boolean) => (
    <div className="flex flex-col gap-2">
      <span className="text-[13px] font-medium">Detalle</span>
      {items.map((it, i) => (
        <div key={i} className="flex gap-2">
          <input aria-label="Descripción" value={it.descripcion} onChange={e => setItems(x => x.map((y, k) => (k === i ? { ...y, descripcion: e.target.value } : y)))} placeholder="Qué es" className={cn(inp, 'flex-1')} />
          <input aria-label="Cantidad" value={String(it.cantidad)} inputMode="decimal" onChange={e => setItems(x => x.map((y, k) => (k === i ? { ...y, cantidad: Number(e.target.value.replace(',', '.')) || 0 } : y)))} className={cn(inp, 'w-16 text-center')} />
          {conPrecio && <input aria-label="Precio" defaultValue={it.precio ? String(it.precio / 100) : ''} inputMode="decimal" placeholder="$" onBlur={e => { const v = pesos(e.target.value); setItems(x => x.map((y, k) => (k === i ? { ...y, precio: v } : y))) }} className={cn(inp, 'w-28 text-right')} />}
          <button type="button" aria-label="Quitar" onClick={() => setItems(x => (x.length > 1 ? x.filter((_, k) => k !== i) : x))} className="px-1 text-texto-3 hover:text-error"><Trash2 size={15} /></button>
        </div>
      ))}
      <button type="button" onClick={() => setItems(x => [...x, { descripcion: '', cantidad: 1, precio: 0 }])} className="flex items-center gap-1 self-start text-[13px] text-texto-2 hover:text-texto"><Plus size={14} />Agregar</button>
    </div>
  )
  return (
    <div className="flex flex-wrap items-start gap-4">
      <section className={cn(panel, 'flex min-w-0 max-w-[500px] flex-[1_1_400px] flex-col gap-3.5 p-[22px]')}>
        <div><h1 className="text-[22px] font-semibold">{NOMBRE_SUELTO[tipo]}</h1><p className="mt-1 text-[13.5px] text-texto-2">Va a ser el N° {numero !== null ? numeroDoc(numero) : '…'}. El número se asigna al emitir.</p></div>
        <label className={etq}>Cliente
          <select value={cliente} onChange={e => setCliente(e.target.value)} className={inp}>
            <option value="">Elegí…</option>
            {tipo === 'recibo' && deudores.map(x => <option key={`d${x.clienteId}`} value={x.clienteId}>{x.nombre} · debe {formatearPesos(x.saldo)}</option>)}
            {clientes.filter(c => !deudores.some(x => x.clienteId === c.id)).map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            <option value="otro">Otro (escribir nombre)</option>
          </select>
        </label>
        {cliente === 'otro' && <div className="grid grid-cols-2 gap-2.5"><input aria-label="Nombre" value={nombreOtro} onChange={e => setNombreOtro(e.target.value)} placeholder="Nombre" className={inp} /><input aria-label="Teléfono" value={telefono} onChange={e => setTelefono(e.target.value)} placeholder="Teléfono (opcional)" className={inp} /></div>}
        {tipo === 'recibo' && <>
          <div className="grid grid-cols-2 gap-2.5">
            <label className={etq}>Importe<input value={importe} onChange={e => setImporte(e.target.value)} inputMode="decimal" placeholder="$ 0" className={cn(inp, 'text-[15px]')} /></label>
            <label className={etq}>Cómo pagó<select value={medio} onChange={e => setMedio(e.target.value)} className={inp}>{MEDIOS.map(m => <option key={m}>{m}</option>)}</select></label>
          </div>
          <label className={etq}>Concepto<input value={concepto} onChange={e => setConcepto(e.target.value)} className={inp} /></label>
          <div className="flex flex-col gap-2 text-[13.5px]">
            <label className={cn('flex items-center gap-2.5', !deudor && 'text-texto-3')}><input type="checkbox" className="h-4 w-4 accent-acento" checked={descontar && !!deudor} disabled={!deudor} onChange={e => setDescontar(e.target.checked)} />Descontarlo de la cuenta corriente</label>
            <label className="flex items-center gap-2.5"><input type="checkbox" className="h-4 w-4 accent-acento" checked={caja} onChange={e => setCaja(e.target.checked)} />Que entre en la caja de hoy</label>
          </div>
        </>}
        {tipo === 'remito' && <>{itemsEditor(false)}<label className={etq}>Observación<input value={obs} onChange={e => setObs(e.target.value)} className={inp} /></label></>}
        {tipo === 'pedido' && <>
          {itemsEditor(true)}
          <div className="grid grid-cols-2 gap-2.5">
            <label className={etq}>Seña<input value={sena} onChange={e => setSena(e.target.value)} inputMode="decimal" placeholder="$ 0" className={inp} /></label>
            <label className={etq}>Fecha de entrega<input type="date" value={entrega} onChange={e => setEntrega(e.target.value)} className={inp} /></label>
          </div>
          <label className={etq}>Observación<input value={obs} onChange={e => setObs(e.target.value)} className={inp} /></label>
        </>}
        {tipo === 'garantia' && <>
          <label className={etq}>Producto<input value={g.producto} onChange={e => setG({ ...g, producto: e.target.value })} className={inp} /></label>
          <div className="grid grid-cols-2 gap-2.5">
            <label className={etq}>Número de serie<input value={g.serie} onChange={e => setG({ ...g, serie: e.target.value })} className={inp} /></label>
            <label className={etq}>Cubre hasta<input type="date" value={g.hasta} onChange={e => setG({ ...g, hasta: e.target.value })} className={inp} /></label>
          </div>
          <label className={etq}>Qué cubre<textarea rows={2} value={g.condiciones} onChange={e => setG({ ...g, condiciones: e.target.value })} className={cn(inp, 'h-auto resize-none py-2')} /></label>
        </>}
        {tipo === 'recepcion' && <>
          <label className={etq}>Equipo<input value={rc.equipo} onChange={e => setRc({ ...rc, equipo: e.target.value })} placeholder="Marca, modelo" className={inp} /></label>
          <label className={etq}>Estado en que llega<input value={rc.estado} onChange={e => setRc({ ...rc, estado: e.target.value })} placeholder="Rayones, golpes…" className={inp} /></label>
          <label className={etq}>Accesorios<input value={rc.accesorios} onChange={e => setRc({ ...rc, accesorios: e.target.value })} placeholder="Cargador, funda…" className={inp} /></label>
          <label className={etq}>Falla que informa<input value={rc.falla} onChange={e => setRc({ ...rc, falla: e.target.value })} className={inp} /></label>
        </>}
        <div className="flex flex-wrap gap-2">
          <Boton principal className="h-11 flex-1" disabled={emitiendo || !nombre.trim() || 'disabled' in ed} title={ed.title} onClick={() => void emitir('imprimir')}>Emitir e imprimir</Boton>
          <button type="button" disabled={emitiendo || !nombre.trim() || 'disabled' in ed} onClick={() => void emitir('whatsapp')} className="h-11 flex-1 rounded-full border border-ok/30 bg-ok-suave text-[14px] text-ok disabled:opacity-50">Emitir y mandar por WhatsApp</button>
        </div>
      </section>
      <section aria-label="Vista previa" className="flex min-w-0 flex-[999_1_420px] flex-col items-center gap-2.5">
        <VistaPDF className="max-w-[540px]" espera={500} clave={JSON.stringify(borrador)}
          armar={async () => (tipo === 'recibo'
            ? <PDFRecibo cobro={{ id: 0, fecha: borrador.fecha, monto: total, formaPago: medio as never, concepto, otId: null, ventaPosId: null, empleadoId: null }} negocio={negocioPDF()} clienteNombre={nombre || '—'}
                numero={numero !== null ? numeroDoc(numero) : undefined} saldoAnterior={(datos as { saldoAnterior: number | null }).saldoAnterior} saldoActual={(datos as { saldoActual: number | null }).saldoActual} />
            : <PDFDocumentoSuelto doc={borrador} negocio={negocioPDF()} />)} />
        <span className="text-[12px] text-texto-3">Así va a salir (el número se confirma al emitir)</span>
      </section>
      {enviar && <EnviarWhatsApp doc={enviar} onCerrar={() => { setEnviar(null); ir({ v: 'ver', doc: enviar }) }} />}
    </div>
  )
}
