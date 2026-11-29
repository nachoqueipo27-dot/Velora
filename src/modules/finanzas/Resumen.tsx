import { useEffect, useState } from 'react'
import { sesionesPendientes } from '../../lib/agenda/paquetes'
import { cn } from '../../lib/utils'
import { formatearPesos } from '../../lib/dinero'
import { vencida, type PorCobrar, type PorPagar } from '../../lib/finanzas/deudas'
import type { Cuenta } from '../../lib/finanzas/cuentas'
import type { Linea, ResumenFinanzas } from '../../lib/finanzas/resumen'
import {
  etiquetaCasa, inflacionDesde, nombreDelMes, promedioCotizacion, type Conversor, type DatosConversion,
} from '../../lib/finanzas/conversion'
import { aCentavos } from '../../lib/dinero'
import { rangoDelMes } from '../../lib/finanzas/resumen'
import { AYUDA_SOLO_VER, usePermiso } from '../../lib/permisos'
import { DialogoCobrar, DialogoPagar } from '../../components/finanzas/Dialogos'
import { DialogoAjustar, DialogoNuevaDeuda, DialogoTransferir } from './DialogosFinanzas'
import type { DatosFinanzas } from './index'
import { PronosticoCaja } from './PronosticoCaja'
import { AlertaReposicion, PosiblesFugas } from './AvisosFinanzas'

type Tarjeta = 'ventas' | 'comisiones' | 'gastos' | 'resultado'
const fecha = (iso: string | null) => (iso ? iso.split('-').reverse().join('/') : 'Sin vencimiento')
const etiquetaChica = 'font-mono text-etiqueta uppercase text-texto-3'
const panel = 'rounded-panel border border-borde bg-superficie p-[18px]'

/** Cómo se llegó al número en Real o en USD (va al final de "Por qué este número"). */
function lineasDelAjuste(cv: Conversor, d: DatosConversion | null, mes: string, nominal: ResumenFinanzas | null, tarjeta: Tarjeta): Linea[] {
  if (cv.lente === 'nominal' || !d || !nominal) return []
  const sinAjustar = { concepto: 'Sin ajustar (pesos de cada día)', monto: 0, texto: formatearPesos(nominal[tarjeta]) }
  if (cv.lente === 'real') {
    const pct = (inflacionDesde(d, mes) * 100).toFixed(1).replace('.', ',')
    return [sinAjustar, { concepto: `Inflación de ${nombreDelMes(mes)} a ${nombreDelMes(cv.ultimoIpc ?? mes)}`, monto: 0, texto: `${pct}% (IPC del INDEC)` }]
  }
  const { desde, hasta } = rangoDelMes(mes)
  const prom = promedioCotizacion(d, cv.casa, desde, hasta)
  return [
    sinAjustar,
    { concepto: 'Cotización usada', monto: 0, texto: `${etiquetaCasa(cv.casa)} del día de cada movimiento` },
    ...(prom ? [{ concepto: 'Promedio del mes', monto: 0, texto: formatearPesos(aCentavos(prom)) }] : []),
  ]
}

/** Pestaña Resumen: las 4 tarjetas, "Por qué este número", cuentas y por cobrar / por pagar. */
/** 39c, dato informativo: sesiones de paquetes ya cobradas que el cliente todavía no usó (un pasivo). */
const SesionesPendientes = () => {
  const [d, setD] = useState<{ sesiones: number; monto: number } | null>(null)
  useEffect(() => { sesionesPendientes().then(setD).catch(() => setD(null)) }, [])
  if (!d || !d.sesiones) return null
  return (
    <div className={cn(panel, 'flex flex-wrap items-baseline justify-between gap-2 px-4 py-3 text-[13px]')}>
      <span><strong className="font-semibold">Sesiones vendidas pendientes de usar:</strong> {d.sesiones} {d.sesiones === 1 ? 'sesión' : 'sesiones'} de paquetes</span>
      <span className="font-mono font-semibold">{formatearPesos(d.monto)}</span>
      <span className="w-full text-[12px] text-texto-3">Ya se cobraron y el cliente todavía no las usó (según el valor de cada sesión). Es informativo: no cambia el resultado.</span>
    </div>
  )
}

