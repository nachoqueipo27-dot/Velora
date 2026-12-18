import { Info } from 'lucide-react'
import { cn } from '../../lib/utils'
import { useOnboardingStore } from '../../store/onboardingStore'
import { esRubro, rubroPorId, type ModuloId, type RubroId } from '../../lib/rubros'
import { IconoRubro, PastillaModulo, PorFamilia } from '../../components/rubros/piezas'
import { Button } from '../../components/ui/Button'
import type { PasoProps } from './types'

// "¿Qué negocio tenés?" (59, RubroElegir.dc.html): el primer toque elige el rubro principal y el segundo,
// el que va con "También" (como máximo, dos). Abajo, lo que Velora va a traer de cada uno.

export const RubroElegir = ({ onNext, onBack }: PasoProps) => {
  const { data, updateData } = useOnboardingStore()
  const p = esRubro(data.rubro) ? data.rubro : null
  const s = p && esRubro(data.rubroSecundario) && data.rubroSecundario !== p ? data.rubroSecundario : null
  const poner = (rubro: RubroId | null, rubroSecundario: RubroId | null) => updateData({ rubro: rubro ?? '', rubroSecundario })

  const tocar = (id: RubroId) => {
    if (id === p) poner(s, null)
    else if (id === s) poner(p, null)
    else if (!p) poner(id, null)
    else poner(p, id)
  }

  const deP = p ? rubroPorId(p).prendidos : []
  const deS = s ? rubroPorId(s).prendidos.filter(id => !deP.includes(id)) : []
  const total = deP.length + deS.length

  return (
    <div className="flex flex-col gap-6" data-ayuda="rubro-elegir">
      <div>
        <h2 className="text-[26px] font-semibold tracking-[-0.02em] text-texto">¿Qué negocio tenés?</h2>
        <p className="mt-1.5 text-[14px] leading-relaxed text-texto-2">
          Elegí el que más se parece al tuyo. Velora trae las funciones de ese rubro y arma el menú con eso. Lo podés cambiar cuando quieras.
        </p>
      </div>

      <PorFamilia separacion="gap-x-3 gap-y-5" tarjeta={id => {
        const r = rubroPorId(id), esP = id === p, esS = id === s
        return (
          <button key={id} type="button" aria-pressed={esP || esS} onClick={() => tocar(id)}
            className={cn('flex min-h-32 w-full flex-col items-stretch rounded-tarjeta text-left text-texto',
              esP ? 'border-2 border-acento bg-acento/5 p-[13px]' : esS ? 'border-2 border-texto bg-superficie p-[13px]' : 'border border-borde bg-superficie p-3.5 hover:border-borde-fuerte')}>
            <span className="flex items-center justify-between gap-2">
              <IconoRubro rubro={id} className="h-[38px] w-[38px] rounded-[11px]" />
              {(esP || esS) && <span className={cn('rounded-pastilla px-2.5 py-[3px] text-[11.5px] font-semibold text-superficie', esP ? 'bg-acento' : 'bg-texto')}>{esP ? 'Principal' : 'También'}</span>}
            </span>
            <span className="mt-2.5 block text-[15px] font-semibold">{r.nombre}</span>
            <span className="mt-[3px] block text-[12.5px] leading-snug text-texto-2">{r.nichos}</span>
          </button>
        )
      }} />

      {p && (
        <div className="flex flex-col gap-3 rounded-panel border border-borde bg-superficie-suave px-5 py-[18px]">
          {!s ? (
            <>
              <div>
                <div className="text-[16px] font-semibold">¿También tenés…?</div>
                <div className="mt-[3px] text-[13px] leading-normal text-texto-2">Si tu local hace dos cosas, sumá un segundo rubro, como máximo. Tocá uno de estos o cualquier tarjeta de arriba.</div>
              </div>
              <div className="flex flex-wrap gap-2">
                {rubroPorId(p).combos.map(id => (
                  <button key={id} type="button" onClick={() => poner(p, id)}
                    className="flex h-10 items-center gap-2 rounded-pastilla border border-borde-fuerte bg-superficie pl-2 pr-3.5 text-[13.5px] hover:border-texto-3">
                    <IconoRubro rubro={id} tamano={14} className="h-6 w-6 rounded-[7px]" />+ {rubroPorId(id).nombre}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="flex flex-wrap items-center gap-3.5">
              <span className="flex-[1_1_320px] text-[14.5px] leading-normal">
                <strong className="font-semibold">{rubroPorId(p).nombre}</strong> <span className="text-texto-2">+</span> <strong className="font-semibold">{rubroPorId(s).nombre}</strong>
                <span className="block text-[12.5px] text-texto-2">El principal ordena el menú. El segundo suma sus funciones.</span>
              </span>
              <Button type="button" variant="secondary" onClick={() => poner(s, p)}>Que {rubroPorId(s).nombre} sea el principal</Button>
              <Button type="button" variant="secondary" onClick={() => poner(p, null)}>Quitar</Button>
            </div>
          )}
        </div>
      )}

      {p && (
        <div className="flex flex-col gap-3 rounded-panel border border-borde px-5 py-[18px]">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div className="text-[16px] font-semibold">Velora va a traer:</div>
            <div className="font-mono text-[12px] text-texto-3">{total} {total === 1 ? 'función' : 'funciones'} de tu rubro</div>
          </div>
          <Trae titulo={`De ${rubroPorId(p).nombre}`} ids={deP} tono="acento" />
          {s && deS.length > 0 && <Trae titulo={`Suma ${rubroPorId(s).nombre}`} ids={deS} tono="neutro" />}
          <div className="flex items-start gap-2 border-t border-borde pt-3 text-[12.5px] leading-normal text-texto-2">
            <Info size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>Además, siempre: vender y caja, cobros con Mercado Pago, facturación ARCA, clientes, devoluciones, equipo y reportes. Se pueden sumar más después, en Configuración → Más funciones.</span>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-2 border-t border-borde pt-[18px]">
        <Button type="button" variant="secondary" onClick={onBack}>Atrás</Button>
        <span className="flex items-center gap-3.5">
          {!p && <span className="text-[13px] text-texto-2">Elegí un rubro para seguir</span>}
          <Button type="button" disabled={!p} onClick={onNext}>Seguir</Button>
        </span>
      </div>
    </div>
  )
}

const Trae = ({ titulo, ids, tono }: { titulo: string; ids: ModuloId[]; tono: 'acento' | 'neutro' }) => (
  <div className="flex flex-wrap items-start gap-3">
    <span className="flex-[0_0_180px] pt-[7px] text-[13px] text-texto-2">{titulo}</span>
    <span className="flex flex-[1_1_360px] flex-wrap gap-1.5">{ids.map(id => <PastillaModulo key={id} id={id} tono={tono} conIcono />)}</span>
  </div>
)
