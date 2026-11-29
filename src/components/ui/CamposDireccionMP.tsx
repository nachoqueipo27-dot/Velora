import { PROVINCIAS_MP, type DireccionMP } from '../../lib/mercadopago'
import { campo, etiqueta } from './kit'

/** Dirección como la ve Mercado Pago (calle 123, localidad, provincia), para mostrar y guardar. */
export const textoDireccionMP = (d: DireccionMP) =>
  [`${d.calle.trim()} ${d.numero.trim()}`.trim(), d.localidad.trim(), d.provincia.trim()].filter(Boolean).join(', ')

/**
 * Dirección del local con los campos que usa Mercado Pago (multi-local, 3.9.0). Opcional pero
 * recomendada: con ella, la sucursal de Mercado Pago del local se crea sola con el primer QR.
 */
export const CamposDireccionMP = ({ valor, onCambiar }: { valor: DireccionMP; onCambiar: (d: DireccionMP) => void }) => {
  const poner = (k: keyof DireccionMP) => (e: { target: { value: string } }) => onCambiar({ ...valor, [k]: e.target.value })
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-[1fr_96px] gap-2">
        <label className={etiqueta}>Calle (opcional)
          <input value={valor.calle} onChange={poner('calle')} maxLength={80} placeholder="Av. Siempreviva" className={campo} />
        </label>
        <label className={etiqueta}>Número
          <input value={valor.numero} onChange={poner('numero')} maxLength={10} inputMode="numeric" placeholder="742" className={campo} />
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className={etiqueta}>Localidad
          <input value={valor.localidad} onChange={poner('localidad')} maxLength={80} placeholder="Rosario" className={campo} />
        </label>
        <label className={etiqueta}>Provincia
          <select value={valor.provincia} onChange={poner('provincia')} className={campo}>
            <option value="">Elegí…</option>
            {PROVINCIAS_MP.map(p => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>
      </div>
      <p className="text-[12px] text-texto-3">Recomendada: con la dirección completa, la sucursal de Mercado Pago de este local se crea sola y el primer cobro con QR no la pide en medio de una venta.</p>
    </div>
  )
}
