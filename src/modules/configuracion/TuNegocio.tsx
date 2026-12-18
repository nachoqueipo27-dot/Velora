import { useEffect, useState } from 'react'
import { Check, Info, Plus } from 'lucide-react'
import { cn } from '../../lib/utils'
import { exigirEditar, useEdicion } from '../../lib/permisos'
import { guardarRubros, useRubros } from '../../lib/modulos'
import { datosDeVarios } from '../../lib/modulosDatos'
import {
  cambiarRubro, listaPrendidos, moduloPorId, queCambia, quitarSecundario, rubroPorId, sacar, textoSacaste,
  type ModuloId, type RubroId, type RubrosDelNegocio,
} from '../../lib/rubros'
import { useNavigationStore } from '../../store/navigationStore'
import { toast } from '../../store/toastStore'
import { Boton, Dialogo } from '../../components/ui/kit'
import { ElegirRubro, IconoRubro, PastillaModulo, Trazo } from '../../components/rubros/piezas'

// Configuración → Tu negocio (59, ConfigTuNegocio.dc.html): el rubro principal y el que va con "También
// tenés", y lo que está prendido con su origen. Cambiar el rubro son dos pasos: elegir el nuevo (con lo
// que se suma y lo que sigue igual) y, si el nuevo no usa algo del anterior, preguntar si se saca.
// Nunca se apaga nada solo: lo que no se marca queda prendido.

type Cual = 'principal' | 'secundario'
const tarjeta = 'rounded-[18px] border border-borde bg-superficie'

/** La etiqueta de origen de un módulo prendido. */
const Origen = ({ id, n }: { id: ModuloId; n: RubrosDelNegocio }) => {
  const o = n.modulos[id]?.origen ?? 'vos'
  return (
    <span className={cn('shrink-0 whitespace-nowrap rounded-pastilla px-2.5 py-[3px] text-[11.5px] font-medium',
      o === 'principal' ? 'bg-acento-suave text-acento-texto' : o === 'secundario' ? 'bg-superficie-suave text-texto' : 'bg-info/10 text-info')}>
      {o === 'principal' ? rubroPorId(n.rubro).nombre : o === 'secundario' && n.rubroSecundario ? rubroPorId(n.rubroSecundario).nombre : 'La sumaste vos'}
    </span>
  )
}

