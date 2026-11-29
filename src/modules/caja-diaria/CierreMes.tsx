import { SelectorAlcance, useAlcance } from '../../components/ui/SelectorAlcance'
import { useEffect, useState } from 'react'
import { cn } from '../../lib/utils'
import { useCajaStore } from '../../store/cajaStore'
import { usePDF } from '../../hooks/usePDF'
import { useNegocio } from '../../hooks/useNegocio'
import { PDFCierreMes } from '../../lib/pdf/documentos/PDFCierreMes'
import { MESES, type CierreMes as TCierreMes, type ResumenMes } from '../../types/caja'
import { Calculator, Lock, FileDown, TrendingUp, TrendingDown, CheckCircle2, XCircle, Package, Award } from 'lucide-react'
import { formatearPesos } from '../../lib/dinero'
import { useEdicion } from '../../lib/permisos'
import { Boton, Dialogo, Pastilla, campo, etiqueta } from './ui'

// Montos en centavos → "$ 1.234,56"
const money = formatearPesos

const ahora = new Date()
const ANIOS = Array.from({ length: 5 }, (_, i) => ahora.getFullYear() - i)

export const CierreMes = () => {
  const { cierresMes, cargarCierresMes, calcularResumenMes, cerrarMes, mesYaCerrado } = useCajaStore()
  const ed = useEdicion('caja-diaria')
  const negocio = useNegocio()
  const { descargar } = usePDF()
  const [anio, setAnio] = useState(ahora.getFullYear())
  const [mes, setMes] = useState(ahora.getMonth() + 1)
  const [resumen, setResumen] = useState<ResumenMes | null>(null)
  const [calculando, setCalculando] = useState(false)
  const [confirmar, setConfirmar] = useState(false)
  const [cerrando, setCerrando] = useState(false)

  // Multi-local (3.9.0): el cierre del mes de un local o de todos (con 1 PC no aparece nada).
  const { alcance, multi, clave } = useAlcance('caja')
  const claveCierre = !multi ? null : alcance.tipo === 'todos' ? 'todos' : alcance.tipo === 'local' ? alcance.localId : alcance.dispositivoUid
  useEffect(() => { cargarCierresMes() }, [cargarCierresMes])
  useEffect(() => { setResumen(null) }, [anio, mes, clave])

  const yaCerrado = mesYaCerrado(anio, mes)
  const cierreExistente = cierresMes.find(c => c.anio === anio && c.mes === mes && (c.alcance ?? null) === claveCierre)

  const calcular = async () => {
    setCalculando(true)
    setResumen(await calcularResumenMes(anio, mes))
    setCalculando(false)
  }

  const confirmarCierre = async () => {
    setCerrando(true)
    const cierre = await cerrarMes(anio, mes)
    setCerrando(false)
    setConfirmar(false)
    if (cierre) {
      await descargarCierre(cierre)
    }
  }

  const descargarCierre = (c: TCierreMes) =>
    descargar(<PDFCierreMes cierre={c} negocio={negocio} />, `CierreMes-${c.anio}-${String(c.mes).padStart(2, '0')}.pdf`)

  const datos = cierreExistente
    ? { totalIngresos: cierreExistente.totalIngresos, totalGastos: cierreExistente.totalGastos, margenOperativo: cierreExistente.margenOperativo,
        otsCompletadas: cierreExistente.otsCompletadas, otsCanceladas: cierreExistente.otsCanceladas,
        productoMasVendido: cierreExistente.productoMasVendido, empleadoDestacado: cierreExistente.empleadoDestacado }
    : resumen

  return (
    <div className="flex max-w-3xl flex-col gap-4 p-[18px]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-seccion text-texto-2">Consolidado mensual de ingresos, gastos y operaciones.</p>
        <SelectorAlcance pantalla="caja" />
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <label className={etiqueta}>Mes
          <select value={mes} onChange={e => setMes(Number(e.target.value))} className={cn(campo, 'w-40')}>
            {MESES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
        </label>
        <label className={etiqueta}>Año
          <select value={anio} onChange={e => setAnio(Number(e.target.value))} className={cn(campo, 'w-28')}>
            {ANIOS.map(a => <option key={a} value={a}>{a}</option>)}
          </select>
        </label>
        {!yaCerrado && (
          <Boton onClick={calcular} disabled={calculando}>
            <Calculator size={14} />{calculando ? 'Calculando…' : 'Calcular resumen'}
          </Boton>
        )}
        {yaCerrado && <span className="mb-2"><Pastilla tono="ok">Cerrado — {cierreExistente ? new Date(cierreExistente.creadoEn).toLocaleDateString('es-AR') : ''}</Pastilla></span>}
      </div>

      {datos && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Metric label="Ingresos" value={money(datos.totalIngresos)} tono="verde" icon={<TrendingUp size={15} />} />
            <Metric label="Gastos" value={money(datos.totalGastos)} tono="rojo" icon={<TrendingDown size={15} />} />
            <Metric label="Margen operativo" value={money(datos.margenOperativo)} tono={datos.margenOperativo >= 0 ? 'verde' : 'rojo'} icon={<Calculator size={15} />} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Metric label="OTs completadas" value={String(datos.otsCompletadas)} tono="neutro" icon={<CheckCircle2 size={15} className="text-ok" />} />
            <Metric label="OTs canceladas" value={String(datos.otsCanceladas)} tono="neutro" icon={<XCircle size={15} className="text-error" />} />
            <Metric label="Producto más vendido" value={datos.productoMasVendido ?? '—'} tono="neutro" icon={<Package size={15} />} />
            <Metric label="Empleado destacado" value={datos.empleadoDestacado ?? '—'} tono="neutro" icon={<Award size={15} />} />
          </div>

          <div className="flex justify-end gap-2">
            {yaCerrado ? (
              <Boton onClick={() => cierreExistente && descargarCierre(cierreExistente)}>
                <FileDown size={14} />Descargar PDF
              </Boton>
            ) : (
              <Boton principal onClick={() => setConfirmar(true)} {...ed}><Lock size={14} />Cerrar mes</Boton>
            )}
          </div>
        </>
      )}

      <Dialogo abierto={confirmar} titulo="Cerrar mes" onCerrar={() => setConfirmar(false)}
        acciones={<>
          <Boton onClick={() => setConfirmar(false)} disabled={cerrando}>Cancelar</Boton>
          <Boton principal onClick={confirmarCierre} disabled={cerrando} {...ed}>{cerrando ? 'Cerrando…' : 'Cerrar mes'}</Boton>
        </>}>
        <div className="flex flex-col gap-2 pb-1">
          <p className="text-[13px] text-texto-2">
            ¿Cerrar el mes <span className="text-texto">{MESES[mes - 1]} {anio}</span>?
          </p>
          <p className="text-[12px] text-alerta">Los registros del período quedarán bloqueados.</p>
        </div>
      </Dialogo>
    </div>
  )
}

interface MetricProps { label: string; value: string; tono: 'verde' | 'rojo' | 'neutro'; icon: React.ReactNode }
const Metric = ({ label, value, tono, icon }: MetricProps) => (
  <div className="flex min-w-0 flex-col gap-1 rounded-tarjeta border border-borde bg-superficie p-4">
    <div className="flex items-center justify-between gap-2">
      <span className="truncate font-mono text-etiqueta uppercase text-texto-3">{label}</span>
      <span className="shrink-0 text-texto-3">{icon}</span>
    </div>
    <span className={cn('mt-1 truncate text-[18px] font-semibold', value.startsWith('$') || value.startsWith('-$') ? 'font-mono tabular-nums' : '',
      tono === 'verde' ? 'text-ok' : tono === 'rojo' ? 'text-error' : 'text-texto')}>{value}</span>
  </div>
)
