import { useState } from 'react'
import { FileUp, Info } from 'lucide-react'
import { toast } from '../../store/toastStore'
import { puede } from '../../lib/permisos'
import { cn } from '../../lib/utils'
import { Boton, panel } from '../../components/ui/kit'
import { elegirArchivo, useArrastrarArchivo, type ArchivoElegido } from '../../lib/excel/archivo'
import { exportarClientes, exportarInventario, exportarProveedores } from '../../lib/excel/exportar'
import { descargarPlanillaModelo } from '../../lib/excel/modelo'
import type { TipoImportacion } from '../../lib/excel/campos'
import { AsistenteImportar } from './AsistenteImportar'
import { ImportacionesAnteriores } from './ImportacionesAnteriores'

// Configuración → Conectores → Excel (ConectorVista.dc.html, variante xl-idle): importar
// productos (y clientes o proveedores), exportar e importaciones anteriores.

const PASOS = ['Descargá la planilla modelo o usá tu Excel', 'Subí el archivo', 'Indicá qué columna es cada dato', 'Revisá la vista previa e importá']

const error = (e: unknown) => toast.error(e instanceof Error ? e.message : 'No se pudo completar')

export const PanelExcel = () => {
  const [abierto, setAbierto] = useState<{ tipo: TipoImportacion; archivo: ArchivoElegido | null } | null>(null)
  const [clave, setClave] = useState(0)
  const productos = puede('inventario', 'editar')
  const encima = useArrastrarArchivo(productos && !abierto, a => setAbierto({ tipo: 'productos', archivo: a }), error)

  const exportar = async (fn: () => Promise<boolean>, ok: string) => {
    try { if (await fn()) toast.success(ok) } catch (e) { error(e) }
  }
  const exportaciones: { label: string; ver: boolean; fn: () => Promise<boolean>; ok: string }[] = [
    { label: 'Todos los productos', ver: puede('inventario', 'ver'), fn: exportarInventario, ok: 'Inventario exportado' },
    { label: 'Clientes', ver: puede('clientes', 'ver'), fn: exportarClientes, ok: 'Clientes exportados' },
    { label: 'Proveedores', ver: puede('proveedores', 'ver'), fn: exportarProveedores, ok: 'Proveedores exportados' },
  ]

  return (
    <div className="flex flex-wrap items-start gap-4">
      <section className={cn(panel, 'flex min-w-0 flex-[999_1_480px] flex-col gap-4 p-[22px]')}>
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="text-[17px] font-semibold">Importar productos</h2>
          <Boton className="h-[34px] px-3.5" onClick={() => void descargarPlanillaModelo('productos').then(ok => { if (ok) toast.success('Planilla modelo guardada') }).catch(error)}>
            Descargar plantilla
          </Boton>
        </div>
        <button type="button" disabled={!productos}
          onClick={() => void elegirArchivo().then(a => { if (a) setAbierto({ tipo: 'productos', archivo: a }) }).catch(error)}
          className={cn('flex flex-col items-center gap-2.5 rounded-[14px] border-2 border-dashed px-5 py-10 text-center disabled:cursor-not-allowed disabled:opacity-50',
            encima ? 'border-acento bg-acento-suave' : 'border-borde-fuerte bg-superficie-suave hover:border-texto-3')}>
          <FileUp size={36} strokeWidth={1.6} className="text-texto-2" aria-hidden="true" />
          <span className="text-[16px] font-semibold">Arrastrá tu archivo acá</span>
          <span className="text-[13px] text-texto-2">Excel (.xlsx o .xls) o .csv · hasta 20.000 productos</span>
          <span className="mt-1.5 inline-flex h-10 items-center rounded-pastilla bg-texto px-[18px] text-[13px] font-medium text-superficie">Elegir archivo</span>
        </button>
        <ol className="grid grid-cols-4 gap-2.5">
          {PASOS.map((t, i) => (
            <li key={t} className="rounded-[12px] bg-superficie-suave p-3 text-[13px] leading-snug">
              <div className="mb-1 font-mono text-[11px] text-texto-3">PASO {i + 1}</div>{t}
            </li>
          ))}
        </ol>
        <div className="flex items-start gap-2 rounded-control bg-superficie-suave px-3 py-2.5 text-[12.5px] leading-normal text-texto-2">
          <Info size={14} className="mt-0.5 shrink-0 text-texto-3" aria-hidden="true" />
          <span>Sirve el Excel que exporta tu sistema anterior, aunque las columnas tengan otros nombres: vos indicás cuál es cuál. Si un código ya existe en Velora, el producto se actualiza en vez de duplicarse.</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-borde pt-3 text-[13px] text-texto-2">
          También podés importar
          <Boton className="h-[34px] px-3.5" disabled={!puede('clientes', 'editar')} onClick={() => setAbierto({ tipo: 'clientes', archivo: null })}>Clientes</Boton>
          <Boton className="h-[34px] px-3.5" disabled={!puede('proveedores', 'editar')} onClick={() => setAbierto({ tipo: 'proveedores', archivo: null })}>Proveedores</Boton>
        </div>
        {!productos && <p className="text-[12px] text-texto-3">Para importar productos hace falta poder editar Inventario.</p>}
      </section>
      <div className="flex min-w-0 max-w-[400px] flex-[1_1_320px] flex-col gap-4">
        <section className={cn(panel, 'flex flex-col gap-2 px-5 py-[18px]')}>
          <h2 className="mb-1 text-[15px] font-semibold">Exportar a Excel</h2>
          {exportaciones.filter(e => e.ver).map(e => (
            <button key={e.label} type="button" onClick={() => void exportar(e.fn, e.ok)}
              className="flex items-center justify-between border-t border-borde py-[11px] text-left text-[14px] hover:text-acento-texto">
              {e.label}<span className="text-texto-3" aria-hidden="true">↓</span>
            </button>
          ))}
          {puede('inventario', 'ver') && !puede('inventario', 'editar') && <p className="text-[12px] text-texto-3">Los productos se exportan sin costos (tu rol no los ve).</p>}
        </section>
        <ImportacionesAnteriores clave={clave} />
      </div>
      {abierto && <AsistenteImportar tipo={abierto.tipo} inicial={abierto.archivo} onCerrar={() => { setAbierto(null); setClave(k => k + 1) }} />}
    </div>
  )
}

export default PanelExcel
