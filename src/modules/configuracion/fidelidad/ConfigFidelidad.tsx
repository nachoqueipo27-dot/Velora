import { useCallback, useEffect, useState } from 'react'
import { Cake, Coins, Gift, Star } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { toast } from '../../../store/toastStore'
import { useEdicion } from '../../../lib/permisos'
import { autorizar } from '../../../lib/autorizacion'
import { CONFIG_FIDELIDAD_FABRICA, guardarConfigFidelidad, leerConfigFidelidad, type ConfigFidelidad as Cfg } from '../../../lib/fidelidad/config'
import { recalcularMetricas } from '../../../lib/fidelidad/metricas'
import { cambiarEstadoPrograma, listarProgramas, reglaDe, resumenProgramas, TIPOS, type Programa, type TipoPrograma } from '../../../lib/fidelidad/programas'
import { Boton, campo, panel } from '../../../components/ui/kit'
import { EditorPremio } from './EditorPremio'
import { ImportarHistorial } from './ImportarHistorial'
import { AvisosFidelidad } from './AvisosFidelidad'
import { estaActivo, leerConfigAvisos } from '../../../lib/whatsapp/plantillas'
import { TIPOS_FIDELIDAD } from '../../../lib/fidelidad/avisos'

// Configuración → Fidelidad (Fidelidad.dc.html, vista "programas"): las tarjetas de los premios
// (estado, clientas, canjes del mes), "Crear premio", "Importar historial desde Excel" y cómo se
// calcula el estado de cada clienta. Crear, editar y pausar premios: dueño y encargado (o con la
// autorización de uno de ellos).

const ICONO: Record<TipoPrograma, { icono: typeof Gift; clase: string }> = {
  sellos: { icono: Gift, clase: 'bg-ok-suave text-ok' },
  niveles: { icono: Star, clase: 'bg-alerta-suave text-alerta' },
  cumple: { icono: Cake, clase: 'bg-acento-suave text-acento-texto' },
  puntos: { icono: Coins, clase: 'bg-superficie-suave text-texto-2' },
}

type Vista = { v: 'lista' } | { v: 'editor'; programa: Programa | null } | { v: 'importar' } | { v: 'avisos' }

