import { useCallback, useEffect, useRef, useState } from 'react'
import { Link2, RefreshCw, ShoppingBag, Unlink } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { toast } from '../../../store/toastStore'
import { useAuthGlobalStore } from '../../../store/authGlobalStore'
import { useEdicion } from '../../../lib/permisos'
import { soporteVigente } from '../../../lib/licencia'
import { formatearPesos } from '../../../lib/dinero'
import { esMultilocal, useAlcanceStore } from '../../../lib/alcance'
import { conectarCuenta, desconectarCuenta, sincronizarOrdenes } from '../../../lib/conectores/api'
import { actividad, estaPc, guardarConector, leerConector, resumenConector, type TipoActividad } from '../../../lib/conectores/datos'
import { leerYVincular, prepararConector, type ResultadoFila, type ResumenVinculacion } from '../../../lib/conectores/vincular'
import { encolarTodo } from '../../../lib/conectores/cola'
import { vueltaConectores } from '../../../lib/conectores/procesar'
import { marcarVistas, resolverFactura, ventasPorFacturar, type VentaOnlineResumen } from '../../../lib/conectores/ventas'
import { NOMBRE_CONECTOR, type Conector, type OpcionesConector, type TipoConector } from '../../../lib/conectores/tipos'
import { Boton, Dialogo, campo, panel } from '../../../components/ui/kit'
import { Ayuda, haceCuanto } from './comun'
import { RevisarVinculos } from './RevisarVinculos'

// Configuración → Conectores → Tiendanube / Mercado Libre (ConectorVista.dc.html y
// ConectoresCarga.dc.html): sin conectar → carga y vinculación → para revisar → conectado.

const esML = (t: TipoConector) => t === 'mercadolibre'

// ── Sin conectar ─────────────────────────────────────────────────────────────

