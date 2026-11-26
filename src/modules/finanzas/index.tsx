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
import { actualizarCotizaciones } from '../../lib/finanzas/cotizaciones'
import { Asistente } from './DialogosFinanzas'
import { Resumen } from './Resumen'
import { Movimientos } from './Movimientos'
import { MediosCobro } from './MediosCobro'
import { CuentasConfig } from './CuentasConfig'

// Finanzas (Finanzas.dc.html): se monta encima de la caja. Lo que el prompt 17 suma (selector
// Real (IPC) / USD, pronóstico a 90 días, alerta de reposición y posibles fugas) tiene su
// lugar marcado en Resumen.tsx, sin mostrarse todavía.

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

export interface DatosFinanzas {
  resumen: ResumenFinanzas | null
  cuentas: Cuenta[]
  movimientos: MovimientoFin[]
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
  const [datos, setDatos] = useState<DatosFinanzas>({ resumen: null, cuentas: [], movimientos: [], deudas: null })
  const [asistente, setAsistente] = useState(false)

  const cargar = useCallback(async () => {
    try {
      const { desde, hasta } = rangoDelMes(mes)
      const [resumen, cuentas, movimientos, deudas] = await Promise.all([
        resumenFinanzas(desde, hasta), listarCuentas(), movimientosDelMes(mes), resumenDeudas(),
      ])
      setDatos({ resumen, cuentas, movimientos, deudas })
    } catch (e) {
      console.error('finanzas', e)
      toast.error('No se pudieron cargar las finanzas')
    }
  }, [mes])
  useEffect(() => { void cargar() }, [cargar])

  // Cotizaciones e IPC: lo nuevo, como mucho una vez por día. Sin internet queda lo guardado.
  useEffect(() => { actualizarCotizaciones().catch(e => console.error('cotizaciones', e)) }, [])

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

  const exportarPDF = async () => {
    if (!datos.resumen) return
    const titulo = nombreMes(mes).replace(/^./, c => c.toUpperCase())
    const ok = await descargar(
      <PDFFinanzasMes negocio={negocio} mes={titulo} resumen={datos.resumen} cuentas={datos.cuentas}
        movimientos={[...datos.movimientos].reverse()} fecha={new Date().toLocaleDateString('es-AR')} />,
      `Finanzas-${mes}.pdf`)
    if (ok) toast.success('PDF guardado')
  }

  const esMesActual = mes === mesActual()
  const contenido = useMemo(() => {
    switch (pestana) {
      case 'resumen': return <Resumen datos={datos} puedeEditar={puedeEditar} onCambio={() => void cargar()} />
      case 'movimientos': return <Movimientos movimientos={datos.movimientos} cuentas={datos.cuentas} puedeEditar={puedeEditar} onCambio={() => void cargar()} />
      case 'medios': return <MediosCobro cuentas={datos.cuentas} puedeEditar={puedeEditar} />
      case 'cuentas': return <CuentasConfig puedeEditar={puedeEditar} onCambio={() => void cargar()} />
    }
  }, [pestana, datos, puedeEditar, cargar])

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto bg-fondo p-6 text-cuerpo text-texto">
      <header className="flex flex-wrap items-end justify-between gap-4 px-1 pt-1">
        <div>
          <div className="flex items-center gap-1 font-mono text-etiqueta uppercase text-texto-3">
            <button type="button" onClick={() => setMes(moverMes(mes, -1))} aria-label="Mes anterior" className="rounded-control p-1 hover:bg-superficie-suave hover:text-texto"><ChevronLeft size={14} /></button>
            <span className="min-w-[130px] text-center">{nombreMes(mes)}</span>
            <button type="button" onClick={() => setMes(moverMes(mes, 1))} disabled={esMesActual} aria-label="Mes siguiente" className="rounded-control p-1 hover:bg-superficie-suave hover:text-texto disabled:opacity-30"><ChevronRight size={14} /></button>
            {!esMesActual && <button type="button" onClick={() => setMes(mesActual())} className="ml-2 normal-case tracking-normal text-[12px] text-texto-2 underline-offset-2 hover:underline">Ir a este mes</button>}
          </div>
          <h1 className="mt-1 text-[26px] font-semibold tracking-[-0.02em]">Finanzas</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Prompt 17: acá va el selector Nominal / Real (IPC) / USD. */}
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

      {contenido}

      {asistente && <Asistente cuentas={datos.cuentas} onListo={() => void cerrarAsistente()} />}
    </div>
  )
}

export default Finanzas
