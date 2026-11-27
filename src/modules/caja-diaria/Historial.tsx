import { Fragment, useEffect, useState } from 'react'
import { cn } from '../../lib/utils'
import { useCajaStore } from '../../store/cajaStore'
import { usePDF } from '../../hooks/usePDF'
import { useNegocio } from '../../hooks/useNegocio'
import { PDFCierreMes } from '../../lib/pdf/documentos/PDFCierreMes'
import { MESES } from '../../types/caja'
import { ChevronDown, FileDown, FileSpreadsheet } from 'lucide-react'
import { DetalleCierre } from './DetalleCierre'
import { usePuedoVerDiferencias } from '../../lib/caja/usoDiferencias'
import { leerUmbral, UMBRAL_POR_DEFECTO } from '../../lib/caja/cierre'
import { listarCuentas } from '../../lib/finanzas/cuentas'
import { formatearPesos } from '../../lib/dinero'
import { Boton, BotonIcono, cabeceraTabla } from './ui'

// Montos en centavos → "$ 1.234,56"
const money = formatearPesos
const fechaCorta = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' })

type Tab = 'diarios' | 'mensuales'

export const Historial = () => {
  const { cierresCaja, cierresMes, cargarHistorialCierres, cargarCierresMes } = useCajaStore()
  const negocio = useNegocio()
  const { descargar } = usePDF()
  const [tab, setTab] = useState<Tab>('diarios')
  // Cada cierre diario se despliega con su detalle (esperado y diferencias solo para quien puede verlas).
  const ve = usePuedoVerDiferencias() ?? false
  const [abierto, setAbierto] = useState<number | null>(null)
  const [umbral, setUmbral] = useState(UMBRAL_POR_DEFECTO)
  const [cuentas, setCuentas] = useState<{ id: number; nombre: string }[]>([])
  useEffect(() => { leerUmbral().then(setUmbral).catch(() => {}); listarCuentas(true).then(setCuentas).catch(() => {}) }, [])

  useEffect(() => { cargarHistorialCierres(); cargarCierresMes() }, [cargarHistorialCierres, cargarCierresMes])

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-borde bg-fondo px-[18px] py-3">
        <div role="tablist" aria-label="Cierres" className="flex gap-1 rounded-control bg-superficie-suave p-0.5">
          {([['diarios', 'Cierres diarios'], ['mensuales', 'Cierres mensuales']] as const).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
              className={cn('h-7 rounded-[8px] px-3 text-[12px] transition-colors',
                tab === id ? 'border border-borde bg-superficie font-medium text-texto' : 'border border-transparent text-texto-2 hover:text-texto')}>
              {label}
            </button>
          ))}
        </div>
        <Boton className="h-9" onClick={() => console.log(`[Excel placeholder] Exportar cierres ${tab}`, tab === 'diarios' ? cierresCaja : cierresMes)}>
          <FileSpreadsheet size={14} />Exportar Excel
        </Boton>
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        {tab === 'diarios' ? (
          <table className="w-full min-w-[760px] border-collapse text-[13px] tabular-nums">
            <thead>
              <tr className={cabeceraTabla}>
                <th className="px-[18px] py-2.5 font-normal">Fecha</th>
                <th className="px-3 py-2.5 text-right font-normal">Efectivo</th>
                <th className="px-3 py-2.5 text-right font-normal">Transferencia</th>
                <th className="px-3 py-2.5 text-right font-normal">Tarjeta</th>
                <th className="px-3 py-2.5 text-right font-normal">Ingresos</th>
                <th className="px-3 py-2.5 text-right font-normal">Gastos</th>
                <th className="px-3 py-2.5 text-right font-normal">Neto</th>
                <th className="px-[18px] py-2.5 font-normal">Cerrado por</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {cierresCaja.length === 0 && (
                <tr><td colSpan={9} className="px-4 py-10 text-center text-texto-3">Sin cierres diarios registrados</td></tr>
              )}
              {cierresCaja.map(c => (
                <Fragment key={c.id}>
                <tr onClick={() => setAbierto(a => (a === c.id ? null : c.id))} aria-expanded={abierto === c.id} className={cn('cursor-pointer border-b border-borde last:border-0 hover:bg-fondo', abierto === c.id && 'bg-fondo')}>
                  <td className="px-[18px] py-2.5 font-mono">{fechaCorta(c.fecha)}</td>
                  <td className="px-3 py-2.5 text-right font-mono text-texto-2">{money(c.totalEfectivo)}</td>
                  <td className="px-3 py-2.5 text-right font-mono text-texto-2">{money(c.totalTransferencia)}</td>
                  <td className="px-3 py-2.5 text-right font-mono text-texto-2">{money(c.totalTarjeta)}</td>
                  <td className="px-3 py-2.5 text-right font-mono text-ok">{money(c.totalIngresos)}</td>
                  <td className="px-3 py-2.5 text-right font-mono text-error">{money(c.totalGastos)}</td>
                  <td className={cn('px-3 py-2.5 text-right font-mono font-semibold', c.saldoNeto < 0 && 'text-error')}>{money(c.saldoNeto)}</td>
                  <td className="px-[18px] py-2.5 text-texto-2">{c.cerradoPor}{ve && (c.diferenciaEfectivo ?? 0) !== 0 && <span className="ml-2 text-alerta">· diferencia</span>}</td>
                  <td className="pr-4"><ChevronDown size={14} className={cn('text-texto-3 transition-transform', abierto === c.id && 'rotate-180')} aria-hidden="true" /></td>
                </tr>
                {abierto === c.id && (
                  <tr className="border-b border-borde bg-fondo"><td colSpan={9} className="px-[18px] pb-4 pt-1">
                    <DetalleCierre c={c} ve={ve} umbral={umbral} cuentas={cuentas} onCambio={cargarHistorialCierres} />
                  </td></tr>
                )}
                </Fragment>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="w-full min-w-[760px] border-collapse text-[13px] tabular-nums">
            <thead>
              <tr className={cabeceraTabla}>
                <th className="px-[18px] py-2.5 font-normal">Mes / Año</th>
                <th className="px-3 py-2.5 text-right font-normal">Ingresos</th>
                <th className="px-3 py-2.5 text-right font-normal">Gastos</th>
                <th className="px-3 py-2.5 text-right font-normal">Margen</th>
                <th className="px-3 py-2.5 text-center font-normal">OTs</th>
                <th className="px-3 py-2.5 font-normal">Producto top</th>
                <th className="px-3 py-2.5 font-normal">Empleado top</th>
                <th className="w-12 px-[18px] py-2.5"></th>
              </tr>
            </thead>
            <tbody>
              {cierresMes.length === 0 && (
                <tr><td colSpan={8} className="px-4 py-10 text-center text-texto-3">Sin cierres mensuales registrados</td></tr>
              )}
              {cierresMes.map(c => (
                <tr key={c.id} className="border-b border-borde last:border-0 hover:bg-fondo">
                  <td className="px-[18px] py-2.5">{MESES[c.mes - 1]} {c.anio}</td>
                  <td className="px-3 py-2.5 text-right font-mono text-ok">{money(c.totalIngresos)}</td>
                  <td className="px-3 py-2.5 text-right font-mono text-error">{money(c.totalGastos)}</td>
                  <td className={cn('px-3 py-2.5 text-right font-mono font-semibold', c.margenOperativo < 0 && 'text-error')}>{money(c.margenOperativo)}</td>
                  <td className="px-3 py-2.5 text-center font-mono text-texto-2">{c.otsCompletadas} / {c.otsCanceladas}</td>
                  <td className="px-3 py-2.5 text-texto-2">{c.productoMasVendido ?? '—'}</td>
                  <td className="px-3 py-2.5 text-texto-2">{c.empleadoDestacado ?? '—'}</td>
                  <td className="px-[18px] py-2.5 text-right">
                    <BotonIcono onClick={() => descargar(<PDFCierreMes cierre={c} negocio={negocio} />, `CierreMes-${c.anio}-${String(c.mes).padStart(2, '0')}.pdf`)} title="Descargar PDF" aria-label="Descargar PDF">
                      <FileDown size={14} />
                    </BotonIcono>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