const SinConectar = ({ tipo, desconectado, onConectado }: { tipo: TipoConector; desconectado: boolean; onConectado: () => void }) => {
  const nombre = NOMBRE_CONECTOR[tipo]
  const soyDueno = useAuthGlobalStore(s => s.usuario?.esAdminGeneral ?? false)
  const ed = useEdicion('configuracion')
  const [esperando, setEsperando] = useState(false)
  const espera = useRef<ReturnType<typeof setInterval> | null>(null)
  useEffect(() => () => { if (espera.current) clearInterval(espera.current) }, [])
  const conectar = async () => {
    try {
      await conectarCuenta(tipo)
      setEsperando(true)
      // Después de autorizar en el navegador, Velora consulta hasta que la cuenta aparezca (5 min).
      let vueltas = 0
      espera.current = setInterval(() => {
        vueltas++
        prepararConector(tipo).then(listo => {
          if (listo || vueltas > 100) { clearInterval(espera.current!); setEsperando(false); if (listo) { toast.success(`${nombre} conectado`); onConectado() } }
        }).catch(() => {})
      }, 3000)
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo conectar') }
  }
  const beneficios = esML(tipo)
    ? ['Stock al día en todas tus publicaciones, incluidos packs y combos', 'Publicaciones pausadas solas cuando se agota un producto', 'Ventas de Mercado Libre en tus reportes, separadas del local']
    : ['Stock al día en tu tienda con cada venta del local', 'Productos pausados solos cuando se agotan', 'Ventas online en tus reportes, separadas del local']
  const pasos = [`Se abre ${nombre} para que autorices la conexión.`, `Velora lee tus ${esML(tipo) ? 'publicaciones' : 'productos'} y los vincula por código o SKU.`, 'Revisás los que no se pudieron vincular y confirmás. Recién ahí empieza la sincronización.']
  return (
    <div className="flex flex-wrap items-start gap-4">
      <section className={cn(panel, 'flex min-w-0 flex-[999_1_480px] flex-col gap-[18px] p-7')}>
        {desconectado && (
          <div role="alert" className="rounded-tarjeta border border-alerta/30 bg-alerta-suave px-4 py-3 text-[13px]">
            <span className="font-medium">{nombre} quedó desconectado</span>
            <span className="text-texto-2"> · Se desinstaló la app o se desconectó la cuenta. Volvé a conectarla: los vínculos están guardados.</span>
          </div>
        )}
        <span className="flex h-[52px] w-[52px] items-center justify-center rounded-[14px] bg-superficie-suave"><ShoppingBag size={26} aria-hidden="true" /></span>
        <div>
          <h3 className="text-[22px] font-semibold tracking-tight">Conectá tu cuenta de {nombre}</h3>
          <p className="mt-2 text-[14px] leading-relaxed text-texto-2">
            {esML(tipo)
              ? 'Velora mantiene al día el stock de tus publicaciones y registra cada venta de Mercado Libre, para que nunca vendas algo que ya no tenés en el local.'
              : 'Velora mantiene al día el stock de tu tienda online y registra cada venta, para que nunca vendas algo que ya no tenés en el local.'}
          </p>
        </div>
        <ul className="flex flex-col gap-2.5">
          {beneficios.map(b => <li key={b} className="flex gap-2.5 text-[14px] leading-snug"><span className="font-semibold text-ok">✓</span>{b}</li>)}
        </ul>
        <div className="flex flex-wrap items-center gap-2.5">
          {soyDueno
            ? <Boton principal className="h-[46px] px-[22px] text-[15px]" onClick={() => void conectar()} disabled={esperando || 'disabled' in ed} title={ed.title}><Link2 size={16} />{esperando ? 'Esperando la autorización…' : `Conectar ${nombre}`}</Boton>
            : <span className="text-[13px] text-texto-2">Solo el dueño puede conectar la cuenta.</span>}
          <span className="rounded-pastilla bg-info/10 px-2.5 py-1 text-[12px] font-medium text-info">Incluido en tu soporte</span>
        </div>
        {esperando && <p className="text-[13px] text-texto-2">Autorizá en el navegador; Velora se entera sola cuando termines.</p>}
      </section>
      <aside className={cn(panel, 'flex min-w-0 max-w-[380px] flex-[1_1_300px] flex-col gap-3 p-5')}>
        <div className="font-mono text-etiqueta uppercase text-texto-3">Qué va a pasar</div>
        {pasos.map((t, i) => (
          <div key={t} className="flex gap-3 text-[14px] leading-snug">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-superficie-suave text-[12px] font-semibold">{i + 1}</span><span>{t}</span>
          </div>
        ))}
        <Ayuda>Necesitás ser administrador de la cuenta. Velora nunca ve tu contraseña y no cambia nada online hasta que revises y confirmes.</Ayuda>
      </aside>
    </div>
  )
}

// ── Carga y vinculación (ConectoresCarga.dc.html) ────────────────────────────

const TONO = { ok: ['✓', 'bg-ok-suave text-ok'], alerta: ['!', 'bg-alerta-suave text-alerta'], info: ['·', 'bg-superficie-suave text-texto-2'] } as const

const Carga = ({ tipo, onTerminar }: { tipo: TipoConector; onTerminar: () => void }) => {
  const ml = esML(tipo)
  const [estado, setEstado] = useState<'leyendo' | 'listo' | 'cancelado' | 'error'>('leyendo')
  const [leidos, setLeidos] = useState(0)
  const [total, setTotal] = useState(0)
  const [feed, setFeed] = useState<ResultadoFila[]>([])
  const [resumen, setResumen] = useState<ResumenVinculacion | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [vuelta, setVuelta] = useState(0)
  const cancelar = useRef(false)
  const inicio = useRef(Date.now())
  useEffect(() => {
    cancelar.current = false
    inicio.current = Date.now()
    setEstado('leyendo'); setLeidos(0); setTotal(0); setFeed([]); setResumen(null); setError(null)
    leerYVincular(tipo, a => {
      setLeidos(a.leidos); setTotal(a.total); setResumen(a.resumen)
      setFeed(f => [...a.lineas.slice(-6).reverse(), ...f].slice(0, 6))
    }, () => cancelar.current)
      .then(r => { setResumen(r); setEstado(cancelar.current ? 'cancelado' : 'listo') })
      .catch(e => { setError(e instanceof Error ? e.message : String(e)); setEstado('error') })
    return () => { cancelar.current = true }
  }, [tipo, vuelta])
  const pct = estado === 'listo' ? 100 : total > 0 ? Math.min(99, Math.floor((leidos / total) * 100)) : 0
  const pasos = [ml ? 'Conectar la cuenta' : 'Conectar la tienda', ml ? 'Leer publicaciones' : 'Leer productos', 'Vincular por código', 'Comparar stock', 'Listo']
  const paso = estado === 'listo' ? 4 : leidos === 0 ? 1 : pct < 60 ? 2 : 3
  const segundos = leidos > 0 && total > leidos ? Math.max(1, Math.round(((Date.now() - inicio.current) / leidos) * (total - leidos) / 1000)) : null
  const unidad = ml ? 'publicaciones' : 'productos'
  const revisar = resumen ? resumen.sinCodigo + resumen.stockDistinto + resumen.packs : 0
  const tarjetas: [number, string, string][] = !resumen ? [] : ml
    ? [[resumen.vinculados, 'Vinculadas', 'bg-ok-suave text-ok'], [resumen.packs + resumen.sinCodigo, 'Combos, packs o sin código: revisar', 'bg-alerta-suave text-alerta'], [resumen.pausados, 'Pausadas', 'bg-superficie-suave text-texto']]
    : [[resumen.vinculados, 'Vinculados', 'bg-ok-suave text-ok'], [resumen.sinCodigo + resumen.packs, 'Sin código: revisar', 'bg-alerta-suave text-alerta'], [resumen.stockDistinto, 'Con stock distinto', 'bg-alerta-suave text-alerta']]
  return (
    <div className="flex flex-wrap items-start gap-4">
      <section className={cn(panel, 'flex min-w-0 flex-[999_1_520px] flex-col gap-[18px] p-[22px]')}>
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div aria-live="polite">
            <div className="text-[17px] font-semibold">{estado === 'listo' ? 'Listo' : estado === 'cancelado' ? 'Cancelado' : estado === 'error' ? 'No se pudo leer' : `${pasos[paso]}…`}</div>
            <div className="mt-0.5 text-[13px] text-texto-2">
              {estado === 'listo' ? 'Todo quedó registrado. Revisá lo que no se vinculó y confirmá.' : estado === 'cancelado' ? 'Lo leído hasta acá quedó guardado; nada cambió online.' : estado === 'error' ? error : 'Esto puede tardar un poco. No cierres Velora.'}
            </div>
          </div>
          <div className="font-mono text-[34px] font-semibold tracking-tight tabular-nums">{pct}%</div>
        </div>
        <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Progreso" className="h-2 overflow-hidden rounded-full bg-superficie-suave">
          <div className={cn('h-2 rounded-full transition-[width]', estado === 'listo' ? 'bg-ok' : 'bg-texto')} style={{ width: `${pct}%` }} />
        </div>
        <div className="flex justify-between font-mono text-[13px] tabular-nums text-texto-2">
          <span>{leidos.toLocaleString('es-AR')} de {Math.max(total, leidos).toLocaleString('es-AR')} {unidad}</span>
          <span>{estado === 'listo' ? 'Terminado' : estado === 'leyendo' && segundos ? `Quedan unos ${segundos} segundos` : ''}</span>
        </div>
        <div className="overflow-hidden rounded-tarjeta border border-borde bg-superficie-suave">
          {feed.length === 0 && <div className="p-7 text-center text-[13px] text-texto-2">{estado === 'leyendo' ? 'Preparando…' : 'Sin datos'}</div>}
          {feed.map((f, i) => (
            <div key={`${f.ref}-${i}`} className="flex items-center gap-3 border-b border-borde bg-superficie px-3.5 py-[11px] text-[13px] last:border-0">
              <span className={cn('flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full text-[12px] font-semibold', TONO[f.tono][1])}>{TONO[f.tono][0]}</span>
              <span className="min-w-0 flex-1 truncate"><span className="font-medium">{f.nombre}</span> <span className="text-texto-2">· {f.detalle}</span></span>
              <span className="font-mono text-[11px] text-texto-3">{f.ref}</span>
            </div>
          ))}
        </div>
        {estado === 'listo' && (
          <div className="grid grid-cols-3 gap-2.5">
            {tarjetas.map(([v, l, c]) => (
              <div key={l} className={cn('rounded-tarjeta p-3.5', c.split(' ')[0])}>
                <div className={cn('font-mono text-[22px] font-semibold', c.split(' ')[1])}>{v.toLocaleString('es-AR')}</div>
                <div className="mt-0.5 text-[12px] text-texto">{l}</div>
              </div>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <span className="text-[13px] text-texto-2">{estado === 'leyendo' ? 'Podés seguir usando Velora: te avisamos al terminar.' : estado === 'listo' ? 'Listo para revisar.' : ''}</span>
          <div className="flex gap-2">
            {estado === 'leyendo' && <Boton onClick={() => { cancelar.current = true }}>Cancelar</Boton>}
            {estado !== 'leyendo' && <Boton onClick={() => setVuelta(v => v + 1)}>Ver de nuevo</Boton>}
            {(estado === 'listo' || estado === 'cancelado') && <Boton principal onClick={onTerminar}>{revisar > 0 ? `Revisar ${revisar} ${unidad}` : 'Revisar y confirmar'}</Boton>}
          </div>
        </div>
      </section>
      <aside className={cn(panel, 'flex min-w-0 max-w-[360px] flex-[1_1_300px] flex-col p-5')}>
        <div className="mb-2.5 font-mono text-etiqueta uppercase text-texto-3">Pasos</div>
        <ol className="flex flex-col gap-1">
          {pasos.map((t, i) => {
            const hecho = i < paso || estado === 'listo', actual = estado !== 'listo' && i === paso
            return (
              <li key={t} className={cn('flex items-center gap-3 py-2 text-[14px]', hecho || actual ? 'text-texto' : 'text-texto-3', actual && 'font-semibold')}>
                <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center">
                  {hecho ? <span className="flex h-[22px] w-[22px] items-center justify-center rounded-full bg-texto text-[12px] text-superficie">✓</span>
                    : actual ? <span className="h-2.5 w-2.5 rounded-full bg-acento motion-safe:animate-pulse" />
                    : <span className="h-2.5 w-2.5 rounded-full border-2 border-borde-fuerte" />}
                </span>{t}
              </li>
            )
          })}
        </ol>
        <div className="mt-3.5">
          <Ayuda>{ml
            ? 'Los packs y combos se vinculan a sus productos sueltos: si vendés un pack de 3 online, Velora descuenta 3 unidades del local.'
            : `No se cambia nada en tu tienda hasta que revises los productos sin vincular y confirmes. Podés seguir vendiendo mientras tanto.`}</Ayuda>
        </div>
      </aside>
    </div>
  )
}

// ── Conectado ────────────────────────────────────────────────────────────────

const PUNTO: Record<TipoActividad, string> = { venta: 'bg-ok', stock: 'bg-texto', pausa: 'bg-alerta', error: 'bg-error', info: 'bg-texto-3' }

const Conectado = ({ c, onCambio, onRevisar, onDesconectado }: { c: Conector; onCambio: (c: Conector) => void; onRevisar: () => void; onDesconectado: () => void }) => {
  const nombre = NOMBRE_CONECTOR[c.tipo]
  const ml = esML(c.tipo)
  const soyDueno = useAuthGlobalStore(s => s.usuario?.esAdminGeneral ?? false)
  const ed = useEdicion('configuracion')
  const info = useAlcanceStore(s => s.info)
  const cargarInfo = useAlcanceStore(s => s.cargar)
  const [r, setR] = useState<Awaited<ReturnType<typeof resumenConector>> | null>(null)
  const [log, setLog] = useState<Awaited<ReturnType<typeof actividad>>>([])
  const [porFacturar, setPorFacturar] = useState<VentaOnlineResumen[]>([])
  const [yo, setYo] = useState<string>('local')
  const [seguridad, setSeguridad] = useState(String(c.stockSeguridad))
  const [sincronizando, setSincronizando] = useState(false)
  const [desconectar, setDesconectar] = useState(false)
  const recargar = useCallback(async () => {
    setR(await resumenConector(c.tipo))
    setLog(await actividad(c.tipo, 8))
    setPorFacturar((await ventasPorFacturar()).filter(v => v.conector === c.tipo))
    setYo((await estaPc()).dispositivoUid)
  }, [c.tipo])
  useEffect(() => { void recargar(); void cargarInfo(); void marcarVistas(c.tipo); const t = setInterval(() => void recargar(), 15_000); return () => clearInterval(t) }, [recargar, cargarInfo, c.tipo])
  useEffect(() => { setSeguridad(String(c.stockSeguridad)) }, [c.stockSeguridad])

  const multi = esMultilocal(info)
  const procesaAca = !multi || c.pcProcesa === yo
  const cajaQueProcesa = multi ? info!.cajas.find(x => x.equipo === c.pcProcesa) : null
  const nombreCaja = (eq: string | null) => {
    const k = info?.cajas.find(x => x.equipo === eq)
    if (!k) return 'ninguna PC'
    const local = info?.locales.find(l => l.id === k.localId)?.nombre
    return `${k.nombre ?? `Caja ${k.nroCaja ?? '?'}`}${local ? ` · ${local}` : ''}`
  }
  const guardar = async (cambios: Parameters<typeof guardarConector>[1], publicarTodo = false) => {
    try {
      const nuevo = await guardarConector(c.tipo, cambios)
      onCambio(nuevo)
      if (publicarTodo) await encolarTodo(c.tipo)
      toast.success('Guardado')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar') }
  }
  const opcion = (k: keyof OpcionesConector, v: boolean) => void guardar({ opciones: { ...c.opciones, [k]: v } }, k === 'stock' || k === 'precios' || k === 'pausar')
  const sincronizar = async () => {
    setSincronizando(true)
    try {
      if (!procesaAca) { toast.info(`Lo procesa ${nombreCaja(c.pcProcesa)}: sincronizá desde esa PC o elegí esta.`); return }
      await encolarTodo(c.tipo)
      const desde = new Date(Math.min(Date.parse(c.ultimaSync ?? new Date().toISOString()), Date.now()) - 2 * 86400_000).toISOString()
      await sincronizarOrdenes(c.tipo, desde)
      const v = await vueltaConectores()
      if (v.sinConexion) toast.info('No hay conexión: lo pendiente sale solo al volver.')
      else toast.success(`Sincronizado${v.ordenes ? ` · ${v.ordenes} venta${v.ordenes === 1 ? '' : 's'} nueva${v.ordenes === 1 ? '' : 's'}` : ''}`)
      onCambio(await leerConector(c.tipo))
      await recargar()
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo sincronizar') } finally { setSincronizando(false) }
  }
  const opciones: { k: keyof OpcionesConector; t: string; h: string; deshabilitada?: boolean }[] = [
    { k: 'stock', t: 'Sincronizar stock', h: 'Cada venta en el local baja el stock online. Si llega a cero, la publicación se pausa sola.' },
    { k: 'pausar', t: ml ? 'Pausar sin stock' : 'Ocultar sin stock', h: ml ? 'Pausa la publicación cuando no queda stock y la reactiva al reponer.' : 'Oculta el producto cuando ninguna variante tiene stock y lo vuelve a mostrar al reponer.' },
    { k: 'precios', t: 'Sincronizar precios', h: 'Apagado: online podés cobrar distinto, por ejemplo para cubrir comisiones y envío. Prendido: online va el precio del local (por las unidades del pack).' },
    { k: 'ventas', t: 'Registrar las ventas online en Velora', h: 'Descuentan stock del local y suman a reportes como canal online, separadas del local. Se procesan cuando la PC se conecta a internet.' },
  ]
  if (ml) opciones.push({ k: 'depositos', t: 'Mi cuenta usa varios depósitos', deshabilitada: true, h: 'Próximamente: el stock por depósito de Mercado Libre pide un permiso especial de la API. Por ahora Velora actualiza el stock general de cada publicación; las Full no se tocan.' })
  const kpis = r ? [
    { l: ml ? 'Vinculadas' : 'Vinculados', v: r.vinculados, n: `de ${r.total.toLocaleString('es-AR')} ${ml ? 'publicaciones' : 'productos'}`, alerta: false },
    { l: 'Para revisar', v: r.revisar, n: ml ? 'combos, packs o sin código' : 'sin código o stock distinto', alerta: r.revisar > 0 },
    { l: 'Ventas hoy', v: r.ventasHoy, n: `${formatearPesos(r.totalHoy)} online`, alerta: false },
    { l: ml ? 'Pausadas' : 'Pausados', v: r.pausados, n: 'sin stock en el local', alerta: false },
  ] : []
  return (
    <div className="flex flex-col gap-4">
      <div className={cn(panel, 'flex flex-wrap items-center gap-3 px-4 py-3.5')}>
        <span className="h-2.5 w-2.5 rounded-full bg-ok" aria-hidden="true" />
        <span className="min-w-0 flex-[1_1_280px] text-[14px]"><strong className="font-semibold">Conectado a {c.cuenta ?? nombre}{ml ? ' en Mercado Libre' : ''}</strong> · última sincronización {haceCuanto(c.ultimaSync)}</span>
        <Boton onClick={() => void sincronizar()} disabled={sincronizando}><RefreshCw size={14} className={sincronizando ? 'animate-spin' : ''} />Sincronizar ahora</Boton>
        {soyDueno && <Boton onClick={() => setDesconectar(true)} {...ed}><Unlink size={14} />Desconectar</Boton>}
      </div>

      {porFacturar.length > 0 && (
        <section className={cn(panel, 'flex flex-col gap-2 p-4')}>
          <h3 className="text-[15px] font-semibold">Ventas online para facturar</h3>
          {porFacturar.map(v => (
            <div key={v.id} className="flex flex-wrap items-center gap-2 border-t border-borde pt-2 text-[13px] first:border-0 first:pt-0">
              <span className="min-w-0 flex-1">#{v.numero}{v.cliente ? ` · ${v.cliente}` : ''} · <span className="font-mono">{formatearPesos(v.total)}</span></span>
              <Boton className="h-8" onClick={() => void resolverFactura(v.id, true).then(() => { toast.success('Factura en camino'); void recargar() }).catch(e => toast.error(e instanceof Error ? e.message : 'No se pudo'))}>Facturar</Boton>
              <Boton className="h-8" onClick={() => void resolverFactura(v.id, false).then(recargar)}>No facturar</Boton>
            </div>
          ))}
        </section>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map(k => (
          <button type="button" key={k.l} onClick={k.l === 'Para revisar' ? onRevisar : undefined} disabled={k.l !== 'Para revisar'}
            className={cn(panel, 'p-4 text-left', k.l === 'Para revisar' && 'hover:border-borde-fuerte')}>
            <div className="font-mono text-etiqueta uppercase text-texto-3">{k.l}</div>
            <div className={cn('mt-2 font-mono text-[26px] font-semibold', k.alerta ? 'text-alerta' : 'text-texto')}>{k.v.toLocaleString('es-AR')}</div>
            <div className="mt-1 text-[12px] text-texto-2">{k.n}</div>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-start gap-4">
        <section className={cn(panel, 'min-w-0 flex-[1_1_420px] px-5 py-[18px]')}>
          <h3 className="mb-1.5 text-[15px] font-semibold">Actividad reciente</h3>
          {!procesaAca && <p className="border-t border-borde py-2.5 text-[13px] text-texto-2">La actividad se ve en la PC que procesa el conector ({nombreCaja(c.pcProcesa)}).</p>}
          {procesaAca && log.length === 0 && <p className="border-t border-borde py-2.5 text-[13px] text-texto-2">Todavía no pasó nada. Las ventas y el stock enviado aparecen acá.</p>}
          {log.map(l => (
            <div key={l.id} className="flex gap-3 border-t border-borde py-2.5 text-[13px] leading-snug">
              <span className="w-11 shrink-0 font-mono text-[12px] text-texto-2">{new Date(l.creadoEn).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}</span>
              <span className={cn('mt-[5px] h-2 w-2 shrink-0 rounded-full', PUNTO[l.tipo])} aria-hidden="true" /><span>{l.texto}</span>
            </div>
          ))}
        </section>
        <section className={cn(panel, 'min-w-0 flex-[1_1_420px] px-5 pb-2.5 pt-1.5')}>
          {opciones.map((o, i) => (
            <div key={o.k} className={cn('flex flex-col gap-2.5 py-3.5', i > 0 && 'border-t border-borde')}>
              <label className="flex items-center gap-3 text-[14px]">
                <input type="checkbox" className="h-[18px] w-[18px] accent-texto" checked={o.deshabilitada ? false : c.opciones[o.k]} disabled={o.deshabilitada || 'disabled' in ed}
                  onChange={e => opcion(o.k, e.target.checked)} />
                <span className={cn('font-medium', o.deshabilitada && 'text-texto-3')}>{o.t}</span>
              </label>
              <div className="ml-[30px]"><Ayuda>{o.h}</Ayuda></div>
            </div>
          ))}
          <div className="flex flex-col gap-2.5 border-t border-borde py-3.5">
            <label className="flex items-center justify-between gap-3 text-[14px]">
              <span className="font-medium">Stock de seguridad</span>
              <span className="flex items-center gap-2">
                <input value={seguridad} onChange={e => setSeguridad(e.target.value)} inputMode="decimal" aria-label="Stock de seguridad en unidades"
                  onBlur={() => { const n = Number(seguridad.replace(',', '.')); if (Number.isFinite(n) && n !== c.stockSeguridad) void guardar({ stockSeguridad: n }, true) }}
                  className={cn(campo, 'h-9 w-20 text-right font-mono')} disabled={'disabled' in ed} />
                <span className="text-[13px] text-texto-2">unidades</span>
              </span>
            </label>
            <Ayuda>Online se publica el stock del local menos estas unidades, para no vender lo último que puede estar roto o reservado. Cada producto puede tener el suyo (en su ficha, bloque Online).</Ayuda>
          </div>
          {multi && (
            <>
              <div className="flex flex-col gap-2.5 border-t border-borde py-3.5">
                <div className="flex flex-wrap items-center justify-between gap-3 text-[14px]">
                  <span className="font-medium">Qué PC procesa</span>
                  <span className="flex items-center gap-2 text-[13px]">
                    {cajaQueProcesa ? nombreCaja(c.pcProcesa) : 'Ninguna'}
                    {!procesaAca && soyDueno && <Boton className="h-8" onClick={() => void guardar({ pcProcesa: yo }, true)} {...ed}>Que procese esta PC</Boton>}
                  </span>
                </div>
                <Ayuda>Una sola PC publica el stock y registra las ventas online (si fueran dos, publicarían a la vez). Las ventas quedan en su caja.</Ayuda>
              </div>
              <div className="flex flex-col gap-2.5 border-t border-borde py-3.5">
                <span className="text-[14px] font-medium">Stock que se publica</span>
                <div className="flex flex-wrap gap-3">
                  {info!.locales.map(l => {
                    const elegidos = c.localesStock ?? [info!.cajas.find(x => x.equipo === c.pcProcesa)?.localId ?? info!.localId]
                    const marcado = elegidos.includes(l.id)
                    return (
                      <label key={l.id} className="flex items-center gap-2 text-[13px]">
                        <input type="checkbox" className="h-4 w-4 accent-texto" checked={marcado} disabled={'disabled' in ed}
                          onChange={e => { const n = e.target.checked ? [...elegidos, l.id] : elegidos.filter(x => x !== l.id); if (n.length) void guardar({ localesStock: n }, true) }} />
                        {l.nombre}
                      </label>
                    )
                  })}
                </div>
                <Ayuda>El stock de un local o la suma de varios. Las ventas online descuentan del local de la PC que procesa.</Ayuda>
              </div>
            </>
          )}
        </section>
      </div>

      <Dialogo abierto={desconectar} titulo={`Desconectar ${nombre}`} onCerrar={() => setDesconectar(false)} ancho="w-[420px]"
        acciones={<>
          <Boton onClick={() => setDesconectar(false)}>Cancelar</Boton>
          <Boton peligro onClick={() => void desconectarCuenta(c.tipo).then(() => guardarConector(c.tipo, { estado: 'sin_conectar' })).then(() => { setDesconectar(false); toast.success(`${nombre} desconectado`); onDesconectado() }).catch(e => toast.error(e instanceof Error ? e.message : 'No se pudo'))}>Desconectar</Boton>
        </>}>
        <p className="pb-1 text-[13px] text-texto-2">Velora deja de publicar el stock y de registrar las ventas de {nombre}. Lo que ya se registró queda como está, y los vínculos se guardan por si volvés a conectar. {c.tipo === 'tiendanube' ? 'Para quitar la app de tu tienda, desinstalala desde el administrador de Tiendanube.' : ''}</p>
      </Dialogo>
    </div>
  )
}

// ── La pestaña ───────────────────────────────────────────────────────────────

export const ConectorTienda = ({ tipo }: { tipo: TipoConector }) => {
  const [c, setC] = useState<Conector | null>(null)
  const [vista, setVista] = useState<'auto' | 'carga' | 'revisar'>('auto')
  const recargar = useCallback(async () => setC(await leerConector(tipo)), [tipo])
  useEffect(() => { setVista('auto'); void recargar() }, [recargar])
  if (!c) return null
  if (!soporteVigente()) return <Ayuda>{NOMBRE_CONECTOR[tipo]} funciona con el soporte al día. Renovalo en Configuración → Licencia y soporte para conectar tu cuenta.</Ayuda>
  if (vista === 'carga') return <Carga tipo={tipo} onTerminar={() => { setVista('revisar'); void recargar() }} />
  if (vista === 'revisar' || c.estado === 'vinculando') {
    return <RevisarVinculos c={c} onListo={() => { setVista('auto'); void recargar() }} onLeerDeNuevo={() => setVista('carga')} />
  }
  if (c.estado === 'activo') return <Conectado c={c} onCambio={setC} onRevisar={() => setVista('revisar')} onDesconectado={() => void recargar()} />
  return <SinConectar tipo={tipo} desconectado={c.estado === 'desconectado'} onConectado={() => setVista('carga')} />
}
