import { useEffect, useMemo, useRef, useState } from 'react'
import { getVersion } from '@tauri-apps/api/app'
import { cn } from '../../lib/utils'
import { campo, panel } from '../../components/ui/kit'
import { useNavigationStore } from '../../store/navigationStore'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { NOMBRE_ROL, TEMAS, type Rol, type Tema } from '../../lib/ayuda/contenido'
import { normalizar } from '../../lib/ayuda/buscar'
import { pasosDelRol, pasosHechos, rolDeUsuario } from '../../lib/ayuda/primerosPasos'
import { ATAJOS, NOVEDADES, buscarAyuda, glosarioVisible, guiaPorId, guiasVisibles, masBuscado } from './contenido'
import { GuiaAbierta } from './GuiaAbierta'
import { PrimerosPasos } from './PrimerosPasos'
import { AlgoNoAnda } from './Problemas'
import { Soporte } from './Soporte'
import { imprimirAtajos } from './PDFAtajos'
import { useAyudaStore } from './store'
import { toast } from '../../store/toastStore'

// Ayuda (42b, Ayuda.dc.html): reemplaza a "Uso". Inicio, Buscar, Primeros pasos, Guías, Guía,
// Algo no anda, En palabras simples, Atajos y Soporte. Todo sin internet: el contenido está en
// ./contenido (Markdown) y se empaqueta con la app.

export type VistaAyuda =
  | { v: 'inicio' } | { v: 'buscar'; q?: string } | { v: 'pasos' } | { v: 'guias'; tema?: Tema | 'todos' } | { v: 'guia'; id: string }
  | { v: 'problemas'; id?: string } | { v: 'glosario'; q?: string } | { v: 'atajos' } | { v: 'soporte'; motivo?: string; detalle?: string }

const MIGA: Record<string, string> = { buscar: 'Buscar', pasos: 'Primeros pasos', guias: 'Guías', problemas: 'Algo no anda', glosario: 'En palabras simples', atajos: 'Atajos de teclado', soporte: 'Hablar con soporte' }

const Ayuda = () => {
  const [vista, setVista] = useState<VistaAyuda>({ v: 'inicio' })
  const pedido = useNavigationStore(s => s.pedido)
  const caja = useRef<HTMLDivElement>(null)
  // Pedidos desde afuera: el ?, el buscador global (Ctrl K), Documentos, el tour.
  useEffect(() => {
    const p = useNavigationStore.getState().tomarPedido('ayuda')
    if (!p) return
    const n = p.nombre
    switch (p.seccion) {
      case 'guia': if (n && guiaPorId(n)) setVista({ v: 'guia', id: n }); break
      case 'tema': setVista({ v: 'guias', tema: (n as Tema) ?? 'todos' }); break
      case 'buscar': setVista({ v: 'buscar', q: n }); break
      case 'problemas': setVista({ v: 'problemas', id: n }); break
      case 'glosario': setVista({ v: 'glosario', q: n }); break
      case 'soporte': setVista({ v: 'soporte', motivo: n }); break
      case 'pasos': case 'guias': case 'atajos': case 'inicio': setVista({ v: p.seccion } as VistaAyuda); break
    }
  }, [pedido])
  useEffect(() => { caja.current?.scrollTo({ top: 0 }) }, [vista])

  const miga = vista.v === 'guia' ? `Guías / ${guiaPorId(vista.id)?.titulo ?? ''}` : MIGA[vista.v]
  return (
    <div ref={caja} className="flex h-full flex-col gap-4 overflow-y-auto p-5 text-texto">
      {miga && (
        <div className="flex items-center gap-2 px-1 pt-1 text-[13px] text-texto-2">
          <button type="button" onClick={() => setVista({ v: 'inicio' })} className="hover:text-texto">← Ayuda</button><span>/</span>
          {vista.v === 'guia'
            ? <><button type="button" onClick={() => setVista({ v: 'guias' })} className="hover:text-texto">Guías</button><span>/</span><span className="text-texto">{miga.split(' / ')[1]}</span></>
            : <span className="text-texto">{miga}</span>}
        </div>
      )}
      {vista.v === 'inicio' && <Inicio ir={setVista} />}
      {vista.v === 'buscar' && <Buscar inicial={vista.q ?? ''} ir={setVista} />}
      {vista.v === 'pasos' && <PrimerosPasos ir={setVista} />}
      {vista.v === 'guias' && <Guias temaInicial={vista.tema ?? 'todos'} ir={setVista} />}
      {vista.v === 'guia' && <GuiaAbierta key={vista.id} id={vista.id} ir={setVista} />}
      {vista.v === 'problemas' && <AlgoNoAnda inicial={vista.id} ir={setVista} />}
      {vista.v === 'glosario' && <Glosario inicial={vista.q ?? ''} />}
      {vista.v === 'atajos' && <Atajos />}
      {vista.v === 'soporte' && <Soporte motivoInicial={vista.motivo} detalleInicial={vista.detalle} />}
    </div>
  )
}

