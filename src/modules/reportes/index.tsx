import { useEffect, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { cn } from '../../lib/utils'
import { numerosDelIndice, ventasDoceMeses, type MesVentas, type NumerosIndice } from '../../lib/reportes/indice'
import { Boton, panel } from '../../components/ui/kit'
import { usePermiso } from '../../lib/permisos'
import Ventas from './ventas'
import CajaFinanzas from './caja-finanzas'
import InventarioStock from './inventario-stock'
import OTPresupuestos from './ot-presupuestos'
import ClientesReporte from './clientes'
import RecursosHumanos from './recursos-humanos'
import TurnosReporte from './turnos'
import ReporteArca from './facturacion-arca'
import ReporteFidelidad from './fidelidad'
import EstadoSalud from './salud'
import { HoyEnReportes } from './Hoy'
import { getDb } from '../../db'
import { factura, useArca } from '../../lib/arca/config'
import { GraficoBarras, RANGOS, usePeriodo, type RangoId } from './comun'
import { SelectorAlcance, useAlcance } from '../../components/ui/SelectorAlcance'
import { modulosVisiblesDe, useRubros } from '../../lib/modulos'
import type { ModuloId } from '../../lib/rubros'
import { DobleLlave } from '../../components/autorizacion/DobleLlave'

type Reporte = 'ventas' | 'caja-finanzas' | 'inventario-stock' | 'ot-presupuestos' | 'clientes' | 'turnos' | 'recursos-humanos' | 'facturacion-arca' | 'fidelidad' | 'salud'

const TARJETAS: { id: Reporte; titulo: string; numero: keyof NumerosIndice; descripcion: string }[] = [
  { id: 'ventas', titulo: 'Ventas', numero: 'ventas', descripcion: 'Total facturado, ticket promedio, los más vendidos y cada venta con su detalle.' },
  { id: 'caja-finanzas', titulo: 'Caja y finanzas', numero: 'caja', descripcion: 'Cobros, comisiones, gastos por categoría, cierres de caja y el cierre del mes.' },
  { id: 'inventario-stock', titulo: 'Inventario y stock', numero: 'inventario', descripcion: 'Stock crítico y estancado, valor del stock y los movimientos del período.' },
  { id: 'ot-presupuestos', titulo: 'Órdenes y presupuestos', numero: 'ot', descripcion: 'Órdenes por estado y lo facturado; presupuestos enviados contra aprobados.' },
  { id: 'clientes', titulo: 'Clientes', numero: 'clientes', descripcion: 'Altas, quiénes más compran y los clientes que dejaron de venir.' },
  { id: 'turnos', titulo: 'Turnos', numero: 'turnos', descripcion: 'Asistencia, ocupación por día y hora, servicios, profesionales, clientes y la plata de los turnos.' },
  { id: 'recursos-humanos', titulo: 'Recursos humanos', numero: 'rrhh', descripcion: 'Horas trabajadas, horas extra por tipo y ausencias del equipo.' },
]

/** Reportes que son de un módulo (59): se ven con alguno prendido. El resto, siempre. */
const DE_MODULO: Partial<Record<Reporte, ModuloId[]>> = { 'inventario-stock': ['stock'], 'ot-presupuestos': ['ot', 'pres'], 'turnos': ['agenda'], 'fidelidad': ['fide'] }

const COMPONENTE: Record<Reporte, () => React.ReactElement> = {
  'ventas': Ventas, 'caja-finanzas': CajaFinanzas, 'inventario-stock': InventarioStock,
  'ot-presupuestos': OTPresupuestos, 'clientes': ClientesReporte, 'turnos': TurnosReporte, 'recursos-humanos': RecursosHumanos,
  'facturacion-arca': ReporteArca, 'fidelidad': ReporteFidelidad, 'salud': EstadoSalud,
}

// Reportes (Reportes.dc.html): índice con el número principal de cada reporte en el período y
// las ventas de los últimos 12 meses; cada reporte se abre con "Ver". 45: arriba, "Hoy" (los números
// del día que salieron del Inicio) y la tarjeta "Estado de salud" (la otra vista del Inicio de antes).
const Reportes = () => {
  const periodo = usePeriodo()
  // Caja y finanzas muestra la ganancia: solo con Finanzas (el Encargado no lo ve).
  const verFinanzas = usePermiso('finanzas') !== 'sin_acceso'
  const prendidos = modulosVisiblesDe(useRubros())
  const seVeReporte = (id: Reporte) => !DE_MODULO[id] || DE_MODULO[id]!.some(m => prendidos.includes(m))
  const [abierto, setAbierto] = useState<Reporte | null>(null)
  const [numeros, setNumeros] = useState<NumerosIndice | null>(null)
  const [doce, setDoce] = useState<{ meses: MesVentas[]; leyenda: string } | null>(null)
  // Multi-local (3.9.0): de qué local o caja (lib/alcance). Con 1 PC no aparece ni cambia nada.
  const { alcance, multi, clave } = useAlcance('reportes')
  // 40b: Facturación ARCA, solo con el comercio conectado.
  const arca = useArca()
  useEffect(() => { if (!arca.listo) void arca.cargar() }, [arca.listo]) // eslint-disable-line react-hooks/exhaustive-deps
  const conArca = arca.listo && factura(arca.conexion, arca.facturacion)
  // 42c: Fidelidad, con su número (las frecuentes de hoy).
  const [frecuentes, setFrecuentes] = useState<number | null>(null)
  useEffect(() => { void getDb().then(db => db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM fidelidad_metricas WHERE estado = 'frecuente'`)).then(f => setFrecuentes(f[0]?.n ?? 0)).catch(() => setFrecuentes(null)) }, [clave])

  useEffect(() => { numerosDelIndice(periodo.desde, periodo.hasta).then(setNumeros).catch(e => console.error('índice de reportes', e)) }, [periodo.desde, periodo.hasta, clave])
  useEffect(() => { ventasDoceMeses().then(setDoce).catch(e => console.error('ventas 12 meses', e)) }, [clave])

  // "Todos los locales" pide su propia doble llave, aunque ya se haya abierto la de un local.
  const conLlave = (contenido: React.ReactNode) => (multi && alcance.tipo === 'todos'
    ? <DobleLlave key="reportes-todos" modulo="reportes:todos" titulo="Reportes · Todos los locales">{contenido}</DobleLlave>
    : contenido)

  if (abierto) {
    const R = COMPONENTE[abierto]
    return (
      <div className="flex h-full flex-col gap-4 overflow-y-auto bg-fondo p-5 text-cuerpo text-texto">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button type="button" onClick={() => setAbierto(null)} className="flex w-fit items-center gap-1.5 text-[13px] text-texto-2 hover:text-texto"><ArrowLeft size={14} />Reportes</button>
          <SelectorAlcance pantalla="reportes" />
        </div>
        {/* Al cambiar el alcance el reporte se vuelve a cargar. */}
        {conLlave(<R key={clave} />)}
      </div>
    )
  }

  const mejor = doce ? doce.meses.reduce((a, b) => (b.valor > a.valor ? b : a), doce.meses[0]) : null

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto bg-fondo p-5 text-cuerpo text-texto">
      <header className="flex flex-wrap items-end justify-between gap-4 px-1">
        <p className="text-seccion text-texto-2">Elegí un reporte para verlo o exportarlo en PDF.</p>
        <SelectorAlcance pantalla="reportes" />
        <label className="flex items-center gap-2 text-[13px] text-texto-2">Período
          <select value={periodo.rango ?? ''} onChange={e => periodo.aplicar(e.target.value as RangoId)}
            className="h-10 rounded-pastilla border border-borde-fuerte bg-superficie px-3.5 text-[13px] text-texto outline-none focus:border-texto">
            {periodo.rango === null && <option value="">Elegido a mano</option>}
            {RANGOS.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}
          </select>
        </label>
      </header>

      {conLlave(<>
      <HoyEnReportes key={`hoy-${clave}`} />

      <section className={cn(panel, 'px-5 py-[18px]')}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[15px] font-semibold">Ventas por mes{doce?.leyenda.startsWith('En pesos de cada') ? '' : ', en pesos de hoy'}</h2>
          <span className="text-[12px] text-texto-2">{doce?.leyenda ?? ''}</span>
        </div>
        <div className="mt-4">
          {doce && <GraficoBarras etiquetaAria={`Ventas de los últimos 12 meses${mejor && mejor.valor > 0 ? `; el mejor mes fue ${mejor.etiqueta.toLowerCase()}` : ''}`}
            barras={doce.meses.map((m, i) => ({ etiqueta: m.etiqueta, valor: m.valor, destacada: i === doce.meses.length - 1, detalle: m.valor !== m.nominal ? 'ajustado por inflación' : undefined }))} />}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {conArca && (
          <article className={cn(panel, 'flex flex-col gap-2 p-[18px]')}>
            <div className="font-mono text-etiqueta uppercase text-texto-3">Facturación ARCA</div>
            <div className="text-[20px] font-semibold tracking-[-0.01em]">{arca.fiscal.condicion === 'ri' ? 'IVA y Libro IVA' : 'Monotributo'}</div>
            <div className="flex-grow text-[13px] leading-snug text-texto-2">Lo facturado, notas de crédito, IVA o tope del monotributo, la numeración, lo cobrado sin factura y el cruce con Mis Comprobantes.</div>
            <div className="mt-1.5 flex gap-2"><Boton className="h-[34px] px-3.5" onClick={() => setAbierto('facturacion-arca')}>Ver</Boton></div>
          </article>
        )}
        {seVeReporte('fidelidad') && (
          <article className={cn(panel, 'flex flex-col gap-2 p-[18px]')}>
            <div className="font-mono text-etiqueta uppercase text-texto-3">Fidelidad</div>
            <div className="text-[20px] font-semibold tracking-[-0.01em]">{frecuentes === null ? '…' : `${frecuentes} frecuentes`}</div>
            <div className="flex-grow text-[13px] leading-snug text-texto-2">Clientas activas, las nuevas que vuelven, cada cuánto vienen, quién retiene mejor y lo entregado en premios.</div>
            <div className="mt-1.5 flex gap-2">
              <Boton className="h-[34px] px-3.5" onClick={() => setAbierto('fidelidad')}>Ver</Boton>
              <Boton className="h-[34px] px-3.5" onClick={() => setAbierto('fidelidad')} title="Se abre el reporte con su botón Exportar PDF">Exportar PDF</Boton>
            </div>
          </article>
        )}
        {verFinanzas && (
          <article className={cn(panel, 'flex flex-col gap-2 p-[18px]')}>
            <div className="font-mono text-etiqueta uppercase text-texto-3">Estado de salud</div>
            <div className="text-[20px] font-semibold tracking-[-0.01em]">Margen del mes</div>
            <div className="flex-grow text-[13px] leading-snug text-texto-2">Ingresos, egresos y margen, las órdenes completadas y canceladas, lo más vendido y la comparación con el período anterior.</div>
            <div className="mt-1.5 flex gap-2"><Boton className="h-[34px] px-3.5" onClick={() => setAbierto('salud')}>Ver</Boton></div>
          </article>
        )}
        {TARJETAS.filter(t => (verFinanzas || t.id !== 'caja-finanzas') && seVeReporte(t.id)).map(t => (
          <article key={t.id} className={cn(panel, 'flex flex-col gap-2 p-[18px]')}>
            <div className="font-mono text-etiqueta uppercase text-texto-3">{t.titulo}</div>
            <div className="text-[20px] font-semibold tracking-[-0.01em]">{numeros ? numeros[t.numero] : '…'}</div>
            <div className="flex-grow text-[13px] leading-snug text-texto-2">{t.descripcion}</div>
            <div className="mt-1.5 flex gap-2">
              <Boton className="h-[34px] px-3.5" onClick={() => setAbierto(t.id)}>Ver</Boton>
              <Boton className="h-[34px] px-3.5" onClick={() => setAbierto(t.id)} title="Se abre el reporte con su botón Exportar PDF">Exportar PDF</Boton>
            </div>
          </article>
        ))}
      </div>
      </>)}
    </div>
  )
}

export default Reportes
