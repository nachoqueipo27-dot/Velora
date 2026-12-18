import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Camera, Check, ChevronDown, ChevronLeft, Package } from 'lucide-react'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { readFile } from '@tauri-apps/plugin-fs'
import { cn } from '../../../lib/utils'
import { toast } from '../../../store/toastStore'
import { useInventarioStore } from '../../../store/inventarioStore'
import { cargarCodigos } from '../../../lib/codigos'
import { ETIQUETAS, type GrupoListado, type OpcionPlato } from '../../../lib/gastronomia/opciones'
import { porcionesQueQuedan } from '../../../lib/gastronomia/porciones'
import { margenDe, type CambioPlato, type CategoriaEditor, type PlatoEditor } from '../../../lib/gastronomia/editorCarta'
import { ImagenCropper } from '../../inventario/components/ImagenCropper'
import { Boton, Dialogo } from '../../../components/ui/kit'
import { OpcionesPlato } from './OpcionesPlato'
import { BotonChico, CampoPesos, entrada, Llave, pesos, rotulo } from './piezas'

// Editor de la carta: el panel del plato, sobre la columna del centro. Todo se guarda solo (Editor.tsx
// junta los cambios y los escribe); acá no hay «Guardar».

const TIPOS_FOTO: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }

/** Una foto soltada sobre la ventana (los archivos los recibe Tauri, no la página). */
function useFotoSoltada(activo: boolean, onFoto: (f: File) => void): boolean {
  const [encima, setEncima] = useState(false)
  const ref = useRef(onFoto)
  ref.current = onFoto
  useEffect(() => {
    if (!activo) return
    let quitar: (() => void) | null = null, vivo = true
    void getCurrentWebview().onDragDropEvent(ev => {
      const p = ev.payload
      if (p.type === 'enter' || p.type === 'over') { setEncima(true); return }
      setEncima(false)
      if (p.type !== 'drop' || !p.paths[0]) return
      const nombre = p.paths[0].split(/[\\/]/).pop() ?? 'foto'
      const tipo = TIPOS_FOTO[nombre.split('.').pop()?.toLowerCase() ?? '']
      if (!tipo) { toast.error('La foto tiene que ser JPG, PNG o WEBP.'); return }
      readFile(p.paths[0]).then(b => ref.current(new File([b], nombre, { type: tipo }))).catch(e => { console.error('foto', e); toast.error('No se pudo leer la foto.') })
    }).then(f => { if (vivo) quitar = f; else f() }).catch(e => console.error('arrastrar la foto', e))
    return () => { vivo = false; quitar?.(); setEncima(false) }
  }, [activo])
  return encima
}

