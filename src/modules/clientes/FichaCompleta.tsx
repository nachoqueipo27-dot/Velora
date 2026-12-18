import { FacturaDeVenta } from '../punto-venta/FacturaDeVenta'
import { BotonComprobantesMesa } from '../punto-venta/ComprobantesMesa'
import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, Camera, ChevronDown, FileUp, ImagePlus, MessageCircle, MessageSquare, Pencil, Printer, Trash2, CalendarPlus } from 'lucide-react'
import { format } from 'date-fns'
import { es } from 'date-fns/locale'
import { cn } from '../../lib/utils'
import { toast } from '../../store/toastStore'
import { useClientesStore } from '../../store/clientesStore'
import { useNavigationStore } from '../../store/navigationStore'
import { formatearPesos } from '../../lib/dinero'
import { useEdicion, usePermiso } from '../../lib/permisos'
import { ModalDevolucion } from '../devoluciones/ModalDevolucion'
import { abrirWhatsApp, linkWhatsApp } from '../../lib/whatsapp'
import { aceptaAvisos, type Cliente } from '../../types/clientes'
import { fichaCliente, type EntradaHistorial } from '../../lib/clientes/resumen'
import { saldoDeCliente } from '../../lib/saldoClientes'
import { listarPorCobrar } from '../../lib/finanzas/deudas'
import { abrirConVisor, elegirArchivos, urlDeImagen } from '../../lib/adjuntos'
import {
  ETIQUETA_TEXTO, agregarFotoCamara, agregarFotos, cargarConsentimiento, consentimientosDe, diasAlCumple, fotosDeCliente, quitarFoto, type FotoCliente, guardarFichaTecnica,
  historialFichaTecnica, leerFichaCliente, puedoVerFichas, type Consentimiento, type EntradaFicha, type FichaClienteTurnos, type FichaTecnica,
} from '../../lib/clientes/fichaTurnos'
import { tokens } from '../../lib/tokens'
import { colorAgenda } from '../../lib/agenda/servicios'
import { reimprimirVenta, whatsappDeVenta } from '../../components/ticket/BotonesVenta'
import { DeudasCliente } from '../../components/finanzas/DeudasCliente'
import { SaldoFavorCliente } from '../../components/finanzas/SaldoFavorCliente'
import { TelefonoInvalido } from '../../components/whatsapp/TelefonoInvalido'
import { CamaraFoto } from '../../components/ui/CamaraFoto'
import { DialogoAviso } from '../../components/whatsapp/DialogoAviso'
import { mensajeDeSaldo } from '../../lib/whatsapp/mensajes'
import { useAvisoActivo } from '../../lib/whatsapp/plantillas'
import { alRegistrar, ultimoEnvio } from '../../lib/whatsapp/registro'
import { Boton, Dialogo, Pastilla, campo, etiqueta, panel } from '../../components/ui/kit'
import { PaquetesDelCliente } from '../inventario/paquetes/PaquetesDelCliente'
import { iniciales } from './ListadoClientes'
import { FidelidadClienta } from './FidelidadClienta'
import { useModulo } from '../../lib/modulos'

// Ficha del cliente (39c, FichaCliente.dc.html): cabecera con etiquetas automáticas y lo que
// prefiere, los 6 números, el próximo turno, el historial unificado de turnos y compras, la ficha
// técnica con historial, las fotos de antes y después, el consentimiento, los paquetes y el saldo.
// Conserva lo de antes: cuenta corriente, saldo a favor, notas, mensajes y "Acepta avisos".

const $ = (c: number) => formatearPesos(c, { sinCentavosSiCero: true })
const dia = (iso: string) => format(new Date(iso.length === 10 ? `${iso}T12:00:00` : iso), 'dd/MM/yyyy')
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

type Filtro = 'todo' | 'turnos' | 'compras' | 'faltas'

function cadaCuanto(d: number | null): string {
  if (!d) return '—'
  if (d < 14) return `${d} días`
  if (d < 70) return `${Math.round(d / 7)} semanas`
  return `${Math.round(d / 30)} meses`
}
function haceTxt(iso: string | null): string {
  if (!iso) return '—'
  const d = Math.round((Date.now() - Date.parse(`${iso.slice(0, 10)}T12:00:00`)) / 86400000)
  return d <= 0 ? 'Hoy' : d === 1 ? 'Ayer' : `Hace ${d} días`
}

