import { useCallback, useEffect, useRef, useState } from 'react'
import { Plus, Printer, RefreshCw, Trash2 } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { tokens } from '../../../lib/tokens'
import { toast } from '../../../store/toastStore'
import { useNavigationStore } from '../../../store/navigationStore'
import { useEdicion } from '../../../lib/permisos'
import { getDb } from '../../../db'
import { ponerGuardiaSalida } from '../../../lib/salida'
import { listarImpresoras, mensajeDeError } from '../../../lib/ticket/impresora'
import { completarCarta, esDeFabrica, estadoCarta, type ConfigCarta, type Limites } from '../../../lib/gastronomia/cartaOnline'
import { colorEstacion, configCartaLocal, estacionDeCategoria, leerCategoriasEstacion, leerEstacionesPC, nuevoUidEstacion } from '../../../lib/gastronomia/estaciones'
import { guardarEstaciones } from '../../../lib/gastronomia/cartaPublicar'
import { probarImpresoraComandas } from '../../../lib/gastronomia/comandas'
import { Boton, Dialogo } from '../../../components/ui/kit'
import { Interruptor, Tarjeta } from '../catalogo/comunes'

// Configuración → Gastronomía → Comandas y estaciones (58, Estaciones.dc.html): por dónde sale cada plato.
// Una fila por estación: el nombre, las categorías de la carta que salen por ahí (cada una en una
// sola: si se elige en otra, se mueve y avisa), la impresora de comandas de ESTA PC (o sin impresora:
// solo se ve en Comandas en vivo) con su prueba, y los minutos para amarillo y rojo. Cocina y Barra
// vienen de fábrica (no se sacan); las que se sacan pasan sus categorías a Cocina. Abajo, los otros
// tiempos (ronda sin confirmar, plato listo sin llevar) y lo que ve el cliente en el celular.
// Guardar: lo de esta PC queda acá y lo demás se publica en la carta (lib/gastronomia/cartaPublicar.ts).

interface Fila { uid: string; nombre: string; amarillo: number; rojo: number; impresora: string | null; color: string }
interface Categoria { id: number; nombre: string }

/** Amarillo entre 1 y 90, rojo entre 2 y 120, rojo siempre mayor. */
function pasoLimites(l: Limites, campo: 'amarillo' | 'rojo', d: number, topeAm = 90, topeRo = 120): Limites {
  let { amarillo, rojo } = l
  if (campo === 'amarillo') { amarillo = Math.max(1, Math.min(topeAm, amarillo + d)); if (rojo <= amarillo) rojo = amarillo + 1 }
  else { rojo = Math.max(2, Math.min(topeRo, rojo + d)); if (rojo <= amarillo) amarillo = rojo - 1 }
  return { amarillo, rojo }
}

const Minutos = ({ titulo, valor, rojo, onPaso, disabled }: { titulo: string; valor: number; rojo?: boolean; onPaso: (d: number) => void; disabled?: boolean }) => (
  <div className="flex flex-col gap-1">
    <span className={cn('text-[12px] font-semibold', rojo ? 'text-error' : 'text-alerta')}>{titulo}</span>
    <div className="inline-flex h-10 items-center self-start rounded-control border border-borde-fuerte bg-superficie">
      <button type="button" disabled={disabled} onClick={() => onPaso(-1)} aria-label={`${titulo}: un minuto menos`} className="h-[38px] w-9 text-[16px] font-bold disabled:opacity-40">−</button>
      <span className="min-w-[52px] text-center font-mono text-[14px] font-bold">{valor} min</span>
      <button type="button" disabled={disabled} onClick={() => onPaso(1)} aria-label={`${titulo}: un minuto más`} className="h-[38px] w-9 text-[16px] font-bold disabled:opacity-40">+</button>
    </div>
  </div>
)

