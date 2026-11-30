import { useEffect, useState } from 'react'
import { formatearPesos, porCantidad } from '../../lib/dinero'
import type { Producto } from '../../types/inventario'
import { Foto } from './components/Foto'

// "Cuánto pesa" (42e, PosNuevo.dc.html vista "peso"): un producto por kg sin etiqueta de balanza.
// El peso se escribe a mano (no hay balanza conectada): con el teclado de la pantalla o el de la PC,
// en kg con hasta 3 decimales, y el precio se calcula en vivo. Enter agrega; Esc cancela.
// Una etiqueta de balanza escaneada no pasa por acá: entra sola con su peso.

const TECLAS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', ',', '0', '⌫']

export const DialogoPeso = ({ producto, precio, onCerrar, onConfirmar }: {
  producto: Producto
  /** Precio por kg (centavos), en la lista de precios de la venta. */
  precio: number
  onCerrar: () => void
  onConfirmar: (kg: number) => void
}) => {
  const [texto, setTexto] = useState('')
  const kg = Number((texto || '0').replace(',', '.'))
  const valido = Number.isFinite(kg) && kg > 0

  const tecla = (t: string) => setTexto(s => {
    if (t === '⌫') return s.slice(0, -1)
    if (t === ',') return s.includes(',') ? s : (s || '0') + ','
    const [, dec] = s.split(',')
    if (dec !== undefined && dec.length >= 3) return s // hasta 3 decimales
    if (s === '0') return t
    return s.length >= 7 ? s : s + t
  })
  const agregar = () => { if (valido) onConfirmar(Math.round(kg * 1000) / 1000) }

  // El teclado de la PC también.
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) { e.preventDefault(); tecla(e.key) }
      else if (e.key === ',' || e.key === '.') { e.preventDefault(); tecla(',') }
      else if (e.key === 'Backspace') { e.preventDefault(); tecla('⌫') }
      else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); agregar() }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCerrar() }
    }
    window.addEventListener('keydown', f, true)
    return () => window.removeEventListener('keydown', f, true)
  })

  const mostrar = texto || '0'
  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-texto/45 p-6" onMouseDown={onCerrar}>
      <div role="dialog" aria-modal="true" aria-label="Cuánto pesa" onMouseDown={e => e.stopPropagation()}
        className="flex w-[440px] max-w-full flex-col gap-3.5 rounded-[22px] bg-superficie p-[22px] text-texto shadow-2xl">
        <div className="flex items-center gap-3">
          <Foto id={producto.id} nombre={producto.nombre} imagen={producto.imagen} className="h-12 w-12 rounded-[12px]" letra="text-[22px]" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[17px] font-semibold">{producto.nombre}</div>
            <div className="text-[13px] text-texto-2">{formatearPesos(precio)} el kg</div>
          </div>
        </div>
        <div className="flex items-baseline justify-between rounded-[16px] bg-fondo p-4">
          <span><span className="font-mono text-[40px] font-semibold tracking-[-0.02em] tabular-nums">{mostrar}</span><span className="text-[18px] text-texto-2"> kg</span></span>
          <span className="font-mono text-[20px] font-semibold tabular-nums">{formatearPesos(valido ? porCantidad(precio, kg) : 0)}</span>
        </div>
        <div className="text-[13px] text-texto-2">Escribí el peso en kilos. Si tiene etiqueta de balanza, escaneala y entra sola.</div>
        <div className="grid grid-cols-3 gap-2">
          {TECLAS.map(t => (
            <button key={t} type="button" onClick={() => tecla(t)} aria-label={t === '⌫' ? 'Borrar' : t === ',' ? 'Coma' : t}
              className="h-[52px] rounded-[12px] border border-borde bg-superficie text-[20px] font-medium hover:bg-superficie-suave">{t}</button>
          ))}
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={onCerrar} className="h-12 rounded-pastilla border border-borde-fuerte bg-superficie px-[18px] text-[14px]">Cancelar</button>
          <button type="button" onClick={agregar} disabled={!valido} className="h-12 flex-1 rounded-pastilla bg-texto text-[15px] font-medium text-superficie disabled:opacity-40">Agregar (Enter)</button>
        </div>
      </div>
    </div>
  )
}