/** Las entradas que ya tenía la ficha (OT, presupuestos, devoluciones y mensajes), para "Todo". */
const deOtros = (h: EntradaHistorial): EntradaFicha => ({
  clave: `o-${h.clave}`, tipo: 'compra', fecha: h.fecha,
  que: h.tipo === 'ot' ? `OT #${String(h.numero ?? '').padStart(4, '0')}` : h.tipo === 'presupuesto' ? `Presupuesto #${String(h.numero ?? '').padStart(4, '0')}` : h.tipo === 'devolucion' ? `Devolución #${String(h.numero ?? '').padStart(3, '0')}` : (h.detalle ?? 'Mensaje'),
  con: '—', monto: h.monto, estado: h.tipo === 'mensaje' ? 'Mensaje' : h.tipo === 'ot' ? 'OT' : h.tipo === 'presupuesto' ? 'Presupuesto' : 'Devolución',
  color: null, nota: null, extra: h.tipo === 'mensaje' ? '' : h.detalle ?? '', citaId: null,
})

const CHIP: Record<string, { fondo: string; texto: string }> = {
  'Vino': tokens.agenda.estados.llego, 'Compra': tokens.agenda.estados.confirmado, 'No vino': tokens.agenda.estados.no_vino,
  'Canceló': tokens.agenda.estados.reservado, 'Reservado': tokens.agenda.estados.reservado,
}