export const Estaciones = () => {
  const ed = useEdicion('configuracion')
  const soloVer = 'disabled' in ed
  const [filas, setFilas] = useState<Fila[] | null>(null)
  const [tiempos, setTiempos] = useState<ConfigCarta['tiempos']>(completarCarta(null).tiempos)
  const [cliente, setCliente] = useState<ConfigCarta['cliente']>(completarCarta(null).cliente)
  const [categorias, setCategorias] = useState<Categoria[]>([])
  const [mapa, setMapa] = useState<Record<string, string>>({})
  const [impresoras, setImpresoras] = useState<string[] | null>(null)
  const [eligiendo, setEligiendo] = useState<string | null>(null)
  const [probando, setProbando] = useState<string | null>(null)
  const [salio, setSalio] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sinConexion, setSinConexion] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [guardado, setGuardado] = useState(false)
  const [ultima, setUltima] = useState<string | null>(null)
  const sucio = useRef(false)
  useEffect(() => ponerGuardiaSalida(() => !sucio.current || window.confirm('Las estaciones tienen cambios sin guardar. ¿Salir igual? Se pierden.')), [])

  const buscarImpresoras = useCallback(() => {
    setImpresoras(null)
    listarImpresoras().then(setImpresoras).catch(e => { setImpresoras([]); toast.error(mensajeDeError(e)) })
  }, [])

  useEffect(() => {
    buscarImpresoras()
    void (async () => {
      const db = await getDb()
      const cats = await db.select<Categoria[]>('SELECT id, nombre FROM categorias WHERE COALESCE(en_carta, 0) = 1 ORDER BY nombre COLLATE NOCASE')
      let cfg = await configCartaLocal()
      try { cfg = completarCarta((await estadoCarta()).local.carta_config); setSinConexion(null) }
      catch (e) { setSinConexion(e instanceof Error ? e.message : 'No se pudo hablar con el servidor de la carta.') }
      const uids = cfg.estaciones.map(e => e.uid)
      const [m, p] = await Promise.all([leerCategoriasEstacion(uids), leerEstacionesPC()])
      setCategorias(cats); setMapa(m)
      setTiempos(cfg.tiempos); setCliente(cfg.cliente)
      setFilas(cfg.estaciones.map(e => ({ ...e, impresora: p.impresoras[e.uid] ?? null, color: colorEstacion(e.uid, p, cfg.estaciones) })))
    })().catch(e => setError(e instanceof Error ? e.message : 'No se pudieron leer las estaciones.'))
  }, [buscarImpresoras])

  const tocar = () => { sucio.current = true; setGuardado(false) }
  const cambiar = (uid: string, c: Partial<Fila>) => { tocar(); setFilas(l => l?.map(f => (f.uid === uid ? { ...f, ...c } : f)) ?? l) }
  const uids = filas?.map(f => f.uid) ?? []
  const deEstacion = (catId: number) => estacionDeCategoria(mapa, catId, uids)
  const nombreDe = (uid: string) => filas?.find(f => f.uid === uid)?.nombre.trim() || 'Cocina'

  const elegirCategoria = (f: Fila, k: Categoria) => {
    const actual = deEstacion(k.id)
    tocar()
    if (actual === f.uid) {
      if (f.uid === 'cocina') { setAviso(`${k.nombre} ya sale por ${nombreDe('cocina')}. Para cambiarla, elegila en otra estación.`); return }
      setMapa(m => ({ ...m, [String(k.id)]: 'cocina' }))
      setAviso(`${k.nombre} volvió a ${nombreDe('cocina')}.`)
      return
    }
    setMapa(m => ({ ...m, [String(k.id)]: f.uid }))
    setAviso(`${k.nombre} pasó de ${nombreDe(actual)} a ${f.nombre.trim() || 'esta estación'}. Cada categoría sale por una sola estación.`)
  }
  const sacar = (f: Fila) => {
    tocar()
    setFilas(l => l?.filter(x => x.uid !== f.uid) ?? l)
    setMapa(m => Object.fromEntries(Object.entries(m).map(([k, u]) => [k, u === f.uid ? 'cocina' : u])))
    setAviso(`${f.nombre.trim() || 'La estación'} se sacó. Sus categorías pasan a ${nombreDe('cocina')} cuando guardes.`)
  }
  const agregar = () => {
    if (!filas) return
    tocar()
    const uid = nuevoUidEstacion(uids)
    const otras = filas.filter(f => !esDeFabrica(f.uid)).length
    const color = tokens.estaciones.otras[otras % tokens.estaciones.otras.length]
    setFilas([...filas, { uid, nombre: `Estación ${filas.length + 1}`, amarillo: 15, rojo: 25, impresora: null, color }])
    setUltima(uid); setAviso(null)
  }
  const probar = async (f: Fila) => {
    if (!f.impresora) { toast.info('Primero elegí la impresora de esta estación.'); return }
    setProbando(f.uid)
    const e = await probarImpresoraComandas({ uid: f.uid, nombre: f.nombre.trim() || 'Estación' }, f.impresora)
    setProbando(null)
    if (e) toast.error(e)
    else { setSalio(f.uid); setTimeout(() => setSalio(s => (s === f.uid ? null : s)), 2_000) }
  }

  const guardar = async () => {
    if (!filas) return
    if (filas.some(f => !f.nombre.trim())) { setError('Ponele nombre a cada estación.'); return }
    const nombres = filas.map(f => f.nombre.trim().toLowerCase())
    if (new Set(nombres).size !== nombres.length) { setError('Hay dos estaciones con el mismo nombre.'); return }
    setGuardando(true); setError(null)
    try {
      await guardarEstaciones({
        estaciones: filas.map(f => ({ uid: f.uid, nombre: f.nombre.trim(), amarillo: f.amarillo, rojo: f.rojo })),
        tiempos, cliente, categorias: Object.fromEntries(categorias.map(k => [String(k.id), deEstacion(k.id)]).concat(Object.entries(mapa).filter(([k]) => !categorias.some(c => String(c.id) === k)))),
        pc: { impresoras: Object.fromEntries(filas.map(f => [f.uid, f.impresora])), colores: Object.fromEntries(filas.map(f => [f.uid, f.color])) },
      })
      sucio.current = false
      setGuardado(true); setAviso(null); setSinConexion(null)
      toast.success('Estaciones guardadas')
    } catch (e) {
      setError(`Se guardó en esta PC, pero no se pudo publicar en la carta: ${e instanceof Error ? e.message : 'probá de nuevo.'}`)
    } finally { setGuardando(false) }
  }

  const elegida = filas?.find(f => f.uid === eligiendo) ?? null
  const otrosTiempos: { clave: keyof ConfigCarta['tiempos']; titulo: string; ayuda: string }[] = [
    { clave: 'confirmar', titulo: 'Ronda esperando que el mozo la confirme', ayuda: 'Antes de que salga la comanda.' },
    { clave: 'llevar', titulo: 'Plato listo esperando que lo lleven', ayuda: 'Desde que tocan Listo hasta En la mesa.' },
  ]
  const opcionesCliente: { clave: keyof ConfigCarta['cliente']; titulo: string; ayuda: string }[] = [
    { clave: 'cronometro', titulo: 'Mostrar el cronómetro en el celular', ayuda: '«Pediste hace 12:34» y el estado de cada estación. Apagado, ve solo los pasos.' },
    { clave: 'aviso_demora', titulo: 'Avisar al cliente cuando pasa a rojo', ayuda: '«Está tardando más de lo normal. Ya le avisamos al mozo.»' },
  ]

  return (
    <div className="flex flex-col gap-[18px] text-cuerpo text-texto" data-ayuda="estaciones-pantalla">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="max-w-2xl rounded-[14px] bg-acento-suave px-[18px] py-3.5 text-[13.5px] leading-normal">
          Cada plato sale por una estación. Su comanda se imprime en la impresora de esa estación, y el cronómetro de Comandas en vivo y de El salón se pone amarillo y después rojo con los minutos que elijas acá.
        </div>
        <div className="flex items-center gap-2.5">
          <Boton onClick={() => useNavigationStore.getState().pedir({ modulo: 'gastronomia', seccion: 'comandas' })}>Ver comandas en vivo</Boton>
          <Boton principal={!guardado} {...ed} disabled={!filas || guardando || ed.disabled} onClick={() => void guardar()}
            className={cn(guardado && 'border-ok/30 bg-ok-suave text-ok')}>{guardando ? 'Guardando…' : guardado ? '✓ Guardado' : 'Guardar'}</Boton>
        </div>
      </div>
      {(error || sinConexion) && <p role="alert" className="text-[13px] text-error">{error ?? `${sinConexion} Se muestra lo último que se guardó en esta PC.`}</p>}

      <fieldset disabled={soloVer} title={ed.title} className="m-0 flex min-w-0 flex-col gap-[18px] border-0 p-0">
        <section className="flex flex-col rounded-[18px] border border-borde bg-superficie px-6 pb-5 pt-2" data-ayuda="estaciones-lista">
          <div className="hidden grid-cols-[200px_minmax(0,1fr)_200px_140px_140px_40px] gap-4 pb-2.5 pt-3.5 text-[12px] font-semibold uppercase tracking-[0.06em] text-texto-3 xl:grid">
            <span>Estación</span><span>Qué sale por acá</span><span>Impresora de comandas</span><span>Se pone amarillo</span><span>Se pone rojo</span><span />
          </div>
          {!filas && <p className="py-4 text-[13px] text-texto-2">Cargando…</p>}
          {filas?.map(f => {
            const tope = f.rojo * 1.25
            return (
              <div key={f.uid} className={cn('grid grid-cols-2 items-center gap-4 border-t border-borde py-4 xl:grid-cols-[200px_minmax(0,1fr)_200px_140px_140px_40px]', f.uid === ultima && 'animate-fade-slide-down')}>
                <div className="col-span-2 flex flex-col gap-1.5 xl:col-span-1">
                  <span className="flex items-center gap-2">
                    <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-pastilla" style={{ background: f.color }} />
                    <input value={f.nombre} maxLength={20} aria-label="Nombre de la estación" onChange={e => cambiar(f.uid, { nombre: e.target.value })}
                      className="h-10 min-w-0 flex-1 rounded-control border border-borde-fuerte bg-superficie px-2.5 text-[15px] font-semibold outline-none focus:border-texto" />
                  </span>
                  {esDeFabrica(f.uid) && <span className="ml-[18px] self-start rounded-pastilla bg-superficie-suave px-2 py-0.5 text-[11.5px] font-bold text-texto-3">De fábrica</span>}
                </div>
                <div className="col-span-2 flex flex-wrap gap-1.5 xl:col-span-1">
                  {!categorias.length && <span className="text-[12.5px] text-texto-2">Todavía no hay categorías en la carta: se prenden en la Carta (en el menú, Pedidos online).</span>}
                  {categorias.map(k => {
                    const on = deEstacion(k.id) === f.uid
                    return (
                      <button key={k.id} type="button" aria-pressed={on} onClick={() => elegirCategoria(f, k)}
                        className={cn('min-h-8 rounded-pastilla px-2.5 text-[12.5px] font-semibold', on ? 'border border-texto bg-texto text-fondo' : 'border border-dashed border-borde-fuerte bg-superficie text-texto-3')}>
                        {k.nombre}
                      </button>
                    )
                  })}
                </div>
                <div className="flex flex-col gap-1.5">
                  <button type="button" onClick={() => setEligiendo(f.uid)}
                    className="flex min-h-10 items-center gap-2 rounded-control border border-borde-fuerte bg-superficie px-3 text-left text-[13.5px] font-medium">
                    <Printer size={16} className="shrink-0" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{f.impresora ?? 'Sin impresora'}</span>
                  </button>
                  <button type="button" onClick={() => void probar(f)} disabled={probando !== null}
                    className={cn('self-start text-[12.5px] font-semibold underline disabled:opacity-50', salio === f.uid ? 'text-ok' : 'text-texto-2')}>
                    {probando === f.uid ? 'Imprimiendo…' : salio === f.uid ? '✓ Salió la prueba' : 'Imprimir una prueba'}
                  </button>
                </div>
                <Minutos titulo="Amarillo a los" valor={f.amarillo} onPaso={d => cambiar(f.uid, pasoLimites(f, 'amarillo', d))} />
                <Minutos titulo="Rojo a los" rojo valor={f.rojo} onPaso={d => cambiar(f.uid, pasoLimites(f, 'rojo', d))} />
                {esDeFabrica(f.uid) ? <span className="hidden xl:block" /> : (
                  <button type="button" onClick={() => sacar(f)} aria-label={`Sacar la estación ${f.nombre}`}
                    className="flex h-10 w-10 items-center justify-center rounded-control border border-borde text-error hover:bg-error/10">
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                )}
                <div className="col-span-2 flex items-center gap-2.5 xl:col-[2/-1]">
                  <div className="flex h-2 flex-1 overflow-hidden rounded-pastilla" aria-hidden="true">
                    <span style={{ width: `${(f.amarillo / tope) * 100}%`, background: tokens.cronometro[0].barra }} />
                    <span style={{ width: `${((f.rojo - f.amarillo) / tope) * 100}%`, background: tokens.cronometro[1].barra }} />
                    <span className="flex-1" style={{ background: tokens.cronometro[2].barra }} />
                  </div>
                  <span className="shrink-0 text-[12px] text-texto-2">a tiempo hasta {f.amarillo} min · rojo desde {f.rojo} min</span>
                </div>
              </div>
            )
          })}
          <div className="flex flex-wrap items-center gap-3 border-t border-borde pt-4">
            <Boton onClick={agregar} disabled={!filas || filas.length >= 20} className="text-acento-texto"><Plus size={16} aria-hidden="true" />Agregar estación</Boton>
            <span className="min-w-0 flex-[1_1_300px] text-[12.5px] leading-snug text-texto-2">Por ejemplo Postres, Pizzería o Cafetería. Cocina y Barra vienen de fábrica: se les cambia el nombre y los tiempos, pero no se pueden sacar.</span>
          </div>
          {aviso && <span role="status" className="mt-3 rounded-control bg-alerta-suave px-3 py-2.5 text-[12.5px] text-alerta">{aviso}</span>}
        </section>

        <div className="grid items-start gap-[18px] lg:grid-cols-2">
          <div data-ayuda="estaciones-tiempos">
            <Tarjeta titulo="Otros tiempos">
              {otrosTiempos.map((t, i) => (
                <div key={t.clave} className={cn('flex flex-wrap items-center gap-3 py-3.5', i > 0 && 'border-t border-borde')}>
                  <span className="flex min-w-[200px] flex-1 flex-col gap-0.5"><b className="text-[14px]">{t.titulo}</b><span className="text-[12.5px] text-texto-2">{t.ayuda}</span></span>
                  <Minutos titulo="Amarillo" valor={tiempos[t.clave].amarillo} onPaso={d => { tocar(); setTiempos(x => ({ ...x, [t.clave]: pasoLimites(x[t.clave], 'amarillo', d, 59, 60) })) }} />
                  <Minutos titulo="Rojo" rojo valor={tiempos[t.clave].rojo} onPaso={d => { tocar(); setTiempos(x => ({ ...x, [t.clave]: pasoLimites(x[t.clave], 'rojo', d, 59, 60) })) }} />
                </div>
              ))}
            </Tarjeta>
          </div>
          <div data-ayuda="estaciones-cliente">
            <Tarjeta titulo="Qué ve el cliente">
              {opcionesCliente.map((o, i) => (
                <div key={o.clave} className={cn('flex items-center gap-3 py-3', i > 0 && 'border-t border-borde')}>
                  <span className="flex flex-1 flex-col gap-0.5"><b className="text-[14px]">{o.titulo}</b><span className="text-[12.5px] text-texto-2">{o.ayuda}</span></span>
                  <Interruptor etiqueta={o.titulo} activo={cliente[o.clave]} disabled={soloVer} onCambiar={v => { tocar(); setCliente(c => ({ ...c, [o.clave]: v })) }} />
                </div>
              ))}
            </Tarjeta>
          </div>
        </div>
      </fieldset>

      <Dialogo abierto={!!elegida} titulo={`Impresora de ${elegida?.nombre.trim() || 'la estación'}`} onCerrar={() => setEligiendo(null)} ancho="w-[480px]"
        acciones={<Boton onClick={buscarImpresoras}><RefreshCw size={14} aria-hidden="true" />Buscar impresoras</Boton>}>
        <div role="radiogroup" className="flex flex-col gap-2 pb-1">
          {[...(impresoras ?? []), ...(elegida?.impresora && impresoras && !impresoras.includes(elegida.impresora) ? [elegida.impresora] : []), null].map(n => {
            const on = (elegida?.impresora ?? null) === n
            return (
              <button key={n ?? '-'} type="button" role="radio" aria-checked={on} disabled={soloVer}
                onClick={() => { if (elegida) cambiar(elegida.uid, { impresora: n }); setEligiendo(null) }}
                className={cn('flex min-h-[54px] w-full items-center gap-3 rounded-[12px] bg-superficie px-3.5 py-2 text-left', on ? 'border-[1.5px] border-acento' : 'border border-borde')}>
                <span className={cn('h-[18px] w-[18px] shrink-0 rounded-pastilla', on ? 'border-[5px] border-acento' : 'border-2 border-borde-fuerte')} />
                <span className="flex flex-col gap-0.5">
                  <b className="text-[14px]">{n ?? 'Sin impresora'}</b>
                  <span className="text-[12.5px] text-texto-2">{n === null ? 'Solo se ve en Comandas en vivo' : impresoras?.includes(n) ? 'Conectada a esta PC' : 'No está conectada ahora'}</span>
                </span>
              </button>
            )
          })}
          {impresoras === null && <p className="text-[13px] text-texto-2">Buscando impresoras…</p>}
        </div>
      </Dialogo>
    </div>
  )
}
