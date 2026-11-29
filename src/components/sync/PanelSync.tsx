import { CloudUpload, DatabaseBackup } from 'lucide-react'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { confirmarUnion, reintentarSync, useSyncStore } from '../../sync/motor'
import { ElegirLocal } from '../../modules/licencia/ElegirLocal'
import { Boton } from '../ui/kit'

// Multi-local (desde 3.7.0): lo que la sincronización necesita mostrar fuera de la barra.
//  - Primera PC de la licencia: "Subiendo tus datos (35 %)".
//  - PC que se suma con datos propios: aviso, backup y bajada de los datos compartidos.
//  - PC sin local: el paso "¿En qué local está esta computadora?".

const Barra = ({ titulo, progreso }: { titulo: string; progreso: number | null }) => (
  <div role="status" aria-live="polite" className="fixed bottom-12 right-5 z-[880] flex w-[320px] flex-col gap-2 rounded-tarjeta border border-borde bg-superficie p-4 text-cuerpo text-texto shadow-lg">
    <div className="flex items-center gap-2 text-[14px] font-medium"><CloudUpload size={16} className="text-acento-hover" aria-hidden="true" />{titulo} ({progreso ?? 0} %)</div>
    <div className="h-2 overflow-hidden rounded-pastilla bg-superficie-suave">
      <div className="h-full rounded-pastilla bg-texto transition-all duration-500" style={{ width: `${Math.max(3, progreso ?? 0)}%` }} />
    </div>
    <span className="text-[12px] text-texto-2">Podés seguir usando Velora mientras tanto.</span>
  </div>
)

export const PanelSync = () => {
  const { fase, progreso, locales } = useSyncStore()
  const soyDueno = useAuthGlobalStore(s => s.usuario?.esAdminGeneral ?? false)

  if (fase === 'subiendo_inicial') return <Barra titulo="Subiendo tus datos" progreso={progreso} />
  if (fase === 'bajando_inicial') return <Barra titulo="Bajando los datos compartidos" progreso={progreso} />

  if (fase === 'sin_local') {
    return (
      <div className="fixed inset-0 z-[890] overflow-y-auto">
        <ElegirLocal locales={locales} localId={null} alias={null} onListo={reintentarSync} />
      </div>
    )
  }

  if (fase === 'requiere_union') {
    return (
      <div className="fixed inset-0 z-[890] flex items-center justify-center bg-texto/30 p-6">
        <section role="dialog" aria-modal="true" aria-labelledby="union-t" className="flex w-[480px] max-w-full flex-col gap-4 rounded-panel border border-borde bg-superficie p-[26px] text-cuerpo text-texto shadow-lg">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-acento-suave"><DatabaseBackup size={22} className="text-acento-hover" aria-hidden="true" /></span>
            <div>
              <div className="font-mono text-etiqueta uppercase text-texto-3">Licencia multi-local</div>
              <h2 id="union-t" className="mt-1 text-[20px] font-semibold tracking-[-0.01em]">Esta PC tiene datos propios</h2>
            </div>
          </div>
          <p className="text-[14px] leading-normal text-texto-2">
            Para unirse a la licencia se usan los datos compartidos. Antes guardamos un backup de lo que hay acá.
          </p>
          <p className="text-[13px] leading-normal text-texto-2">
            Los productos, clientes, ventas y demás datos de esta computadora se reemplazan por los de las otras PCs de la licencia
            (no se mezclan dos catálogos). El backup queda en Configuración → Copias de seguridad por si necesitás algo.
          </p>
          {soyDueno
            ? <div className="flex justify-end"><Boton principal onClick={confirmarUnion}>Hacer el backup y unirme</Boton></div>
            : <p role="alert" className="rounded-control border border-alerta/30 bg-alerta-suave px-3 py-2 text-[13px] text-alerta">Pedile al dueño que entre en esta PC para unirla.</p>}
        </section>
      </div>
    )
  }
  return null
}
