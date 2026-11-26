import { useEffect, useState } from 'react'
import { cn } from '../../lib/utils'
import { loteVacio, repartirLotes, sumaFija, type LoteCarga } from '../../lib/lotesCarga'

/**
 * Lote y vencimiento de lo que entra, para productos con trazabilidad por lote (recepción y
 * Agregar stock). El primer lote se lleva "el resto": si llegó todo de un mismo lote, alcanza
 * con completar código y vencimiento. Con "+ Otro lote" se separa una cantidad.
 */
export const EditorLotes = ({ lotes, total, unidad, deshabilitado, onCambiar }: {
  lotes: LoteCarga[]
  /** Lo que entra al stock (se reparte entre los lotes). */
  total: number
  /** "kg", "m"… o vacío para unidades. */
  unidad: string
  deshabilitado?: boolean
  onCambiar: (lotes: LoteCarga[]) => void
}) => {
  const [lista, setLista] = useState<LoteCarga[]>(lotes.length ? lotes : [loteVacio()])
  // Se sincroniza solo si cambió el contenido (no en cada guardado con el mismo valor).
  const clave = JSON.stringify(lotes)
  useEffect(() => { setLista(lotes.length ? lotes : [loteVacio()]) }, [clave]) // eslint-disable-line react-hooks/exhaustive-deps

  const repartidos = repartirLotes(lista, total)
  const iResto = Math.max(0, lista.findIndex(l => l.cantidad === null))
  const resto = repartidos.length ? total - sumaFija(lista) : total
  const sePasa = sumaFija(lista) > total + 1e-9
  const sinVencimiento = lista.some(l => !l.vencimiento)

  const guardar = (nueva: LoteCarga[]) => { setLista(nueva); onCambiar(nueva) }
  const editar = (i: number, cambios: Partial<LoteCarga>) => setLista(lista.map((l, j) => (j === i ? { ...l, ...cambios } : l)))
  const confirmar = () => onCambiar(lista)
  const fmt = (n: number) => `${Math.max(0, n).toLocaleString('es-AR', { maximumFractionDigits: 3 })}${unidad ? ` ${unidad}` : ''}`

  const campo = 'h-7 rounded-control border border-borde bg-superficie px-2 text-[12px] text-texto outline-none focus:border-texto disabled:opacity-50'

  return (
    <div className="mt-2 flex flex-col gap-1.5 rounded-control bg-fondo p-2">
      <div className="font-mono text-[10px] uppercase tracking-[0.06em] text-texto-3">Lote y vencimiento</div>
      {lista.map((l, i) => (
        <div key={i} className="flex flex-wrap items-center gap-1.5">
          <input value={l.codigo} disabled={deshabilitado} placeholder="Lote (opcional)" aria-label="Código de lote"
            onChange={e => editar(i, { codigo: e.target.value })} onBlur={confirmar}
            className={cn(campo, 'w-28 font-mono')} />
          <input type="date" value={l.vencimiento ?? ''} disabled={deshabilitado} aria-label="Vencimiento"
            onChange={e => guardar(lista.map((x, j) => (j === i ? { ...x, vencimiento: e.target.value || null } : x)))}
            className={cn(campo, 'w-[132px]')} />
          {i === iResto ? (
            <span className="text-[12px] text-texto-2">{lista.length > 1 ? `el resto: ${fmt(resto)}` : fmt(total)}</span>
          ) : (
            <input value={l.cantidad ?? ''} disabled={deshabilitado} inputMode="decimal" aria-label="Cantidad del lote"
              onChange={e => {
                const n = Number(e.target.value.replace(',', '.'))
                editar(i, { cantidad: e.target.value === '' ? 0 : Number.isFinite(n) && n >= 0 ? n : l.cantidad })
              }}
              onBlur={confirmar}
              className={cn(campo, 'w-16 text-right')} />
          )}
          {i !== iResto && (
            <button type="button" disabled={deshabilitado} aria-label="Quitar lote" onClick={() => guardar(lista.filter((_, j) => j !== i))}
              className="px-1 text-[14px] text-texto-3 hover:text-error">×</button>
          )}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={deshabilitado || total <= 0}
          onClick={() => guardar([...lista, { codigo: '', vencimiento: null, cantidad: 0 }])}
          className="text-[12px] font-medium text-texto-2 hover:text-texto disabled:opacity-40">+ Otro lote</button>
        {sePasa && <span className="text-[12px] text-error">Los lotes suman más de lo que entra.</span>}
        {!sePasa && sinVencimiento && total > 0 && <span className="text-[12px] text-alerta">Recomendado: cargá el vencimiento.</span>}
      </div>
    </div>
  )
}