export default Ayuda

// ─── Inicio ──────────────────────────────────────────────────────────────────

const Lupa = ({ className }: { className?: string }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true" className={className}><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>
)
const Tecla = ({ children }: { children: React.ReactNode }) => (
  <span className="rounded-[6px] border border-b-2 border-borde-fuerte px-2 py-0.5 font-mono text-[12px] text-texto-2">{children}</span>
)

const Inicio = ({ ir }: { ir: (v: VistaAyuda) => void }) => {
  const usuario = useAuthGlobalStore(s => s.usuario)
  const rol = rolDeUsuario(usuario)
  const [hechos, setHechos] = useState<number | null>(null)
  const [version, setVersion] = useState<string | null>(null)
  useEffect(() => { void pasosHechos(rol).then(s => setHechos(s.size)).catch(() => {}) }, [rol])
  useEffect(() => { void getVersion().then(setVersion).catch(() => setVersion(null)) }, [])
  // Las novedades de la versión instalada (si no hay, las últimas escritas).
  const nov = NOVEDADES.find(n => n.version === version) ?? NOVEDADES[0]
  const guias = guiasVisibles()
  const nuevas = guias.filter(g => g.nueva).length
  const totalPasos = pasosDelRol(rol).length
  const tiles: { v: VistaAyuda; t: string; d: string; extra: string; icono: string; c: string }[] = [
    { v: { v: 'pasos' }, t: 'Primeros pasos', d: 'Lo que hay que dejar listo para empezar a usar Velora.', extra: hechos === null ? `${totalPasos} pasos` : `${hechos} de ${totalPasos} hechos`, icono: 'M5 12l5 5L20 7', c: 'bg-ok-suave text-ok' },
    { v: { v: 'guias' }, t: 'Guías', d: 'Paso a paso para cada tarea, ordenadas por tema.', extra: `${guias.length} guías${nuevas ? ` · ${nuevas} nuevas` : ''}`, icono: 'M4 5h7a2 2 0 0 1 2 2v12a2 2 0 0 0-2-2H4zM20 5h-7a2 2 0 0 0-2 2v12a2 2 0 0 1 2-2h7z', c: 'bg-info/10 text-info' },
    { v: { v: 'problemas' }, t: 'Algo no anda', d: 'Te ayudamos a resolverlo probando de a una cosa.', extra: 'Impresora, cobros, ARCA y más', icono: 'M12 9v4M12 17h.01M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z', c: 'bg-acento-suave text-acento-texto' },
    { v: { v: 'glosario' }, t: 'En palabras simples', d: 'Qué quiere decir CAE, arqueo, seña y otras palabras.', extra: `${glosarioVisible().length} palabras`, icono: 'M4 19V5a2 2 0 0 1 2-2h12v16H6a2 2 0 0 0-2 2zM8 7h6', c: 'bg-alerta-suave text-alerta' },
    { v: { v: 'atajos' }, t: 'Atajos de teclado', d: 'Para hacer lo de todos los días sin tocar el mouse.', extra: 'F2 cobrar · F4 gasto', icono: 'M3 7h18v10H3zM7 11h.01M11 11h.01M15 11h.01M8 14h8', c: 'bg-superficie-suave text-texto-2' },
    { v: { v: 'soporte' }, t: 'Hablar con soporte', d: 'Por WhatsApp, con tu versión y licencia ya incluidas.', extra: 'Lun a sáb de 9 a 20 h', icono: 'M21 12a9 9 0 0 1-13.5 7.8L3 21l1.2-4.5A9 9 0 1 1 21 12z', c: 'bg-ok-suave text-ok' },
  ]
  const visibles = tiles.filter(t => t.v.v !== 'pasos' || hechos === null || hechos < totalPasos) // terminados todos, deja de aparecer
  return (
    <>
      <header className="flex flex-col gap-4 rounded-[22px] border border-borde bg-superficie px-8 pb-7 pt-[34px]">
        <div>
          <h1 className="text-[30px] font-semibold tracking-[-0.02em]">¿En qué te ayudamos?</h1>
          <p className="mt-1.5 text-[15px] text-texto-2">Guías cortas para hacer cada cosa en Velora. Funcionan sin internet.</p>
        </div>
        <button type="button" onClick={() => ir({ v: 'buscar' })}
          className="flex h-[58px] cursor-text items-center gap-3 rounded-[16px] border-[1.5px] border-borde-fuerte bg-superficie px-[18px] text-left">
          <Lupa className="text-texto-2" />
          <span className="flex-1 text-[16px] text-texto-3">Escribí lo que querés hacer, por ejemplo "anular una factura"</span>
          <Tecla>Ctrl K</Tecla>
        </button>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] text-texto-2">Lo más buscado:</span>
          {masBuscado().map(m => (
            <button key={m.guia} type="button" onClick={() => ir({ v: 'guia', id: m.guia })}
              className="h-8 rounded-pastilla border border-borde bg-superficie-suave px-3 text-[13px] text-texto hover:border-borde-fuerte">{m.texto}</button>
          ))}
        </div>
      </header>

      <section aria-label="Funciones de la ayuda" className="grid grid-cols-2 gap-3.5 xl:grid-cols-3">
        {visibles.map(t => (
          <button key={t.t} type="button" onClick={() => ir(t.v)}
            className="flex min-h-[178px] flex-col items-start gap-3 rounded-[18px] border border-borde bg-superficie p-[22px] text-left transition-colors hover:border-borde-fuerte hover:bg-fondo">
            <span className={cn('flex h-11 w-11 items-center justify-center rounded-[13px]', t.c)}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={t.icono} /></svg>
            </span>
            <span className="text-[17px] font-semibold">{t.t}</span>
            <span className="text-[13.5px] leading-snug text-texto-2">{t.d}</span>
            <span className={cn('mt-auto text-[12.5px] font-medium', t.c.split(' ')[1])}>{t.extra}</span>
          </button>
        ))}
      </section>

      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
        <section className="flex items-center gap-4 rounded-[18px] border border-borde bg-superficie px-[22px] py-5">
          <span className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full border-2 border-texto text-[22px] font-semibold">?</span>
          <div className="flex-1">
            <div className="text-[15.5px] font-semibold">Ayuda en cada pantalla</div>
            <div className="mt-0.5 text-[13.5px] leading-snug text-texto-2">Tocá el <strong className="font-semibold">?</strong> de arriba a la derecha en cualquier pantalla (o F1) y te muestra solo lo de esa pantalla.</div>
          </div>
          <button type="button" onClick={() => useAyudaStore.getState().abrirPanel()}
            className="h-9 shrink-0 rounded-pastilla border border-borde-fuerte bg-superficie px-3.5 text-[13px]">Ver ejemplo</button>
        </section>
        {nov && (
          <section className="flex flex-col gap-2 rounded-[18px] border border-borde bg-superficie px-[22px] py-5">
            <div className="flex items-center justify-between">
              <span className="text-[15.5px] font-semibold">Qué hay de nuevo en la {nov.version}</span>
              <span className="rounded-pastilla bg-ok-suave px-2.5 py-[3px] text-[11.5px] font-semibold text-ok">Nuevo</span>
            </div>
            {nov.items.map(i => ({ ...i, guia: i.guia && guiaPorId(i.guia) ? i.guia : null })).map(n => (
              <button key={n.texto} type="button" disabled={!n.guia} onClick={() => n.guia && ir({ v: 'guia', id: n.guia })}
                className="flex justify-between border-t border-borde pt-2 text-left text-[13.5px] text-texto disabled:cursor-default">
                <span>{n.texto}</span>{n.guia && <span className="shrink-0 text-texto-2">Ver guía →</span>}
              </button>
            ))}
          </section>
        )}
      </div>
    </>
  )
}

