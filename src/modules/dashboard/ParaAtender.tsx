import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, ChevronRight } from 'lucide-react'
import { cn } from '../../lib/utils'
import { Boton, Dialogo } from '../../components/ui/kit'
import { useNavigationStore } from '../../store/navigationStore'
import { usePermiso } from '../../lib/permisos'
import { useModulo } from '../../lib/modulos'
import { useRecarga } from '../../lib/refrescar'
import { useSyncStore } from '../../sync/motor'
import { useBandejaStore } from '../../lib/whatsapp/bandeja'
import { procesarVencimientos } from '../../lib/agenda/paquetes'
import { armarAvisos, recolectar, tarjetasVisibles, type AvisoInicio, type TonoAviso, type VeModulos } from '../../lib/paraAtender'
import { BandejaAvisos } from './BandejaAvisos'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { rolDeFabrica } from '../../lib/roles'
import { vencimientoActual } from '../../lib/licencia'
import { DIAS_AVISO, PRECIO_MENSUAL, textoAviso } from '../../lib/vencimiento'
import { formatearPesos } from '../../lib/dinero'
import { Vencimientos, type Lista } from './Vencimientos'

// Inicio → "Para atender" (Inicio.dc.html): hasta 4 tarjetas ordenadas por urgencia (si hay más, la
// última dice "y N más" y abre la lista completa). Sin nada: "Todo en orden", en verde.

const COLOR: Record<TonoAviso, { texto: string; punto: string }> = {
  error: { texto: 'text-error', punto: 'bg-error' },
  alerta: { texto: 'text-alerta', punto: 'bg-alerta' },
  acento: { texto: 'text-acento-texto', punto: 'bg-acento' },
  neutro: { texto: 'text-texto-3', punto: 'bg-texto-3' },
}
const tarjeta = 'flex min-h-[44px] flex-col gap-1.5 rounded-tarjeta border border-borde bg-superficie px-4 py-3.5 text-left transition-colors hover:border-borde-fuerte'

/** Qué módulos ve el usuario (para no avisar de lo que no puede resolver). */
export function useVeModulos(): VeModulos {
  const vis = useNavigationStore(s => s.modulosVisibles)
  const conStock = useModulo('stock') // 59: sin Stock, Productos y precios puede seguir (servicios, precios), pero sin avisos de stock
  const finanzas = usePermiso('finanzas') !== 'sin_acceso'
  const usuario = useAuthGlobalStore(s => s.usuario)
  // 47: el aviso de la licencia mensual, al dueño y al encargado.
  const licencia = !usuario ? null : usuario.esAdminGeneral ? 'dueno' as const : rolDeFabrica(usuario.rol ?? '') === 'encargado' ? 'encargado' as const : null
  return {
    licencia,
    caja: vis.includes('caja-diaria'), agenda: vis.includes('agenda'), inventario: conStock && vis.includes('inventario'),
    proveedores: vis.includes('proveedores'), ot: vis.includes('ordenes-trabajo'), presupuestos: vis.includes('presupuestos'),
    finanzas, configuracion: vis.includes('configuracion'),
  }
}

