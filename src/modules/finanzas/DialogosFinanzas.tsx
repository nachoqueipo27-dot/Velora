import { useEffect, useState } from 'react'
import { formatearPesos } from '../../lib/dinero'
import {
  ETIQUETA_ORIGEN, ETIQUETA_TIPO_MOV, ajustarSaldo, eliminarMovimientoManual, fijarSaldoInicial, movimientoManual, transferir,
  type Cuenta, type MovimientoFin,
} from '../../lib/finanzas/cuentas'
import { crearPorCobrar, crearPorPagar, hoyMasDias } from '../../lib/finanzas/deudas'
import { origenDeMovimiento, type OrigenDetalle } from '../../lib/finanzas/origen'
import { itemsDeVentas } from '../../store/cajaStore'
import { useNavigationStore } from '../../store/navigationStore'
import { useRecepcionStore, type RecepcionHistorial } from '../../store/recepcionStore'
import { toast } from '../../store/toastStore'
import { getDb } from '../../db'
import { BotonPrincipal, BotonSecundario, CampoMonto, Dialogo, campo, etiqueta } from '../../components/finanzas/Dialogos'
import { DetalleRecepcion } from '../proveedores/recepcion/HistorialRecepciones'
import type { ItemVentaCaja } from '../../types/caja'
import { filtroModulo } from '../../lib/compartir'

const error = (e: unknown, def: string) => toast.error(e instanceof Error ? e.message : def)

/** Primera vez que el dueño entra: el saldo de hoy de cada cuenta (se puede saltear). */
export const Asistente = ({ cuentas, onListo }: { cuentas: Cuenta[]; onListo: () => void }) => {
  const [saldos, setSaldos] = useState<Record<number, number>>({})
  const [guardando, setGuardando] = useState(false)
  const guardar = async () => {
    setGuardando(true)
    try {
      for (const c of cuentas) if (saldos[c.id] !== undefined) await fijarSaldoInicial(c.id, saldos[c.id])
      onListo()
    } catch (e) { error(e, 'No se pudo guardar') } finally { setGuardando(false) }
  }
  return (
    <Dialogo titulo="¿Cuánta plata tenés hoy?" onCerrar={onListo}
      subtitulo="Para que los saldos de Finanzas arranquen bien, cargá lo que hay hoy en cada cuenta. Lo podés saltear y cargarlo después con Ajustar."
      acciones={<><BotonSecundario onClick={onListo}>Saltear</BotonSecundario><BotonPrincipal onClick={() => void guardar()} disabled={guardando}>{guardando ? 'Guardando…' : 'Listo'}</BotonPrincipal></>}>
      {cuentas.map(c => (
        <label key={c.id} className={etiqueta}>{c.nombre}
          <CampoMonto valor={saldos[c.id] ?? 0} onCambiar={v => setSaldos(s => ({ ...s, [c.id]: v }))} />
        </label>
      ))}
      <p className="text-[12px] text-texto-3">Desde hoy, cada venta, cobro y gasto de la caja se suma o resta solo en su cuenta.</p>
    </Dialogo>
  )
}

export const DialogoTransferir = ({ cuentas, desde, onCerrar, onListo }: { cuentas: Cuenta[]; desde: number; onCerrar: () => void; onListo: () => void }) => {
  const [origen, setOrigen] = useState(desde)
  const [destino, setDestino] = useState(cuentas.find(c => c.id !== desde)?.id ?? desde)
  const [monto, setMonto] = useState(0)
  const [nota, setNota] = useState('')
  const [guardando, setGuardando] = useState(false)
  const ok = async () => {
    setGuardando(true)
    try { await transferir(origen, destino, monto, nota); toast.success('Transferencia registrada'); onListo() }
    catch (e) { error(e, 'No se pudo transferir') } finally { setGuardando(false) }
  }
  const select = (v: number, set: (n: number) => void) => (
    <select value={v} onChange={e => set(Number(e.target.value))} className={campo}>
      {cuentas.map(c => <option key={c.id} value={c.id}>{c.nombre} · {formatearPesos(c.saldo)}</option>)}
    </select>
  )
  return (
    <Dialogo titulo="Transferir entre cuentas" subtitulo="Por ejemplo, depositar el efectivo de la caja en el banco. No es ingreso ni gasto: la plata cambia de lugar."
      onCerrar={onCerrar}
      acciones={<><BotonSecundario onClick={onCerrar}>Cancelar</BotonSecundario><BotonPrincipal onClick={() => void ok()} disabled={guardando || !(monto > 0) || origen === destino}>{guardando ? 'Guardando…' : 'Transferir'}</BotonPrincipal></>}>
      <label className={etiqueta}>Sale de{select(origen, setOrigen)}</label>
      <label className={etiqueta}>Entra en{select(destino, setDestino)}</label>
      <label className={etiqueta}>Monto<CampoMonto valor={monto} onCambiar={setMonto} autoFocus /></label>
      <label className={etiqueta}>Nota (opcional)<input value={nota} onChange={e => setNota(e.target.value)} className={campo} placeholder="Ej.: depósito del viernes" /></label>
    </Dialogo>
  )
}

