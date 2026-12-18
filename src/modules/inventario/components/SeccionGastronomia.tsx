import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { ETIQUETAS, listarGrupos, textoReglas, type DatosPlato, type GrupoListado } from '../../../lib/gastronomia/opciones'
import { estacionDeCategoria, leerCategoriasEstacion, leerEstaciones } from '../../../lib/gastronomia/estaciones'
import type { EstacionCarta } from '../../../lib/gastronomia/cartaOnline'
import { useNavigationStore } from '../../../store/navigationStore'
import { ModalGrupo } from '../../configuracion/gastronomia/OpcionesPlatos'
import { campo } from '../../../components/ui/kit'

// Ficha del producto → "Para gastronomía" (53), solo con la función Gastronomía prendida: por qué
// estación sale (58: la de su categoría, se cambia en Configuración → Gastronomía → Comandas y estaciones), los
// grupos de opciones del plato (elegir, ordenar o crear uno ahí mismo) y las etiquetas de dieta. Se
// guarda junto con el producto (ModalProducto → guardarDatosPlato).

export const SeccionGastronomia = ({ valor, onCambiar, disabled, categoriaId }: {
  valor: DatosPlato; onCambiar: (d: DatosPlato) => void; disabled?: boolean; categoriaId: number | null
}) => {
  const [grupos, setGrupos] = useState<GrupoListado[]>([])
  const [elegir, setElegir] = useState('')
  const [creando, setCreando] = useState(false)
  const [estaciones, setEstaciones] = useState<{ lista: EstacionCarta[]; mapa: Record<string, string> } | null>(null)
  const recargar = () => listarGrupos().then(setGrupos).catch(e => console.error('opciones', e))
  useEffect(() => { void recargar() }, [])
  useEffect(() => {
    void (async () => {
      const lista = await leerEstaciones()
      setEstaciones({ lista, mapa: await leerCategoriasEstacion(lista.map(e => e.uid)) })
    })().catch(e => console.error('estaciones', e))
  }, [])
  const uid = estaciones ? estacionDeCategoria(estaciones.mapa, categoriaId, estaciones.lista.map(e => e.uid)) : null
  const salePor = estaciones?.lista.find(e => e.uid === uid)?.nombre ?? 'Cocina'

  const mover = (i: number, d: -1 | 1) => {
    const j = i + d
    if (j < 0 || j >= valor.grupos.length) return
    const g = [...valor.grupos]; [g[i], g[j]] = [g[j], g[i]]
    onCambiar({ ...valor, grupos: g })
  }
  const libres = grupos.filter(g => !valor.grupos.includes(g.id))

  return (
    <div className="flex flex-col gap-3" data-ayuda="producto-gastronomia">
      <div className="flex min-w-0 flex-col gap-1.5">
        <span className="text-[12px] text-texto-2">Estación</span>
        <span className="text-[13.5px] text-texto">Sale por: <b>{estaciones ? salePor : '…'}</b> {categoriaId == null ? '(no tiene categoría)' : '(por su categoría)'}</span>
        <span className="text-[12px] leading-snug text-texto-3">
          Cada categoría sale por una estación: ahí se imprime su comanda y corre su cronómetro. Se cambia en{' '}
          <button type="button" onClick={() => useNavigationStore.getState().pedir({ modulo: 'configuracion', seccion: 'estaciones' })}
            className="font-medium text-texto underline underline-offset-2 hover:text-acento-texto">Configuración → Gastronomía → Comandas y estaciones</button>.
        </span>
      </div>

      <div className="flex min-w-0 flex-col gap-1.5">
        <span className="text-[12px] text-texto-2">Opciones del plato</span>
        {valor.grupos.length === 0 && <span className="text-[13px] text-texto-2">Sin opciones: se pide tal cual.</span>}
        {valor.grupos.map((id, i) => {
          const g = grupos.find(x => x.id === id)
          return (
            <div key={id} className="flex items-center gap-2 rounded-control border border-borde px-3 py-2">
              <span className="flex min-w-0 flex-1 flex-col">
                <b className="text-[13px] font-semibold">{g?.nombre ?? 'Grupo'}</b>
                {g && <span className="truncate text-[12px] text-texto-2">{textoReglas(g)} · {g.opciones.map(o => o.nombre).join(', ') || 'sin opciones'}</span>}
              </span>
              <button type="button" aria-label="Subir" disabled={disabled || i === 0} onClick={() => mover(i, -1)} className="rounded-control p-1 text-texto-3 hover:bg-superficie-suave disabled:opacity-30"><ArrowUp size={14} /></button>
              <button type="button" aria-label="Bajar" disabled={disabled || i === valor.grupos.length - 1} onClick={() => mover(i, 1)} className="rounded-control p-1 text-texto-3 hover:bg-superficie-suave disabled:opacity-30"><ArrowDown size={14} /></button>
              <button type="button" aria-label={`Quitar ${g?.nombre ?? 'el grupo'}`} disabled={disabled} onClick={() => onCambiar({ ...valor, grupos: valor.grupos.filter(x => x !== id) })}
                className="rounded-control p-1 text-texto-3 hover:bg-superficie-suave hover:text-error disabled:opacity-30"><X size={14} /></button>
            </div>
          )
        })}
        <div className="flex flex-wrap gap-2">
          {libres.length > 0 && (
            <select value={elegir} disabled={disabled} aria-label="Sumar un grupo de opciones" className={cn(campo, 'w-auto min-w-[220px] flex-1')}
              onChange={e => { const id = Number(e.target.value); if (id) onCambiar({ ...valor, grupos: [...valor.grupos, id] }); setElegir('') }}>
              <option value="">Sumar un grupo…</option>
              {libres.map(g => <option key={g.id} value={g.id}>{g.nombre} ({textoReglas(g)})</option>)}
            </select>
          )}
          <button type="button" disabled={disabled} onClick={() => setCreando(true)}
            className="flex h-10 items-center gap-1.5 rounded-pastilla border border-borde-fuerte bg-superficie px-3.5 text-[13px] hover:bg-superficie-suave disabled:opacity-40">
            <Plus size={14} aria-hidden="true" />Crear un grupo
          </button>
        </div>
        <span className="text-[12px] leading-snug text-texto-3">Lo que el cliente elige al pedirlo: el punto, la guarnición, los agregados o lo que se le saca. Se muestran en este orden.</span>
      </div>

      <div className="flex min-w-0 flex-col gap-1.5">
        <span className="text-[12px] text-texto-2">Etiquetas de dieta</span>
        <div className="flex flex-wrap gap-3">
          {ETIQUETAS.map(e => (
            <label key={e.id} className="flex cursor-pointer items-center gap-2 text-cuerpo text-texto">
              <input type="checkbox" disabled={disabled} checked={valor.etiquetas[e.id]} className="h-4 w-4 accent-acento"
                onChange={ev => onCambiar({ ...valor, etiquetas: { ...valor.etiquetas, [e.id]: ev.target.checked } })} />
              {e.nombre}
            </label>
          ))}
        </div>
        <span className="text-[12px] leading-snug text-texto-3">Se ven en la carta online para que el cliente filtre.</span>
      </div>

      {creando && (
        <ModalGrupo grupo={null} conPlatos={false} onCerrar={() => setCreando(false)}
          onGuardado={id => { setCreando(false); void recargar(); onCambiar({ ...valor, grupos: [...valor.grupos, id] }) }} />
      )}
    </div>
  )
}
