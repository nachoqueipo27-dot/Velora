import { useEffect, useMemo, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { toast } from '../../../store/toastStore'
import { getDb } from '../../../db'
import { aCentavos, aPesos, formatearPesos } from '../../../lib/dinero'
import { autorizar } from '../../../lib/autorizacion'
import { leerInfoCajas } from '../../../lib/miCaja'
import { listarServicios, type Servicio } from '../../../lib/agenda/servicios'
import { useAuthGlobalStore } from '../../../store/authGlobalStore'
import { useNegocioStore } from '../../../store/negocioStore'
import { useInventarioStore } from '../../../store/inventarioStore'
import { contarLoHecho } from '../../../lib/fidelidad/historial'
import { CONFIG_FABRICA, guardarPrograma, TIPOS, type ComisionModo, type ConfigCumple, type ConfigNiveles, type ConfigPuntos, type ConfigSellos, type DatosPrograma, type Programa, type TipoPrograma } from '../../../lib/fidelidad/programas'
import { Boton, Dialogo, campo, panel } from '../../../components/ui/kit'

// Crear o editar un premio (Fidelidad.dc.html, vista "editor"): nombre y tipo, las opciones de cada
// tipo, la comisión del profesional, el vencimiento, en qué locales vale, si se suma con otros y la
// vista previa de cómo lo ve la clienta (en el ticket y en los avisos).

const SELLOS = [4, 5, 6, 8, 10]
const MINIMOS: [number, string][] = [[0, 'Cualquier importe'], [1000000, '$ 10.000'], [2000000, '$ 20.000']]
const CADA: [number, string][] = [[100000, '$ 1.000 = 1 punto'], [50000, '$ 500 = 1 punto']]
const CANJE: [number, string][] = [[500000, '100 puntos = $ 5.000'], [300000, '100 puntos = $ 3.000']]
const VENCE: [string, string][] = [['', 'No vence'], ['3', 'Si no viene en 3 meses'], ['6', 'Si no viene en 6 meses'], ['12', 'Si no viene en 1 año']]
const COMISION: [ComisionModo, string][] = [['completa', 'Cobra su comisión completa'], ['mitad', 'Cobra la mitad'], ['nada', 'No cobra'], ['fijo', 'Cobra un monto fijo']]
const PCT_NIVEL = [0, 5, 10, 15, 20]

const nombreSugerido = (tipo: TipoPrograma, sellos: number, servicio?: string) =>
  tipo === 'sellos' ? `${servicio ?? 'Servicio'} ${sellos + 1}.º gratis` : tipo === 'puntos' ? 'Puntos' : tipo === 'niveles' ? 'Club de clientas' : 'Regalo de cumpleaños'

export const EditorPremio = ({ programa, onVolver }: { programa: Programa | null; onVolver: () => void }) => {
  const negocio = useNegocioStore(s => s.datos.nombreNegocio)
  const [servicios, setServicios] = useState<Servicio[]>([])
  const productos = useInventarioStore(s => s.productos)
  const [locales, setLocales] = useState<{ id: string; nombre: string }[]>([])
  const [tipo, setTipo] = useState<TipoPrograma>(programa?.tipo ?? 'sellos')
  const [nombre, setNombre] = useState(programa?.nombre ?? '')
  const [nombreTocado, setNombreTocado] = useState(!!programa)
  const [servicioId, setServicioId] = useState<number | null>(programa?.servicioId ?? null)
  const [premioProductoId, setPremioProductoId] = useState<number | null>(programa?.premioProductoId ?? null)
  const [sellos, setSellos] = useState<ConfigSellos>(programa?.tipo === 'sellos' ? programa.config : CONFIG_FABRICA.sellos)
  const [puntos, setPuntos] = useState<ConfigPuntos>(programa?.tipo === 'puntos' ? programa.config : CONFIG_FABRICA.puntos)
  const [niveles, setNiveles] = useState<ConfigNiveles>(programa?.tipo === 'niveles' ? programa.config : CONFIG_FABRICA.niveles)
  const [cumple, setCumple] = useState<ConfigCumple>(programa?.tipo === 'cumple' ? programa.config : CONFIG_FABRICA.cumple)
  const [comisionModo, setComisionModo] = useState<ComisionModo>(programa?.comisionModo ?? 'completa')
  const [comisionValor, setComisionValor] = useState(programa ? String(aPesos(programa.comisionValor)) : '')
  const [vence, setVence] = useState(programa?.venceMeses ? String(programa.venceMeses) : '')
  const [local, setLocal] = useState(programa?.locales?.[0] ?? '')
  const [acumulable, setAcumulable] = useState(programa?.acumulable ?? false)
  const [contar, setContar] = useState(programa?.contarHistorial ?? true)
  const [ticket, setTicket] = useState(programa?.mostrarTicket ?? true)
  const [avisar, setAvisar] = useState(programa?.avisar ?? true)
  const [valorTxt, setValorTxt] = useState(programa?.tipo === 'sellos' && programa.config.premio === 'monto' ? String(aPesos(programa.config.valor)) : programa?.tipo === 'sellos' && programa.config.premio === 'pct' ? String(programa.config.valor) : '')
  const [guardando, setGuardando] = useState(false)
  const [avisoCambio, setAvisoCambio] = useState<number | null>(null)

  useEffect(() => {
    void listarServicios().then(s => setServicios(s.filter(x => x.activo)))
    if (!useInventarioStore.getState().productos.length) void useInventarioStore.getState().cargarProductos()
    void leerInfoCajas().then(i => { if (i.yo !== 'local') setLocales(i.locales.map(l => ({ id: l.id, nombre: l.nombre }))) }).catch(() => {})
  }, [])
  const servicio = servicios.find(s => s.id === servicioId)
  // Mientras no lo escriban a mano, el nombre sigue al tipo ("Corte 7.º gratis").
  useEffect(() => { if (!nombreTocado) setNombre(nombreSugerido(tipo, sellos.sellos, servicio?.nombre)) }, [tipo, sellos.sellos, servicio?.nombre, nombreTocado])

  // El regalo: otro servicio o un producto (en el cumpleaños "un servicio gratis" puede quedar vacío: el que se haga).
  const eligeRegalo = (tipo === 'sellos' && (sellos.premio === 'otro_servicio' || sellos.premio === 'producto')) || (tipo === 'cumple' && cumple.regalo !== 'pct')
  const necesitaProducto = eligeRegalo && !(tipo === 'cumple' && cumple.regalo === 'gratis')
  const esServicio = (tipo === 'sellos' && sellos.premio === 'otro_servicio') || (tipo === 'cumple' && cumple.regalo === 'gratis')
  const opcionesProducto = esServicio
    ? servicios.map(s => ({ id: s.id, nombre: s.nombre }))
    : productos.filter(p => p.tipo !== 'servicio' && p.tipo !== 'paquete' && p.activo !== false).map(p => ({ id: p.id, nombre: p.nombre }))

  // Vista previa: como lo ve la clienta (Fidelidad.dc.html).
  const previa = useMemo(() => {
    const corto = (servicio?.nombre ?? 'servicio').toLowerCase()
    if (tipo === 'sellos') return { n: sellos.sellos, texto: `Llevás ${Math.min(4, sellos.sellos - 1)} de ${sellos.sellos}. Con ${sellos.sellos - Math.min(4, sellos.sellos - 1)} ${corto}${sellos.sellos - Math.min(4, sellos.sellos - 1) === 1 ? '' : 's'} más, el próximo es ${sellos.premio === 'gratis' ? 'gratis' : 'con premio'}.` }
    if (tipo === 'puntos') return { n: 0, texto: `Tenés 82 puntos. Con ${puntos.canjePuntos} te descontamos ${formatearPesos(puntos.canjeMonto, { sinCentavosSiCero: true })}.` }
    if (tipo === 'niveles') { const t = [...niveles.niveles].sort((a, b) => b.visitas - a.visitas)[0]; return { n: 0, texto: t ? `Sos nivel ${t.nombre}: ${t.pct} % en ${niveles.aplica === 'servicios' ? 'todos los servicios' : 'todo'}. Viniste ${t.visitas} veces este año.` : 'Agregá un nivel.' } }
    return { n: 0, texto: `¡Feliz cumple! ${cumple.vale === 'mes' ? 'Este mes' : 'Esta semana'} tenés ${cumple.regalo === 'pct' ? `${cumple.pct} % en el servicio que quieras` : cumple.regalo === 'gratis' ? 'un servicio de regalo' : 'un regalo'}.` }
  }, [tipo, sellos, puntos, niveles, cumple, servicio?.nombre])

  const datos = (): DatosPrograma => {
    const base = {
      nombre, servicioId: tipo === 'sellos' ? servicioId : null, premioProductoId: eligeRegalo ? premioProductoId : null,
      estado: programa?.estado ?? 'activo' as const, locales: local ? [local] : null, comisionModo, comisionValor: comisionModo === 'fijo' ? aCentavos(Number(comisionValor.replace(',', '.')) || 0) : 0,
      venceMeses: vence ? Number(vence) : null, acumulable, contarHistorial: contar, mostrarTicket: ticket, avisar,
    }
    if (tipo === 'sellos') {
      const valor = sellos.premio === 'pct' ? Math.max(1, Math.min(100, Number(valorTxt.replace(',', '.')) || 0)) : sellos.premio === 'monto' ? aCentavos(Number(valorTxt.replace(',', '.')) || 0) : 0
      return { ...base, tipo, config: { ...sellos, valor } }
    }
    if (tipo === 'puntos') return { ...base, tipo, config: puntos }
    if (tipo === 'niveles') return { ...base, tipo, config: { ...niveles, niveles: niveles.niveles.filter(n => n.nombre.trim()) } }
    return { ...base, tipo, config: cumple }
  }

  const guardar = async (confirmado = false) => {
    const d = datos()
    if (d.tipo === 'sellos' && !d.servicioId) { toast.error('Elegí qué servicio suma un sello.'); return }
    if (d.tipo === 'sellos' && (d.config.premio === 'pct' || d.config.premio === 'monto') && !d.config.valor) { toast.error('Poné el valor del premio.'); return }
    if (necesitaProducto && !d.premioProductoId) { toast.error('Elegí el servicio o el producto de regalo.'); return }
    // Cambiar la cantidad de sellos de una tarjeta en uso: avisar antes.
    if (!confirmado && programa?.tipo === 'sellos' && d.tipo === 'sellos' && programa.config.sellos !== d.config.sellos) {
      const db = await getDb()
      const [r] = await db.select<{ n: number }[]>(`SELECT COUNT(*) AS n FROM (SELECT cliente_id FROM fidelidad_movimientos WHERE programa_id = ? GROUP BY cliente_id HAVING SUM(cantidad) > 0)`, [programa.id])
      if (r?.n) { setAvisoCambio(r.n); return }
    }
    if (!(await autorizar({ accion: 'configurar_fidelidad', titulo: programa ? `Cambiar el premio «${programa.nombre}»` : `Crear el premio «${d.nombre}»` }))) return
    setGuardando(true)
    try {
      const usuario = useAuthGlobalStore.getState().usuario?.nombre ?? 'Administrador'
      const id = await guardarPrograma(programa?.id ?? null, d, usuario)
      // "Contar lo que cada clienta ya hizo": al crearlo, al prenderlo o al cambiar el servicio.
      const recontar = d.contarHistorial && (d.tipo === 'sellos' || d.tipo === 'puntos') && (!programa || !programa.contarHistorial || programa.servicioId !== d.servicioId)
      if (recontar) {
        const n = await contarLoHecho(id, { usuario })
        toast.success(n ? `Premio guardado. ${n} clienta${n === 1 ? '' : 's'} arranca${n === 1 ? '' : 'n'} con lo que ya habían hecho.` : 'Premio guardado')
      } else toast.success('Premio guardado')
      onVolver()
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar el premio') } finally { setGuardando(false) }
  }

  const lbl = 'flex flex-col gap-1.5 text-[12.5px] font-medium text-texto'
  const ayuda = 'text-[12px] font-normal text-texto-3'
  const caja = 'flex items-center gap-2.5 text-[13.5px] text-texto'
  return (
    <div className="flex flex-col gap-4 text-cuerpo text-texto" data-ayuda="editor-premio">
      <div className="flex items-center gap-2 text-[13px] text-texto-2">
        <button type="button" onClick={onVolver} className="hover:text-texto">← Fidelidad</button><span>/</span><span className="text-texto">{programa ? programa.nombre : 'Crear premio'}</span>
      </div>
      <div className="flex flex-wrap items-start gap-5">
        <section className="flex min-w-0 flex-[999_1_520px] flex-col gap-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-[1.4fr_1fr]">
            <label className={lbl}>Nombre del premio
              <input value={nombre} onChange={e => { setNombre(e.target.value); setNombreTocado(true) }} maxLength={60} className={campo} />
            </label>
            <label className={lbl}>Tipo
              <select value={tipo} data-ayuda="tipo-premio" disabled={!!programa} onChange={e => setTipo(e.target.value as TipoPrograma)} className={campo}>
                {TIPOS.map(t => <option key={t.id} value={t.id}>{t.nombre}</option>)}
              </select>
              <span className={ayuda}>{TIPOS.find(t => t.id === tipo)?.detalle}</span>
            </label>
          </div>

          {tipo === 'sellos' && <>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <label className={lbl}>Qué servicio suma un sello
                <select value={servicioId ?? ''} onChange={e => setServicioId(Number(e.target.value) || null)} className={campo}>
                  <option value="">Elegí el servicio…</option>
                  {servicios.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
                </select>
                <span className={ayuda}>Cada servicio tiene su propia tarjeta.</span>
              </label>
              <label className={lbl}>Sellos para el premio
                <select value={sellos.sellos} onChange={e => setSellos({ ...sellos, sellos: Number(e.target.value) })} className={campo}>
                  {SELLOS.map(n => <option key={n} value={n}>{n}</option>)}
                </select>
                <span className={ayuda}>Con {sellos.sellos} sellos, el {sellos.sellos + 1}.º tiene el premio.</span>
              </label>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <label className={lbl}>El premio es
                <select value={sellos.premio} onChange={e => setSellos({ ...sellos, premio: e.target.value as ConfigSellos['premio'] })} className={campo}>
                  <option value="gratis">El mismo servicio, gratis</option><option value="pct">Un % de descuento en ese servicio</option><option value="monto">Un monto de descuento</option>
                  <option value="otro_servicio">Otro servicio gratis</option><option value="producto">Un producto de regalo</option>
                </select>
              </label>
              <label className={lbl}>Suma sello desde
                <select value={sellos.minimo} onChange={e => setSellos({ ...sellos, minimo: Number(e.target.value) })} className={campo}>
                  {MINIMOS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                </select>
                <span className={ayuda}>Lo cobrado en la línea del servicio.</span>
              </label>
            </div>
            {(sellos.premio === 'pct' || sellos.premio === 'monto') && (
              <label className={cn(lbl, 'max-w-xs')}>{sellos.premio === 'pct' ? 'Porcentaje de descuento' : 'Monto de descuento ($)'}
                <input value={valorTxt} onChange={e => setValorTxt(e.target.value)} inputMode="decimal" className={cn(campo, 'font-mono')} />
              </label>
            )}
          </>}

          {tipo === 'puntos' && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <label className={lbl}>Cada
                <select value={puntos.cadaPesos} onChange={e => setPuntos({ ...puntos, cadaPesos: Number(e.target.value) })} className={campo}>{CADA.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
                <span className={ayuda}>Sobre lo que pagó de verdad.</span>
              </label>
              <label className={lbl}>Se canjean
                <select value={puntos.canjeMonto} onChange={e => setPuntos({ ...puntos, canjePuntos: 100, canjeMonto: Number(e.target.value) })} className={campo}>{CANJE.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
                <span className={ayuda}>Como descuento en el cobro.</span>
              </label>
              <label className={lbl}>Suman
                <select value={puntos.suman} onChange={e => setPuntos({ ...puntos, suman: e.target.value as ConfigPuntos['suman'] })} className={campo}>
                  <option value="todo">Servicios y productos</option><option value="servicios">Solo servicios</option><option value="productos">Solo productos</option>
                </select>
              </label>
            </div>
          )}

          {tipo === 'niveles' && (
            <div className="flex flex-col gap-2">
              <div className="grid grid-cols-[1fr_1fr_1fr_32px] gap-2 font-mono text-[11px] uppercase tracking-[0.05em] text-texto-3"><span>Nivel</span><span>Visitas en 12 meses</span><span>Beneficio</span><span /></div>
              {niveles.niveles.map((n, i) => (
                <div key={i} className="grid grid-cols-[1fr_1fr_1fr_32px] items-center gap-2">
                  <input value={n.nombre} aria-label="Nombre del nivel" onChange={e => setNiveles({ ...niveles, niveles: niveles.niveles.map((x, j) => (j === i ? { ...x, nombre: e.target.value } : x)) })} className={campo} />
                  <select value={n.visitas} aria-label="Visitas" onChange={e => setNiveles({ ...niveles, niveles: niveles.niveles.map((x, j) => (j === i ? { ...x, visitas: Number(e.target.value) } : x)) })} className={campo}>
                    {Array.from({ length: 25 }, (_, k) => k).map(k => <option key={k} value={k}>Desde {k} visita{k === 1 ? '' : 's'}</option>)}
                  </select>
                  <select value={n.pct} aria-label="Beneficio" onChange={e => setNiveles({ ...niveles, niveles: niveles.niveles.map((x, j) => (j === i ? { ...x, pct: Number(e.target.value) } : x)) })} className={campo}>
                    {PCT_NIVEL.map(p => <option key={p} value={p}>{p ? `${p} % en ${niveles.aplica === 'servicios' ? 'servicios' : 'todo'}` : 'Sin beneficio'}</option>)}
                  </select>
                  <button type="button" aria-label={`Quitar ${n.nombre}`} onClick={() => setNiveles({ ...niveles, niveles: niveles.niveles.filter((_, j) => j !== i) })} className="flex h-8 w-8 items-center justify-center rounded-control text-texto-3 hover:text-error"><Trash2 size={14} /></button>
                </div>
              ))}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button type="button" onClick={() => setNiveles({ ...niveles, niveles: [...niveles.niveles, { nombre: '', visitas: 12, pct: 10 }] })} className="text-[13px] font-medium text-texto underline-offset-2 hover:underline">+ Agregar nivel</button>
                <label className="flex items-center gap-2 text-[12.5px] text-texto-2">El % vale en
                  <select value={niveles.aplica} onChange={e => setNiveles({ ...niveles, aplica: e.target.value as ConfigNiveles['aplica'] })} className="h-8 rounded-control border border-borde-fuerte bg-superficie px-2 text-[13px]">
                    <option value="servicios">Los servicios</option><option value="todo">Todo</option>
                  </select>
                </label>
              </div>
              <p className={ayuda}>El nivel sale de las visitas de los últimos 12 meses: sube y baja solo. El % se aplica al cobrar.</p>
            </div>
          )}

          {tipo === 'cumple' && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <label className={lbl}>Regalo
                <select value={cumple.regalo} onChange={e => setCumple({ ...cumple, regalo: e.target.value as ConfigCumple['regalo'] })} className={campo}>
                  <option value="pct">{cumple.pct} % en un servicio</option><option value="gratis">Un servicio gratis</option><option value="producto">Un producto de regalo</option>
                </select>
              </label>
              <label className={lbl}>Vale
                <select value={cumple.vale} onChange={e => setCumple({ ...cumple, vale: e.target.value as ConfigCumple['vale'] })} className={campo}>
                  <option value="mes">Todo el mes del cumpleaños</option><option value="semana">La semana del cumpleaños</option>
                </select>
                <span className={ayuda}>Toma la fecha de cumpleaños de la ficha de la clienta.</span>
              </label>
            </div>
          )}

          {eligeRegalo && (
            <label className={cn(lbl, 'max-w-md')}>{esServicio ? 'Qué servicio es el regalo' : 'Qué producto es el regalo'}
              <select value={premioProductoId ?? ''} onChange={e => setPremioProductoId(Number(e.target.value) || null)} className={campo}>
                <option value="">{necesitaProducto ? 'Elegí…' : 'El servicio que se haga'}</option>
                {opcionesProducto.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </select>
              <span className={ayuda}>Va gratis cuando está en el carrito.</span>
            </label>
          )}

          <div className="grid grid-cols-1 gap-3 border-t border-borde pt-4 md:grid-cols-2">
            <label className={lbl}>Comisión del profesional en el premio
              <select value={comisionModo} onChange={e => setComisionModo(e.target.value as ComisionModo)} className={campo}>{COMISION.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
              <span className={ayuda}>Completa y la mitad: sobre el precio de lista. Sale aparte en el reporte de comisiones.</span>
            </label>
            {comisionModo === 'fijo' && (
              <label className={lbl}>Monto fijo de la comisión ($)
                <input value={comisionValor} onChange={e => setComisionValor(e.target.value)} inputMode="decimal" className={cn(campo, 'font-mono')} />
              </label>
            )}
            <label className={lbl}>Vencimiento
              <select value={vence} onChange={e => setVence(e.target.value)} disabled={tipo === 'niveles' || tipo === 'cumple'} className={campo}>{VENCE.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
              <span className={ayuda}>Los sellos o puntos vencen si no suma nada en ese tiempo.</span>
            </label>
            <label className={lbl}>Vale en
              <select value={local} onChange={e => setLocal(e.target.value)} className={campo}>
                <option value="">Todos los locales</option>
                {locales.map(l => <option key={l.id} value={l.id}>Solo {l.nombre}</option>)}
              </select>
              <span className={ayuda}>Las visitas de todos los locales cuentan para el estado y el nivel.</span>
            </label>
            <label className={lbl}>Con otros premios
              <select value={acumulable ? 'si' : 'no'} onChange={e => setAcumulable(e.target.value === 'si')} className={campo}>
                <option value="no">No se suma con otros</option><option value="si">Se suma con otros</option>
              </select>
              <span className={ayuda}>Si no se suma, el cajero elige uno y Velora sugiere el de más valor.</span>
            </label>
          </div>
          <div className="flex flex-col gap-2.5 border-t border-borde pt-4">
            {(tipo === 'sellos' || tipo === 'puntos') && (
              <label className={caja}><input type="checkbox" className="h-4 w-4 accent-texto" checked={contar} onChange={e => setContar(e.target.checked)} />Contar lo que cada clienta ya hizo (también lo importado del Excel)</label>
            )}
            <label className={caja}><input type="checkbox" className="h-4 w-4 accent-texto" checked={ticket} onChange={e => setTicket(e.target.checked)} />Mostrarlo en el ticket</label>
            <label className={caja}><input type="checkbox" className="h-4 w-4 accent-texto" checked={avisar} onChange={e => setAvisar(e.target.checked)} />Avisarle por WhatsApp cuando le falte 1 y cuando lo gane</label>
          </div>
          <div className="flex gap-2 pt-1">
            <Boton principal disabled={guardando} onClick={() => void guardar()}>Guardar premio</Boton>
            <Boton onClick={onVolver}>Cancelar</Boton>
          </div>
        </section>

        <section aria-label="Así lo ve la clienta" className="flex min-w-0 flex-[1_1_300px] flex-col gap-2">
          <div className={cn(panel, 'flex flex-col gap-3 border-texto bg-texto px-5 py-4 text-superficie')}>
            <div className="flex items-center justify-between text-[12px] opacity-80"><span>{negocio || 'Tu negocio'}</span><span>{TIPOS.find(t => t.id === tipo)?.nombre}</span></div>
            <div className="text-[18px] font-semibold">{nombre || nombreSugerido(tipo, sellos.sellos, servicio?.nombre)}</div>
            {tipo === 'sellos' && (
              <div className="flex flex-wrap gap-1.5">
                {Array.from({ length: previa.n }, (_, i) => <span key={i} className={cn('h-[22px] w-[22px] rounded-full', i < Math.min(4, previa.n - 1) ? 'bg-acento' : 'border-2 border-dashed border-superficie/40')} />)}
                <span className="h-[22px] w-[22px] rounded-full border-2 border-acento" />
              </div>
            )}
            <div className="text-[13px] opacity-90">{previa.texto}</div>
          </div>
          <span className="text-[12px] text-texto-3">Así sale en el ticket y en los avisos de WhatsApp.</span>
        </section>
      </div>

      <Dialogo abierto={avisoCambio !== null} titulo="Cambiar los sellos de una tarjeta en uso" onCerrar={() => setAvisoCambio(null)}
        acciones={<><Boton onClick={() => setAvisoCambio(null)}>Volver</Boton><Boton principal onClick={() => { setAvisoCambio(null); void guardar(true) }}>Cambiar igual</Boton></>}>
        <p className="text-[13.5px] text-texto-2">
          {avisoCambio} clienta{avisoCambio === 1 ? ' tiene' : 's tienen'} sellos en esta tarjeta. Si pasás de {programa?.tipo === 'sellos' ? programa.config.sellos : ''} a {sellos.sellos} sellos, sus sellos siguen igual pero el premio sale con la cantidad nueva: a algunas les va a faltar más (o menos) para el premio.
        </p>
      </Dialogo>
    </div>
  )
}
