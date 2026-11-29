import { CobrosMPSinCaja } from './CobrosMPSinCaja'
import { SelectorAlcance, useAlcance } from '../../components/ui/SelectorAlcance'
import { resumenMesAnterior } from '../../lib/finanzas/locales'
import { FinanzasLocales } from './FinanzasLocales'
import { DobleLlave } from '../../components/autorizacion/DobleLlave'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Info } from 'lucide-react'
import { cn } from '../../lib/utils'
import { usePermiso } from '../../lib/permisos'
import { listarCuentas, movimientosDelMes, type Cuenta, type MovimientoFin } from '../../lib/finanzas/cuentas'
import { rangoDelMes, resumenDeudas, resumenFinanzas, type ResumenFinanzas } from '../../lib/finanzas/resumen'
import type { PorCobrar, PorPagar } from '../../lib/finanzas/deudas'
import { getDb } from '../../db'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { toast } from '../../store/toastStore'
import { useNegocio } from '../../hooks/useNegocio'
import { usePDF } from '../../hooks/usePDF'
import { PDFFinanzasMes } from '../../lib/pdf/documentos/PDFFinanzasMes'
import { pronosticoDeCaja, type Pronostico } from '../../lib/finanzas/pronostico'
import { alertasReposicion, leerRedondeo, posiblesFugas, type AlertaReposicion, type Fuga } from '../../lib/finanzas/avisos'
import { actualizarCotizaciones, leerDatosConversion, leerDolarPreferido } from '../../lib/finanzas/cotizaciones'
import {
  CASAS, LENTES, crearConversor, hayDatos, mesSinIpc, nombreDelMes,
  type Casa, type Conversor, type DatosConversion, type Lente,
} from '../../lib/finanzas/conversion'
import { Asistente } from './DialogosFinanzas'
import { Resumen } from './Resumen'
import { Movimientos } from './Movimientos'
import { MediosCobro } from './MediosCobro'
import { CuentasConfig } from './CuentasConfig'

// Finanzas (Finanzas.dc.html): se monta encima de la caja. El selector Nominal / Real (IPC) / USD
// cambia las 4 tarjetas, "Por qué este número", la lista de movimientos y el PDF del mes (los
// saldos de las cuentas y las deudas siguen en pesos de hoy).

