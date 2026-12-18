import { useMemo, useState } from 'react'
import { Check, Search } from 'lucide-react'
import { cn } from '../../lib/utils'
import { exigirEditar, useEdicion } from '../../lib/permisos'
import { modulosVisiblesDe, guardarRubros, rubrosDelNegocio, useRubros } from '../../lib/modulos'
import { apagarPagina, datosDe, paginasPrendidas } from '../../lib/modulosDatos'
import { normalizar } from '../../lib/ayuda/buscar'
import {
  GRUPOS_MODULOS, MODULOS, NECESITA, dependenDe, faltanPara, moduloPorId, nombresDe, prendido, rubroPorId, sacar, sugeridosDe, sumar, textoArrastra,
  textoSacaste, textoSumaste, type Modulo, type ModuloId, type RubrosDelNegocio,
} from '../../lib/rubros'
import { toast } from '../../store/toastStore'
import { Boton, Dialogo } from '../../components/ui/kit'
import { Trazo } from '../../components/rubros/piezas'

// Configuración → Más funciones (59, ConfigMasFunciones.dc.html): las 19 funciones en 5 grupos, con Sumar
// o Sacar. Se aplica al instante, con aviso y Deshacer. Al sumar se suma también lo que necesita; al sacar,
// lo que depende de ella. Sacar algo con datos (o que arrastra a otra) pregunta antes y muestra qué hay.
// 61: si tiene su página prendida en internet (Tienda, Mayorista, Carta QR, Reservas), ofrece apagarla ahí.

type Etiqueta = { texto: string; clase: string }

/** "De Panadería y heladería", "La sumaste vos", "Sugerida", "Necesita …" o "Próximamente". */
function etiquetaDe(m: Modulo, n: RubrosDelNegocio, sugeridas: ModuloId[]): Etiqueta | null {
  if (!m.disponible) return { texto: 'Próximamente', clase: 'bg-superficie-suave text-texto-2' }
  if (prendido(n.modulos, m.id)) {
    const o = n.modulos[m.id]!.origen
    if (o === 'vos' || (o === 'secundario' && !n.rubroSecundario)) return { texto: 'La sumaste vos', clase: 'bg-info/10 text-info' }
    return { texto: `De ${rubroPorId(o === 'principal' ? n.rubro : n.rubroSecundario!).nombre}`, clase: 'bg-acento-suave text-acento-texto' }
  }
  if (sugeridas.includes(m.id)) return { texto: 'Sugerida', clase: 'bg-alerta-suave text-acento-texto' }
  const faltan = faltanPara(m.id, n.modulos)
  if (faltan.length) return { texto: `Necesita ${nombresDe(NECESITA[m.id]!)}`, clase: 'bg-superficie-suave text-texto-2' }
  return null
}

const coincide = (m: Modulo, q: string) => normalizar(`${m.nombre} ${m.ayuda} ${m.palabras}`).includes(normalizar(q))