export const TuNegocio = () => {
  const n = useRubros()
  const ed = useEdicion('configuracion')
  const [cambiando, setCambiando] = useState<Cual | null>(null)
  const p = rubroPorId(n.rubro), s = n.rubroSecundario ? rubroPorId(n.rubroSecundario) : null
  const prendidos = listaPrendidos(n)

  const quitar = async () => {
    try {
      exigirEditar('configuracion')
      await guardarRubros(quitarSecundario(n), `Quitó el segundo rubro: ${s!.nombre}`)
      toast.success(`Quitaste ${s!.nombre}. Sus funciones siguen prendidas.`)
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar.') }
  }

  return (
    <>
      <div className={cn(tarjeta, 'px-[22px] py-1.5')} data-ayuda="negocio-rubros">
        <div className="flex flex-wrap items-center gap-4 border-b border-borde py-4">
          <IconoRubro rubro={p.id} tamano={22} className="h-[46px] w-[46px] rounded-[13px]" />
          <div className="flex-[1_1_300px]">
            <div className="font-mono text-etiqueta uppercase text-acento-texto">Rubro principal</div>
            <div className="mt-0.5 text-[17px] font-semibold">{p.nombre}</div>
            <div className="mt-0.5 text-[13px] text-texto-2">{p.nichos}</div>
          </div>
          <Boton onClick={() => setCambiando('principal')} {...ed}>Cambiar</Boton>
          <div className="-mt-1 basis-full pl-[62px] text-[12.5px] text-texto-2">Ordena el menú: lo primero que ves al entrar es lo de este rubro.</div>
        </div>
        {s ? (
          <div className="flex flex-wrap items-center gap-4 py-4">
            <IconoRubro rubro={s.id} tamano={22} className="h-[46px] w-[46px] rounded-[13px]" />
            <div className="flex-[1_1_300px]">
              <div className="font-mono text-etiqueta uppercase text-texto-3">También tenés</div>
              <div className="mt-0.5 text-[17px] font-semibold">{s.nombre}</div>
              <div className="mt-0.5 text-[13px] text-texto-2">{s.nichos}</div>
            </div>
            <Boton onClick={() => setCambiando('secundario')} {...ed}>Cambiar</Boton>
            <Boton onClick={() => void quitar()} {...ed}>Quitar</Boton>
            <div className="-mt-1 basis-full pl-[62px] text-[12.5px] text-texto-2">Suma sus funciones a las de tu rubro principal. Si lo quitás, sus funciones quedan prendidas hasta que las saques.</div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-4 py-4">
            <span className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-[13px] border-[1.5px] border-dashed border-borde-fuerte text-texto-2"><Plus size={18} aria-hidden="true" /></span>
            <div className="flex-[1_1_300px]">
              <div className="text-[15px] font-medium">¿También tenés otro rubro?</div>
              <div className="mt-0.5 text-[12.5px] text-texto-2">Por ejemplo, una cafetería dentro de la panadería. Podés sumar uno, como máximo.</div>
            </div>
            <Boton onClick={() => setCambiando('secundario')} {...ed}>Sumar un segundo rubro</Boton>
          </div>
        )}
      </div>

      <div className={cn(tarjeta, 'px-[22px] pb-2 pt-[18px]')} data-ayuda="negocio-prendidas">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="text-[16px] font-semibold">Funciones prendidas <span className="font-mono text-[13px] font-normal text-texto-3">· {prendidos.length} {prendidos.length === 1 ? 'función' : 'funciones'}</span></h2>
          <button type="button" onClick={() => useNavigationStore.getState().pedir({ modulo: 'configuracion', seccion: 'mas-funciones' })}
            className="text-[13.5px] font-medium text-acento-texto hover:underline">Sumar o sacar en Más funciones →</button>
        </div>
        <div className="mt-2 flex flex-col">
          {prendidos.map(id => {
            const m = moduloPorId(id)
            return (
              <div key={id} className="flex items-center gap-3.5 border-t border-borde py-3">
                <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-control bg-superficie-suave"><Trazo d={m.icono} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[14.5px] font-medium">{m.nombre}{!m.disponible && <span className="ml-2 text-[12px] font-normal text-texto-3">Próximamente</span>}</span>
                  <span className="mt-px block text-[12.5px] text-texto-2">{m.ayuda}</span>
                </span>
                <Origen id={id} n={n} />
              </div>
            )
          })}
          {!prendidos.length && <p className="border-t border-borde py-4 text-[13px] text-texto-2">No hay ninguna función prendida. Sumalas en Más funciones.</p>}
        </div>
      </div>

      <div className="flex items-start gap-2.5 rounded-panel border border-borde bg-superficie-suave px-[18px] py-3.5 text-[13px] leading-normal">
        <Info size={16} className="mt-0.5 shrink-0 text-texto-2" aria-hidden="true" />
        <span><strong className="font-semibold">Siempre incluido, en todos los rubros:</strong> vender y caja, cobros con Mercado Pago y transferencias, facturación ARCA, clientes, devoluciones y notas de crédito, equipo y reportes. No se pueden sacar.</span>
      </div>

      {cambiando && <CambiarRubro key={cambiando} cual={cambiando} n={n} onCerrar={() => setCambiando(null)} />}
    </>
  )
}

/** El cambio en dos pasos. `n` se congela al abrir: el paso 2 pregunta por lo que traía el rubro de antes. */
const CambiarRubro = ({ cual, n: actual, onCerrar }: { cual: Cual; n: RubrosDelNegocio; onCerrar: () => void }) => {
  const [n] = useState(actual)
  const viejo = cual === 'principal' ? n.rubro : n.rubroSecundario
  const otro = cual === 'principal' ? n.rubroSecundario : n.rubro
  const [nuevo, setNuevo] = useState<RubroId | null>(viejo)
  const [noUsa, setNoUsa] = useState<ModuloId[] | null>(null)
  const [marcadas, setMarcadas] = useState<ModuloId[]>([])
  const [datos, setDatos] = useState<Partial<Record<ModuloId, string>>>({})
  const [guardando, setGuardando] = useState(false)
  useEffect(() => { if (noUsa?.length) void datosDeVarios(noUsa).then(setDatos) }, [noUsa])

  const seInvierte = !!nuevo && nuevo === otro
  const cambio = nuevo && nuevo !== viejo && !seInvierte ? queCambia(viejo, nuevo, { modulos: n.modulos, otro }) : null
  const titulo = cual === 'principal' ? 'Cambiar el rubro principal' : viejo ? 'Cambiar el segundo rubro' : 'Sumar un segundo rubro'

  const guardar = async (f: () => Promise<void>) => {
    setGuardando(true)
    try { exigirEditar('configuracion'); await f() } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar.') } finally { setGuardando(false) }
  }
  const confirmar = () => guardar(async () => {
    const r = rubroPorId(nuevo!)
    await guardarRubros(cambiarRubro(n, cual, nuevo!), cual === 'principal' ? `Cambió el rubro a ${r.nombre}` : `${viejo ? 'Cambió' : 'Sumó'} el segundo rubro: ${r.nombre}`)
    if (cambio?.noUsa.length) setNoUsa(cambio.noUsa)
    else { toast.success(cual === 'principal' ? `Tu rubro ahora es ${r.nombre}.` : `Sumaste ${r.nombre}.`); onCerrar() }
  })
  const sacarMarcadas = () => guardar(async () => {
    const { negocio, tambien } = sacar(cambiarRubro(n, cual, nuevo!), marcadas)
    const fuera = [...marcadas, ...tambien]
    await guardarRubros(negocio, 'Sacó funciones', fuera.map(id => moduloPorId(id).nombre).join(', '))
    toast.success(textoSacaste(fuera))
    onCerrar()
  })

  if (noUsa) {
    const arrastra = sacar(cambiarRubro(n, cual, nuevo!), marcadas).tambien
    return (
      <Dialogo abierto titulo={`Tu rubro nuevo no usa: ${noUsa.map(id => moduloPorId(id).nombre).join(', ')}. ¿Las sacamos?`} onCerrar={onCerrar} ancho="w-[600px]"
        acciones={<>
          <Boton onClick={onCerrar} disabled={guardando}>Dejar todo</Boton>
          <Boton principal onClick={() => void sacarMarcadas()} disabled={!marcadas.length || guardando}>Sacar las marcadas{marcadas.length ? ` (${marcadas.length})` : ''}</Boton>
        </>}>
        <div className="flex flex-col gap-4">
          <div role="status" className="flex items-center gap-2.5 rounded-[12px] bg-ok-suave px-3.5 py-2.5 text-[13.5px] font-medium text-ok">
            <Check size={16} aria-hidden="true" /><span>{cual === 'principal' ? `Tu rubro ahora es ${rubroPorId(nuevo!).nombre}.` : `Ahora también tenés ${rubroPorId(nuevo!).nombre}.`} Ya se sumaron sus funciones.</span>
          </div>
          <p className="text-[13.5px] leading-normal text-texto-2">Siguen prendidas hasta que decidas. Marcá las que ya no vas a usar.</p>
          <div className="rounded-tarjeta border border-borde px-4 py-0.5">
            {noUsa.map(id => (
              <label key={id} className="flex cursor-pointer items-start gap-3 border-b border-borde py-3 last:border-0">
                <input type="checkbox" checked={marcadas.includes(id)} className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-texto"
                  onChange={e => setMarcadas(m => (e.target.checked ? [...m, id] : m.filter(x => x !== id)))} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[14.5px] font-medium">{moduloPorId(id).nombre}</span>
                  <span className="mt-px block text-[12.5px] text-texto-2">{moduloPorId(id).ayuda}</span>
                  {datos[id] && <span className="mt-[3px] block text-[12.5px] text-acento-texto">{datos[id]}</span>}
                </span>
              </label>
            ))}
          </div>
          {arrastra.length > 0 && <p className="text-[12.5px] leading-normal text-alerta">También se {arrastra.length > 1 ? 'sacan' : 'saca'} {arrastra.map(id => moduloPorId(id).nombre).join(', ')}: {arrastra.length > 1 ? 'necesitan' : 'necesita'} lo que marcaste.</p>}
          <p className="text-[12.5px] leading-normal text-texto-2">No se borra nada. Si las volvés a sumar, está todo como lo dejaste.</p>
        </div>
      </Dialogo>
    )
  }

  return (
    <Dialogo abierto titulo={titulo} onCerrar={onCerrar} ancho="w-[880px]"
      acciones={<>
        <Boton onClick={onCerrar} disabled={guardando}>Cancelar</Boton>
        <Boton principal onClick={() => void confirmar()} disabled={!nuevo || nuevo === viejo || guardando}>
          {!nuevo || nuevo === viejo ? 'Elegí un rubro' : viejo ? `Cambiar a ${rubroPorId(nuevo).nombre}` : `Sumar ${rubroPorId(nuevo).nombre}`}
        </Boton>
      </>}>
      <div className="flex flex-col gap-[18px]">
        <p className="-mt-2 text-[13.5px] text-texto-2">{viejo ? `Hoy: ${rubroPorId(viejo).nombre}. Elegí el nuevo.` : `Se suma a ${rubroPorId(n.rubro).nombre}. Elegí cuál.`}</p>
        <ElegirRubro valor={nuevo} onElegir={setNuevo} sacar={cual === 'secundario' && !viejo ? [n.rubro] : []}
          nota={{ ...(viejo ? { [viejo]: 'hoy' } : {}), ...(otro ? { [otro]: cual === 'principal' ? 'el segundo' : 'el principal' } : {}) }} />
        {seInvierte && (
          <div className="rounded-tarjeta border border-borde bg-superficie-suave px-4 py-3.5 text-[13px] leading-normal">
            {rubroPorId(nuevo).nombre} ya es tu {cual === 'principal' ? 'segundo rubro: se dan vuelta' : 'rubro principal: se dan vuelta'}. No cambia ninguna función, solo el orden del menú.
          </div>
        )}
        {cambio && (
          <div className="flex flex-col gap-2.5 rounded-tarjeta border border-borde bg-superficie-suave px-4 py-3.5">
            <div className="text-[14px] font-semibold">Qué cambia</div>
            <div className="flex flex-wrap items-start gap-3">
              <span className="flex-[0_0_110px] pt-1.5 text-[13px] text-texto-2">Se suman</span>
              <span className="flex flex-[1_1_400px] flex-wrap gap-1.5">
                {cambio.suman.map(id => <PastillaModulo key={id} id={id} tono="acento" />)}
                {!cambio.suman.length && <span className="pt-1.5 text-[13px] text-texto-2">Nada nuevo: ya tenés todo lo de ese rubro.</span>}
              </span>
            </div>
            <div className="flex flex-wrap items-start gap-3">
              <span className="flex-[0_0_110px] pt-1.5 text-[13px] text-texto-2">Siguen igual</span>
              <span className="flex flex-[1_1_400px] flex-wrap gap-1.5">{cambio.siguen.map(id => <PastillaModulo key={id} id={id} tono="blanco" />)}</span>
            </div>
            <div className="border-t border-borde pt-2.5 text-[12.5px] leading-normal text-texto-2">No se apaga ni se borra nada. Lo que no uses, sacalo después desde Más funciones.</div>
          </div>
        )}
      </div>
    </Dialogo>
  )
}