export const Resumen = ({ datos, conversor: cv, datosConv, mes, puedeEditar, onCambio }: {
  datos: DatosFinanzas; conversor: Conversor; datosConv: DatosConversion | null; mes: string; puedeEditar: boolean; onCambio: () => void
}) => {
  const { resumen: r, cuentas, deudas } = datos
  const [tarjeta, setTarjeta] = useState<Tarjeta>('resultado')
  // Quincena del pronóstico elegida: "Por qué este número" muestra la suya en vez de la tarjeta.
  const [quincena, setQuincena] = useState<number | null>(null)
  const elegirTarjeta = (t: Tarjeta) => { setTarjeta(t); setQuincena(null) }
  const [transferir, setTransferir] = useState<number | null>(null)
  const [ajustar, setAjustar] = useState<Cuenta | null>(null)
  const [cobrar, setCobrar] = useState<PorCobrar | null>(null)
  const [pagar, setPagar] = useState<PorPagar | null>(null)
  const [nuevaDeuda, setNuevaDeuda] = useState<'cobrar' | 'pagar' | null>(null)
  const puedeCobrar = usePermiso('caja-diaria') === 'editar'
  const listo = (cerrar: () => void) => () => { cerrar(); onCambio() }

  if (!r) return <div className="p-8 text-center text-texto-3">Cargando…</div>

  // Multi-local (3.9.0): cada tarjeta con su comparación con el mes anterior (con 1 PC no se agrega).
  const ant = datos.anterior
  const vs = (hoy: number, antes: number | undefined) => {
    if (antes === undefined || antes === 0) return ''
    const p = Math.round(((hoy - antes) / Math.abs(antes)) * 100)
    return ` · ${p > 0 ? '+' : ''}${p}% vs. mes anterior`
  }
  const tarjetas: { id: Tarjeta; label: string; valor: number; nota: string; clase?: string }[] = [
    { id: 'ventas', label: 'VENDISTE', valor: r.ventas, nota: `Te quedan ${cv.formatear(r.ventas - r.comisiones)} después de comisiones${vs(r.ventas, ant?.ventas)}` },
    { id: 'comisiones', label: 'COMISIONES DE COBRO', valor: r.comisiones, nota: `Mercado Pago y tarjetas${vs(r.comisiones, ant?.comisiones)}` },
    { id: 'gastos', label: 'GASTOS DEL MES', valor: r.gastos,
      nota: `${r.gastosGenerales ? `Aparte: ${cv.formatear(r.gastosGenerales)} de gastos generales` : 'Alquiler, sueldos, proveedores'}${vs(r.gastos, ant?.gastos)}` },
    { id: 'resultado', label: 'RESULTADO', valor: r.resultado, nota: `Lo que te quedó en el mes${vs(r.resultado, ant?.resultado)}`, clase: r.resultado >= 0 ? 'text-ok' : 'text-error' },
  ]
  const q = quincena !== null && datos.pronostico?.suficiente ? datos.pronostico.quincenas[quincena] ?? null : null
  const porque: Linea[] = [...r.porque[tarjeta], ...lineasDelAjuste(cv, datosConv, mes, datos.nominal, tarjeta)]
  const totalDisponible = cuentas.reduce((s, c) => s + c.saldo, 0)
  const btnChico = 'h-7 rounded-pastilla border border-borde-fuerte px-2.5 text-[12px] hover:bg-superficie-suave disabled:opacity-40'
  const titulo = (puede: boolean) => (puede ? undefined : AYUDA_SOLO_VER)

  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {tarjetas.map(t => (
          <button key={t.id} type="button" onClick={() => elegirTarjeta(t.id)} aria-pressed={quincena === null && tarjeta === t.id}
            className={cn('rounded-tarjeta border bg-superficie p-4 text-left transition-colors', quincena === null && tarjeta === t.id ? 'border-texto' : 'border-borde hover:border-borde-fuerte')}>
            <div className="font-mono text-etiqueta text-texto-3">{t.label}</div>
            <div className={cn('mt-2 text-[28px] font-semibold tracking-[-0.02em] tabular-nums', t.clase)}>{cv.formatear(t.valor)}</div>
            <div className="mt-1 text-[12px] text-texto-2">{t.nota}</div>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-[999_1_540px] flex-col gap-4">
          <PronosticoCaja p={datos.pronostico} elegida={quincena} onElegir={setQuincena} />
          <SesionesPendientes />
          <AlertaReposicion alertas={datos.alertas} onCambio={onCambio} />

          {/* Por cobrar / Por pagar */}
          <div className="grid gap-4 lg:grid-cols-2">
            {deudas && ([
              ['cobrar', 'POR COBRAR', deudas.cobrar, 'Nadie te debe nada.'] as const,
              ['pagar', 'POR PAGAR', deudas.pagar, 'No debés nada.'] as const,
            ]).map(([tipo, label, d, vacio]) => (
              <section key={tipo} className={cn(panel, 'flex flex-col gap-2')}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className={etiquetaChica}>{label}</span>
                  <button type="button" onClick={() => setNuevaDeuda(tipo)} disabled={!puedeEditar} title={titulo(puedeEditar)}
                    className="text-[12px] text-texto-2 underline-offset-2 hover:text-texto hover:underline disabled:opacity-40">+ Cargar a mano</button>
                </div>
                <div className="flex items-baseline gap-3">
                  <span className="text-[22px] font-semibold tabular-nums">{formatearPesos(d.total)}</span>
                  {d.vencidas > 0 && <span className="rounded-pastilla bg-alerta-suave px-2.5 py-0.5 text-[12px] font-medium text-alerta">{d.vencidas} vencida{d.vencidas === 1 ? '' : 's'}</span>}
                  {d.cantidad > d.proximas.length && <span className="text-[12px] text-texto-3">{d.cantidad} en total</span>}
                </div>
                {d.proximas.length === 0 ? <p className="text-texto-2">{vacio}</p> : d.proximas.map(x => {
                  const nombre = 'clienteNombre' in x ? x.clienteNombre : x.proveedorNombre
                  return (
                    <div key={x.id} className="flex items-center justify-between gap-3 border-t border-borde pt-2">
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{nombre}</span>
                        <span className={cn('text-[12px]', vencida(x.vencimiento) ? 'text-error' : 'text-texto-2')}>
                          {x.descripcion ? `${x.descripcion} · ` : ''}{vencida(x.vencimiento) ? 'venció el ' : 'vence '}{fecha(x.vencimiento)}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        <span className="font-semibold tabular-nums">{formatearPesos(x.saldo)}</span>
                        {tipo === 'cobrar'
                          ? <button type="button" className={btnChico} disabled={!puedeCobrar} title={titulo(puedeCobrar)} onClick={() => setCobrar(x as PorCobrar)}>Cobrar</button>
                          : <button type="button" className={btnChico} disabled={!puedeEditar} title={titulo(puedeEditar)} onClick={() => setPagar(x as PorPagar)}>Pagar</button>}
                      </span>
                    </div>
                  )
                })}
              </section>
            ))}
          </div>
        </div>

        <aside className="flex min-w-0 max-w-[400px] flex-[1_1_320px] flex-col gap-3">
          <div className={panel}>
            {q ? (
              <>
                <div className={etiquetaChica}>Por qué este número · pronóstico {q.etiqueta === 'Hoy' ? 'de hoy' : `al ${q.hasta.slice(8, 10)}/${q.hasta.slice(5, 7)}`}</div>
                <div className="mt-2.5 flex flex-col">
                  {q.detalle.map((y, i) => (
                    <div key={`${y.concepto}-${i}`} className={cn('flex justify-between gap-3 border-t border-borde py-2.5 text-[13px]', i === q.detalle.length - 1 && 'font-semibold')}>
                      <span className="text-texto-2">{y.concepto}</span>
                      <span className={cn('text-right font-medium tabular-nums', y.monto < 0 && 'text-error')}>{formatearPesos(y.monto)}</span>
                    </div>
                  ))}
                  {q.etiqueta !== 'Hoy' && (
                    <div className="flex justify-between gap-3 border-t border-borde py-2.5 text-[13px]">
                      <span className="text-texto-2">Rango (ventas −15% / +15%)</span>
                      <span className="text-right tabular-nums">{formatearPesos(q.pesimista)} a {formatearPesos(q.optimista)}</span>
                    </div>
                  )}
                </div>
              </>
            ) : (<>
            <div className={etiquetaChica}>Por qué este número · {tarjetas.find(t => t.id === tarjeta)?.label.toLowerCase()}</div>
            <div className="mt-2.5 flex flex-col">
              {porque.length === 0 ? <p className="border-t border-borde py-2.5 text-[13px] text-texto-2">Sin movimientos en el mes.</p> : porque.map((y, i) => (
                <div key={`${y.concepto}-${i}`} className="flex justify-between gap-3 border-t border-borde py-2.5 text-[13px]">
                  <span className="text-texto-2">{y.concepto}</span>
                  <span className="text-right font-medium tabular-nums">{y.texto ?? (y.monto === 0 && y.concepto.startsWith('Sin') ? '' : cv.formatear(y.monto))}</span>
                </div>
              ))}
            </div>
            </>)}
          </div>

          <div className={panel}>
            <div className="flex items-baseline justify-between">
              <span className={etiquetaChica}>Cuentas</span>
              <span className="text-[13px] text-texto-2">Total disponible <strong className="text-texto tabular-nums">{formatearPesos(totalDisponible)}</strong></span>
            </div>
            {cuentas.map(c => (
              <div key={c.id} className="mt-1 flex items-center justify-between gap-2 border-t border-borde py-2.5">
                <span className="min-w-0 truncate">{c.nombre}</span>
                <span className="flex items-center gap-1.5">
                  <span className={cn('font-medium tabular-nums', c.saldo < 0 && 'text-error')}>{formatearPesos(c.saldo)}</span>
                  <button type="button" className={btnChico} disabled={!puedeEditar || cuentas.length < 2} title={titulo(puedeEditar)} onClick={() => setTransferir(c.id)}>Transferir</button>
                  <button type="button" className={btnChico} disabled={!puedeEditar} title={titulo(puedeEditar)} onClick={() => setAjustar(c)}>Ajustar</button>
                </span>
              </div>
            ))}
          </div>
          <PosiblesFugas fugas={datos.fugas} onCambio={onCambio} />
        </aside>
      </div>

      {transferir !== null && <DialogoTransferir cuentas={cuentas} desde={transferir} onCerrar={() => setTransferir(null)} onListo={listo(() => setTransferir(null))} />}
      {ajustar && <DialogoAjustar cuenta={ajustar} onCerrar={() => setAjustar(null)} onListo={listo(() => setAjustar(null))} />}
      {cobrar && <DialogoCobrar deuda={cobrar} onCerrar={() => setCobrar(null)} onListo={listo(() => setCobrar(null))} />}
      {pagar && <DialogoPagar deuda={pagar} onCerrar={() => setPagar(null)} onListo={listo(() => setPagar(null))} />}
      {nuevaDeuda && <DialogoNuevaDeuda tipo={nuevaDeuda} onCerrar={() => setNuevaDeuda(null)} onListo={listo(() => setNuevaDeuda(null))} />}
    </>
  )
}
