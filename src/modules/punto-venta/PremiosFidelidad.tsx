import { useMemo } from 'react'
import { Gift } from 'lucide-react'
import { cn } from '../../lib/utils'
import { formatearPesos } from '../../lib/dinero'
import { lineasCobro, usePosStore } from '../../store/posStore'
import { masConveniente, ofertasDe, type Oferta } from '../../lib/fidelidad/cobro'

// Fidelidad en el cobro (Fidelidad.dc.html, vista "cobro"): con la clienta elegida, el bloque verde
// del premio listo ("¡Le toca el corte gratis!") con "Usar el premio" y, aplicado, "Deshacer". El
// nivel se aplica solo. Si un premio no se suma con otros, se sugiere el que más conviene.

const COMISION: Record<string, string> = { completa: 'completa', mitad: 'la mitad', nada: 'no cobra', fijo: 'monto fijo' }

export const PremiosFidelidad = () => {
  const { fidelidad, carrito, tipoDescuentoGlobal, usarPremioFidelidad, quitarPremioFidelidad } = usePosStore()
  const ofertas = useMemo(() => (fidelidad ? ofertasDe(fidelidad.datos, lineasCobro(carrito, tipoDescuentoGlobal)) : []), [fidelidad, carrito, tipoDescuentoGlobal])
  if (!fidelidad) return null
  const aplicados = new Set(carrito.map(i => i.premio?.programaId).filter((x): x is number => !!x))
  const nivel = ofertas.find(o => o.automatico)
  const premios = ofertas.filter(o => !o.automatico && (o.listo || (o.sellos && o.sellos.tiene >= o.sellos.total)))
  const sumas = ofertas.filter(o => o.tipo === 'sellos' && !o.listo && carrito.some(i => i.tipoItem === 'servicio' && !i.premio && fidelidad.datos.programas.find(p => p.id === o.programaId && p.tipo === 'sellos' && p.servicioId === i.productoId)))
  const mejor = masConveniente(ofertas)
  const texto = (o: Oferta) => {
    const linea = carrito.find(i => o.lineas.has(i.productoId))
    return linea ? `Usar el premio en ${linea.tipoItem === 'servicio' ? 'este' : 'el'} ${linea.nombre.toLowerCase()}` : 'Usar el premio'
  }
  return (
    <div className="flex flex-col gap-2" data-ayuda="fidelidad-cobro">
      {premios.map(o => {
        const usado = aplicados.has(o.programaId)
        const otros = ofertas.filter(x => x.programaId !== o.programaId && aplicados.has(x.programaId))
        const choca = !usado && otros.length > 0 && (!o.acumulable || otros.some(x => !x.acumulable))
        const programa = fidelidad.datos.programas.find(p => p.id === o.programaId)
        return (
          <section key={o.programaId} className="flex flex-col gap-2 rounded-tarjeta border-[1.5px] border-ok bg-ok-suave px-3.5 py-3 text-ok">
            <div className="flex items-center gap-2"><Gift size={18} aria-hidden="true" /><span className="text-[14.5px] font-semibold">{o.titulo}</span></div>
            {o.sellos && (
              <div className="flex gap-1" aria-label={`${Math.min(o.sellos.tiene, o.sellos.total)} de ${o.sellos.total} sellos`}>
                {Array.from({ length: o.sellos.total }, (_, i) => <span key={i} className="h-3.5 w-3.5 rounded-full bg-ok" />)}
                <span className="h-3.5 w-3.5 rounded-full border-2 border-ok bg-superficie" />
              </div>
            )}
            <div className="text-[12.5px]">
              {o.detalle}
              {choca && <> No se suma con {otros.map(x => x.nombre).join(' ni ')}.</>}
              {choca && mejor && <> Conviene <strong className="font-semibold">{mejor.nombre}</strong> ({formatearPesos(mejor.valor)}).</>}
            </div>
            {o.listo && (usado ? (
              <div className="flex items-center justify-between text-[13px]">
                <span>✓ Premio aplicado</span>
                <button type="button" onClick={() => quitarPremioFidelidad(o.programaId)} className="text-[12.5px] underline">Deshacer</button>
              </div>
            ) : (
              <button type="button" onClick={() => usarPremioFidelidad(o.programaId)} className="h-9 rounded-pastilla bg-ok text-[13.5px] font-medium text-superficie hover:opacity-90">{texto(o)}</button>
            ))}
            {usado && programa && carrito.some(i => i.premio?.programaId === o.programaId && i.tipoItem === 'servicio' && i.empleadoId) && (
              <div className="text-[12px] text-texto-2">Comisión de la profesional en el premio: <strong className="font-semibold text-texto">{COMISION[programa.comisionModo]}{programa.comisionModo === 'fijo' ? ` (${formatearPesos(programa.comisionValor)})` : ''}</strong>.</div>
            )}
          </section>
        )
      })}
      {nivel && (
        <div className={cn('flex items-center justify-between gap-2 rounded-control border px-3 py-1.5 text-[12.5px]', aplicados.has(nivel.programaId) ? 'border-ok/30 bg-ok-suave text-ok' : 'border-borde text-texto-2')}>
          <span className="min-w-0 truncate">{nivel.titulo} · {nivel.detalle}</span>
          {aplicados.has(nivel.programaId)
            ? <button type="button" onClick={() => quitarPremioFidelidad(nivel.programaId)} className="shrink-0 underline">Quitar</button>
            : nivel.listo && <button type="button" onClick={() => usarPremioFidelidad(nivel.programaId)} className="shrink-0 underline">Aplicar</button>}
        </div>
      )}
      {sumas.length > 0 && (
        <p className="text-[12px] text-texto-2">Con esta visita suma: {sumas.map(o => `1 sello en "${o.nombre}" (${(o.sellos?.tiene ?? 0) + 1} de ${o.sellos?.total})`).join(', ')}.</p>
      )}
    </div>
  )
}
