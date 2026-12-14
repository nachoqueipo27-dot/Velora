import { useEffect, useState } from 'react'
import { cn } from '../../lib/utils'
import { campo, etiqueta } from '../../components/ui/kit'
import { factura, useArca } from '../../lib/arca/config'
import { propuestaAlCobrar, receptorDeCliente, tiposAlCobrar } from '../../lib/arca/facturar'
import { RECEPTOR_CF, validar, type Receptor } from '../../lib/arca/emitir'
import { CONDICIONES_RECEPTOR, DOC, codigo3, tipoCbte, type Familia } from '../../lib/arca/tipos'
import { cuitValido, soloDigitos } from '../../lib/arca/cuit'

// Al cobrar (ArcaCobro.dc.html): el desplegable "Comprobante" (los tipos habilitados, agrupados,
// más "Ticket de Velora") y el desplegable "Cliente" (consumidor final / con datos). Con A o M
// los datos son obligatorios. Solo aparece si esta PC factura con ARCA.

export interface EleccionComprobante { tipo: number | 'ticket'; receptor: Receptor }

const GRUPO: Record<Familia, string> = { factura: 'Facturas', recibo: 'Recibos', nc: 'Notas de crédito', nd: 'Notas de débito', fce: 'Factura de Crédito MiPyME' }
const AYUDA: Record<string, string> = {
  factura: 'Para consumidor final o, con datos, a cualquier cliente.',
  facturaA: 'Va al CUIT de un responsable inscripto o monotributista, con el IVA discriminado.',
  recibo: 'Para dejar constancia de un cobro, por ejemplo de cuenta corriente.',
}