type Pestana = 'resumen' | 'movimientos' | 'medios' | 'cuentas'
const PESTANAS: { id: Pestana; label: string }[] = [
  { id: 'resumen', label: 'Resumen' }, { id: 'movimientos', label: 'Movimientos' },
  { id: 'medios', label: 'Medios de cobro' }, { id: 'cuentas', label: 'Cuentas' },
]

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const mesActual = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }
const moverMes = (mes: string, delta: number) => {
  const [a, m] = mes.split('-').map(Number)
  const d = new Date(a, m - 1 + delta, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}
export const nombreMes = (mes: string) => { const [a, m] = mes.split('-').map(Number); return `${MESES[m - 1]} ${a}` }

const CLAVE_ASISTENTE = 'finanzas_asistente'
const AYUDA_SIN_COTIZACIONES = 'Conectate a internet una vez para descargar las cotizaciones'

export interface DatosFinanzas {
  /** En la vista elegida (Nominal, Real o USD). */
  resumen: ResumenFinanzas | null
  /** El mismo resumen en pesos nominales (para explicar el ajuste en "Por qué este número"). */
  nominal: ResumenFinanzas | null
  cuentas: Cuenta[]
  movimientos: MovimientoFin[]
  /** Pronóstico de caja a 90 días (no depende del mes elegido ni de la vista: es en pesos de hoy). */
  pronostico: Pronostico | null
  /** Alerta de reposición y posibles fugas (no dependen del mes elegido). */
  alertas: AlertaReposicion[]
  fugas: Fuga[]
  /** Multi-local: el mismo alcance en el mes anterior (para comparar las tarjetas). null con 1 PC. */
  anterior?: ResumenFinanzas | null
  deudas: { cobrar: { total: number; vencidas: number; proximas: PorCobrar[]; cantidad: number }; pagar: { total: number; vencidas: number; proximas: PorPagar[]; cantidad: number } } | null
}

const Finanzas = () => {
  const nivel = usePermiso('finanzas')
  const puedeEditar = nivel === 'editar'
  const esDueno = useAuthGlobalStore(s => s.usuario?.esAdminGeneral ?? false)
  const negocio = useNegocio()
  const { descargar, generando } = usePDF()
  const [mes, setMes] = useState(mesActual())
  const [pestana, setPestana] = useState<Pestana>('resumen')
  const [datos, setDatos] = useState<DatosFinanzas>({ resumen: null, nominal: null, cuentas: [], movimientos: [], pronostico: null, alertas: [], fugas: [], deudas: null })
  const [asistente, setAsistente] = useState(false)
  const [lente, setLente] = useState<Lente>('nominal')
  const [casa, setCasa] = useState<Casa>('mep')
  const [datosConv, setDatosConv] = useState<DatosConversion | null>(null)
  const conversor: Conversor = useMemo(() => crearConversor(lente, datosConv, casa), [lente, datosConv, casa])
  // Multi-local (3.9.0): de qué local o caja se ven los números (lib/alcance). Con 1 PC, todo.
  const { alcance, multi, clave: claveAlcance, etiqueta: etiquetaAlcance } = useAlcance('finanzas')

  const cargar = useCallback(async () => {
    try {
      const { desde, hasta } = rangoDelMes(mes)
      const convertir = conversor.lente === 'nominal' ? undefined : conversor.convertir
      const [resumen, nominal, cuentas, movimientos, deudas, pronostico, alertas, fugas] = await Promise.all([
        resumenFinanzas(desde, hasta, convertir, alcance), convertir ? resumenFinanzas(desde, hasta, undefined, alcance) : Promise.resolve(null),
        listarCuentas(), movimientosDelMes(mes, alcance), resumenDeudas(),
        pronosticoDeCaja(alcance).catch(e => { console.error('pronóstico', e); return null }),
        leerRedondeo().then(alertasReposicion).catch(e => { console.error('alerta de reposición', e); return [] }),
        posiblesFugas(alcance).catch(e => { console.error('posibles fugas', e); return [] }),
      ])
      const anterior = multi ? await resumenMesAnterior(mes, alcance).catch(() => null) : null
      setDatos({ resumen, nominal: nominal ?? resumen, cuentas, movimientos, deudas, pronostico, alertas, fugas, anterior })
    } catch (e) {
      console.error('finanzas', e)
      toast.error('No se pudieron cargar las finanzas')
    }
  }, [mes, conversor, claveAlcance]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void cargar() }, [cargar])

  // Cotizaciones e IPC: lo nuevo, como mucho una vez por día. Sin internet queda lo guardado.
  useEffect(() => {
    let vivo = true
    leerDolarPreferido().then(c => { if (vivo) setCasa(c) }).catch(() => {})
    actualizarCotizaciones().catch(e => console.error('cotizaciones', e))
      .finally(() => leerDatosConversion().then(d => { if (vivo) setDatosConv(d) }).catch(e => console.error('cotizaciones guardadas', e)))
    return () => { vivo = false }
  }, [])

  // Primera vez del dueño: el saldo de hoy de cada cuenta.
  useEffect(() => {
    if (!esDueno || !puedeEditar) return
    getDb().then(db => db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE_ASISTENTE]))
      .then(f => { if (!f[0]) setAsistente(true) }).catch(() => {})
  }, [esDueno, puedeEditar])
  const cerrarAsistente = async () => {
    setAsistente(false)
    try {
      const db = await getDb()
      await db.execute(`INSERT INTO configuracion (clave, valor) VALUES (?, 'hecho') ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`, [CLAVE_ASISTENTE])
    } catch (e) { console.error('asistente', e) }
    void cargar()
  }

  // Real: si el mes todavía no tiene IPC, sus montos quedan como están (en pesos del último IPC).
  const aclaracion = conversor.lente === 'real' && conversor.ultimoIpc && mesSinIpc(datosConv, mes)
    ? `El IPC de ${nombreMes(mes)} todavía no se publicó: se usa el de ${nombreDelMes(conversor.ultimoIpc)}.`
    : ''

  const exportarPDF = async () => {
    if (!datos.resumen) return
    const titulo = nombreMes(mes).replace(/^./, c => c.toUpperCase())
    const ok = await descargar(
      <PDFFinanzasMes negocio={negocio} mes={titulo} resumen={datos.resumen} cuentas={datos.cuentas}
        movimientos={[...datos.movimientos].reverse()} fecha={new Date().toLocaleDateString('es-AR')}
        conversor={conversor} aclaracion={aclaracion} />,
      `Finanzas-${mes}${conversor.lente === 'nominal' ? '' : conversor.lente === 'real' ? '-real' : `-usd-${conversor.casa}`}.pdf`)
    if (ok) toast.success('PDF guardado')
  }

  const esMesActual = mes === mesActual()
  const contenido = useMemo(() => {
    switch (pestana) {
      case 'resumen': return <><CobrosMPSinCaja puedeEditar={puedeEditar} />{multi && <FinanzasLocales mes={mes} alcance={alcance} />}<Resumen datos={datos} conversor={conversor} datosConv={datosConv} mes={mes} puedeEditar={puedeEditar} onCambio={() => void cargar()} /></>
      case 'movimientos': return <Movimientos movimientos={datos.movimientos} cuentas={datos.cuentas} conversor={conversor} puedeEditar={puedeEditar} onCambio={() => void cargar()} />
      case 'medios': return <MediosCobro cuentas={datos.cuentas} puedeEditar={puedeEditar} />
      case 'cuentas': return <CuentasConfig puedeEditar={puedeEditar} onCambio={() => void cargar()} />
    }
  }, [pestana, datos, conversor, datosConv, mes, puedeEditar, cargar, multi, claveAlcance]) // eslint-disable-line react-hooks/exhaustive-deps
  const sinDatosConv = !hayDatos(datosConv, 'real', casa) && !hayDatos(datosConv, 'usd', casa)

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto bg-fondo p-6 text-cuerpo text-texto">
      <header className="flex flex-wrap items-end justify-between gap-4 px-1 pt-1">
        <div>
          <div className="flex items-center gap-1 font-mono text-etiqueta uppercase text-texto-3">
            <button type="button" onClick={() => setMes(moverMes(mes, -1))} aria-label="Mes anterior" className="rounded-control p-1 hover:bg-superficie-suave hover:text-texto"><ChevronLeft size={14} /></button>
            <span className="min-w-[130px] text-center">{nombreMes(mes)}{multi ? ` · ${etiquetaAlcance}` : ''}</span>
            <button type="button" onClick={() => setMes(moverMes(mes, 1))} disabled={esMesActual} aria-label="Mes siguiente" className="rounded-control p-1 hover:bg-superficie-suave hover:text-texto disabled:opacity-30"><ChevronRight size={14} /></button>
            {!esMesActual && <button type="button" onClick={() => setMes(mesActual())} className="ml-2 normal-case tracking-normal text-[12px] text-texto-2 underline-offset-2 hover:underline">Ir a este mes</button>}
          </div>
          <h1 className="mt-1 text-[26px] font-semibold tracking-[-0.02em]">Finanzas</h1>
          {(conversor.leyenda || aclaracion) && (pestana === 'resumen' || pestana === 'movimientos') && (
            <p className="mt-1 text-[12px] text-texto-2">{conversor.leyenda}{conversor.leyenda && aclaracion ? ' · ' : ''}{aclaracion}</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(pestana === 'resumen' || pestana === 'movimientos') && <SelectorAlcance pantalla="finanzas" />}
          {(pestana === 'resumen' || pestana === 'movimientos') && (
            <div className="flex flex-wrap items-center gap-2" title={sinDatosConv ? AYUDA_SIN_COTIZACIONES : undefined}>
              <div role="radiogroup" aria-label="Ver montos en" className="flex gap-1 rounded-tarjeta bg-superficie-suave p-1">
                {LENTES.map(l => {
                  const deshabilitado = !hayDatos(datosConv, l.id, casa) && !(l.id === 'usd' && CASAS.some(c => hayDatos(datosConv, 'usd', c.id)))
                  return (
                    <button key={l.id} type="button" role="radio" aria-checked={lente === l.id} disabled={deshabilitado}
                      title={deshabilitado ? AYUDA_SIN_COTIZACIONES : undefined} onClick={() => setLente(l.id)}
                      className={cn('h-8 rounded-control px-3.5 text-[13px] disabled:cursor-not-allowed disabled:opacity-40',
                        lente === l.id ? 'border border-borde-fuerte bg-superficie font-medium' : 'border border-transparent text-texto-2 hover:text-texto')}>
                      {l.label}
                    </button>
                  )
                })}
              </div>
              {lente === 'usd' && (
                <div role="radiogroup" aria-label="Qué dólar" className="flex gap-0.5 rounded-control bg-superficie-suave p-0.5">
                  {CASAS.map(c => (
                    <button key={c.id} type="button" role="radio" aria-checked={casa === c.id} onClick={() => setCasa(c.id)}
                      disabled={!hayDatos(datosConv, 'usd', c.id)}
                      className={cn('h-7 rounded-control px-2.5 text-[12px] disabled:opacity-40',
                        casa === c.id ? 'bg-superficie font-medium' : 'text-texto-2 hover:text-texto')}>
                      {c.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <div role="tablist" aria-label="Secciones de Finanzas" className="flex gap-1 rounded-tarjeta bg-superficie-suave p-1">
            {PESTANAS.map(p => (
              <button key={p.id} type="button" role="tab" aria-selected={pestana === p.id} onClick={() => setPestana(p.id)}
                className={cn('h-8 rounded-control px-3.5 text-[13px]', pestana === p.id ? 'border border-borde-fuerte bg-superficie font-medium' : 'text-texto-2 hover:text-texto')}>
                {p.label}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => void exportarPDF()} disabled={generando || !datos.resumen}
            className="h-10 rounded-pastilla border border-borde-fuerte bg-superficie px-4 hover:bg-superficie-suave disabled:opacity-50">
            {generando ? 'Generando…' : 'Exportar el mes a PDF'}
          </button>
        </div>
      </header>

      {nivel === 'solo_ver' && (
        <div className="flex items-start gap-2 rounded-tarjeta border border-borde bg-superficie px-3.5 py-2.5 text-[13px] text-texto-2">
          <Info size={14} className="mt-0.5 shrink-0 text-texto-3" aria-hidden="true" />Tu rol solo puede ver Finanzas: no puede transferir, ajustar, cobrar ni pagar desde acá.
        </div>
      )}

      {/* "Todos los locales" pide su propia doble llave, aunque ya se haya abierto la de un local. */}
      {multi && alcance.tipo === 'todos'
        ? <DobleLlave key="finanzas-todos" modulo="finanzas:todos" titulo="Finanzas · Todos los locales">{contenido}</DobleLlave>
        : contenido}

      {asistente && <Asistente cuentas={datos.cuentas} onListo={() => void cerrarAsistente()} />}
    </div>
  )
}

export default Finanzas
