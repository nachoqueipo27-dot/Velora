import { useCallback, useEffect, useState } from 'react'
import { cn } from '../../lib/utils'
import { toast } from '../../store/toastStore'
import { getDb } from '../../db'
import { formatearPesos } from '../../lib/dinero'
import { autorizar } from '../../lib/autorizacion'
import { ejecutarScript } from '../../lib/finanzas/sql'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { calcularMetricas, fechaLocal, serviciosDe, visitasDe, diasEntre, type MetricasClienta } from '../../lib/fidelidad/metricas'
import { movimientosDe, premiosUsadosDe, resumenClienta, type MovimientoFidelidad, type ResumenClienta } from '../../lib/fidelidad/clienta'
import { sqlAjusteManual, enPeriodoCumple } from '../../lib/fidelidad/cobro'
import { actualizarClientas } from '../../lib/fidelidad/metricas'
import { listarProgramas, textoPremio, type Programa } from '../../lib/fidelidad/programas'
import { Boton, Dialogo, campo, etiqueta, panel } from '../../components/ui/kit'
import type { Cliente } from '../../types/clientes'

// Ficha de la clienta → Fidelidad (Fidelidad.dc.html, vista "ficha"): los 6 números, su ritmo en
// una línea de tiempo, sus tarjetas, los movimientos de premios (con el ajuste a mano) y lo que se
// hizo, con las visitas importadas aclaradas.

