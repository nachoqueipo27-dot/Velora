import { useEffect, useRef, useState } from 'react'
import { formatearPesos, porCantidad } from '../../lib/dinero'
import type { Producto } from '../../types/inventario'
import { Foto } from './components/Foto'
import { escribirPeso, FIN_RAFAGA_MS, kgDe, PESO_INICIAL, teclaPeso, type EstadoPeso } from './tecladoPeso'

// "Cuánto pesa" (42e, PosNuevo.dc.html vista "peso"): un producto por kg sin etiqueta de balanza.
// El peso se escribe a mano (no hay balanza conectada): con el teclado de la pantalla o el de la PC,
// en kg con hasta 3 decimales, y el precio se calcula en vivo. Enter agrega; Esc cancela.
// Una etiqueta de balanza escaneada no pasa por acá: entra sola con su peso. Si se escanea con esta
// ventana abierta, se cierra sin agregar nada y la etiqueta se procesa como siempre (tecladoPeso.ts).

const TECLAS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', ',', '0', '⌫']

export const DialogoPeso = ({ producto, precio, onCerrar, onConfirmar }: {
  producto: Producto
  /** Precio por kg (centavos), en la lista de precios de la venta. */
  precio: number
  onCerrar: () => void
  onConfirmar: (kg: number) => void
}) => {
  // El estado va en una ref (las teclas del lector llegan más rápido que los renders) y se copia al render.
  const estado = useRef<EstadoPeso>(PESO_INICIAL)
  const [texto, setTexto] = useState('')
  const kg = kgDe(texto)
  const valido = kg > 0

  const tecla = (t: string) => { estado.current = { ...estado.current, texto: escribirPeso(estado.current.texto, t) }; setTexto(estado.current.texto) }
  const agregar = () => { const k = kgDe(estado.current.texto); if (k > 0) onConfirmar(k) }

  // El teclado de la PC también. Una ráfaga del lector cierra la ventana sin agregar.
  const cierre = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(cierre.current), [])
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      const { estado: nuevo, accion } = teclaPeso(estado.current, e.key, performance.now())
      if (e.key.length === 1 || e.key === 'Backspace' || e.key === 'Enter' || e.key === 'Escape') e.preventDefault()
      // El Enter y el Esc no siguen a la pantalla de atrás (el Enter del lector ya lo frena el lector).
      if (e.key === 'Enter' || e.key === 'Escape') e.stopPropagation()
      estado.current = nuevo
      setTexto(nuevo.texto)
      if (nuevo.rafaga) { clearTimeout(cierre.current); cierre.current = setTimeout(onCerrar, FIN_RAFAGA_MS) }
      if (accion === 'agregar') agregar()
      else if (accion === 'cerrar') onCerrar()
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