export const DialogoAjustar = ({ cuenta, onCerrar, onListo }: { cuenta: Cuenta; onCerrar: () => void; onListo: () => void }) => {
  const [real, setReal] = useState(cuenta.saldo)
  const [nota, setNota] = useState('')
  const [guardando, setGuardando] = useState(false)
  const diferencia = real - cuenta.saldo
  const ok = async () => {
    setGuardando(true)
    try { await ajustarSaldo(cuenta.id, real, nota); toast.success('Saldo ajustado'); onListo() }
    catch (e) { error(e, 'No se pudo ajustar') } finally { setGuardando(false) }
  }
  return (
    <Dialogo titulo={`Ajustar ${cuenta.nombre}`} subtitulo={<>Velora calcula {formatearPesos(cuenta.saldo)}. Si contaste otra cosa, cargá el saldo real y queda un ajuste por la diferencia.</>}
      onCerrar={onCerrar}
      acciones={<><BotonSecundario onClick={onCerrar}>Cancelar</BotonSecundario><BotonPrincipal onClick={() => void ok()} disabled={guardando || diferencia === 0 || !nota.trim()}>{guardando ? 'Guardando…' : 'Ajustar'}</BotonPrincipal></>}>
      <label className={etiqueta}>El saldo real de esta cuenta es<CampoMonto valor={real} onCambiar={setReal} autoFocus /></label>
      {diferencia !== 0 && <p className={`text-[13px] ${diferencia > 0 ? 'text-ok' : 'text-error'}`}>Ajuste de {diferencia > 0 ? '+' : ''}{formatearPesos(diferencia)}</p>}
      <label className={etiqueta}>Motivo (obligatorio)<input value={nota} onChange={e => setNota(e.target.value)} className={campo} placeholder="Ej.: diferencia de arqueo" /></label>
    </Dialogo>
  )
}

const CATEGORIAS_INGRESO = ['Aporte del dueño', 'Préstamo', 'Venta fuera de caja', 'Otros ingresos']
const CATEGORIAS_EGRESO = ['Alquiler', 'Sueldos', 'Servicios', 'Impuestos', 'Retiro del dueño', 'Otros gastos']