export const PanelPlato = ({ plato: p, categoria, estacion, grupos, ingles, foto, error, soloVer, sinEditar, onCambiar, onFoto, onGrupos, onAgotada, onGrupoGuardado, onControlStock, onPorciones, onBorrar, onCerrar }: {
  plato: PlatoEditor; categoria: CategoriaEditor; estacion: string; grupos: GrupoListado[]; ingles: boolean; foto: string | null
  /** No se pudo guardar lo último. */
  error: boolean
  soloVer: boolean
  /** Sin permiso para cambiar platos: qué decir. */
  sinEditar?: string
  onCambiar: (c: CambioPlato) => void; onFoto: (f: string | null) => void; onGrupos: (ids: number[]) => void; onAgotada: (o: OpcionPlato) => void
  onGrupoGuardado: (usar?: number) => Promise<void>; onControlStock: (v: boolean) => void; onPorciones: (n: number) => void; onBorrar: () => void; onCerrar: () => void
}) => {
  const [avanzado, setAvanzado] = useState(false)
  const [elegida, setElegida] = useState<File | null>(null)
  const [borrando, setBorrando] = useState(false)
  const archivo = useRef<HTMLInputElement>(null)
  const no = !!sinEditar
  const encima = useFotoSoltada(!no && !elegida, setElegida)
  const nombre = p.sinNombre ? '' : p.nombre
  const titulo = nombre.trim() || 'Plato nuevo'

  return (
    <div role="region" aria-label="Plato" data-ayuda="carta-plato" className="absolute inset-0 z-[2] flex flex-col overflow-hidden rounded-[18px] border border-borde bg-superficie shadow-lg animate-fade-slide-down">
      <div className="flex items-center gap-2.5 border-b border-borde px-3.5 py-3">
        <button type="button" onClick={onCerrar} aria-label="Volver a los platos" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control border border-borde-fuerte bg-superficie hover:bg-superficie-suave"><ChevronLeft size={18} /></button>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[12px] text-texto-3">{categoria.nombre} · {estacion}</span>
          <b className="truncate text-[16px]">{titulo}</b>
        </span>
        {error ? <span role="alert" className="text-[12px] text-error">No se pudo guardar</span>
          : <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] text-ok"><Check size={14} aria-hidden="true" />Se guarda solo</span>}
        <button type="button" onClick={onCerrar} className="min-h-10 shrink-0 rounded-control bg-texto px-4 text-[13.5px] font-semibold text-superficie hover:opacity-90">Listo</button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-[18px] overflow-y-auto px-[18px] pb-[22px] pt-4">
        {sinEditar && <span className="rounded-control bg-alerta-suave px-3 py-2 text-[12.5px] text-alerta">{sinEditar}</span>}

        <div className="grid grid-cols-[150px_minmax(0,1fr)] items-start gap-4">
          <div className="flex flex-col gap-1.5">
            <div className={cn('flex h-[150px] flex-col items-center justify-center gap-1.5 overflow-hidden rounded-tarjeta border-[1.5px] border-dashed text-center', encima ? 'border-acento bg-acento-suave' : 'border-borde-fuerte bg-superficie-suave', !(foto && !encima) && 'p-2.5')}>
              {foto && !encima ? <img src={foto} alt={`Foto de ${titulo}`} draggable={false} className="h-full w-full object-cover" /> : (
                <>
                  <Camera size={24} strokeWidth={1.8} className="text-texto-3" aria-hidden="true" />
                  <span className="text-[12px] leading-snug text-texto-2">{encima ? 'Soltala acá' : 'Arrastrá la foto acá'}</span>
                  {!encima && <BotonChico disabled={no} title={sinEditar} onClick={() => archivo.current?.click()}>Elegir foto</BotonChico>}
                </>
              )}
            </div>
            {foto && (
              <span className="flex gap-1.5">
                <BotonChico className="flex-1" disabled={no} title={sinEditar} onClick={() => archivo.current?.click()}>Cambiar</BotonChico>
                <BotonChico className="flex-1" disabled={no} title={sinEditar} onClick={() => onFoto(null)}>Quitar</BotonChico>
              </span>
            )}
            <input ref={archivo} type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
              onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setElegida(f) }} />
          </div>
          <div className="flex min-w-0 flex-col gap-2.5">
            <div className="grid grid-cols-[minmax(0,1fr)_140px] gap-2.5">
              <label className={rotulo}>Nombre
                <input value={nombre} maxLength={120} disabled={no} title={sinEditar} autoFocus={p.sinNombre} placeholder="Ej.: Milanesa napolitana" onChange={e => onCambiar({ nombre: e.target.value })} className={cn(entrada, 'text-[15px] font-semibold')} />
              </label>
              <label className={rotulo}>Precio
                <CampoPesos valor={p.precio} etiqueta="Precio en pesos" disabled={no} title={sinEditar} onCambiar={c => onCambiar({ precio: c })} />
              </label>
            </div>
            <label className={rotulo}>Descripción
              <textarea rows={2} value={p.descripcion} maxLength={1000} disabled={no} title={sinEditar} placeholder="Qué lleva, cómo se sirve" onChange={e => onCambiar({ descripcion: e.target.value })}
                className={cn(entrada, 'h-auto min-h-[60px] resize-y py-2.5 leading-snug')} />
            </label>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-[12px] text-texto-3">Etiquetas de dieta · se usan como filtro en la carta</span>
          <span className="flex flex-wrap gap-1.5">
            {ETIQUETAS.map(e => (
              <button key={e.id} type="button" aria-pressed={p.etiquetas[e.id]} disabled={no} title={sinEditar} onClick={() => onCambiar({ etiquetas: { ...p.etiquetas, [e.id]: !p.etiquetas[e.id] } })}
                className={cn('min-h-[34px] rounded-pastilla border px-3 text-[12.5px] font-semibold disabled:cursor-not-allowed disabled:opacity-60', p.etiquetas[e.id] ? 'border-ok/50 bg-ok-suave text-ok' : 'border-borde-fuerte bg-superficie text-texto-2 hover:bg-superficie-suave')}>{e.nombre}</button>
            ))}
          </span>
        </div>

        <OpcionesPlato plato={p} grupos={grupos} ingles={ingles} soloVer={soloVer} sinEditar={sinEditar} onGrupos={onGrupos} onAgotada={onAgotada} onGrupoGuardado={onGrupoGuardado} />

        {ingles && (
          <div className="flex flex-col gap-2.5 rounded-tarjeta bg-superficie-suave p-3.5">
            <span className="flex flex-wrap items-center gap-2"><span className="rounded-[6px] bg-texto px-[7px] py-[3px] text-[11px] font-bold text-superficie">EN</span><b className="text-[14px]">En inglés</b><span className="text-[12px] text-texto-3">Si lo dejás vacío, se muestra en español.</span></span>
            <input value={p.nombreEn} maxLength={120} disabled={no} aria-label="Nombre en inglés" placeholder="Name in English" onChange={e => onCambiar({ nombreEn: e.target.value })} className={cn(entrada, 'h-10 font-semibold')} />
            <input value={p.descripcionEn} maxLength={1000} disabled={no} aria-label="Descripción en inglés" placeholder="Description in English" onChange={e => onCambiar({ descripcionEn: e.target.value })} className={cn(entrada, 'h-10')} />
          </div>
        )}

        <div className="rounded-tarjeta border border-borde" data-ayuda="plato-avanzado">
          <button type="button" aria-expanded={avanzado} onClick={() => setAvanzado(v => !v)} className="flex min-h-12 w-full items-center gap-2.5 px-3.5 text-left">
            <b className="text-[14px]">Avanzado</b><span className="flex-1 text-[12px] text-texto-3">Costo, stock y código de barras</span>
            <ChevronDown size={16} aria-hidden="true" className={cn('text-texto-2 transition-transform', avanzado && 'rotate-180')} />
          </button>
          {avanzado && (no
            ? <p className="border-t border-borde px-3.5 py-3 text-[12.5px] text-texto-2">Para ver y cambiar esto hace falta el permiso de Productos y precios.</p>
            : <Avanzado plato={p} onCambiar={onCambiar} onControlStock={onControlStock} onPorciones={onPorciones} />)}
        </div>

        <div className="flex items-center gap-2.5 rounded-[12px] bg-acento-suave px-3.5 py-3 text-[12.5px] leading-normal text-texto-2">
          <Package size={16} aria-hidden="true" className="shrink-0 text-acento-texto" />
          <span>El plato se guarda solo como producto del inventario. No hace falta ir a Inventario.</span>
        </div>
        <button type="button" disabled={no} title={sinEditar} onClick={() => setBorrando(true)} className="min-h-9 self-start px-1 text-[13px] font-semibold text-error hover:underline disabled:cursor-not-allowed disabled:opacity-50">Borrar el plato</button>
      </div>

      {elegida && createPortal(
        <Dialogo abierto titulo="Recortar la foto" onCerrar={() => setElegida(null)} ancho="w-[560px]">
          <div className="pb-5"><ImagenCropper value={null} archivo={elegida} onCancelar={() => setElegida(null)} onChange={f => { setElegida(null); if (f) onFoto(f) }} /></div>
        </Dialogo>, document.body)}
      {borrando && createPortal(
        <Dialogo abierto titulo={`¿Borrar ${nombre.trim() ? `«${nombre.trim()}»` : 'este plato'}?`} onCerrar={() => setBorrando(false)}
          acciones={<><Boton onClick={() => setBorrando(false)}>Volver</Boton><Boton peligro onClick={() => { setBorrando(false); onBorrar() }}>Borrar el plato</Boton></>}>
          <p className="pb-2 text-[13.5px] text-texto-2">Se borra de la carta y del inventario. Si ya se vendió alguna vez, no se borra: se saca de la carta, para no perder sus ventas.</p>
        </Dialogo>, document.body)}
    </div>
  )
}