const $ = (c: number) => formatearPesos(c, { sinCentavosSiCero: true })
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const MES3 = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`

const TIPO_MOV: Record<string, string> = {
  sello: 'Sello sumado', premio_usado: 'Premio usado', ajuste: 'Ajuste manual', vencimiento: 'Vencieron', inicial: 'Lo que ya había hecho', puntos: 'Puntos', nivel: 'Cambió de nivel',
}

export const FidelidadClienta = ({ cliente: c }: { cliente: Cliente }) => {
  const [m, setM] = useState<MetricasClienta | null>(null)
  const [r, setR] = useState<ResumenClienta | null>(null)
  const [visitas, setVisitas] = useState<{ fecha: string; importada: boolean }[]>([])
  const [servs, setServs] = useState<{ servicio: string; veces: number }[]>([])
  const [movs, setMovs] = useState<MovimientoFidelidad[]>([])
  const [usados, setUsados] = useState({ usos: 0, ahorro: 0 })
  const [cumples, setCumples] = useState<Programa[]>([])
  const [ajuste, setAjuste] = useState(false)
  const cargar = useCallback(() => {
    void (async () => {
      try {
        const [mm] = await calcularMetricas([c.id])
        setM(mm ?? null)
        setR(await resumenClienta(c.id))
        setVisitas(await visitasDe(c.id))
        setServs(await serviciosDe(c.id))
        setMovs(await movimientosDe(c.id))
        setUsados(await premiosUsadosDe(c.id))
        setCumples((await listarProgramas(true)).filter(p => p.tipo === 'cumple'))
      } catch (e) { console.error('fidelidad de la clienta', e); toast.error('No se pudo cargar la fidelidad') }
    })()
  }, [c.id])
  useEffect(() => { cargar() }, [cargar])

  const hoy = fechaLocal(new Date())
  const ult12 = visitas.slice(-12)
  const importadas = visitas.filter(v => v.importada).length
  const promedio = m && m.visitas ? Math.round(m.gastado / m.visitas) : 0
  const stats = [
    { t: 'Visitas', v: String(m?.visitas ?? 0), d: m?.primera ? `desde ${MESES[+m.primera.slice(5, 7) - 1]} ${m.primera.slice(0, 4)}` : 'todavía ninguna' },
    { t: 'Viene cada', v: m?.ritmo ? `${Math.round(m.ritmo)} días` : '—', d: 'su ritmo' },
    { t: 'Última visita', v: m?.ultima ? (diasEntre(m.ultima, hoy) <= 0 ? 'hoy' : `hace ${diasEntre(m.ultima, hoy)} días`) : '—', d: m?.ultima ? `${+m.ultima.slice(8, 10)} de ${MESES[+m.ultima.slice(5, 7) - 1]}` : '—' },
    { t: 'Gastó en total', v: $(m?.gastado ?? 0), d: 'servicios y productos' },
    { t: 'Por visita', v: $(promedio), d: 'promedio' },
    { t: 'Premios usados', v: String(usados.usos), d: `${$(usados.ahorro)} en regalos` },
  ]
  // Línea de tiempo: las últimas 12 visitas y la próxima esperada.
  const ini = ult12[0]?.fecha, fin = m?.proxima && ini ? m.proxima : ult12[ult12.length - 1]?.fecha
  const largo = ini && fin ? Math.max(1, diasEntre(ini, fin)) : 1
  const pos = (f: string) => `${4 + (diasEntre(ini!, f) / largo) * 92}%`
  const puntual = m?.ritmo && m.desvio !== null ? m.desvio <= m.ritmo / 4 : false
  const maxServ = Math.max(1, ...servs.map(s => s.veces))

  return (
    <div className="flex flex-col gap-4" data-ayuda="fidelidad-ficha">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {stats.map(s => (
          <div key={s.t} className={cn(panel, 'px-4 py-3')}>
            <div className="text-[12px] text-texto-2">{s.t}</div>
            <div className="mt-1 font-mono text-[20px] font-semibold tabular-nums">{s.v}</div>
            <div className="text-[12px] text-texto-3">{s.d}</div>
          </div>
        ))}
      </div>

      <section aria-label="Su ritmo" className={cn(panel, 'flex flex-col gap-3 px-5 py-4')}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[15px] font-semibold">Su ritmo</h2>
          <span className="text-[13px] text-texto-2">
            {m?.ritmo ? `${puntual ? 'Viene puntual' : 'Viene más o menos'}: cada ${Math.round(m.ritmo)} días, más o menos ${Math.round(m.desvio ?? 0)}` : 'Con 2 visitas o más se ve cada cuánto viene.'}
          </span>
        </div>
        {ult12.length > 0 && (
          <div className="relative h-10">
            <div className="absolute inset-x-[4%] top-1/2 h-px bg-borde-fuerte" />
            {ult12.map(v => (
              <span key={v.fecha} title={`${ddmm(v.fecha)}${v.importada ? ' · importada' : ''}`} style={{ left: pos(v.fecha) }}
                className={cn('absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full', v.importada ? 'bg-acento/50' : 'bg-acento')} />
            ))}
            {m?.proxima && <span title="Próxima visita esperada" style={{ left: pos(m.proxima) }} className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-dashed border-acento bg-superficie" />}
          </div>
        )}
        <div className="flex flex-wrap justify-between gap-2 text-[12.5px] text-texto-2">
          <span>{ini ? `${MES3[+ini.slice(5, 7) - 1]} ${ini.slice(0, 4)}` : ''}</span>
          {m?.proxima && <span>Próxima visita esperada: <strong className="font-semibold text-texto">alrededor del {+m.proxima.slice(8, 10)} de {MESES[+m.proxima.slice(5, 7) - 1]}</strong></span>}
        </div>
      </section>

      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-4">
          <section aria-label="Tarjetas" className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {r?.tarjetas.map(t => {
              const total = t.total ?? 0, listo = t.programa.tipo === 'sellos' && t.saldo >= total
              return (
                <div key={t.programa.id} className={cn(panel, 'flex flex-col gap-2 px-4 py-3', listo && 'border-ok/40')}>
                  <div className="flex items-center justify-between gap-2"><span className="text-[14px] font-semibold">{t.programa.nombre}</span><span className="text-[12px] text-texto-3">{t.programa.tipo === 'sellos' ? 'Sellos' : 'Puntos'}</span></div>
                  {t.programa.tipo === 'sellos' && (
                    <div className="flex flex-wrap gap-1.5">
                      {Array.from({ length: total }, (_, i) => <span key={i} className={cn('h-[22px] w-[22px] rounded-full', i < t.saldo ? 'bg-acento' : 'border-2 border-dashed border-borde-fuerte')} />)}
                      <span className="h-[22px] w-[22px] rounded-full border-2 border-ok bg-ok-suave" />
                    </div>
                  )}
                  <div className={cn('text-[13px]', listo ? 'font-semibold text-ok' : 'text-texto-2')}>
                    {t.programa.tipo === 'sellos'
                      ? (listo ? `¡Tiene el premio! ${textoPremio(t.programa)}` : `${Math.min(t.saldo, total)} de ${total}: le ${total - t.saldo === 1 ? 'falta 1' : `faltan ${total - t.saldo}`} para ${textoPremio(t.programa).toLowerCase()}`)
                      : `${t.saldo} puntos · ${textoPremio(t.programa)}`}
                  </div>
                </div>
              )
            })}
            {r?.nivel && (
              <div className={cn(panel, 'flex flex-col gap-2 px-4 py-3')}>
                <div className="flex items-center justify-between gap-2"><span className="text-[14px] font-semibold">Nivel</span><span className="text-[12px] text-texto-3">Nivel</span></div>
                <div className="text-[13px] font-semibold text-alerta">{r.nivel.nombre} · {m?.visitas12m ?? 0} visitas en 12 meses · {r.nivel.pct} % en {r.nivel.aplica === 'servicios' ? 'servicios' : 'todo'}</div>
              </div>
            )}
            {cumples.map(p => p.tipo === 'cumple' && (
              <div key={p.id} className={cn(panel, 'flex flex-col gap-2 px-4 py-3')}>
                <div className="flex items-center justify-between gap-2"><span className="text-[14px] font-semibold">{p.nombre}</span><span className="text-[12px] text-texto-3">Cumpleaños</span></div>
                <div className="text-[13px] text-acento-texto">
                  {!c.fechaNacimiento ? 'Sin fecha de cumpleaños: cargala en Editar.' : `Cumple el ${+c.fechaNacimiento.slice(8, 10)} de ${MESES[+c.fechaNacimiento.slice(5, 7) - 1]}: ${textoPremio(p).toLowerCase()}${enPeriodoCumple(c.fechaNacimiento, p.config.vale, hoy) ? ' disponible ' + (p.config.vale === 'mes' ? 'todo el mes' : 'esta semana') : ''}`}
                </div>
              </div>
            ))}
            {r && !r.tarjetas.length && !r.nivel && !cumples.length && <p className={cn(panel, 'px-4 py-3 text-[13px] text-texto-3')}>No hay premios activos. Se crean en Configuración → Fidelidad.</p>}
          </section>

          <section aria-label="Movimientos de premios" className={cn(panel, 'flex flex-col px-5 py-4')}>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[15px] font-semibold">Movimientos de premios</h2>
              {!!r?.tarjetas.length && <Boton className="h-8 text-[12.5px]" onClick={() => setAjuste(true)}>Ajustar sellos (con PIN)</Boton>}
            </div>
            {movs.length === 0 && <p className="border-t border-borde py-3 text-[13px] text-texto-3">Todavía no hay movimientos.</p>}
            {movs.map(x => (
              <div key={x.id} className="grid grid-cols-[52px_minmax(0,1fr)_auto] items-center gap-3 border-t border-borde py-2 text-[13px]">
                <span className="font-mono text-[12px] text-texto-3">{ddmm(x.fecha)}</span>
                <span className="min-w-0 truncate">{x.tipo === 'puntos' ? (x.cantidad > 0 ? 'Puntos sumados' : 'Puntos canjeados') : TIPO_MOV[x.tipo] ?? x.tipo}
                  <span className="text-texto-2"> · {x.tipo === 'nivel' ? x.motivo : x.tipo === 'ajuste' ? `${x.usuario ?? ''} · "${x.motivo ?? ''}"` : x.servicio ? `${x.servicio}${x.profesional ? ` con ${x.profesional.split(' ')[0]}` : ''}` : (x.motivo ?? x.programa)}</span>
                </span>
                <span className={cn('font-mono font-medium', x.tipo === 'nivel' ? 'text-alerta' : x.cantidad > 0 ? 'text-ok' : 'text-acento-texto')}>{x.cantidad > 0 ? `+${x.cantidad}` : `−${-x.cantidad}`}</span>
              </div>
            ))}
          </section>
        </div>

        <section aria-label="Lo que se hizo" className={cn(panel, 'flex min-w-0 max-w-[420px] flex-[1_1_320px] flex-col gap-2.5 px-5 py-4')}>
          <h2 className="text-[15px] font-semibold">Lo que se hizo</h2>
          {servs.length === 0 && <p className="text-[13px] text-texto-3">Todavía ningún servicio.</p>}
          {servs.map(s => (
            <div key={s.servicio} className="flex flex-col gap-1">
              <div className="flex justify-between text-[13px]"><span>{s.servicio}</span><span className="font-mono text-texto-2">{s.veces}</span></div>
              <div className="h-1.5 rounded-full bg-superficie-suave"><div className="h-1.5 rounded-full bg-acento" style={{ width: `${Math.round((s.veces / maxServ) * 100)}%` }} /></div>
            </div>
          ))}
          {importadas > 0 && <div className="mt-1 text-[12.5px] text-texto-3">Incluye {importadas} visita{importadas === 1 ? '' : 's'} importada{importadas === 1 ? '' : 's'} del Excel.</div>}
        </section>
      </div>

      <AjusteManual abierto={ajuste} cliente={c} tarjetas={r?.tarjetas.map(t => t.programa) ?? []} onCerrar={() => setAjuste(false)} onListo={() => { setAjuste(false); cargar() }} />
    </div>
  )
}

/** Ajuste a mano de los sellos o puntos: con motivo obligatorio y la autorización de un superior. */
const AjusteManual = ({ abierto, cliente, tarjetas, onCerrar, onListo }: { abierto: boolean; cliente: Cliente; tarjetas: Programa[]; onCerrar: () => void; onListo: () => void }) => {
  const [programa, setPrograma] = useState<number>(0)
  const [cantidad, setCantidad] = useState('1')
  const [motivo, setMotivo] = useState('')
  useEffect(() => { if (abierto) { setPrograma(tarjetas[0]?.id ?? 0); setCantidad('1'); setMotivo('') } }, [abierto]) // eslint-disable-line react-hooks/exhaustive-deps
  const n = Math.round(Number(cantidad.replace(',', '.')) || 0)
  const guardar = async () => {
    if (!programa) return
    if (!motivo.trim()) { toast.error('Escribí el motivo del ajuste.'); return }
    if (!n) { toast.error('El ajuste tiene que sumar o restar algo.'); return }
    const p = tarjetas.find(t => t.id === programa)
    const ok = await autorizar({ accion: 'configurar_fidelidad', titulo: `Ajustar ${p?.tipo === 'puntos' ? 'los puntos' : 'los sellos'} de ${cliente.nombre}`, resumen: [p?.nombre ?? 'Premio', n > 0 ? `+${n}` : String(n)] })
    if (!ok) return
    try {
      const usuario = useAuthGlobalStore.getState().usuario?.nombre ?? ok.autorizo
      await ejecutarScript(await getDb(), [sqlAjusteManual({ programaId: programa, clienteId: cliente.id, cantidad: n, motivo: `${motivo.trim()}${ok.autorizo !== usuario ? ` (autorizó ${ok.autorizo})` : ''}`, usuario, ahora: new Date().toISOString() })])
      await actualizarClientas([cliente.id])
      toast.success('Ajuste guardado')
      onListo()
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar el ajuste') }
  }
  return (
    <Dialogo abierto={abierto} titulo="Ajustar sellos o puntos" onCerrar={onCerrar}
      acciones={<><Boton onClick={onCerrar}>Cancelar</Boton><Boton principal onClick={() => void guardar()}>Guardar ajuste</Boton></>}>
      <div className="flex flex-col gap-3">
        <label className={etiqueta}>Premio
          <select value={programa} onChange={e => setPrograma(Number(e.target.value))} className={campo}>
            {tarjetas.map(t => <option key={t.id} value={t.id}>{t.nombre}</option>)}
          </select>
        </label>
        <label className={etiqueta}>Cuántos (con − para restar)
          <input value={cantidad} onChange={e => setCantidad(e.target.value)} inputMode="numeric" className={cn(campo, 'font-mono')} />
        </label>
        <label className={etiqueta}>Motivo (obligatorio)
          <input value={motivo} onChange={e => setMotivo(e.target.value)} maxLength={160} placeholder="Por ejemplo: se olvidó de sumar el sello" className={campo} />
        </label>
        <p className="text-[12px] text-texto-3">Queda en los movimientos con quién lo hizo. Si tu rol no puede configurar premios, lo autoriza un superior con su PIN.</p>
      </div>
    </Dialogo>
  )
}