// ─── Buscar ──────────────────────────────────────────────────────────────────

const Buscar = ({ inicial, ir }: { inicial: string; ir: (v: VistaAyuda) => void }) => {
  const [q, setQ] = useState(inicial)
  const r = useMemo(() => (q.trim().length >= 2 ? buscarAyuda(q) : null), [q])
  const grupos = r ? [
    { titulo: 'GUÍAS', sigla: 'G', c: 'bg-info/10 text-info', items: r.guias.slice(0, 8).map(({ guia: g }) => ({ k: g.id, t: g.titulo, d: `${TEMAS.find(x => x.id === g.tema)?.titulo ?? ''} · ${g.minutos} min`, ir: () => ir({ v: 'guia', id: g.id }) })) },
    { titulo: 'ALGO NO ANDA', sigla: '!', c: 'bg-acento-suave text-acento-texto', items: r.problemas.slice(0, 4).map(({ problema: p }) => ({ k: p.id, t: p.titulo, d: p.resumen, ir: () => ir({ v: 'problemas', id: p.id }) })) },
    { titulo: 'EN PALABRAS SIMPLES', sigla: 'Aa', c: 'bg-alerta-suave text-alerta', items: r.glosario.slice(0, 4).map(({ palabra: p }) => ({ k: p.palabra, t: p.palabra, d: p.texto, ir: () => ir({ v: 'glosario', q: p.palabra }) })) },
    { titulo: 'IR A LA PANTALLA', sigla: '↗', c: 'bg-superficie-suave text-texto-2', items: r.pantallas.slice(0, 4).map(({ pantalla: p }) => ({ k: p.modulo, t: p.titulo, d: p.texto, ir: () => useNavigationStore.getState().setModule(p.modulo as never) })) },
  ].filter(g => g.items.length) : []
  const total = grupos.reduce((s, g) => s + g.items.length, 0)
  return (
    <section className="flex flex-col gap-[18px] rounded-[20px] border border-borde bg-superficie px-6 py-[22px]">
      <label className="flex h-14 items-center gap-3 rounded-[16px] border-[1.5px] border-texto px-[18px]">
        <Lupa />
        <input autoFocus aria-label="Buscar en la ayuda" value={q} onChange={e => setQ(e.target.value)}
          placeholder='Escribí lo que querés hacer, por ejemplo "anular una factura"'
          onKeyDown={e => { if (e.key === 'Enter' && grupos[0]?.items[0]) grupos[0].items[0].ir() }}
          className="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-texto-3" />
        {r && <span className="shrink-0 text-[12.5px] text-texto-2">{total} resultado{total === 1 ? '' : 's'}</span>}
      </label>
      {!r && <p className="text-[13.5px] text-texto-2">Escribí al menos 2 letras. No importan los acentos ni los errores chicos.</p>}
      {r && total === 0 && (
        <p className="text-[13.5px] text-texto-2">No encontramos nada con «{q.trim()}». Probá con otra palabra, o <button type="button" onClick={() => ir({ v: 'soporte', detalle: `Busqué «${q.trim()}» en la ayuda y no encontré nada.` })} className="underline underline-offset-2">escribile a soporte</button>.</p>
      )}
      {grupos.map(g => (
        <div key={g.titulo} className="flex flex-col gap-1.5">
          <div className="font-mono text-etiqueta text-texto-3">{g.titulo}</div>
          {g.items.map(it => (
            <button key={it.k} type="button" onClick={it.ir}
              className="flex items-center gap-3.5 rounded-control border border-borde px-3.5 py-3 text-left transition-colors hover:border-borde-fuerte hover:bg-fondo">
              <span className={cn('flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-control text-[15px] font-semibold', g.c)}>{g.sigla}</span>
              <span className="min-w-0 flex-1"><span className="block text-[14.5px] font-medium">{it.t}</span><span className="mt-0.5 block truncate text-[12.5px] text-texto-2">{it.d}</span></span>
              <span className="text-texto-3">→</span>
            </button>
          ))}
        </div>
      ))}
    </section>
  )
}

