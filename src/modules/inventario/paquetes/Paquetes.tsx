import { useCallback, useEffect, useState } from 'react'
import { cn } from '../../../lib/utils'
import { toast } from '../../../store/toastStore'
import { formatearPesos } from '../../../lib/dinero'
import { useEdicion } from '../../../lib/permisos'
import { useNavigationStore } from '../../../store/navigationStore'
import { usePosStore } from '../../../store/posStore'
import { colorAgenda } from '../../../lib/agenda/servicios'
import { REGLA_FALTA_TEXTO, clientesDelPaquete, guardarPaquete, listarPaquetes, type ClienteConPaquete, type Paquete, type ReglaFalta } from '../../../lib/agenda/paquetes'
import { Boton, cabeceraTabla, campo, etiqueta, panel } from '../../../components/ui/kit'
import { ModalPaquete, datosDe } from './ModalPaquete'

// Inventario → Paquetes (39c, Paquetes.dc.html): la lista, el editor rápido, los clientes con ese
// paquete (activos / por vencer / todos) con sus acciones y cómo se ve en el turno.

const $ = (c: number) => formatearPesos(c, { sinCentavosSiCero: true })
const fecha = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '—')
const VENCE = [{ v: 3, t: '3 meses después de la compra' }, { v: 6, t: '6 meses después de la compra' }, { v: 12, t: '1 año después de la compra' }, { v: 0, t: 'No vence' }]
const CADA = [{ v: 2, t: '2 semanas' }, { v: 3, t: '3 semanas' }, { v: 4, t: '4 semanas' }, { v: 6, t: '6 semanas' }, { v: 0, t: 'Libre' }]
const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']

