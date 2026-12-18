import { useState } from 'react'
import { Check, ShieldCheck } from 'lucide-react'
import { guardarRubros, useRubros } from '../../lib/modulos'
import { cambiarRubro, motivoRubro, rubroPorId, type RubroId } from '../../lib/rubros'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { useNavigationStore } from '../../store/navigationStore'
import { useNegocioStore } from '../../store/negocioStore'
import { useOnboardingStore } from '../../store/onboardingStore'
import { toast } from '../../store/toastStore'
import { Boton } from '../../components/ui/kit'
import { ElegirRubro, IconoRubro } from '../../components/rubros/piezas'

// "Ahora Velora se ordena por rubro" (59, AvisoRubro.dc.html): una sola vez, al dueño de un comercio que
// ya usaba Velora y sobre el Inicio. Dice qué rubro le elegimos y por qué, y que no se apagó nada. Sí lo
// deja; Cambiar muestra los 12. Mientras no conteste, vuelve a aparecer al entrar al Inicio.

/** En el modo capturas (datos de demostración) no tapa las pantallas. */
const CAPTURAS = import.meta.env.DEV && import.meta.env.VITE_CAPTURAS === '1'

export const AvisoRubro = () => {
  const n = useRubros()
  const datos = useNegocioStore(s => s.datos)
  const cargado = useNegocioStore(s => s.cargado)
  const soyDueno = useAuthGlobalStore(s => s.usuario?.esAdminGeneral ?? false)
  const bloqueado = useAuthGlobalStore(s => s.bloqueado)
  const enInicio = useNavigationStore(s => s.activeModule === 'dashboard')
  const listo = useOnboardingStore(s => s.completado && !s.relanzado)
  const [cambiar, setCambiar] = useState(false)
  const [elegido, setElegido] = useState<RubroId | null>(null)
  const [guardando, setGuardando] = useState(false)

  if (CAPTURAS || !cargado || !datos.modulos || datos.avisoRubroVisto || !soyDueno || bloqueado || !enInicio || !listo) return null
  const r = rubroPorId(n.rubro), sel = elegido ?? n.rubro
  const motivo = motivoRubro(n.rubro, n.modulos)

  const guardar = async (rubro: RubroId) => {
    setGuardando(true)
    try {
      await guardarRubros(rubro === n.rubro ? n : cambiarRubro(n, 'principal', rubro), `Confirmó su rubro: ${rubroPorId(rubro).nombre}`)
      if (rubro !== n.rubro) toast.success(`Tu rubro ahora es ${rubroPorId(rubro).nombre}. Lo que ya usabas sigue prendido.`)
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar el rubro.') } finally { setGuardando(false) }
  }

  return (
    <div className="fixed inset-0 z-[95] flex items-start justify-center overflow-y-auto bg-texto/40 px-6 py-16 animate-overlay-in">
      {!cambiar ? (
        <div role="dialog" aria-modal="true" aria-labelledby="aviso-rubro" className="flex w-full max-w-[560px] flex-col gap-[18px] rounded-[20px] bg-superficie p-[30px] text-cuerpo text-texto shadow-lg animate-modal-in">
          <div>
            <div className="font-mono text-etiqueta uppercase text-acento-texto">Novedad de esta versión</div>
            <h2 id="aviso-rubro" className="mt-2 text-[24px] font-semibold leading-tight tracking-[-0.02em]">Ahora Velora se ordena por rubro.</h2>
            <p className="mt-2 text-[15px] leading-normal">Elegimos el tuyo: <strong className="font-semibold">{r.nombre}</strong>. ¿Es correcto?</p>
          </div>
          <div className="flex items-center gap-3.5 rounded-panel border border-borde px-4 py-3.5">
            <IconoRubro rubro={r.id} tamano={22} className="h-[46px] w-[46px] rounded-[13px]" />
            <span className="min-w-0 flex-1"><span className="block text-[16px] font-semibold">{r.nombre}</span><span className="mt-0.5 block text-[13px] text-texto-2">{r.nichos}</span></span>
          </div>
          <div className="flex flex-col gap-2.5 text-[13.5px] leading-normal">
            {motivo && <div className="flex items-start gap-2.5"><Check size={16} className="mt-0.5 shrink-0 text-texto-2" aria-hidden="true" /><span>{motivo}</span></div>}
            <div className="flex items-start gap-2.5">
              <ShieldCheck size={16} className="mt-0.5 shrink-0 text-ok" aria-hidden="true" />
              <span>No apagamos nada. Lo que tenías prendido sigue igual, y lo que no es de tu rubro lo encontrás en Configuración → Más funciones.</span>
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t border-borde pt-[18px]">
            <Boton className="h-11" onClick={() => { setElegido(n.rubro); setCambiar(true) }} disabled={guardando}>Cambiar</Boton>
            <Boton principal className="h-11 px-6" onClick={() => void guardar(n.rubro)} disabled={guardando} autoFocus>Sí</Boton>
          </div>
        </div>
      ) : (
        <div role="dialog" aria-modal="true" aria-labelledby="aviso-cambiar" className="flex w-full max-w-[880px] flex-col gap-[18px] rounded-[20px] bg-superficie p-7 text-cuerpo text-texto shadow-lg animate-modal-in">
          <div>
            <button type="button" onClick={() => setCambiar(false)} className="text-[13px] text-texto-2 hover:text-texto">← Volver</button>
            <h2 id="aviso-cambiar" className="mt-2 text-[22px] font-semibold tracking-[-0.01em]">¿Qué negocio tenés?</h2>
            <p className="mt-1 text-[13.5px] text-texto-2">Elegí el que más se parece al tuyo. Si hacés dos cosas, el segundo rubro se suma después en Configuración → Tu negocio.</p>
          </div>
          <ElegirRubro valor={sel} onElegir={setElegido} nota={{ [n.rubro]: 'el que elegimos' }} />
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-borde pt-[18px]">
            <span className="text-[13px] text-texto-2">Tampoco se apaga nada si elegís otro.</span>
            <Boton principal className="h-11 px-6" onClick={() => void guardar(sel)} disabled={guardando}>Guardar: {rubroPorId(sel).nombre}</Boton>
          </div>
        </div>
      )}
    </div>
  )
}
