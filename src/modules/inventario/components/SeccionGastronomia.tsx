import { useEffect, useState } from 'react'
import { resumenPlato, type ResumenPlato } from '../../../lib/gastronomia/editorCarta'
import { usePermisosStore } from '../../../lib/permisos'
import { Boton, Pastilla } from '../../../components/ui/kit'

// Ficha del producto → "Para gastronomía" (61): cómo está en la carta, para mirar, y «Editar en la carta».
// Las opciones, las dietas y la estación se cambian solo en el editor (Gastronomía → Carta).

const Dato = ({ titulo, children }: { titulo: string; children: React.ReactNode }) => (
  <div className="flex gap-3 text-[13px]"><span className="w-[86px] shrink-0 text-texto-3">{titulo}</span><span className="min-w-0 flex-1 text-texto">{children}</span></div>
)

export const SeccionGastronomia = ({ productoId, guardando, onEditar }: { /** null: todavía no se guardó. */ productoId: number | null; guardando: boolean; onEditar: () => void }) => {
  const [r, setR] = useState<ResumenPlato | null>(null)
  const puedeVer = usePermisosStore(s => s.niveles.gastronomia !== 'sin_acceso')
  useEffect(() => {
    if (productoId !== null) void resumenPlato(productoId).then(setR).catch(e => console.error('resumen del plato', e))
  }, [productoId])

  if (productoId === null) {
    return <p className="text-[13px] leading-normal text-texto-2" data-ayuda="producto-gastronomia">Si es un plato, conviene crearlo en Gastronomía → Carta: queda guardado acá solo. Si lo creás acá, después podés sumarle opciones y dietas con «Editar en la carta».</p>
  }
  const enCarta = !!r && r.categoriaEnCarta && r.enCarta
  return (
    <div className="flex flex-col gap-3" data-ayuda="producto-gastronomia">
      {r && (
        <div className="flex flex-col gap-2 rounded-tarjeta border border-borde bg-fondo px-3.5 py-3">
          <span className="flex flex-wrap items-center gap-1.5">
            <Pastilla tono={enCarta ? 'ok' : 'neutro'}>{enCarta ? 'En la carta' : 'Fuera de la carta'}</Pastilla>
            {r.agotado && <Pastilla tono="error">Agotado hoy</Pastilla>}
          </span>
          <Dato titulo="Categoría">{r.categoria ? `${r.categoria}${r.categoriaEnCarta ? '' : ' (fuera de la carta)'}` : 'Sin categoría: para estar en la carta necesita una'}</Dato>
          <Dato titulo="Sale por">{r.estacion}</Dato>
          <Dato titulo="Opciones">{r.grupos.join(', ') || 'Sin opciones: se pide tal cual'}</Dato>
          <Dato titulo="Dietas">{r.etiquetas.join(', ') || 'Ninguna'}</Dato>
        </div>
      )}
      <div className="flex flex-col items-start gap-1.5">
        <Boton onClick={onEditar} disabled={guardando || !puedeVer} title={puedeVer ? undefined : 'Tu rol no puede ver la carta'}>Editar en la carta</Boton>
        <span className="text-[12px] leading-snug text-texto-3">Abre este plato en Gastronomía → Carta, con su foto, sus opciones y sus dietas. Lo que cambiaste en esta ficha se guarda antes.</span>
      </div>
    </div>
  )
}