export const DialogoMovimientoManual = ({ cuentas, onCerrar, onListo }: { cuentas: Cuenta[]; onCerrar: () => void; onListo: () => void }) => {
  const [tipo, setTipo] = useState<'ingreso' | 'egreso'>('egreso')
  const [cuentaId, setCuentaId] = useState(cuentas[0]?.id ?? 0)
  const [monto, setMonto] = useState(0)
  const [categoria, setCategoria] = useState('')
  const [descripcion, setDescripcion] = useState('')
  const [fecha, setFecha] = useState(hoyMasDias(0))
  const [guardando, setGuardando] = useState(false)
  const ok = async () => {
    setGuardando(true)
    try { await movimientoManual({ tipo, cuentaId, monto, categoria, descripcion, fecha }); toast.success('Movimiento guardado'); onListo() }
    catch (e) { error(e, 'No se pudo guardar') } finally { setGuardando(false) }
  }
  const opciones = tipo === 'ingreso' ? CATEGORIAS_INGRESO : CATEGORIAS_EGRESO
  return (
    <Dialogo titulo="Nuevo movimiento manual" subtitulo="Para lo que no pasa por la caja: alquiler pagado por banco, un aporte, un retiro del dueño…" onCerrar={onCerrar}
      acciones={<><BotonSecundario onClick={onCerrar}>Cancelar</BotonSecundario><BotonPrincipal onClick={() => void ok()} disabled={guardando || !(monto > 0) || !categoria.trim()}>{guardando ? 'Guardando…' : 'Guardar'}</BotonPrincipal></>}>
      <div className="flex gap-2" role="radiogroup" aria-label="Tipo">
        {(['egreso', 'ingreso'] as const).map(t => (
          <button key={t} type="button" role="radio" aria-checked={tipo === t} onClick={() => { setTipo(t); setCategoria('') }}
            className={`h-9 rounded-pastilla px-4 ${tipo === t ? 'bg-texto font-medium text-superficie' : 'border border-borde-fuerte hover:bg-superficie-suave'}`}>
            {t === 'egreso' ? 'Egreso (sale plata)' : 'Ingreso (entra plata)'}
          </button>
        ))}
      </div>
      <label className={etiqueta}>Cuenta
        <select value={cuentaId} onChange={e => setCuentaId(Number(e.target.value))} className={campo}>
          {cuentas.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className={etiqueta}>Monto<CampoMonto valor={monto} onCambiar={setMonto} autoFocus /></label>
        <label className={etiqueta}>Fecha<input type="date" value={fecha} onChange={e => setFecha(e.target.value)} className={campo} /></label>
      </div>
      <label className={etiqueta}>Categoría
        <input list="categorias-mov" value={categoria} onChange={e => setCategoria(e.target.value)} className={campo} placeholder="Elegí o escribí una" />
        <datalist id="categorias-mov">{opciones.map(o => <option key={o} value={o} />)}</datalist>
      </label>
      <label className={etiqueta}>Descripción (opcional)<input value={descripcion} onChange={e => setDescripcion(e.target.value)} className={campo} /></label>
    </Dialogo>
  )
}

/** Deuda cargada a mano: un cliente que te debe o algo que tenés que pagar. */
export const DialogoNuevaDeuda = ({ tipo, onCerrar, onListo }: { tipo: 'cobrar' | 'pagar'; onCerrar: () => void; onListo: () => void }) => {
  const [personas, setPersonas] = useState<{ id: number; nombre: string }[]>([])
  const [personaId, setPersonaId] = useState<number | ''>('')
  const [descripcion, setDescripcion] = useState('')
  const [monto, setMonto] = useState(0)
  const [vencimiento, setVencimiento] = useState(hoyMasDias(15))
  const [guardando, setGuardando] = useState(false)
  useEffect(() => {
    getDb().then(async db => db.select<{ id: number; nombre: string }[]>(
      tipo === 'cobrar' ? `SELECT id, nombre FROM clientes WHERE ${await filtroModulo('clientes', 'clientes', 'finanzas')} ORDER BY nombre` : 'SELECT id, nombre FROM proveedores WHERE activo = 1 ORDER BY nombre'))
      .then(setPersonas).catch(e => console.error('personas', e))
  }, [tipo])
  const ok = async () => {
    setGuardando(true)
    try {
      if (tipo === 'cobrar') {
        if (personaId === '') throw new Error('Elegí el cliente.')
        await crearPorCobrar({ clienteId: personaId, origen: 'manual', origenId: null, descripcion, monto, vencimiento })
      } else {
        await crearPorPagar({ proveedorId: personaId === '' ? null : personaId, descripcion, monto, vencimiento })
      }
      toast.success('Guardado'); onListo()
    } catch (e) { error(e, 'No se pudo guardar') } finally { setGuardando(false) }
  }
  return (
    <Dialogo titulo={tipo === 'cobrar' ? 'Nueva cuenta por cobrar' : 'Nueva cuenta a pagar'} onCerrar={onCerrar}
      subtitulo={tipo === 'cobrar' ? 'Un cliente que te debe algo que no pasó por presupuesto ni OT.' : 'Una factura, un servicio o un proveedor que no llegó por una recepción.'}
      acciones={<><BotonSecundario onClick={onCerrar}>Cancelar</BotonSecundario><BotonPrincipal onClick={() => void ok()} disabled={guardando || !(monto > 0)}>{guardando ? 'Guardando…' : 'Guardar'}</BotonPrincipal></>}>
      <label className={etiqueta}>{tipo === 'cobrar' ? 'Cliente' : 'Proveedor (opcional)'}
        <select value={personaId} onChange={e => setPersonaId(e.target.value === '' ? '' : Number(e.target.value))} className={campo}>
          <option value="">{tipo === 'cobrar' ? 'Elegí un cliente…' : 'Sin proveedor'}</option>
          {personas.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
        </select>
      </label>
      <label className={etiqueta}>Qué es<input value={descripcion} onChange={e => setDescripcion(e.target.value)} className={campo} placeholder={tipo === 'cobrar' ? 'Ej.: arreglo pagado a medias' : 'Ej.: Factura 0001-123'} /></label>
      <div className="grid grid-cols-2 gap-3">
        <label className={etiqueta}>Monto<CampoMonto valor={monto} onCambiar={setMonto} /></label>
        <label className={etiqueta}>Vence el<input type="date" value={vencimiento} onChange={e => setVencimiento(e.target.value)} className={campo} /></label>
      </div>
    </Dialogo>
  )
}

const fecha = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/')

/** Un movimiento abierto: de dónde viene y el botón para ir a su origen. */
export const DetalleMovimiento = ({ m, puedeEditar, onCerrar, onCambio }: { m: MovimientoFin; puedeEditar: boolean; onCerrar: () => void; onCambio: () => void }) => {
  const [origen, setOrigen] = useState<OrigenDetalle | null>(null)
  const [items, setItems] = useState<ItemVentaCaja[]>([])
  const [recepcion, setRecepcion] = useState<RecepcionHistorial | null>(null)
  const setModule = useNavigationStore(s => s.setModule)
  const listarHistorial = useRecepcionStore(s => s.listarHistorial)

  useEffect(() => {
    origenDeMovimiento(m).then(o => {
      setOrigen(o)
      if (o.ventaId) itemsDeVentas([o.ventaId]).then(r => setItems(r[o.ventaId!] ?? [])).catch(() => {})
    }).catch(e => { console.error('origen', e); setOrigen({ titulo: ETIQUETA_ORIGEN[m.origen], lineas: [] }) })
  }, [m])

  const verRecepcion = async () => {
    if (!origen?.recepcion) return
    const lista = await listarHistorial(origen.recepcion.proveedorId)
    const r = lista.find(x => x.id === origen.recepcion!.id)
    if (r) setRecepcion(r); else toast.info('No se encontró la recepción')
  }
  const borrar = async () => {
    try { await eliminarMovimientoManual(m.id); toast.success('Movimiento borrado'); onCambio() }
    catch (e) { error(e, 'No se pudo borrar') }
  }
  const signo = m.tipo === 'ingreso' || m.tipo === 'transferencia_entrada' || (m.tipo === 'ajuste' && m.monto > 0) ? '+' : '−'

  return (
    <>
      <Dialogo titulo={origen?.titulo ?? 'Movimiento'} onCerrar={onCerrar} ancho="w-[520px]"
        subtitulo={`${fecha(m.fecha)} · ${m.cuentaNombre} · ${ETIQUETA_TIPO_MOV[m.tipo]}`}
        acciones={<>
          {m.origen === 'manual' && puedeEditar && <BotonSecundario onClick={() => void borrar()}>Borrar</BotonSecundario>}
          {origen?.recepcion && <BotonSecundario onClick={() => void verRecepcion()}>Ver la recepción</BotonSecundario>}
          {origen?.ir && <BotonSecundario onClick={() => setModule(origen.ir!.modulo)}>{origen.ir.texto}</BotonSecundario>}
          <BotonPrincipal onClick={onCerrar}>Cerrar</BotonPrincipal>
        </>}>
        <div className="text-[24px] font-semibold tabular-nums">{signo} {formatearPesos(Math.abs(m.monto))}</div>
        {m.comision > 0 && <p className="-mt-2 text-[13px] text-texto-2">Comisión {formatearPesos(m.comision)} · te quedan {formatearPesos(m.monto - m.comision)}</p>}
        <div className="flex flex-col">
          {(origen?.lineas ?? []).map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3 border-t border-borde py-2"><span className="text-texto-2">{k}</span><span className="text-right font-medium">{v}</span></div>
          ))}
        </div>
        {items.length > 0 && (
          <div className="rounded-tarjeta border border-borde">
            {items.map(i => (
              <div key={i.id} className="flex justify-between gap-3 border-b border-borde px-3 py-1.5 text-[13px] last:border-0">
                <span>{i.nombre} × {i.cantidad.toLocaleString('es-AR', { maximumFractionDigits: 3 })}</span><span className="tabular-nums">{formatearPesos(i.subtotal)}</span>
              </div>
            ))}
          </div>
        )}
        {m.origen !== 'manual' && m.origen !== 'ajuste' && m.origen !== 'transferencia' && (
          <p className="text-[12px] text-texto-3">Es automático: si hay que corregirlo, se corrige en su origen y el movimiento se actualiza solo.</p>
        )}
      </Dialogo>
      {recepcion && <DetalleRecepcion r={recepcion} onCerrar={() => setRecepcion(null)} />}
    </>
  )
}