export const ConfigFidelidad = () => {
  const ed = useEdicion('configuracion')
  const bloqueado = 'disabled' in ed
  const [vista, setVista] = useState<Vista>({ v: 'lista' })
  const [programas, setProgramas] = useState<Programa[] | null>(null)
  const [resumen, setResumen] = useState<Map<number, { clientas: number; canjesMes: number }>>(new Map())
  const [cfg, setCfg] = useState<Cfg>(CONFIG_FIDELIDAD_FABRICA)
  const [avisosActivos, setAvisosActivos] = useState<number | null>(null)
  const cargar = useCallback(() => {
    void leerConfigAvisos().then(c => setAvisosActivos(TIPOS_FIDELIDAD.filter(t => estaActivo(c, t)).length)).catch(() => {})
    void listarProgramas().then(setProgramas).catch(e => { console.error('premios', e); setProgramas([]) })
    void resumenProgramas().then(setResumen).catch(() => {})
  }, [])
  useEffect(() => { cargar(); void leerConfigFidelidad().then(setCfg) }, [cargar])

  const permiso = async (titulo: string) => !!(await autorizar({ accion: 'configurar_fidelidad', titulo }))
  const cambiarEstado = async (p: Programa, estado: 'activo' | 'pausado') => {
    if (!(await permiso(`${estado === 'pausado' ? 'Pausar' : 'Activar'} «${p.nombre}»`))) return
    try { await cambiarEstadoPrograma(p.id, estado); toast.success(estado === 'pausado' ? 'Premio pausado: no suma ni se ofrece hasta que lo actives' : 'Premio activo'); cargar() }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo cambiar') }
  }
  const cambiarCfg = async (cambio: Partial<Cfg>) => {
    const n = { ...cfg, ...cambio }
    setCfg(n)
    try { await guardarConfigFidelidad(n); await recalcularMetricas(); toast.success('Guardado') } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar') }
  }

  if (vista.v === 'editor') return <EditorPremio programa={vista.programa} onVolver={() => { setVista({ v: 'lista' }); cargar() }} />
  if (vista.v === 'importar') return <ImportarHistorial onVolver={() => { setVista({ v: 'lista' }); cargar() }} />
  if (vista.v === 'avisos') return <AvisosFidelidad onVolver={() => { setVista({ v: 'lista' }); cargar() }} />

  const sel = (valor: string | number, on: (v: string) => void, opciones: [string | number, string][]) => (
    <select value={String(valor)} onChange={e => on(e.target.value)} disabled={bloqueado} className={campo}>
      {opciones.map(([k, t]) => <option key={k} value={String(k)}>{t}</option>)}
    </select>
  )

  return (
    <div className="flex flex-col gap-5 text-cuerpo text-texto" data-ayuda="config-fidelidad">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Fidelidad</h2>
          <p className="mt-1 text-[13px] text-texto-2">Los premios para las clientas que vuelven. Los crean y cambian el dueño y el encargado.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Boton onClick={() => setVista({ v: 'importar' })} disabled={bloqueado} data-ayuda="importar-historial">Importar historial desde Excel</Boton>
          <Boton principal onClick={() => setVista({ v: 'editor', programa: null })} disabled={bloqueado} data-ayuda="crear-premio">Crear premio</Boton>
        </div>
      </header>

      <section aria-label="Premios" className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {programas === null && <p className="text-[13px] text-texto-3">Cargando…</p>}
        {programas?.length === 0 && (
          <div className={cn(panel, 'col-span-full px-5 py-6 text-center text-[13px] text-texto-2')}>
            Todavía no hay premios. Con <strong className="font-semibold text-texto">Crear premio</strong> armás una tarjeta de sellos, puntos, niveles o el regalo de cumpleaños.
          </div>
        )}
        {programas?.map(p => {
          const ic = ICONO[p.tipo], Icono = ic.icono, r = resumen.get(p.id)
          return (
            <div key={p.id} className={cn(panel, 'flex flex-col gap-2.5 px-4 py-3.5', p.estado === 'pausado' && 'opacity-70')}>
              <div className="flex items-center gap-3">
                <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-tarjeta', ic.clase)}><Icono size={18} aria-hidden="true" /></span>
                <div className="min-w-0 flex-1"><div className="truncate text-[14.5px] font-semibold">{p.nombre}</div><div className="text-[12px] text-texto-3">{TIPOS.find(t => t.id === p.tipo)?.nombre}</div></div>
                <select aria-label={`Estado de ${p.nombre}`} value={p.estado} disabled={bloqueado} onChange={e => void cambiarEstado(p, e.target.value as 'activo' | 'pausado')}
                  className="h-8 rounded-control border border-borde-fuerte bg-superficie px-2 text-[12.5px]">
                  <option value="activo">Activo</option><option value="pausado">Pausado</option>
                </select>
              </div>
              <div className="text-[13px] text-texto-2">{reglaDe(p)}</div>
              <div className="flex flex-wrap items-center gap-4 border-t border-borde pt-2 text-[12.5px] text-texto-2">
                <span><strong className="font-mono font-semibold text-texto">{r?.clientas ?? 0}</strong> clientas</span>
                <span><strong className="font-mono font-semibold text-texto">{r?.canjesMes ?? 0}</strong> canjes este mes</span>
                <span className="flex-1" />
                <button type="button" disabled={bloqueado} onClick={() => setVista({ v: 'editor', programa: p })} className="text-[12.5px] font-medium text-texto underline-offset-2 hover:underline disabled:opacity-40">Editar</button>
              </div>
            </div>
          )
        })}
      </section>

      <button type="button" onClick={() => setVista({ v: 'avisos' })} className={cn(panel, 'flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 text-left hover:border-borde-fuerte')} data-ayuda="avisos-fidelidad">
        <span><span className="block text-[15px] font-semibold">Avisos automáticos por WhatsApp</span>
          <span className="block text-[12.5px] text-texto-2">«Volvé cuando te toca», «Te falta 1», «Ganaste un premio», «Te extrañamos», cumpleaños y nivel. Solo a quienes aceptan avisos.</span></span>
        <span className="text-[13px] text-texto-2">{avisosActivos ?? '…'} de {TIPOS_FIDELIDAD.length} activos · Configurar</span>
      </button>

      <section aria-label="Estado de cada clienta" className={cn(panel, 'flex flex-col gap-3 px-5 py-4')} data-ayuda="estado-clientas">
        <div>
          <h3 className="text-[15px] font-semibold">Cómo se calcula el estado de cada clienta</h3>
          <p className="text-[12.5px] text-texto-2">Según su propio ritmo, no uno fijo para todas.</p>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <label className="flex flex-col gap-1.5 text-[12.5px] text-texto-2">Frecuente desde
            {sel(cfg.frecuenteDesde, v => void cambiarCfg({ frecuenteDesde: Number(v) as Cfg['frecuenteDesde'] }), [[3, '3 visitas'], [4, '4 visitas'], [5, '5 visitas']])}
            <span className="text-[12px] text-texto-3">Con menos visitas, es nueva.</span>
          </label>
          <label className="flex flex-col gap-1.5 text-[12.5px] text-texto-2">En riesgo si se atrasa
            {sel(cfg.riesgo, v => void cambiarCfg({ riesgo: v as Cfg['riesgo'] }), [['mitad', 'La mitad de su ritmo'], ['ritmo', 'Su ritmo completo'], ['doble', 'El doble']])}
            <span className="text-[12px] text-texto-3">Si viene cada 30 días y pasan 45 sin venir, con «la mitad» ya está en riesgo.</span>
          </label>
          <label className="flex flex-col gap-1.5 text-[12.5px] text-texto-2">Perdida después de
            {sel(cfg.perdida, v => void cambiarCfg({ perdida: v as Cfg['perdida'] }), [['x3', '3 veces su ritmo'], ['6m', '6 meses sin venir'], ['12m', '1 año sin venir']])}
            <span className="text-[12px] text-texto-3">Desde ahí se la cuenta como que no volvió.</span>
          </label>
        </div>
      </section>
    </div>
  )
}