export const ComprobanteCobro = ({ formaPago, clienteId, total, onCambio, inicial = null, consumidorFinal = false }: { formaPago: string; clienteId: number | null; total: number; onCambio: (e: EleccionComprobante | null, error: string | null) => void
  /** 42e: el comprobante elegido en la venta (si no, el que propone Facturación). */
  inicial?: number | 'ticket' | null
  /** 56: arranca en Consumidor final (la factura de una parte de la mesa), con la opción de cargar DNI o CUIT. */
  consumidorFinal?: boolean }) => {
  const { listo, cargar, fiscal, conexion, facturacion } = useArca()
  const [tipo, setTipo] = useState<number | 'ticket'>('ticket')
  const [modo, setModo] = useState<'cf' | 'datos'>('cf')
  const [r, setR] = useState<Receptor>({ docTipo: DOC.CUIT, docNro: '', condicionIva: 1, nombre: '', domicilio: '' })
  const [desdeCliente, setDesdeCliente] = useState(false)
  const [buscando, setBuscando] = useState(false)
  const buscarArca = async () => {
    setBuscando(true)
    try {
      const { buscarEnPadron } = await import('../../lib/arca/padron')
      const d = await buscarEnPadron(r.docNro)
      setR({ ...r, docTipo: DOC.CUIT, nombre: d.razonSocial, domicilio: d.domicilio, condicionIva: d.condicionIva })
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) } finally { setBuscando(false) }
  }
  const [error, setError] = useState<string | null>(null)

  useEffect(() => { if (!listo) void cargar() }, [listo, cargar])
  const activo = listo && factura(conexion, facturacion)
  useEffect(() => { if (activo) { setTipo(inicial ?? propuestaAlCobrar(fiscal, facturacion, formaPago).tipo); setModo(consumidorFinal ? 'cf' : facturacion.clienteDefecto) } }, [activo, formaPago, inicial]) // eslint-disable-line react-hooks/exhaustive-deps
  // Con el cliente de la venta y sus datos fiscales, se usan.
  useEffect(() => {
    void receptorDeCliente(clienteId).then(x => { if (x) { setR(x); setModo('datos'); setDesdeCliente(true) } else setDesdeCliente(false) })
  }, [clienteId])

  const t = typeof tipo === 'number' ? tipoCbte(tipo) : null
  const exige = !!t && (t.letra === 'A' || t.letra === 'M')
  const modoReal = exige ? 'datos' : modo
  const receptor = modoReal === 'cf' ? RECEPTOR_CF : r

  useEffect(() => {
    if (!activo) { onCambio(null, null); return }
    if (tipo === 'ticket') { onCambio({ tipo, receptor: RECEPTOR_CF }, null); return }
    let vivo = true
    void validar(tipo, receptor, total, fiscal, null).then(err => { if (vivo) onCambio({ tipo, receptor }, err) })
    return () => { vivo = false }
  }, [activo, tipo, modoReal, r.docTipo, r.docNro, r.condicionIva, r.nombre, total]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!activo) return null
  const tipos = tiposAlCobrar(fiscal, facturacion)
  const grupos = [...new Set(tipos.map(x => tipoCbte(x)!.familia))].map(f => ({ f, ops: tipos.filter(x => tipoCbte(x)!.familia === f) }))
  const condiciones = CONDICIONES_RECEPTOR.filter(c => !t || c.clases.includes(t.letra))
  const cuitMal = modoReal === 'datos' && (r.docTipo === DOC.CUIT || r.docTipo === DOC.CUIL) && soloDigitos(r.docNro).length >= 11 && !cuitValido(r.docNro)

  return (
    <div className="flex flex-col gap-2.5 rounded-tarjeta border border-borde bg-fondo p-3">
      <div className="grid grid-cols-2 gap-2">
        <label className={etiqueta}>Comprobante
          <select value={String(tipo)} onChange={e => setTipo(e.target.value === 'ticket' ? 'ticket' : Number(e.target.value))} className={cn(campo, 'h-9')}>
            {grupos.map(g => <optgroup key={g.f} label={GRUPO[g.f]}>{g.ops.map(x => <option key={x} value={x}>{tipoCbte(x)!.nombre} · cód. {codigo3(x)}</option>)}</optgroup>)}
            <optgroup label="Sin ARCA"><option value="ticket">Ticket de Velora (no fiscal)</option></optgroup>
          </select>
        </label>
        {tipo !== 'ticket' && (
          <label className={etiqueta}>Cliente
            <select value={modoReal} disabled={exige} onChange={e => setModo(e.target.value as 'cf' | 'datos')} className={cn(campo, 'h-9')}>
              <option value="cf">Consumidor final</option>
              <option value="datos">Con datos del cliente</option>
            </select>
          </label>
        )}
      </div>
      <span className="text-[12px] text-texto-3">{tipo === 'ticket' ? 'No se informa a ARCA.' : t?.familia === 'recibo' ? AYUDA.recibo : exige ? AYUDA.facturaA : AYUDA.factura}</span>
      {tipo !== 'ticket' && modoReal === 'datos' && (
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-[96px_1fr] gap-2">
            <label className={etiqueta}>Doc.
              <select value={r.docTipo} onChange={e => setR({ ...r, docTipo: Number(e.target.value) })} className={cn(campo, 'h-9')}>
                <option value={80}>CUIT</option><option value={86}>CUIL</option><option value={96}>DNI</option>
              </select>
            </label>
            <label className={etiqueta}><span className="flex items-center justify-between">CUIT o DNI del cliente
              {r.docTipo === DOC.CUIT && cuitValido(r.docNro) && <button type="button" onClick={() => void buscarArca()} disabled={buscando} className="text-[12px] font-medium text-acento-texto underline">{buscando ? 'Buscando…' : 'Buscar en ARCA'}</button>}</span>
              <input value={r.docNro} onChange={e => { setR({ ...r, docNro: e.target.value }); setError(null) }} inputMode="numeric" className={cn(campo, 'h-9 font-mono', cuitMal && 'border-error')} />
            </label>
          </div>
          <label className={etiqueta}>Condición frente al IVA
            <select value={r.condicionIva} onChange={e => setR({ ...r, condicionIva: Number(e.target.value) })} className={cn(campo, 'h-9')}>
              {condiciones.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          </label>
          <label className={etiqueta}>Razón social
            <input value={r.nombre ?? ''} onChange={e => setR({ ...r, nombre: e.target.value })} className={cn(campo, 'h-9')} />
          </label>
          {desdeCliente && <span className="text-[12px] text-texto-3">Datos guardados en el cliente.</span>}
          {error && <span className="text-[12px] text-error">{error}</span>}
        </div>
      )}
    </div>
  )
}
