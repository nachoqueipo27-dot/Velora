import { useEffect, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { cn } from '../../lib/utils'
import { formatearPesos } from '../../lib/dinero'
import { useAlcanceStore, type Alcance } from '../../lib/alcance'
import {
  cierresDeTodas, efectivoPorCaja, finanzasPorLocal, paraMirar, ventasPorSemana,
  type AvisoLocal, type CierreDeCaja, type EfectivoDeCaja, type FilaLocal, type SemanaVentas,
} from '../../lib/finanzas/locales'
import { cobrosSinVenta, mpDisponible } from '../../lib/mercadopago'
import { useNavigationStore } from '../../store/navigationStore'
import { Dialogo, cabeceraTabla, panel } from '../../components/ui/kit'
import { getDb } from '../../db'
import { mapCierre } from '../../store/cajaStore'
import type { CierreCaja } from '../../types/caja'
import { DetalleCierre } from '../caja-diaria/DetalleCierre'
import { usePuedoVerDiferencias } from '../../lib/caja/usoDiferencias'
import { leerUmbral, UMBRAL_POR_DEFECTO } from '../../lib/caja/cierre'

// Finanzas con varios locales (FinanzasLocales.dc.html, desde 3.9.0). Solo con multi-local: con
// 1 PC no se monta. Con "Todos": la tabla "Cada local" (tocar un local lo elige). Siempre: ventas
// por semana de cada local, cierres de todas las cajas, el efectivo de cada caja y "Para mirar".

const $ = (c: number) => formatearPesos(c, { sinCentavosSiCero: true })
// Un color por local, de los tokens (acento, info, ok, alerta).
const COLORES = ['fill-acento', 'fill-info', 'fill-ok', 'fill-alerta']
const FONDOS = ['bg-acento', 'bg-info', 'bg-ok', 'bg-alerta']

interface Datos {
  locales: { filas: FilaLocal[]; todos: FilaLocal['r']; variacionTodos: number | null } | null
  semanas: { semanas: SemanaVentas[]; locales: { id: string; nombre: string }[] }
  cierres: CierreDeCaja[]
  efectivo: { cajas: EfectivoDeCaja[]; total: number }
  avisos: AvisoLocal[]
}

const pct = (v: number | null) => (v === null ? '—' : `${v > 0 ? '+' : ''}${v}%`)

export const FinanzasLocales = ({ mes, alcance }: { mes: string; alcance: Alcance }) => {
  const elegir = useAlcanceStore(s => s.elegir)
  const pedir = useNavigationStore(s => s.pedir)
  const [d, setD] = useState<Datos | null>(null)
  const clave = JSON.stringify(alcance)
  // El detalle de un cierre de cualquier caja (el mismo de la Caja diaria).
  const [detalle, setDetalle] = useState<{ c: CierreCaja; titulo: string } | null>(null)
  const ve = usePuedoVerDiferencias() ?? false
  const [umbral, setUmbral] = useState(UMBRAL_POR_DEFECTO)
  useEffect(() => { leerUmbral().then(setUmbral).catch(() => {}) }, [])
  const abrirCierre = async (c: CierreDeCaja) => {
    const f = (await (await getDb()).select<any[]>('SELECT * FROM cierres_caja WHERE id = ?', [c.id]))[0]
    if (f) setDetalle({ c: mapCierre(f), titulo: `Cierre de ${c.local} · ${c.caja} · ${c.fecha.split('-').reverse().join('/')}` })
  }

  useEffect(() => {
    let vivo = true
    void (async () => {
      try {
        const sinCaja = mpDisponible() ? (await cobrosSinVenta({ comunes: true, dias: 7 }).catch(() => [])).length : 0
        const [locales, semanas, cierres, efectivo, avisos] = await Promise.all([
          alcance.tipo === 'todos' ? finanzasPorLocal(mes) : Promise.resolve(null),
          ventasPorSemana(mes, alcance), cierresDeTodas(mes, alcance), efectivoPorCaja(alcance), paraMirar(alcance, sinCaja),
        ])
        if (vivo) setD({ locales, semanas, cierres, efectivo, avisos })
      } catch (e) { console.error('finanzas por local', e) }
    })()
    return () => { vivo = false }
  }, [mes, clave]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!d) return null
  const max = Math.max(1, ...d.semanas.semanas.flatMap(s => Object.values(s.porLocal)))

  return (
    <div className="flex flex-col gap-4">
      {d.locales && (
        <section className={cn(panel, 'overflow-hidden')}>
          <div className="flex flex-wrap items-baseline justify-between gap-2 px-[18px] py-4">
            <h2 className="m-0 text-[15px] font-semibold">Cada local</h2>
            <span className="text-[12px] text-texto-2">Tocá un local para ver solo sus números</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-seccion tabular-nums">
              <thead><tr className={cabeceraTabla}>
                <th className="px-[18px] py-2.5 font-normal">Local</th>
                <th className="px-2 py-2.5 text-right font-normal">Vendiste</th>
                <th className="px-2 py-2.5 text-right font-normal">Comisiones</th>
                <th className="px-2 py-2.5 text-right font-normal">Gastos</th>
                <th className="px-2 py-2.5 text-right font-normal">Resultado</th>
                <th className="px-2 py-2.5 text-right font-normal">Vs. mes anterior</th>
                <th className="px-[18px] py-2.5 font-normal">Cajas hoy</th>
              </tr></thead>
              <tbody>
                {d.locales.filas.map(f => (
                  <tr key={f.localId} className="border-t border-borde">
                    <td className="px-[18px] py-2.5">
                      <button type="button" onClick={() => elegir('finanzas', { tipo: 'local', localId: f.localId })} className="font-medium underline-offset-2 hover:underline">{f.nombre}</button>
                      <div className="text-[12px] text-texto-3">{f.cajas.length} caja{f.cajas.length === 1 ? '' : 's'}</div>
                    </td>
                    <td className="px-2 py-2.5 text-right font-mono">{$(f.r.ventas)}</td>
                    <td className="px-2 py-2.5 text-right font-mono text-texto-2">{$(f.r.comisiones)}</td>
                    <td className="px-2 py-2.5 text-right font-mono text-texto-2">{$(f.r.gastos)}</td>
                    <td className={cn('px-2 py-2.5 text-right font-mono font-semibold', f.r.resultado >= 0 ? 'text-ok' : 'text-error')}>{$(f.r.resultado)}</td>
                    <td className="px-2 py-2.5 text-right font-mono text-texto-2">{pct(f.variacion)}</td>
                    <td className="px-[18px] py-2.5 text-[12px]">
                      {f.cajas.length === 0 ? <span className="text-texto-3">Sin cajas</span> : f.cajas.map((c, i) => (
                        <div key={i} className="flex items-center gap-1.5">
                          <span aria-hidden="true" className={cn('h-2 w-2 rounded-full', c.enLinea ? 'bg-ok' : 'bg-texto-3')} />
                          {c.nombre} · {c.estado === 'abierta' ? 'abierta' : c.estado === 'cerrada' ? 'cerrada' : 'sin abrir'}{c.enLinea === false ? ' · sin conexión' : ''}
                        </div>
                      ))}
                    </td>
                  </tr>
                ))}
                <tr className="border-t border-borde-fuerte bg-fondo font-semibold">
                  <td className="px-[18px] py-2.5">Todos</td>
                  <td className="px-2 py-2.5 text-right font-mono">{$(d.locales.todos.ventas)}</td>
                  <td className="px-2 py-2.5 text-right font-mono">{$(d.locales.todos.comisiones)}</td>
                  <td className="px-2 py-2.5 text-right font-mono">{$(d.locales.todos.gastos)}</td>
                  <td className={cn('px-2 py-2.5 text-right font-mono', d.locales.todos.resultado >= 0 ? 'text-ok' : 'text-error')}>{$(d.locales.todos.resultado)}</td>
                  <td className="px-2 py-2.5 text-right font-mono">{pct(d.locales.variacionTodos)}</td>
                  <td className="px-[18px] py-2.5 text-[12px] font-normal">
                    {(() => { const t = d.locales!.filas.flatMap(f => f.cajas); return `${t.filter(c => c.estado === 'abierta').length} abiertas · ${t.filter(c => c.estado === 'cerrada').length} cerradas` })()}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          {d.locales.todos.ventas > 0 && d.locales.filas.reduce((s, f) => s + f.r.gastos, 0) !== d.locales.todos.gastos && (
            <p className="border-t border-borde px-[18px] py-2 text-[12px] text-texto-3">
              Los gastos generales ({$(d.locales.todos.gastos - d.locales.filas.reduce((s, f) => s + f.r.gastos, 0))}) entran en «Todos» y no se reparten entre los locales.
            </p>
          )}
        </section>
      )}

      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-[999_1_540px] flex-col gap-4">
          <section className={cn(panel, 'px-5 py-[18px]')}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="m-0 text-[15px] font-semibold">Ventas por semana</h2>
              <div className="flex flex-wrap gap-3 text-[12px] text-texto-2">
                {d.semanas.locales.map((l, i) => <span key={l.id} className="flex items-center gap-1.5"><span className={cn('h-2.5 w-2.5 rounded-[3px]', FONDOS[i % FONDOS.length])} />{l.nombre}</span>)}
              </div>
            </div>
            <svg viewBox="0 0 640 200" className="mt-3 h-[200px] w-full" role="img" aria-label="Ventas por semana de cada local">
              <line x1={0} x2={640} y1={176} y2={176} className="stroke-borde" />
              {d.semanas.semanas.map((s, i) => {
                const n = d.semanas.locales.length, ancho = 160, barra = Math.min(42, (ancho - 40) / Math.max(1, n))
                return (
                  <g key={s.etiqueta}>
                    {d.semanas.locales.map((l, j) => {
                      const v = s.porLocal[l.id] ?? 0, alto = Math.max(v > 0 ? 3 : 0, (v / max) * 160)
                      return (
                        <rect key={l.id} x={i * ancho + 20 + j * (barra + 6)} y={176 - alto} width={barra} height={alto} rx={6} className={COLORES[j % COLORES.length]}>
                          <title>{`${l.nombre} · ${s.etiqueta}: ${$(v)}`}</title>
                        </rect>
                      )
                    })}
                    <text x={i * ancho + ancho / 2} y={194} textAnchor="middle" className="fill-texto-3 font-mono text-[11px]">{s.etiqueta}</text>
                  </g>
                )
              })}
            </svg>
          </section>

          <section className={cn(panel, 'px-5 py-[18px]')}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="m-0 text-[15px] font-semibold">Cierres de caja</h2>
              <span className="text-[12px] text-texto-2">Contado contra esperado de cada caja</span>
            </div>
            {d.cierres.length === 0 && <p className="mt-2 text-[13px] text-texto-3">Todavía no hay cierres este mes.</p>}
            {d.cierres.map(c => (
              <button key={c.id} type="button" onClick={() => void abrirCierre(c)}
                className="mt-1 flex w-full flex-wrap items-center gap-x-4 gap-y-1 border-t border-borde py-2.5 text-left text-[13px] hover:bg-superficie-suave">
                <span className="min-w-0 flex-[1_1_200px]">
                  <span className="block font-medium">{c.local} · {c.caja}</span>
                  <span className="block text-texto-2">{c.fecha.split('-').reverse().join('/')} · {c.cajero}</span>
                </span>
                <span className="font-mono text-texto-2">Esperado {$(c.esperado)}</span>
                <span className="font-mono text-texto-2">Contado {$(c.contado)}</span>
                <span className={cn('w-24 text-right font-mono font-semibold', c.diferencia === 0 ? 'text-ok' : Math.abs(c.diferencia) >= 100000 ? 'text-error' : 'text-alerta')}>
                  {c.diferencia === 0 ? 'Sin diferencia' : `${c.diferencia > 0 ? '+' : '−'}${$(Math.abs(c.diferencia))}`}
                </span>
              </button>
            ))}
          </section>
        </div>

        <aside className="flex min-w-0 max-w-[420px] flex-[1_1_320px] flex-col gap-4">
          <section className={cn(panel, 'px-5 py-[18px]')}>
            <div className="font-mono text-etiqueta uppercase text-texto-3">Efectivo de cada caja</div>
            {d.efectivo.cajas.map((c, i) => (
              <div key={i} className="flex items-baseline justify-between gap-2 border-t border-borde py-2 text-[13px] first-of-type:mt-2">
                <span>{c.nombre}{c.local ? <span className="text-texto-3"> · {c.local}</span> : ''}</span>
                <span className="font-mono">{$(c.saldo)}</span>
              </div>
            ))}
            <div className="flex items-baseline justify-between gap-2 border-t border-borde-fuerte pt-2 text-[13px] font-semibold">
              <span>Total en efectivo</span><span className="font-mono">{$(d.efectivo.total)}</span>
            </div>
            <p className="mt-1 text-[12px] text-texto-3">Banco y Mercado Pago son de toda la licencia: están una sola vez en Cuentas, abajo.</p>
          </section>

          <section className={cn(panel, 'px-5 py-[18px]')}>
            <div className="font-mono text-etiqueta uppercase text-texto-3">Para mirar</div>
            {d.avisos.length === 0 && <p className="mt-2 text-[13px] text-ok">Nada raro en los locales.</p>}
            {d.avisos.map(a => (
              <button key={a.clave} type="button" onClick={() => (a.ir.seccion ? pedir({ modulo: a.ir.modulo, seccion: a.ir.seccion }) : useNavigationStore.getState().setModule(a.ir.modulo))}
                className="mt-1 flex w-full items-start gap-2.5 border-t border-borde py-2.5 text-left text-[13px] hover:text-texto-2">
                <span aria-hidden="true" className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', a.tono === 'error' ? 'bg-error' : 'bg-alerta')} />
                <span className="flex-1">{a.texto}</span>
                <ChevronRight size={14} className="mt-0.5 shrink-0 text-texto-3" aria-hidden="true" />
              </button>
            ))}
          </section>
        </aside>
      </div>
      {detalle && (
        <Dialogo abierto titulo={detalle.titulo} onCerrar={() => setDetalle(null)} ancho="w-[640px]">
          <div className="pb-2"><DetalleCierre c={detalle.c} ve={ve} umbral={umbral} cuentas={[]} onCambio={() => setDetalle(null)} /></div>
        </Dialogo>
      )}
    </div>
  )
}
