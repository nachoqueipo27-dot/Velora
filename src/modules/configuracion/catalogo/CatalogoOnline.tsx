import { useEffect, useState } from 'react'
import { cn } from '../../../lib/utils'
import { cargarLocal, leerConfigReservas, type LocalReservas } from '../../../lib/agenda/reservasOnline'
import { SITIO_CATALOGO, cambiarGuardadoCatalogo, estadoCatalogo, leerGuardadoCatalogo, type LocalCatalogo } from '../../../lib/catalogo/catalogoOnline'
import { PestanaCatalogo } from './PestanaCatalogo'
import { PestanaMayorista } from './PestanaMayorista'

// Configuración → Catálogo online (51): dos pestañas, Catálogo y Catálogo mayorista
// (CatalogoOnline.dc.html y CatalogoMayorista.dc.html). Lo de Supabase se trae al abrir; sin
// conexión se muestra lo último guardado en esta PC y no se puede cambiar.

export const CatalogoOnline = () => {
  const [pestana, setPestana] = useState<'catalogo' | 'mayorista'>('catalogo')
  const [local, setLocal] = useState<LocalCatalogo | null>(null)
  const [ficha, setFicha] = useState<LocalReservas | null>(null)
  const [sinConexion, setSinConexion] = useState<string | null>(null)

  useEffect(() => {
    void (async () => {
      const [g, r] = await Promise.all([leerGuardadoCatalogo(), leerConfigReservas()])
      if (g.local) setLocal(g.local)
      if (r.local) setFicha(r.local)
      try {
        setFicha(await cargarLocal()) // crea el local en Supabase con el nombre del negocio si hace falta
        const l = await estadoCatalogo()
        setLocal(l)
        await cambiarGuardadoCatalogo(k => ({ ...k, local: l, activo: l.catalogo_activo, mayorista: l.mayorista_activo }))
        setSinConexion(null)
      } catch (e) {
        setSinConexion(e instanceof Error ? e.message : 'No se pudo hablar con el servidor del catálogo.')
      }
    })()
  }, [])

  const alFicha = (f: LocalReservas) => {
    setFicha(f)
    // La dirección nueva se ve en el catálogo sin volver a preguntar.
    setLocal(l => (l ? { ...l, slug: f.slug, color: f.color, url: f.slug ? `https://${SITIO_CATALOGO}/${f.slug}` : null } : l))
  }

  return (
    <div className="flex flex-col gap-[18px] text-cuerpo text-texto">
      <div data-ayuda="catalogo-pestanas" role="tablist" className="flex gap-1 self-start rounded-[12px] bg-superficie-suave p-1">
        {([['catalogo', 'Catálogo'], ['mayorista', 'Catálogo mayorista']] as const).map(([id, t]) => (
          <button key={id} type="button" role="tab" aria-selected={pestana === id} onClick={() => setPestana(id)}
            className={cn('min-h-9 rounded-[9px] px-4 text-[13px] font-semibold', pestana === id ? 'bg-superficie text-texto shadow' : 'text-texto-2')}>
            {t}
          </button>
        ))}
      </div>
      {pestana === 'catalogo'
        ? <PestanaCatalogo local={local} ficha={ficha} sinConexion={sinConexion} onLocal={setLocal} onFicha={alFicha} />
        : <PestanaMayorista local={local} sinConexion={sinConexion} onLocal={setLocal} />}
    </div>
  )
}