export const MasFunciones = () => {
  const n = useRubros()
  const ed = useEdicion('configuracion')
  const [q, setQ] = useState('')
  const [aviso, setAviso] = useState<{ texto: string; antes: RubrosDelNegocio } | null>(null)
  const [sacando, setSacando] = useState<{ id: ModuloId; datos: string; paginas: { id: ModuloId; donde: string }[] } | null>(null)
  const [apagar, setApagar] = useState(true)
  const [ocupado, setOcupado] = useState(false)
  const sugeridas = useMemo(() => sugeridosDe(n), [n])
  const busca = q.trim().length >= 2

  const aplicar = async (despues: RubrosDelNegocio, texto: string, accion: string, detalle: string) => {
    setOcupado(true)
    try {
      exigirEditar('configuracion')
      const antes = rubrosDelNegocio()
      await guardarRubros(despues, accion, detalle)
      setAviso({ texto, antes })
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar.') } finally { setOcupado(false) }
  }
  const alSumar = (id: ModuloId) => {
    const { negocio, tambien } = sumar(n, id)
    return aplicar(negocio, textoSumaste(id, tambien), 'Sumó funciones', [id, ...tambien].map(x => moduloPorId(x).nombre).join(', '))
  }
  const quitar = async (id: ModuloId, paginas: { id: ModuloId; donde: string }[] = []) => {
    let sobrePagina = ''
    if (paginas.length && apagar) {
      // Primero la página: si no se puede (sin internet), la función queda como estaba.
      setOcupado(true)
      try { exigirEditar('configuracion'); for (const p of paginas) await apagarPagina(p.id) }
      catch (e) { toast.error(`No se pudo apagar la página online, así que no sacamos nada. ${e instanceof Error ? e.message : ''}`.trim()); return } finally { setOcupado(false) }
      sobrePagina = paginas.length === 1 ? ' También apagamos su página online.' : ' También apagamos sus páginas online.'
    } else if (paginas.length) {
      sobrePagina = ` ${paginas.length === 1 ? 'Su página sigue en internet. Para apagarla' : 'Sus páginas siguen en internet. Para apagarlas'}, volvé a sumar la función y entrá en ${paginas.map(p => p.donde).join(' y en ')}.`
    }
    setSacando(null)
    const { negocio, tambien } = sacar(n, id)
    return aplicar(negocio, textoSacaste([id, ...tambien]) + sobrePagina, 'Sacó funciones', [id, ...tambien].map(x => moduloPorId(x).nombre).join(', '))
  }
  const alSacar = async (id: ModuloId) => {
    const depende = dependenDe(id, n.modulos)
    const todos = [id, ...depende]
    const [datos, paginas] = await Promise.all([Promise.all(todos.map(x => datosDe(x, true))), paginasPrendidas(todos)])
    const texto = datos.filter(Boolean).join(' ')
    setApagar(true)
    if (texto || depende.length) setSacando({ id, datos: texto, paginas }); else await quitar(id)
  }
  const deshacer = async () => {
    if (!aviso) return
    try {
      exigirEditar('configuracion')
      await guardarRubros(aviso.antes, 'Deshizo el cambio de funciones')
      setAviso(null)
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo deshacer.') }
  }

  const grupos = GRUPOS_MODULOS.map(g => ({ ...g, modulos: MODULOS.filter(m => m.grupo === g.id && (!busca || coincide(m, q))) })).filter(g => g.modulos.length)
  const bloqueado = 'disabled' in ed || ocupado
  const rubros = [n.rubro, ...(n.rubroSecundario ? [n.rubroSecundario] : [])].map(r => rubroPorId(r).nombre.toLowerCase()).join(' con ')
  const arrastra = sacando ? dependenDe(sacando.id, n.modulos) : []

  return (
    <>
      <label className="flex h-11 max-w-[420px] items-center gap-2.5 rounded-tarjeta border-[1.5px] border-borde-fuerte bg-superficie px-3.5" data-ayuda="funciones-buscar">
        <Search size={17} className="shrink-0 text-texto-2" aria-hidden="true" />
        <input aria-label="Buscar una función" value={q} onChange={e => setQ(e.target.value)} placeholder="Buscá una función: mesas, balanza…"
          className="min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-texto-3" />
      </label>

      {!busca && sugeridas.length > 0 && (
        <div className="flex flex-col gap-3 rounded-[18px] border border-acento/30 bg-acento/5 px-5 py-[18px]" data-ayuda="funciones-sugeridas">
          <div>
            <h2 className="text-[16px] font-semibold">Sugeridas para tu negocio</h2>
            <p className="mt-0.5 text-[13px] text-texto-2">Las usan muchos locales como el tuyo: {rubros}.</p>
          </div>
          <div className="grid gap-2.5 [grid-template-columns:repeat(auto-fill,minmax(220px,1fr))]">
            {sugeridas.map(id => {
              const m = moduloPorId(id)
              return (
                <div key={id} className="flex flex-col gap-2 rounded-tarjeta border border-acento/30 bg-superficie p-3.5">
                  <span className="flex h-[34px] w-[34px] items-center justify-center rounded-control bg-acento-suave text-acento-texto"><Trazo d={m.icono} /></span>
                  <div className="flex-1"><div className="text-[14.5px] font-semibold">{m.nombre}</div><div className="mt-0.5 text-[12.5px] leading-snug text-texto-2">{m.ayuda}</div></div>
                  <Boton principal className="h-9 self-start" disabled={bloqueado} title={ed.title} onClick={() => void alSumar(id)} aria-label={`Sumar ${m.nombre}`}>+ Sumar</Boton>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {aviso && (
        <div role="status" className="sticky top-2 z-10 flex items-center gap-3 rounded-tarjeta bg-texto px-4 py-3 text-superficie">
          <Check size={16} className="shrink-0" aria-hidden="true" />
          <span className="flex-1 text-[13.5px]">{aviso.texto}</span>
          <button type="button" onClick={() => void deshacer()} className="h-8 rounded-pastilla border border-superficie/40 px-3 text-[13px] hover:bg-superficie/10">Deshacer</button>
        </div>
      )}

      <div className="flex items-baseline justify-between gap-3 px-1 pt-1">
        <h2 className="text-[18px] font-semibold">Todas las funciones</h2>
        <span className="font-mono text-[12px] text-texto-3">{modulosVisiblesDe(n).length} prendidas de {MODULOS.length}</span>
      </div>
      <div className="flex flex-col gap-3.5" data-ayuda="funciones-todas">
        {grupos.map(g => (
          <div key={g.id} className="rounded-[18px] border border-borde bg-superficie px-5 pb-1.5 pt-3.5">
            <div className="font-mono text-etiqueta uppercase text-texto-3">{g.titulo}</div>
            {g.modulos.map(m => {
              const on = m.disponible && prendido(n.modulos, m.id), tag = etiquetaDe(m, n, sugeridas)
              return (
                <div key={m.id} className="flex flex-wrap items-center gap-3.5 border-b border-borde py-3 last:border-0">
                  <span className={cn('flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-control bg-superficie-suave', on ? 'text-texto' : 'text-texto-3')}><Trazo d={m.icono} /></span>
                  <div className="min-w-0 flex-[1_1_280px]">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[14.5px] font-medium">{m.nombre}</span>
                      {tag && <span className={cn('whitespace-nowrap rounded-pastilla px-2.5 py-0.5 text-[11.5px] font-medium', tag.clase)}>{tag.texto}</span>}
                    </div>
                    <div className="mt-0.5 text-[12.5px] text-texto-2">{m.ayuda}</div>
                  </div>
                  {on ? (
                    <>
                      <span className="flex items-center gap-1.5 text-[12.5px] text-ok"><span className="h-2 w-2 rounded-full bg-ok" aria-hidden="true" />Prendida</span>
                      <Boton className="h-9 w-[86px]" disabled={bloqueado} title={ed.title} onClick={() => void alSacar(m.id)} aria-label={`Sacar ${m.nombre}`}>Sacar</Boton>
                    </>
                  ) : m.disponible && <Boton principal className="h-9 w-[86px]" disabled={bloqueado} title={ed.title} onClick={() => void alSumar(m.id)} aria-label={`Sumar ${m.nombre}`}>+ Sumar</Boton>}
                </div>
              )
            })}
          </div>
        ))}
        {!grupos.length && <p className="rounded-[18px] border border-borde bg-superficie px-5 py-4 text-[13.5px] text-texto-2">No encontramos ninguna función con «{q.trim()}». Probá con otra palabra.</p>}
      </div>
      <p className="mx-1 text-[12.5px] text-texto-2">Vender y caja, cobros, facturación ARCA, clientes, devoluciones, equipo y reportes vienen siempre y no se sacan.</p>

      {sacando && (
        <Dialogo abierto titulo={`¿Sacar ${moduloPorId(sacando.id).nombre}?`} onCerrar={() => setSacando(null)} ancho="w-[520px]"
          acciones={<>
            <Boton onClick={() => setSacando(null)}>Dejarla</Boton>
            <Boton principal disabled={bloqueado} onClick={() => void quitar(sacando.id, sacando.paginas)}>Sacar {arrastra.length === 0 ? 'la función' : arrastra.length === 1 ? 'las dos' : `las ${arrastra.length + 1}`}</Boton>
          </>}>
          <div className="flex flex-col gap-3.5">
            <div className="flex flex-col gap-1.5 text-[14px] leading-normal">
              <p>{sacando.datos || 'No tiene datos cargados.'}</p>
              {arrastra.length > 0 && <p>{textoArrastra(sacando.id, arrastra)}</p>}
            </div>
            {sacando.paginas.length > 0 && (
              <label className="flex cursor-pointer items-start gap-2.5 rounded-[12px] border border-borde px-3.5 py-3 text-[13.5px]" data-ayuda="funciones-apagar-pagina">
                <input type="checkbox" checked={apagar} disabled={ocupado} onChange={e => setApagar(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-acento" />
                <span className="flex flex-col gap-0.5">
                  <b className="font-semibold">Apagar también {sacando.paginas.length === 1 ? 'la página online' : 'las páginas online'}</b>
                  <span className="text-[12.5px] leading-normal text-texto-2">{apagar ? 'Tus clientes dejan de verla en internet. Se vuelve a prender cuando quieras.' : `Sigue en internet aunque saques la función. Para apagarla después hay que volver a sumarla y entrar en ${sacando.paginas.map(p => p.donde).join(' y en ')}.`}</span>
                </span>
              </label>
            )}
            <div className="flex items-start gap-2.5 rounded-[12px] bg-ok-suave px-3.5 py-3 text-[13.5px] font-medium leading-normal text-ok">
              <Check size={16} className="mt-0.5 shrink-0" aria-hidden="true" /><span>No se borra nada. Si lo volvés a sumar, está todo como lo dejaste.</span>
            </div>
            <p className="text-[12.5px] leading-normal text-texto-2">Deja de aparecer en el menú, en las búsquedas y en la ayuda.</p>
          </div>
        </Dialogo>
      )}
    </>
  )
}