export const ParaAtender = ({ clave }: { clave: string }) => {
  const ve = useVeModulos()
  const { setModule, pedir } = useNavigationStore()
  const ultimaSync = useSyncStore(s => s.ultimaSync)
  const [avisos, setAvisos] = useState<AvisoInicio[] | null>(null)
  const [lista, setLista] = useState(false)
  const [bandeja, setBandeja] = useState(false)
  const [lotes, setLotes] = useState<Lista | null>(null)
  const calcularBandeja = useBandejaStore(s => s.calcular)
  const llave = JSON.stringify(ve)

  const cargar = useCallback(async () => {
    const d = await recolectar(ve, {
      avisosWhatsapp: async () => { await useBandejaStore.getState().calcular(); return useBandejaStore.getState().pendientes.length },
      licencia: () => {
        const v = vencimientoActual()
        const texto = v ? textoAviso(v, formatearPesos(PRECIO_MENSUAL, { sinCentavosSiCero: true }), ve.licencia === 'dueno') : null
        return texto && v?.dias !== null && v!.dias! <= DIAS_AVISO ? { texto, dias: v!.dias! } : null
      },
    })
    setAvisos(armarAvisos(d, ve))
  }, [llave]) // eslint-disable-line react-hooks/exhaustive-deps

  // 39c: el vencimiento de los paquetes (una vez por día) antes de calcular los avisos.
  useEffect(() => { void procesarVencimientos().catch(e => console.error('paquetes: vencimientos', e)).finally(() => void cargar()) }, [cargar, clave, ultimaSync])
  useRecarga('dashboard', cargar)

  const ir = (a: AvisoInicio) => {
    setLista(false)
    const d = a.destino
    if ('abrir' in d) { if (d.abrir === 'whatsapp') setBandeja(true); else setLotes(d.abrir); return }
    if (d.seccion) pedir({ modulo: d.ir, seccion: d.seccion, id: d.id })
    else setModule(d.ir)
  }

  const { tarjetas, resto } = tarjetasVisibles(avisos ?? [])

  return (
    <section aria-labelledby="para-atender" className="flex flex-col gap-2">
      <h2 id="para-atender" className="mx-1 text-[13px] font-semibold text-texto-2">
        Para atender{avisos?.length ? <span className="font-mono font-medium text-acento-texto"> · {avisos.length}</span> : null}
      </h2>
      {avisos === null ? (
        <div className="rounded-tarjeta border border-borde bg-superficie px-4 py-3.5 text-[13px] text-texto-3">Buscando qué hay para atender…</div>
      ) : avisos.length === 0 ? (
        <div className="flex items-center gap-3 rounded-tarjeta border border-ok/30 bg-ok-suave px-4 py-3.5 text-ok">
          <CheckCircle2 size={18} aria-hidden="true" />
          <span><span className="block text-[14.5px] font-medium">Todo en orden</span><span className="block text-[12.5px]">No hay nada pendiente para hoy.</span></span>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
          {tarjetas.map(a => (
            <button key={a.clave} type="button" onClick={() => ir(a)} className={tarjeta}>
              <span className={cn('flex items-center gap-2 font-mono text-etiqueta', COLOR[a.tono].texto)}>
                <span aria-hidden="true" className={cn('h-2 w-2 rounded-full', COLOR[a.tono].punto)} />{a.etiqueta}
              </span>
              <span className="text-[14.5px] font-medium leading-snug text-texto">{a.texto}</span>
              <span className="text-[12.5px] text-texto-2">{a.accion} →</span>
            </button>
          ))}
          {resto > 0 && (
            <button type="button" onClick={() => setLista(true)} className={tarjeta}>
              <span className="flex items-center gap-2 font-mono text-etiqueta text-texto-3"><span aria-hidden="true" className="h-2 w-2 rounded-full bg-texto-3" />MÁS</span>
              <span className="text-[14.5px] font-medium leading-snug text-texto">y {resto} más</span>
              <span className="text-[12.5px] text-texto-2">Ver la lista completa →</span>
            </button>
          )}
        </div>
      )}

      <Dialogo abierto={lista} titulo={`Para atender · ${avisos?.length ?? 0}`} onCerrar={() => setLista(false)} ancho="w-[620px]"
        acciones={<Boton onClick={() => setLista(false)}>Cerrar</Boton>}>
        <div className="flex flex-col">
          {(avisos ?? []).map(a => (
            <button key={a.clave} type="button" onClick={() => ir(a)}
              className="flex w-full items-center gap-3 border-t border-borde py-3 text-left first:border-t-0 hover:text-texto-2">
              <span className={cn('w-[104px] shrink-0 font-mono text-etiqueta', COLOR[a.tono].texto)}>{a.etiqueta}</span>
              <span className="min-w-0 flex-1 text-seccion">{a.texto}</span>
              <span className="shrink-0 text-[12.5px] text-texto-2">{a.accion}</span>
              <ChevronRight size={16} className="shrink-0 text-texto-3" aria-hidden="true" />
            </button>
          ))}
        </div>
      </Dialogo>

      <BandejaAvisos abierta={bandeja} onCerrar={() => { setBandeja(false); void calcularBandeja().then(cargar) }} />
      <Vencimientos abierta={lotes} onCerrar={() => setLotes(null)} onCambio={() => void cargar()} />
    </section>
  )
}