// ─── Guías ───────────────────────────────────────────────────────────────────

const Guias = ({ temaInicial, ir }: { temaInicial: Tema | 'todos'; ir: (v: VistaAyuda) => void }) => {
  const [tema, setTema] = useState<Tema | 'todos'>(temaInicial)
  const [rol, setRol] = useState<Rol | 'todos'>('todos')
  const todas = guiasVisibles()
  const min = Math.min(...todas.map(g => g.minutos)), max = Math.max(...todas.map(g => g.minutos))
  const temas = TEMAS.filter(t => tema === 'todos' || t.id === tema)
    .map(t => ({ ...t, guias: todas.filter(g => g.tema === t.id && (rol === 'todos' || g.roles.includes(rol))) }))
    .filter(t => t.guias.length)
  return (
    <>
      <section className={cn(panel, 'flex flex-wrap items-end gap-3 px-[18px] py-4')}>
        <div className="flex-[1_1_240px]">
          <h1 className="text-[24px] font-semibold tracking-[-0.02em]">Guías</h1>
          <p className="mt-1 text-[13.5px] text-texto-2">{todas.length} guías, de {min} a {max} minutos.</p>
        </div>
        <label className="flex flex-col gap-1.5 text-[12.5px] text-texto-2">Tema
          <select value={tema} onChange={e => setTema(e.target.value as Tema | 'todos')} className={cn(campo, 'min-w-[200px] text-[14px]')}>
            <option value="todos">Todos los temas</option>
            {TEMAS.map(t => <option key={t.id} value={t.id}>{t.titulo}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-[12.5px] text-texto-2">Para quién
          <select value={rol} onChange={e => setRol(e.target.value as Rol | 'todos')} className={cn(campo, 'min-w-[160px] text-[14px]')}>
            <option value="todos">Todos</option>
            {(Object.keys(NOMBRE_ROL) as Rol[]).map(r => <option key={r} value={r}>{NOMBRE_ROL[r]}</option>)}
          </select>
        </label>
      </section>
      {temas.length === 0 && <p className="px-1 text-[13.5px] text-texto-2">No hay guías con esos filtros.</p>}
      {temas.map(t => (
        <section key={t.id} className={cn(panel, 'flex flex-col gap-1 px-[18px] py-4')}>
          <h2 className="mb-1.5 flex items-center gap-2.5 text-[16px] font-semibold"><span className={cn('h-2.5 w-2.5 rounded-[3px]', t.color)} />{t.titulo}</h2>
          {t.guias.map(g => (
            <button key={g.id} type="button" onClick={() => ir({ v: 'guia', id: g.id })}
              className="flex items-center gap-3 border-t border-borde px-1 py-2.5 text-left hover:text-acento-texto">
              <span className="min-w-0 flex-1"><span className="text-[14.5px] font-medium">{g.titulo}</span><span className="text-[13px] text-texto-2"> — {g.resumen}</span></span>
              {g.nueva && <span className="rounded-pastilla bg-ok-suave px-2 py-0.5 text-[11px] font-semibold text-ok">Nueva</span>}
              <span className="whitespace-nowrap text-[12.5px] text-texto-2">{g.minutos} min</span>
              <span className="text-texto-3">→</span>
            </button>
          ))}
        </section>
      ))}
    </>
  )
}

// ─── En palabras simples ─────────────────────────────────────────────────────

const Glosario = ({ inicial }: { inicial: string }) => {
  const [q, setQ] = useState(inicial)
  const [tema, setTema] = useState<Tema | 'todos'>('todos')
  const palabras = glosarioVisible()
  const temas = TEMAS.filter(t => palabras.some(g => g.tema === t.id))
  const nq = normalizar(q).trim()
  const lista = palabras.filter(g => (tema === 'todos' || g.tema === tema) && (!nq || normalizar(`${g.palabra} ${g.texto}`).includes(nq)))
  return (
    <>
      <section className={cn(panel, 'flex flex-wrap items-end gap-3 px-[18px] py-4')}>
        <div className="flex-[1_1_260px]">
          <h1 className="text-[24px] font-semibold tracking-[-0.02em]">En palabras simples</h1>
          <p className="mt-1 text-[13.5px] text-texto-2">Las palabras raras que aparecen en Velora, explicadas sin vueltas.</p>
        </div>
        <label className="flex flex-[1_1_240px] flex-col gap-1.5 text-[12.5px] text-texto-2">Buscar una palabra
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Por ejemplo: arqueo" className={cn(campo, 'text-[14px]')} />
        </label>
        <label className="flex flex-col gap-1.5 text-[12.5px] text-texto-2">Tema
          <select value={tema} onChange={e => setTema(e.target.value as Tema | 'todos')} className={cn(campo, 'min-w-[180px] text-[14px]')}>
            <option value="todos">Todos</option>
            {temas.map(t => <option key={t.id} value={t.id}>{t.titulo}</option>)}
          </select>
        </label>
      </section>
      {lista.length === 0 && <p className="px-1 text-[13.5px] text-texto-2">No hay palabras con «{q}».</p>}
      <section className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {lista.map(g => (
          <div key={g.palabra} className="flex flex-col gap-1.5 rounded-tarjeta border border-borde bg-superficie px-[18px] py-4">
            <div className="flex items-baseline justify-between gap-2.5"><span className="text-[16px] font-semibold">{g.palabra}</span><span className="text-[11.5px] text-texto-2">{TEMAS.find(t => t.id === g.tema)?.titulo}</span></div>
            <div className="text-[13.5px] leading-normal text-texto">{g.texto}</div>
            {g.donde && <div className="text-[12.5px] text-texto-2">Lo ves en: {g.donde}</div>}
          </div>
        ))}
      </section>
    </>
  )
}

// ─── Atajos ──────────────────────────────────────────────────────────────────

const Atajos = () => {
  const [imprimiendo, setImprimiendo] = useState(false)
  const imprimir = async () => {
    setImprimiendo(true)
    try { if (!(await imprimirAtajos())) toast.error('No se pudo armar la hoja') } finally { setImprimiendo(false) }
  }
  return (
    <>
      <section className={cn(panel, 'flex flex-wrap items-end justify-between gap-3 px-[18px] py-4')}>
        <div>
          <h1 className="text-[24px] font-semibold tracking-[-0.02em]">Atajos de teclado</h1>
          <p className="mt-1 text-[13.5px] text-texto-2">Para hacer lo de todos los días sin tocar el mouse.</p>
        </div>
        <button type="button" onClick={() => void imprimir()} disabled={imprimiendo}
          className="h-10 rounded-pastilla border border-borde-fuerte bg-superficie px-4 text-[13.5px] disabled:opacity-50">{imprimiendo ? 'Armando…' : 'Imprimir esta hoja'}</button>
      </section>
      <section className="grid grid-cols-1 items-start gap-3 lg:grid-cols-2">
        {ATAJOS.map(g => (
          <div key={g.titulo} className={cn(panel, 'flex flex-col gap-1 px-[18px] py-4')}>
            <h2 className="mb-2 text-[15.5px] font-semibold">{g.titulo}</h2>
            {g.atajos.map(a => (
              <div key={a.teclas + a.texto} className="flex items-center gap-3 border-t border-borde py-2 text-[14px]">
                <span className="min-w-[56px] rounded-[6px] border border-b-2 border-borde-fuerte px-2 py-0.5 text-center font-mono text-[12px]">{a.teclas}</span>
                <span className="text-texto">{a.texto}</span>
              </div>
            ))}
          </div>
        ))}
      </section>
    </>
  )
}