const Avanzado = ({ plato: p, onCambiar, onControlStock, onPorciones }: { plato: PlatoEditor; onCambiar: (c: CambioPlato) => void; onControlStock: (v: boolean) => void; onPorciones: (n: number) => void }) => {
  const usd = p.monedaCosto === 'USD'
  const m = usd ? null : margenDe(p.precio, p.costo)
  const [codigo, setCodigo] = useState(p.codigo)
  const [errorCodigo, setErrorCodigo] = useState<string | null>(null)
  const guardado = useRef(p.codigo)

  // El código se guarda al salir del campo (o con Enter, que es lo que manda el lector).
  const guardarCodigo = async () => {
    const nuevo = codigo.trim()
    if (nuevo === guardado.current) { setErrorCodigo(null); return }
    try {
      const todos = await cargarCodigos(p.id)
      const i = todos.findIndex(c => c.tipo !== 'pack')
      const l = !nuevo ? todos.filter((_, j) => j !== i) : i < 0 ? [{ codigo: nuevo, tipo: 'unidad' as const, unidadesPorPack: 1 }, ...todos] : todos.map((c, j) => (j === i ? { ...c, codigo: nuevo } : c))
      await useInventarioStore.getState().guardarCodigosProducto(p.id, l)
      guardado.current = nuevo
      setErrorCodigo(null)
    } catch (e) { setErrorCodigo(e instanceof Error ? e.message : 'No se pudo guardar el código.') }
  }

  // Las porciones que quedan: su stock, menos lo que ya pidieron las mesas abiertas.
  const [porciones, setPorciones] = useState<string | null>(null)
  const [quedan, setQuedan] = useState(Math.max(0, Math.floor(p.stock)))
  useEffect(() => {
    if (!p.controlaStock) return
    let vivo = true
    void porcionesQueQuedan([p.id]).then(l => { if (vivo) setQuedan(Math.max(0, Math.floor(l[0]?.quedan ?? p.stock))) }).catch(() => {})
    return () => { vivo = false }
  }, [p.id, p.controlaStock, p.stock, p.agotado])
  const guardarPorciones = () => {
    if (porciones === null) return
    const n = Number(porciones)
    setPorciones(null)
    if (porciones !== '' && n !== quedan) { setQuedan(n); onPorciones(n) }
  }

  return (
    <div className="flex flex-col gap-3 border-t border-borde px-3.5 pb-3.5 pt-3.5">
      <div className="grid grid-cols-2 gap-2.5">
        <label className={rotulo}>Costo
          <CampoPesos valor={p.costo} etiqueta="Costo" signo={usd ? 'US$' : '$'} alto="h-10" onCambiar={c => onCambiar({ costo: c })} />
          <span>{m ? `Te queda ${pesos(m.queda)} (${m.pct}%)` : usd ? 'Está en dólares' : 'Sirve para ver cuánto te deja'}</span>
        </label>
        <label className={rotulo}>Código de barras
          <input value={codigo} placeholder="Opcional" onChange={e => setCodigo(e.target.value)} onBlur={() => void guardarCodigo()} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void guardarCodigo() } }} className={cn(entrada, 'h-10 font-mono font-medium')} />
          {errorCodigo ? <span role="alert" className="text-error">{errorCodigo}</span> : <span>Para bebidas o productos envasados</span>}
        </label>
      </div>
      {p.tipo === 'conjunto' ? <span className="text-[12px] text-texto-3">Es un combo: al venderlo descuenta el stock de los productos que lo arman.</span> : (
        <>
          <div className="flex items-start gap-2.5">
            <Llave activo={p.controlaStock} etiqueta="Controlar stock" onCambiar={onControlStock} />
            <span className="flex flex-col gap-0.5">
              <b className="text-[13.5px] font-semibold">Controlar stock</b>
              <span className="text-[12px] leading-snug text-texto-3">{p.controlaStock
                ? 'Prendido: cada venta descuenta una porción. Cuando llega a 0, el plato se marca Agotado solo.'
                : 'Apagado: el plato no descuenta stock. Prendelo para las porciones contadas: cuando llega a 0, se marca Agotado solo.'}</span>
            </span>
          </div>
          {p.controlaStock && (
            <label className="flex items-center gap-2.5 text-[13px] text-texto-2">Porciones de hoy
              <input inputMode="numeric" aria-label="Porciones de hoy" value={porciones ?? String(quedan)} onFocus={e => e.target.select()}
                onChange={e => setPorciones(e.target.value.replace(/\D/g, '').slice(0, 5))} onBlur={guardarPorciones} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
                className={cn(entrada, 'h-[38px] w-20 font-mono font-semibold')} />
              <span className="text-[12px] text-texto-3">Las que quedan ahora</span>
            </label>
          )}
        </>
      )}
    </div>
  )
}