export const Paquetes = ({ nuevo, onNuevoAbierto }: { nuevo: boolean; onNuevoAbierto: () => void }) => {
  const ed = useEdicion('inventario')
  const [lista, setLista] = useState<Paquete[]>([])
  const [sel, setSel] = useState<number | null>(null)
  const [modal, setModal] = useState<{ paquete: Paquete | null } | null>(null)
  const [clientes, setClientes] = useState<ClienteConPaquete[]>([])
  const [filtro, setFiltro] = useState<'activos' | 'vencer' | 'todos'>('activos')

  const cargar = useCallback(async () => {
    const l = await listarPaquetes()
    setLista(l)
    setSel(s => (s !== null && l.some(p => p.id === s) ? s : l[0]?.id ?? null))
  }, [])
  useEffect(() => { void cargar().catch(e => { console.error('paquetes', e); toast.error('No se pudieron leer los paquetes') }) }, [cargar])
  useEffect(() => { if (nuevo) { setModal({ paquete: null }); onNuevoAbierto() } }, [nuevo, onNuevoAbierto])
  const p = lista.find(x => x.id === sel) ?? null
  useEffect(() => { if (p) clientesDelPaquete(p.id).then(setClientes).catch(() => setClientes([])); else setClientes([]) }, [p?.id, p?.vendidos]) // eslint-disable-line react-hooks/exhaustive-deps

  const rapido = async (cambio: Partial<{ venceMeses: number | null; frecuenciaSemanas: number | null; reglaFalta: ReglaFalta; cantidad: number }>) => {
    if (!p) return
    const d = datosDe(p)
    if (cambio.cantidad && d.lineas.length === 1) d.lineas = [{ ...d.lineas[0], cantidad: cambio.cantidad }]
    try { await guardarPaquete({ ...d, ...('venceMeses' in cambio ? { venceMeses: cambio.venceMeses ?? null } : {}), ...('frecuenciaSemanas' in cambio ? { frecuenciaSemanas: cambio.frecuenciaSemanas ?? null } : {}), ...(cambio.reglaFalta ? { reglaFalta: cambio.reglaFalta } : {}) }, p.id); await cargar(); toast.success('Paquete guardado') }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar') }
  }
  const hoy = new Date().toISOString().slice(0, 10)
  const en45 = new Date(Date.now() + 45 * 86400000).toISOString().slice(0, 10)
  const visibles = clientes.filter(c => filtro === 'todos' || (filtro === 'activos' ? c.estado === 'activo' : c.estado === 'activo' && !!c.venceEn && c.venceEn <= en45))
  const ofrecerOtro = async (c: ClienteConPaquete) => {
    if (!p) return
    const pos = usePosStore.getState()
    await pos.setCliente({ id: c.clienteId, nombre: c.cliente })
    await pos.agregarProducto(p.productoId, 'paquete')
    useNavigationStore.getState().setModule('punto-venta')
  }
  const accion = (c: ClienteConPaquete) => {
    if (c.estado !== 'activo') return { t: 'Ofrecer otro', f: () => void ofrecerOtro(c) }
    if (!c.proximoTurno) return { t: 'Darle turno', f: () => useNavigationStore.getState().pedir({ modulo: 'agenda', seccion: 'turno', id: c.clienteId, nombre: c.cliente }) }
    return { t: 'Ver ficha', f: () => useNavigationStore.getState().pedir({ modulo: 'clientes', seccion: 'ficha', id: c.clienteId }) }
  }
  const ejemplo = clientes.find(c => c.estado === 'activo')

  return (
    <div className="flex flex-wrap items-start gap-4">
      <section aria-label="Paquetes" className="flex min-w-0 flex-[1_1_300px] flex-col gap-3">
        {lista.length === 0 && <div className={cn(panel, 'p-5 text-[13px] text-texto-3')}>Todavía no hay paquetes. Tocá «Nuevo paquete» para armar el primero (por ejemplo, 6 sesiones de depilación láser con 15 % de descuento).</div>}
        {lista.map(x => {
          const on = x.id === sel
          return (
            <button key={x.id} type="button" onClick={() => setSel(x.id)} aria-pressed={on}
              className={cn('flex w-full flex-col gap-1 rounded-panel px-4 py-3.5 text-left', on ? 'border-2 border-acento bg-acento-suave/40' : 'border border-borde bg-superficie hover:border-borde-fuerte', !x.activo && 'opacity-60')}>
              <span className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: colorAgenda(x.lineas[0]?.color).punto }} /><strong className="truncate text-seccion font-semibold">{x.nombre}</strong></span>
                <span className="font-mono text-[15px] font-semibold">{$(x.precio)}</span>
              </span>
              <span className="text-[12px] text-texto-2">{x.venceMeses ? `Vence ${VENCE.find(v => v.v === x.venceMeses)?.t.replace(' después de la compra', '') ?? `${x.venceMeses} meses`}` : 'No vence'} · {x.frecuenciaSemanas ? `cada ${x.frecuenciaSemanas} semanas` : 'cada cuanto quiera'}{!x.activo ? ' · no se vende' : ''}</span>
              <span className="flex justify-between text-[12px]"><span className="text-ok">Ahorra {x.suelto ? Math.round(((x.suelto - x.precio) / x.suelto) * 100) : 0} %</span><span className="text-texto-3">{x.activos} cliente{x.activos === 1 ? '' : 's'} activo{x.activos === 1 ? '' : 's'}</span></span>
            </button>
          )
        })}
      </section>

      {p && (
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-4">
          <section aria-label="Editar paquete" className={cn(panel, 'flex flex-col gap-3 px-5 py-4')}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-etiqueta uppercase text-texto-3">Editar paquete</span>
              <Boton className="h-8 px-3 text-[12px]" onClick={() => setModal({ paquete: p })} {...ed}>Editar todo</Boton>
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              <label className={etiqueta}>Servicio
                <select value={p.lineas[0]?.servicioId ?? ''} disabled className={campo}>
                  <option>{p.lineas.length > 1 ? `Combinado: ${p.lineas.map(l => l.nombre).join(' + ')}` : p.lineas[0]?.nombre}</option>
                </select>
              </label>
              <label className={etiqueta}>Cantidad de sesiones
                <select value={p.lineas.length === 1 ? p.lineas[0].cantidad : p.sesiones} disabled={p.lineas.length > 1 || 'disabled' in ed} onChange={e => void rapido({ cantidad: Number(e.target.value) })} className={campo}>
                  {[...new Set([3, 4, 5, 6, 8, 10, 12, p.sesiones])].sort((a, b) => a - b).map(n => <option key={n} value={n}>{n} sesiones</option>)}
                </select>
              </label>
              <label className={etiqueta}>Vence
                <select value={p.venceMeses ?? 0} disabled={'disabled' in ed} onChange={e => void rapido({ venceMeses: Number(e.target.value) || null })} className={campo}>
                  {VENCE.map(v => <option key={v.v} value={v.v}>{v.t}</option>)}
                </select>
              </label>
              <label className={etiqueta}>Precio del paquete
                <input value={$(p.precio)} readOnly className={cn(campo, 'font-mono')} title="Se cambia con «Editar todo»" />
              </label>
              <label className={etiqueta}>Si falta sin avisar
                <select value={p.reglaFalta} disabled={'disabled' in ed} onChange={e => void rapido({ reglaFalta: e.target.value as ReglaFalta })} className={campo}>
                  {(Object.keys(REGLA_FALTA_TEXTO) as ReglaFalta[]).map(k => <option key={k} value={k}>{REGLA_FALTA_TEXTO[k]}</option>)}
                </select>
              </label>
              <label className={etiqueta}>Sesiones cada
                <select value={p.frecuenciaSemanas ?? 0} disabled={'disabled' in ed} onChange={e => void rapido({ frecuenciaSemanas: Number(e.target.value) || null })} className={campo}>
                  {CADA.map(v => <option key={v.v} value={v.v}>{v.t}</option>)}
                </select>
              </label>
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-1 rounded-control bg-fondo px-3 py-2 text-[13px] text-texto-2">
              <span>Suelto: <strong className="font-mono text-texto">{$(p.suelto)}</strong>{p.lineas.length === 1 ? ` (${p.lineas[0].cantidad} × ${$(p.lineas[0].precioUnit)})` : ''}</span>
              <span>Paquete: <strong className="font-mono text-texto">{$(p.precio)}</strong></span>
              <span>Cada sesión sale <strong className="font-mono text-texto">{$(p.valorSesion)}</strong></span>
              <span className="text-ok">El cliente ahorra {$(Math.max(0, p.suelto - p.precio))}</span>
            </div>
            <p className="text-[12px] text-texto-3">Se vende en el punto de venta como cualquier producto. Al cobrar, Velora le crea al cliente las sesiones y la fecha de vencimiento. La comisión del profesional se calcula sobre el valor de cada sesión, cuando la hace. Los cambios valen para las ventas nuevas.</p>
          </section>

          <section aria-label="Paquetes vendidos" className={cn(panel, 'flex flex-col overflow-hidden')}>
            <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5">
              <h2 className="text-[15px] font-semibold">Clientes con este paquete</h2>
              <label className="flex items-center gap-2 text-[12px] text-texto-2">Mostrar
                <select value={filtro} onChange={e => setFiltro(e.target.value as typeof filtro)} className="h-8 rounded-control border border-borde-fuerte bg-superficie px-2 text-[13px] text-texto">
                  <option value="activos">Activos</option><option value="vencer">Por vencer</option><option value="todos">Todos</option>
                </select>
              </label>
            </div>
            <table className="w-full border-collapse text-[13px] tabular-nums">
              <thead><tr className={cabeceraTabla}>
                <th className="px-5 py-2.5 font-normal">Cliente</th><th className="px-2 py-2.5 font-normal">Sesiones</th><th className="px-2 py-2.5 font-normal">Vence</th><th className="px-2 py-2.5 font-normal">Próximo turno</th><th className="px-5 py-2.5" />
              </tr></thead>
              <tbody>
                {visibles.length === 0 && <tr><td colSpan={5} className="px-5 py-6 text-center text-texto-3">{clientes.length ? 'Nadie con este filtro.' : 'Todavía nadie lo compró.'}</td></tr>}
                {visibles.map(c => {
                  const a = accion(c)
                  const pct = c.sesiones ? (c.usadas / c.sesiones) * 100 : 0
                  const porVencer = c.estado === 'activo' && !!c.venceEn && c.venceEn <= en45 && c.venceEn >= hoy
                  return (
                    <tr key={c.id} className="border-t border-borde">
                      <th scope="row" className="px-5 py-2.5 text-left font-medium">{c.cliente}</th>
                      <td className="px-2 py-2.5"><span className="flex items-center gap-2"><span className="h-1.5 w-20 rounded-full bg-superficie-suave"><span className="block h-1.5 rounded-full" style={{ width: `${pct}%`, background: c.usadas >= c.sesiones ? undefined : colorAgenda(p.lineas[0]?.color).punto }} /></span><span className="text-texto-2">{c.usadas} de {c.sesiones} usadas</span></span></td>
                      <td className={cn('px-2 py-2.5', porVencer ? 'text-acento-texto' : 'text-texto-2')}>{c.estado === 'vencido' ? `Venció el ${fecha(c.venceEn)}` : fecha(c.venceEn)}{porVencer ? ` · en ${Math.round((Date.parse(c.venceEn!) - Date.parse(hoy)) / 86400000)} días` : ''}</td>
                      <td className="px-2 py-2.5 text-texto-2">{c.estado === 'terminado' ? 'Terminó el paquete' : c.proximoTurno ? `${DIAS[new Date(c.proximoTurno).getDay()]} ${new Date(c.proximoTurno).getDate()}/${new Date(c.proximoTurno).getMonth() + 1} · ${c.proximoTurno.slice(11, 16)}` : 'Sin turno'}</td>
                      <td className="px-5 py-2.5 text-right"><Boton className="h-8 px-3 text-[12px]" onClick={a.f}>{a.t}</Boton></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </section>

          <section aria-label="En el turno" className={cn(panel, 'flex flex-wrap items-center justify-between gap-3 border-ok/30 px-5 py-4')}>
            <div className="min-w-0">
              <div className="font-mono text-etiqueta uppercase text-texto-3">Así se ve en el turno</div>
              <div className="mt-1 text-seccion font-semibold">{ejemplo ? ejemplo.cliente : 'Un cliente'} · {p.lineas[0]?.nombre}</div>
              <div className="text-[13px] text-ok">Usa una sesión de su paquete: le quedan {ejemplo ? ejemplo.sesiones - ejemplo.usadas : p.sesiones} de {ejemplo?.sesiones ?? p.sesiones}{ejemplo?.venceEn ? ` · vence ${fecha(ejemplo.venceEn)}` : ''}</div>
            </div>
            <div className="text-right"><span className="text-[12px] text-texto-2">A cobrar</span> <strong className="font-mono text-[18px]">$ 0</strong></div>
          </section>
        </div>
      )}

      {modal && <ModalPaquete paquete={modal.paquete} onCerrar={() => setModal(null)} onGuardado={id => { setModal(null); void cargar().then(() => setSel(id)) }} />}
    </div>
  )
}