export const FichaCompleta = ({ cliente: c, onVolver, onEditar, onEliminado, onIrLog, onCambio }: {
  cliente: Cliente; onVolver: () => void; onEditar: () => void; onEliminado: () => void; onIrLog: () => void; onCambio: () => void
}) => {
  const ed = useEdicion('clientes')
  const { actualizarCliente, seleccionarCliente, eliminarCliente } = useClientesStore()
  const [f, setF] = useState<FichaClienteTurnos | null>(null)
  const [otros, setOtros] = useState<EntradaFicha[]>([])
  const [filtro, setFiltro] = useState<Filtro>('todo')
  // 42c: pestañas Historial y Fidelidad (Fidelidad.dc.html).
  const [elegida, setPestana] = useState<'historial' | 'fidelidad'>('historial')
  const conFidelidad = useModulo('fide'), conAgenda = useModulo('agenda') // 59
  const pestana = conFidelidad ? elegida : 'historial'
  const [abierta, setAbierta] = useState<string | null>(null)
  const [verFichas, setVerFichas] = useState(false)
  const [saldo, setSaldo] = useState(0)
  const [deuda, setDeuda] = useState(0)
  const [notas, setNotas] = useState(c.notas ?? '')
  const [recargar] = useState(0)
  const [borrar, setBorrar] = useState(false)
  const puedeDevolver = usePermiso('devoluciones') === 'editar'
  const [devolver, setDevolver] = useState<number | null>(null)

  const cargar = useCallback(() => {
    leerFichaCliente(c.id).then(setF).catch(e => { console.error('ficha', e); toast.error('No se pudo cargar la ficha') })
    fichaCliente(c.id).then(r => setOtros(r.historial.filter(h => h.tipo !== 'venta').map(deOtros))).catch(() => setOtros([]))
    saldoDeCliente(c.id).then(setSaldo).catch(() => setSaldo(0))
    listarPorCobrar({ clienteId: c.id }).then(d => setDeuda(d.reduce((a, x) => a + x.saldo, 0))).catch(() => setDeuda(0))
  }, [c.id])
  useEffect(() => { cargar(); setNotas(c.notas ?? ''); setBorrar(false) }, [cargar, c.notas, recargar])
  useEffect(() => { puedoVerFichas().then(setVerFichas).catch(() => setVerFichas(false)) }, [])

  const wa = linkWhatsApp(c.telefono, '')
  const desde = format(new Date(c.creadoEn), 'MMMM yyyy', { locale: es })
  const cumple = diasAlCumple(c.fechaNacimiento, new Date())
  const n = f?.numeros
  const lista = [...(f?.historial ?? []), ...(filtro === 'todo' ? otros : [])]
    .filter(h => filtro === 'todo' || (filtro === 'turnos' ? h.citaId !== null && h.tipo === 'turno' : filtro === 'compras' ? h.citaId === null && h.estado === 'Compra' : h.tipo === 'falta' || h.tipo === 'cancelado'))
    .sort((a, b) => (a.fecha < b.fecha ? 1 : -1))

  const darTurno = () => useNavigationStore.getState().pedir({ modulo: 'agenda', seccion: 'turno', id: c.id, nombre: c.nombre })
  const guardarNotas = async () => {
    try { await actualizarCliente(c.id, { notas }); seleccionarCliente({ ...c, notas }); toast.success('Notas guardadas'); onCambio() }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudieron guardar las notas') }
  }

  const stats: { t: string; v: string; d: string; error?: boolean }[] = n ? [
    { t: 'Visitas', v: String(n.visitas), d: n.primeraVisita ? `desde ${MESES[Number(n.primeraVisita.slice(5, 7)) - 1]} ${n.primeraVisita.slice(0, 4)}` : 'todavía ninguna' },
    { t: 'Gastó en total', v: $(n.gastado), d: 'servicios y productos' },
    { t: 'Ticket promedio', v: $(n.ticketPromedio), d: 'por visita' },
    { t: 'Viene cada', v: cadaCuanto(n.cadaDias), d: 'en promedio' },
    { t: 'Última visita', v: haceTxt(n.ultimaVisita), d: n.ultimaVisita ? dia(n.ultimaVisita) : '—' },
    { t: 'Faltó', v: `${n.faltas} de ${n.turnosPasados}`, d: n.cancelados ? `y canceló ${n.cancelados}` : 'turnos', error: n.faltas > 0 },
  ] : []

  return (
    <div className="flex flex-col gap-4">
      <button type="button" onClick={onVolver} className="flex w-fit items-center gap-1.5 text-[13px] text-texto-2 hover:text-texto"><ArrowLeft size={14} />Clientes</button>

      <header className="flex flex-wrap items-center gap-4 px-1">
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-acento-suave text-[18px] font-semibold text-acento-texto">{iniciales(c.nombre)}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[24px] font-semibold tracking-[-0.02em]">{c.nombre}</h1>
            {f?.etiquetas.map(e => (
              <Pastilla key={e} tono={e === 'riesgo' ? 'error' : e === 'cumple' ? 'alerta' : e === 'frecuente' ? 'ok' : 'info'}>
                {e === 'cumple' && c.fechaNacimiento ? (cumple === 0 ? 'Cumple hoy' : `Cumple el ${Number(c.fechaNacimiento.slice(8, 10))} de ${MESES[Number(c.fechaNacimiento.slice(5, 7)) - 1]}`) : ETIQUETA_TEXTO[e]}
              </Pastilla>
            ))}
          </div>
          <div className="mt-1 text-[13px] text-texto-2">{[c.telefono, c.email, `cliente desde ${desde}`].filter(Boolean).join(' · ')}</div>
          <div className="mt-0.5 text-[13px] text-texto-2">
            {[f?.preferido.profesional ? <>Prefiere a <strong className="font-semibold text-texto">{f.preferido.profesional}</strong></> : null, f?.preferido.franja ?? null,
              aceptaAvisos(c) ? 'acepta avisos por WhatsApp' : 'no acepta avisos por WhatsApp'].filter(Boolean).map((x, i) => <span key={i}>{i > 0 && ' · '}{x}</span>)}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {wa && <Boton onClick={() => { abrirWhatsApp(wa).catch(() => toast.error('No se pudo abrir WhatsApp')) }}><MessageCircle size={14} />Escribir por WhatsApp</Boton>}
          <Boton onClick={onEditar} {...ed}><Pencil size={14} />Editar</Boton>
          {conAgenda && <Boton principal onClick={darTurno}><CalendarPlus size={14} />Darle un turno</Boton>}
        </div>
      </header>
      {c.telefono.trim() && !wa && <TelefonoInvalido chico nombre={c.nombre} telefono={c.telefono} texto="" onCorregir={onEditar} />}

      {conFidelidad && <nav aria-label="Secciones de la ficha" className="flex gap-1 border-b border-borde px-1">
        {([['historial', 'Historial'], ['fidelidad', 'Fidelidad']] as const).map(([id, t]) => (
          <button key={id} type="button" aria-current={pestana === id ? 'page' : undefined} onClick={() => setPestana(id)} data-ayuda={id === 'fidelidad' ? 'pestana-fidelidad' : undefined}
            className={cn('-mb-px border-b-2 px-3 py-2 text-[14px]', pestana === id ? 'border-acento font-semibold text-texto' : 'border-transparent text-texto-2 hover:text-texto')}>{t}</button>
        ))}
      </nav>}

      {pestana === 'fidelidad' ? <FidelidadClienta key={`${c.id}-${recargar}`} cliente={c} /> : <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {stats.map(s => (
          <div key={s.t} className={cn(panel, 'px-4 py-3')}>
            <div className="text-[12px] text-texto-2">{s.t}</div>
            <div className={cn('mt-1 font-mono text-[20px] font-semibold tabular-nums', s.error && 'text-error')}>{s.v}</div>
            <div className="text-[12px] text-texto-3">{s.d}</div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-4">
          {f?.proximo && (
            <section aria-label="Próximo turno" className={cn(panel, 'flex flex-wrap items-center justify-between gap-3 border-acento/40 px-5 py-4')}>
              <div className="min-w-0">
                <div className="font-mono text-etiqueta uppercase text-texto-3">Próximo turno</div>
                <div className="mt-1 text-seccion font-semibold">
                  {cap(DIAS[new Date(f.proximo.inicio).getDay()])} {new Date(f.proximo.inicio).getDate()} de {MESES[new Date(f.proximo.inicio).getMonth()]} · {f.proximo.inicio.slice(11, 16)} · {f.proximo.titulo}{f.proximo.profesional ? ` con ${f.proximo.profesional.split(' ')[0]}` : ''}
                </div>
                <div className="text-[13px] text-texto-2">
                  {f.proximo.sena ? (f.proximo.sena.estado === 'pagada' ? `Seña pagada ${$(f.proximo.sena.monto)}` : `Seña ${f.proximo.sena.estado === 'esperando' ? 'esperando el pago' : 'pendiente'} de ${$(f.proximo.sena.monto)}`) : 'Sin seña'}
                  {' · '}{f.proximo.estado === 'confirmado' ? 'Confirmado' : 'Sin confirmar'}
                </div>
              </div>
              <Boton onClick={() => useNavigationStore.getState().pedir({ modulo: 'agenda', seccion: 'ver', id: f.proximo!.id })}>Ver en la agenda</Boton>
            </section>
          )}

          <section aria-label="Historial" className={cn(panel, 'flex flex-col px-5 py-4')}>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[15px] font-semibold">Historial de visitas</h2>
              <label className="flex items-center gap-2 text-[12px] text-texto-2">Mostrar
                <select value={filtro} onChange={e => setFiltro(e.target.value as Filtro)} className="h-8 rounded-control border border-borde-fuerte bg-superficie px-2 text-[13px] text-texto">
                  <option value="todo">Todo</option><option value="turnos">Solo turnos</option><option value="compras">Solo compras</option><option value="faltas">Faltas y cancelaciones</option>
                </select>
              </label>
            </div>
            {lista.length === 0 && <p className="border-t border-borde py-3 text-[13px] text-texto-3">Nada para mostrar todavía.</p>}
            {lista.map(h => {
              const ab = abierta === h.clave
              const chip = CHIP[h.estado] ?? tokens.agenda.estados.reservado
              const punto = h.color ? colorAgenda(h.color).punto : null
              return (
                <div key={h.clave} className="border-t border-borde">
                  <button type="button" onClick={() => setAbierta(ab ? null : h.clave)} aria-expanded={ab}
                    className="grid w-full grid-cols-[84px_minmax(0,1fr)_70px_90px_auto_16px] items-center gap-3 py-2.5 text-left text-[13px]">
                    <span className="font-mono text-[12px] text-texto-3">{dia(h.fecha)}</span>
                    <span className="flex min-w-0 items-center gap-2">{punto && <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: punto }} />}<span className="truncate">{h.que}</span>{h.local && <span className="shrink-0 text-[11.5px] text-texto-3">· {h.local}</span>}</span>
                    <span className="truncate text-texto-2">{h.con}</span>
                    <span className="text-right font-mono tabular-nums">{h.monto !== null ? $(h.monto) : '—'}</span>
                    <span className="justify-self-start rounded-pastilla px-2.5 py-0.5 text-[12px] font-medium" style={{ background: chip.fondo, color: chip.texto }}>{h.estado}</span>
                    <ChevronDown size={14} className={cn('text-texto-3 transition-transform', ab && 'rotate-180')} aria-hidden="true" />
                  </button>
                  {ab && (
                    <div className="mb-2.5 flex flex-col gap-1.5 rounded-control bg-fondo px-3 py-2.5 text-[13px]">
                      {h.citaId !== null && <div><strong className="font-semibold">Nota técnica:</strong> {verFichas ? (h.nota || 'Sin nota.') : 'Solo la ve quien tiene permiso para ver fichas.'}</div>}
                      {h.extra && <div className="text-texto-2">{h.extra}</div>}
                      {h.ventaId && (
                        <div className="flex flex-wrap gap-1.5">
                          <Boton className="h-[30px] px-3 text-[12px]" onClick={() => void reimprimirVenta(h.ventaId!)}><Printer size={13} />Reimprimir ticket</Boton>
                          <FacturaDeVenta ventaId={h.ventaId!} compacto />
                          <BotonComprobantesMesa ventaId={h.ventaId!} className="h-[30px] px-3 text-[12px]" />
                          <Boton className="h-[30px] px-3 text-[12px]" onClick={() => void whatsappDeVenta(h.ventaId!)}><MessageCircle size={13} />WhatsApp</Boton>
                          {puedeDevolver && h.ventaNumero != null && <Boton className="h-[30px] px-3 text-[12px]" onClick={() => setDevolver(h.ventaNumero!)}>Devolución o cambio</Boton>}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </section>

          <ModalDevolucion open={devolver != null} ventaNumeroInicial={devolver ?? undefined} onClose={() => { setDevolver(null); cargar(); onCambio() }} />
          {verFichas && <Fotos clienteId={c.id} turnos={(f?.historial ?? []).filter(h => h.citaId !== null && h.tipo === 'turno')} />}
        </div>

        <aside className="flex min-w-0 max-w-[420px] flex-[1_1_340px] flex-col gap-4">
          {verFichas ? <FichaTecnicaBloque clienteId={c.id} /> : (
            <section className={cn(panel, 'px-5 py-4 text-[13px] text-texto-3')}>La ficha técnica, las fotos y los consentimientos los ve quien tiene permiso para ver fichas.</section>
          )}
          <PaquetesDelCliente clienteId={c.id} onDarTurno={darTurno} />
          <section aria-label="Saldo" className={cn(panel, 'flex flex-col gap-2 px-5 py-4')}>
            <h2 className="text-[15px] font-semibold">Saldo y cuenta</h2>
            <div className="flex justify-between text-[13px]"><span className="text-texto-2">Saldo a favor</span><strong className={cn('font-mono', saldo > 0 && 'text-ok')}>{$(saldo)}</strong></div>
            <div className="flex justify-between text-[13px]"><span className="text-texto-2">Cuenta corriente</span><strong className={cn('font-mono', deuda > 0 && 'text-alerta')}>{$(deuda)}</strong></div>
            <div className="flex flex-col gap-2 [&>section]:mb-0">
              <DeudasCliente key={`d${recargar}`} clienteId={c.id} />
              <SaldoFavorCliente clienteId={c.id} recargar={recargar} />
              <RecordarSaldo clienteId={c.id} recargar={recargar} />
            </div>
          </section>
          <section className={cn(panel, 'flex flex-col gap-2 px-5 py-4')}>
            <label className={etiqueta}>Notas
              <textarea value={notas} onChange={e => setNotas(e.target.value)} rows={2} placeholder="Preferencias, condiciones de pago…" className={cn(campo, 'h-auto resize-none py-2')} />
            </label>
            {notas !== (c.notas ?? '') && <Boton principal className="h-9 self-end" onClick={() => void guardarNotas()} {...ed}>Guardar notas</Boton>}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-borde pt-2">
              <button type="button" onClick={onIrLog} className="flex items-center gap-1.5 text-[12px] text-texto-2 hover:text-texto"><MessageSquare size={12} />Mensajes y comunicaciones</button>
              {borrar ? (
                <span className="flex items-center gap-2 text-[12px]">
                  <span className="text-texto-2">¿Eliminarlo? Sus ventas quedan, sin cliente.</span>
                  <Boton peligro className="h-8" onClick={() => void eliminarCliente(c.id).then(() => { toast.success(`Cliente «${c.nombre}» eliminado`); onEliminado() }).catch(e => toast.error(e instanceof Error ? e.message : 'No se pudo eliminar'))} {...ed}>Eliminar</Boton>
                  <Boton className="h-8" onClick={() => setBorrar(false)}>No</Boton>
                </span>
              ) : <button type="button" onClick={() => setBorrar(true)} {...ed} className="flex items-center gap-1.5 text-[12px] text-texto-3 hover:text-error disabled:opacity-40"><Trash2 size={12} />Eliminar cliente</button>}
            </div>
          </section>
        </aside>
      </div>
      </>}
    </div>
  )
}

// ── Ficha técnica y consentimiento ─────────────────────────────────────────

const FichaTecnicaBloque = ({ clienteId }: { clienteId: number }) => {
  const ed = useEdicion('clientes')
  const [hist, setHist] = useState<FichaTecnica[]>([])
  const [editando, setEditando] = useState(false)
  const [d, setD] = useState({ formula: '', tipo: '', tenerEnCuenta: '', leGusta: '' })
  const [verHist, setVerHist] = useState(false)
  const [cons, setCons] = useState<Consentimiento[]>([])
  const [cargarCons, setCargarCons] = useState(false)
  const leer = useCallback(() => {
    historialFichaTecnica(clienteId).then(h => { setHist(h); const a = h[0]; setD({ formula: a?.formula ?? '', tipo: a?.tipo ?? '', tenerEnCuenta: a?.tenerEnCuenta ?? '', leGusta: a?.leGusta ?? '' }) }).catch(() => setHist([]))
    consentimientosDe(clienteId).then(setCons).catch(() => setCons([]))
  }, [clienteId])
  useEffect(leer, [leer])
  const a = hist[0]
  const guardar = async () => {
    try { if (await guardarFichaTecnica(clienteId, d)) toast.success('Ficha técnica guardada'); setEditando(false); leer() }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar') }
  }
  const filas: [string, keyof typeof d, string][] = [
    ['Fórmula de color', 'formula', '6.1 + 7.1 (1:1) · oxidante 20 vol · 35 min'],
    ['Tipo de cabello o piel', 'tipo', 'Fino, ondulado…'],
    ['Tener en cuenta', 'tenerEnCuenta', 'Alergias, sensibilidad, lo que hay que cuidar'],
    ['Le gusta', 'leGusta', 'Cómo le gusta el corte, qué toma…'],
  ]
  const ultimo = cons[0]
  return (
    <section aria-label="Ficha técnica" className={cn(panel, 'flex flex-col gap-3 px-5 py-4')}>
      <div className="flex items-center justify-between"><h2 className="text-[15px] font-semibold">Ficha técnica</h2>
        {!editando && <Boton className="h-8 px-3 text-[12px]" onClick={() => setEditando(true)} {...ed}><Pencil size={12} />Editar</Boton>}
      </div>
      {editando ? (
        <div className="flex flex-col gap-2.5">
          {filas.map(([t, k, ph]) => (
            <label key={k} className={etiqueta}>{t}
              <textarea value={d[k]} onChange={e => setD({ ...d, [k]: e.target.value })} rows={2} placeholder={ph} className={cn(campo, 'h-auto resize-none py-2', k === 'tenerEnCuenta' && 'border-alerta/50')} />
            </label>
          ))}
          <span className="text-[12px] text-texto-3">Cada cambio queda guardado con quién lo hizo y cuándo.</span>
          <div className="flex gap-2"><Boton principal onClick={() => void guardar()} {...ed}>Guardar</Boton><Boton onClick={() => { setEditando(false); leer() }}>Cancelar</Boton></div>
        </div>
      ) : (
        <dl className="m-0 flex flex-col gap-2 text-[13px]">
          {filas.map(([t, k]) => (
            <div key={k} className={cn(k === 'tenerEnCuenta' && a?.tenerEnCuenta && 'rounded-control bg-alerta-suave px-2.5 py-2')}>
              <dt className={cn('text-[12px]', k === 'tenerEnCuenta' && a?.tenerEnCuenta ? 'font-semibold text-alerta' : 'text-texto-3')}>{t}</dt>
              <dd className="m-0">{a?.[k] || <span className="text-texto-3">—</span>}</dd>
            </div>
          ))}
        </dl>
      )}
      {hist.length > 0 && (
        <button type="button" onClick={() => setVerHist(v => !v)} className="w-fit text-[12px] text-texto-2 hover:text-texto">
          {verHist ? 'Ocultar los cambios' : `Cambió ${a.por} el ${dia(a.en)}${hist.length > 1 ? ` · ver ${hist.length - 1} anterior${hist.length > 2 ? 'es' : ''}` : ''}`}
        </button>
      )}
      {verHist && hist.slice(1).map(h => (
        <div key={h.id} className="rounded-control bg-fondo px-3 py-2 text-[12px] text-texto-2">
          <div className="font-mono text-texto-3">{dia(h.en)} · {h.por}</div>
          {h.formula && <div>Fórmula: {h.formula}</div>}{h.tipo && <div>Tipo: {h.tipo}</div>}{h.tenerEnCuenta && <div>Tener en cuenta: {h.tenerEnCuenta}</div>}{h.leGusta && <div>Le gusta: {h.leGusta}</div>}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2 border-t border-borde pt-3 text-[13px]">
        <span className={cn('h-2 w-2 rounded-full', ultimo ? 'bg-ok' : 'bg-texto-3')} />
        <span className="flex-1">{ultimo ? `Consentimiento firmado el ${dia(ultimo.fecha)}` : 'Sin consentimiento cargado'}</span>
        {ultimo?.archivos[0] && <button type="button" onClick={() => void abrirConVisor(ultimo.archivos[0]).catch(() => toast.error('No se pudo abrir'))} className="text-[12px] text-acento-texto hover:underline">{ultimo.archivos[0].tipo === 'pdf' ? 'Ver PDF' : 'Ver foto'}</button>}
        {ultimo && !ultimo.archivos.length && <span className="text-[12px] text-texto-3">el archivo está en otra PC</span>}
        <button type="button" onClick={() => setCargarCons(true)} {...ed} className="text-[12px] text-texto-2 hover:text-texto disabled:opacity-40">{ultimo ? 'Cargar otro' : 'Cargar'}</button>
      </div>
      {cargarCons && <DialogoConsentimiento clienteId={clienteId} onCerrar={() => { setCargarCons(false); leer() }} />}
    </section>
  )
}

const DialogoConsentimiento = ({ clienteId, onCerrar }: { clienteId: number; onCerrar: () => void }) => {
  const [fecha, setFecha] = useState(new Date().toISOString().slice(0, 10))
  const [rutas, setRutas] = useState<string[]>([])
  const [guardando, setGuardando] = useState(false)
  const guardar = async () => {
    setGuardando(true)
    try {
      const r = await cargarConsentimiento(clienteId, fecha, rutas)
      if (r.errores.length) toast.error(r.errores.join(' · ')); else toast.success('Consentimiento guardado')
      onCerrar()
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar') } finally { setGuardando(false) }
  }
  return (
    <Dialogo abierto titulo="Consentimiento firmado" onCerrar={onCerrar}
      acciones={<><Boton onClick={onCerrar}>Cancelar</Boton><Boton principal onClick={() => void guardar()} disabled={guardando || !rutas.length}>Guardar</Boton></>}>
      <div className="flex flex-col gap-3 pb-1">
        <label className={etiqueta}>Fecha en que lo firmó
          <input type="date" value={fecha} onChange={e => setFecha(e.target.value)} className={cn(campo, 'w-48')} />
        </label>
        <Boton onClick={() => void elegirArchivos('Elegí el PDF o la foto del consentimiento').then(r => setRutas(r.slice(0, 1)))}><FileUp size={14} />{rutas.length ? rutas[0].split(/[\\/]/).pop() : 'Elegir el PDF o la foto'}</Boton>
        <span className="text-[12px] text-texto-3">El archivo queda guardado en esta PC (entra en el backup). La fecha se ve en todas las PCs. Si un servicio pide consentimiento, el turno avisa cuando el cliente no lo tiene.</span>
      </div>
    </Dialogo>
  )
}

/** Recordar el saldo de la cuenta corriente por WhatsApp (39): solo el total, nunca el detalle. */
const RecordarSaldo = ({ clienteId, recargar }: { clienteId: number; recargar: number }) => {
  const avisoSaldo = useAvisoActivo('saldo')
  const [debe, setDebe] = useState<string | null>(null)
  const [avisado, setAvisado] = useState<string | null>(null)
  const [abierto, setAbierto] = useState(false)
  const leer = useCallback(() => {
    mensajeDeSaldo(clienteId).then(m => setDebe(m?.valores.saldo ?? null)).catch(() => setDebe(null))
    ultimoEnvio('saldo', clienteId).then(setAvisado).catch(() => setAvisado(null))
  }, [clienteId])
  useEffect(() => { leer(); return alRegistrar(leer) }, [leer, recargar])
  if (!debe || !avisoSaldo) return null
  return (
    <div className="flex flex-wrap items-center gap-2 text-[12px] text-texto-2">
      <Boton className="h-8 px-3 text-[12px]" onClick={() => setAbierto(true)}><MessageCircle size={13} />Recordar el saldo por WhatsApp</Boton>
      {avisado && <span>Avisado el {format(new Date(avisado), 'dd/MM/yy')}</span>}
      <DialogoAviso abierto={abierto} cargar={() => mensajeDeSaldo(clienteId)} onCerrar={() => setAbierto(false)} onEnviado={leer} />
    </div>
  )
}

// ── Fotos de antes y después ───────────────────────────────────────────────

const Fotos = ({ clienteId, turnos }: { clienteId: number; turnos: EntradaFicha[] }) => {
  const ed = useEdicion('clientes')
  const [fotos, setFotos] = useState<(FotoCliente & { url: string })[]>([])
  const [agregar, setAgregar] = useState(false)
  const [camara, setCamara] = useState(false)
  const [citaId, setCitaId] = useState<number | null>(null)
  const [tag, setTag] = useState<'antes' | 'despues' | ''>('antes')
  const [vista, setVista] = useState<(FotoCliente & { url: string }) | null>(null)
  const leer = useCallback(() => {
    void fotosDeCliente(clienteId).then(async l => {
      const conUrl = await Promise.all(l.filter(a => a.tipo === 'imagen').map(async a => ({ ...a, url: a.guardadaEn ? '' : await urlDeImagen(a).catch(() => '') })))
      setFotos(prev => { prev.forEach(p => p.url && URL.revokeObjectURL(p.url)); return conUrl.reverse() })
    }).catch(() => setFotos([]))
  }, [clienteId])
  useEffect(() => { leer() }, [leer])
  useEffect(() => () => { setFotos(prev => { prev.forEach(p => p.url && URL.revokeObjectURL(p.url)); return [] }) }, [])
  const deTurno = (id: number | null | undefined) => turnos.find(t => t.citaId === id)
  const desdeArchivo = async () => {
    const rutas = await elegirArchivos('Elegí las fotos')
    if (!rutas.length) return
    try {
      const r = await agregarFotos(clienteId, rutas.filter(x => !/\.pdf$/i.test(x)), { citaId, etiqueta: tag || null })
      if (r.errores.length) toast.error(r.errores.join(' · ')); else toast.success(r.agregados.length === 1 ? 'Foto guardada' : `${r.agregados.length} fotos guardadas`)
      setAgregar(false); leer()
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar') }
  }
  return (
    <section aria-label="Fotos" className={cn(panel, 'flex flex-col gap-3 px-5 py-4')}>
      <div className="flex items-center justify-between"><h2 className="text-[15px] font-semibold">Fotos de antes y después</h2>
        <Boton className="h-8 px-3 text-[12px]" onClick={() => { setCitaId(turnos[0]?.citaId ?? null); setAgregar(true) }} {...ed}><ImagePlus size={13} />Agregar foto</Boton>
      </div>
      {fotos.length === 0 ? <p className="text-[13px] text-texto-3">Todavía no hay fotos.</p> : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {fotos.map(a => {
            const t = deTurno(a.citaId)
            return (
              <figure key={a.id} className="m-0 flex flex-col gap-1">
                <button type="button" onClick={() => { if (!a.guardadaEn) setVista(a) }} disabled={!!a.guardadaEn} className="relative aspect-[3/4] overflow-hidden rounded-tarjeta bg-superficie-suave">
                  {a.guardadaEn && <span className="absolute inset-0 flex items-center justify-center p-3 text-center text-[12px] text-texto-3">Foto guardada en {a.guardadaEn}</span>}
                  {a.url && <img src={a.url} alt={`Foto ${a.etiqueta ?? ''} ${t ? `de ${t.que}` : ''}`} className="h-full w-full object-cover" />}
                  {a.etiqueta && <span className="absolute left-2 top-2 rounded-pastilla bg-superficie/90 px-2 py-0.5 text-[11px] font-medium">{a.etiqueta === 'antes' ? 'Antes' : 'Después'}</span>}
                </button>
                <figcaption className="truncate text-[12px] text-texto-2">{t ? `${t.que} · ${dia(t.fecha)}` : dia(a.creadoEn)}</figcaption>
              </figure>
            )
          })}
        </div>
      )}
      <p className="text-[12px] text-texto-3">Las fotos quedan guardadas en la PC donde se sacaron y entran en su backup; en las otras PCs se ve que existen. Se muestran solo con permiso para ver fichas.</p>
      {agregar && (
        <Dialogo abierto titulo="Agregar foto" onCerrar={() => setAgregar(false)}
          acciones={<><Boton onClick={() => setAgregar(false)}>Cancelar</Boton><Boton onClick={() => { setAgregar(false); setCamara(true) }}><Camera size={14} />Con la cámara</Boton><Boton principal onClick={() => void desdeArchivo()}><FileUp size={14} />Desde un archivo</Boton></>}>
          <div className="flex flex-col gap-3 pb-1">
            <label className={etiqueta}>Del turno
              <select value={citaId ?? ''} onChange={e => setCitaId(e.target.value ? Number(e.target.value) : null)} className={campo}>
                <option value="">Sin turno</option>
                {turnos.slice(0, 20).map(t => <option key={t.clave} value={t.citaId ?? ''}>{dia(t.fecha)} · {t.que}</option>)}
              </select>
            </label>
            <label className={etiqueta}>Es
              <select value={tag} onChange={e => setTag(e.target.value as typeof tag)} className={campo}>
                <option value="antes">Antes</option><option value="despues">Después</option><option value="">Sin marcar</option>
              </select>
            </label>
          </div>
        </Dialogo>
      )}
      <CamaraFoto abierta={camara} titulo="Foto de la ficha" onCerrar={() => setCamara(false)}
        onFoto={async bytes => { await agregarFotoCamara(clienteId, bytes, { citaId, etiqueta: tag || null }); toast.success('Foto guardada'); leer() }} />
      {vista && (
        <Dialogo abierto titulo={vista.etiqueta === 'antes' ? 'Antes' : vista.etiqueta === 'despues' ? 'Después' : 'Foto'} onCerrar={() => setVista(null)} ancho="w-[640px]"
          acciones={<><Boton peligro onClick={() => void quitarFoto(vista).then(() => { setVista(null); leer() }).catch(e => toast.error(e instanceof Error ? e.message : 'No se pudo borrar'))} {...ed}><Trash2 size={14} />Borrar</Boton><Boton onClick={() => setVista(null)}>Cerrar</Boton></>}>
          <img src={vista.url} alt="" className="mb-2 w-full rounded-tarjeta" />
        </Dialogo>
      )}
    </section>
  )
}
