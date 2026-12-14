import { useEffect, useMemo, useRef, useState } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import { cn } from '../../../lib/utils'
import { toast } from '../../../store/toastStore'
import { useNavigationStore } from '../../../store/navigationStore'
import { useEdicion } from '../../../lib/permisos'
import { useMPStore } from '../../../lib/mercadopago'
import { listarPromociones, vigente } from '../../../lib/promociones'
import { valoresDelNegocio } from '../../../lib/whatsapp/plantillas'
import { normalizarTelefono } from '../../../lib/whatsapp/telefono'
import {
  descargarQr, guardarFichaLocal, slugValido, sugerirSlug, type LocalReservas,
} from '../../../lib/agenda/reservasOnline'
import {
  SITIO_CATALOGO, estadisticasCatalogo, haceCuanto, resumirSemana, subirImagenCatalogo, ultimaSemana, uidZona, useCatalogoOnline,
  type ConfigCatalogo, type LocalCatalogo, type ModoCatalogo, type StockCatalogo, type Zona,
} from '../../../lib/catalogo/catalogoOnline'
import { MAX_PRODUCTOS, guardarCatalogo } from '../../../lib/catalogo/publicar'
import { cambiarCategoriaCatalogo, listarCategoriasCatalogo, listarDestacados, type CategoriaCatalogo, type ProductoElegible } from '../../../lib/catalogo/local'
import { Boton, campo } from '../../../components/ui/kit'
import { AjustarImagen, pedirImagen } from '../AjustarImagen'
import { Fila, Interruptor, Opcion, Segmentos, Subtitulo, Tarjeta, centavosAPesos, pesosACentavos } from './comunes'
import { ModalDestacados } from './ModalDestacados'

// Configuración → Catálogo online → pestaña Catálogo (51, CatalogoOnline.dc.html).
// La ficha (dirección, logo, portada, color) es la de Reservas online. Activar y la portada se
// guardan en el momento; lo demás, con Guardar. Las categorías y los destacados van a la base de
// esta PC (y se publican solos).

const COLOR_FABRICA = '#2F5D50'

const AYUDA_MODO: Record<ModoCatalogo, string> = {
  mostrar: 'Es una vidriera: se ven productos y precios, pero no se puede pedir.',
  whatsapp: 'El cliente arma la lista y te la manda por WhatsApp, ya escrita.',
  carrito: 'El cliente paga online o al retirar. El pedido te llega a Pedidos online.',
}
const STOCKS: [StockCatalogo, string, string][] = [
  ['cantidad', 'Mostrar la cantidad', '«Quedan 3»'],
  ['estado', 'Disponible o sin stock', '«Disponible» · «Sin stock, avisame»'],
  ['ocultar', 'Ocultar lo agotado', 'Lo que no hay, no aparece'],
]
const LISTO_EN: [number | null, string][] = [[15, '15 min'], [30, '30 min'], [60, '1 h'], [120, '2 h'], [240, '4 h'], [1440, '24 h'], [2880, '48 h'], [null, 'No decir']]

const selector = <T extends number | null>(valor: T, onCambiar: (v: T) => void, opciones: [T, string][], className = 'w-[150px]') => (
  <select value={String(valor)} onChange={e => onCambiar((opciones.find(([v]) => String(v) === e.target.value)?.[0] ?? valor) as T)} className={cn(campo, 'shrink-0', className)}>
    {!opciones.some(([v]) => v === valor) && <option value={String(valor)}>{String(valor)}</option>}
    {opciones.map(([v, t]) => <option key={String(v)} value={String(v)}>{t}</option>)}
  </select>
)

export const PestanaCatalogo = ({ local, ficha, sinConexion, onLocal, onFicha }: {
  local: LocalCatalogo | null
  ficha: LocalReservas | null
  sinConexion: string | null
  onLocal: (l: LocalCatalogo) => void
  onFicha: (f: LocalReservas) => void
}) => {
  const ed = useEdicion('configuracion')
  const bloqueado = 'disabled' in ed
  const mp = useMPStore(s => s.cuenta.conectada)
  const { publicadoEn, recortados, error, fotosPendientes } = useCatalogoOnline()
  const [cfg, setCfg] = useState<ConfigCatalogo | null>(local?.catalogo_config ?? null)
  const [slug, setSlug] = useState('')
  const [color, setColor] = useState(ficha?.color || COLOR_FABRICA)
  const [aviso, setAviso] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [subiendo, setSubiendo] = useState(false)
  const [portada, setPortada] = useState<File | null>(null)
  const [propia, setPropia] = useState(!!local?.catalogo_portada_url)
  const [semana, setSemana] = useState<{ visitas: number; pedidos: number; sinStock: number } | null>(null)
  const [cats, setCats] = useState<CategoriaCatalogo[]>([])
  const [destacados, setDestacados] = useState<ProductoElegible[]>([])
  const [elegirDest, setElegirDest] = useState(false)
  const [promosHoy, setPromosHoy] = useState(0)
  const [, setTic] = useState(0)
  /** Al activarlo sin dirección, primero se abre el campo para revisarla (51). */
  const [slugPedido, setSlugPedido] = useState(false)
  const campoSlug = useRef<HTMLInputElement>(null)

  const cargarCats = () => listarCategoriasCatalogo().then(setCats).catch(() => {})
  const cargarDest = () => listarDestacados().then(setDestacados).catch(() => {})

  useEffect(() => {
    void useMPStore.getState().cargar()
    void cargarCats(); void cargarDest()
    void listarPromociones().then(p => setPromosHoy(p.filter(x => vigente(x) && x.tipo !== 'medio_pago').length)).catch(() => {})
    void valoresDelNegocio().then(v => setSlug(s => s || (v.negocio && v.negocio !== 'el negocio' ? sugerirSlug(v.negocio) : '')))
    const t = setInterval(() => setTic(x => x + 1), 30_000) // "Publicado hace X"
    return () => clearInterval(t)
  }, [])
  useEffect(() => { if (local) { setCfg(c => c ?? local.catalogo_config); setPropia(!!local.catalogo_portada_url) } }, [local])
  useEffect(() => { if (ficha?.color) setColor(ficha.color) }, [ficha?.color])
  useEffect(() => {
    if (!local?.slug || !local.catalogo_activo) return
    const { desde, hasta } = ultimaSemana()
    void estadisticasCatalogo(desde, hasta).then(f => setSemana(resumirSemana(f))).catch(() => {})
  }, [local?.slug, local?.catalogo_activo])

  const activo = local?.catalogo_activo ?? false
  const tieneSlug = !!local?.slug
  const url = local?.slug ? `https://${SITIO_CATALOGO}/${local.slug}` : null
  const c = cfg ?? local?.catalogo_config ?? null
  const poner = <K extends keyof ConfigCatalogo>(k: K, v: ConfigCatalogo[K]) => setCfg(x => (x ? { ...x, [k]: v } : x))
  const nCats = cats.filter(x => x.enCatalogo).length
  const colorValido = /^#[0-9A-Fa-f]{6}$/.test(color)

  /** La dirección nueva (si todavía no tiene), guardada en la ficha compartida con Reservas. */
  const asegurarSlug = async (): Promise<boolean> => {
    if (tieneSlug) return true
    const s = sugerirSlug(slug)
    if (!slugValido(s)) {
      setAviso('Elegí la dirección de tu página: en minúsculas, sin acentos ni espacios (letras, números y guiones), de 3 a 40 letras.')
      campoSlug.current?.focus()
      return false
    }
    const f = await guardarFichaLocal({ slug: s })
    onFicha(f)
    return true
  }

  const guardar = async (cambio: { catalogo_activo?: boolean } = {}) => {
    if (!c) return
    const activar = cambio.catalogo_activo ?? activo
    if (activar && !tieneSlug) {
      if (cambio.catalogo_activo && !slugPedido) {
        setSlugPedido(true)
        setAviso('Revisá la dirección de tu página (en «Tu página») y volvé a prender el interruptor.')
        campoSlug.current?.focus()
        return
      }
      if (!slugValido(sugerirSlug(slug))) {
        setAviso('Elegí la dirección de tu página: en minúsculas, sin acentos ni espacios (letras, números y guiones), de 3 a 40 letras.')
        campoSlug.current?.focus()
        return
      }
    }
    if (!colorValido) { setAviso('El color tiene que ser un código como #2F5D50.'); return }
    if (c.modo === 'whatsapp' && !normalizarTelefono(c.whatsapp ?? ficha?.whatsapp ?? '')) { setAviso('Poné el WhatsApp que recibe los pedidos.'); return }
    if (c.pagos.transferencia && c.modo === 'carrito' && !c.transferencia.alias?.trim() && !c.transferencia.cbu?.trim()) {
      setAviso('Para cobrar por transferencia poné el alias o el CBU.'); return
    }
    setGuardando(true); setAviso(null)
    try {
      if (activar && !(await asegurarSlug())) return
      if (color !== (ficha?.color || COLOR_FABRICA)) onFicha(await guardarFichaLocal({ color }))
      const config: ConfigCatalogo = {
        ...c,
        pagos: { ...c.pagos, mp: c.pagos.mp && mp },
        whatsapp: c.modo === 'whatsapp' ? normalizarTelefono(c.whatsapp ?? ficha?.whatsapp ?? '') || null : c.whatsapp,
        zonas: c.zonas.filter(z => z.nombre.trim()),
      }
      const l = await guardarCatalogo({ catalogo_config: config, ...cambio },
        cambio.catalogo_activo === true ? 'Activó el catálogo online' : cambio.catalogo_activo === false ? 'Apagó el catálogo online' : 'Guardó el catálogo online')
      onLocal(l); setCfg(l.catalogo_config)
      toast.success(cambio.catalogo_activo === true ? 'Catálogo publicado' : cambio.catalogo_activo === false ? 'Catálogo apagado' : 'Guardado')
    } catch (e) {
      setAviso(e instanceof Error ? e.message : 'No se pudo guardar.')
    } finally { setGuardando(false) }
  }

  // Portada propia del catálogo (el mismo encuadre de Reservas, 50).
  const usarFicha = async (v: boolean) => {
    if (!v) { setPropia(true); return }
    setPropia(false)
    if (!local?.catalogo_portada_url) return
    try { onLocal(await guardarCatalogo({ catalogo_portada_url: null }, 'Volvió a la portada de Reservas en el catálogo')) }
    catch (e) { setAviso(e instanceof Error ? e.message : 'No se pudo guardar.') }
  }
  const elegirPortada = async () => { const a = await pedirImagen(); if (a) { setAviso(null); setPortada(a) } }
  const reencuadrar = async () => {
    const actual = local?.catalogo_portada_url
    if (!actual) return void elegirPortada()
    try { const b = await (await fetch(actual)).blob(); setPortada(new File([b], 'portada.webp', { type: b.type || 'image/webp' })) }
    catch { setAviso('No se pudo traer la portada: elegí la foto de nuevo.') }
  }
  const guardarPortada = async (img: Blob) => {
    setSubiendo(true)
    try {
      const u = await subirImagenCatalogo('portada_catalogo', img)
      onLocal(await guardarCatalogo({ catalogo_portada_url: u }, 'Cambió la portada del catálogo online'))
      setPortada(null)
      toast.success('Portada del catálogo guardada')
    } finally { setSubiendo(false) }
  }

  const copiar = async () => {
    if (!url) return
    try { await navigator.clipboard.writeText(url); toast.success('Link copiado') } catch { toast.error('No se pudo copiar el link') }
  }
  const qr = async () => {
    if (!url || !local?.slug) return
    try { if (await descargarQr(url, `QR catalogo ${local.slug}`)) toast.success('QR guardado') }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar el QR') }
  }
  const pdf = async () => {
    if (!url) return
    try {
      const { abrirCatalogoPdf } = await import('../../../lib/catalogo/pdfCatalogo')
      const nombre = ficha?.nombre_publico || local?.nombre_publico || (await valoresDelNegocio()).negocio || 'Catálogo'
      if (!(await abrirCatalogoPdf(nombre, url))) toast.error('No se pudo armar el PDF')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo armar el PDF') }
  }

  const zona = (i: number, cambio: Partial<Zona>) => poner('zonas', (c?.zonas ?? []).map((z, k) => (k === i ? { ...z, ...cambio } : z)))
  const lineaError = aviso ?? sinConexion ?? (activo ? error : null)
  const destCortos = useMemo(() => destacados.map((d, i) => ({ n: i + 1, corto: d.nombre.length > 18 ? `${d.nombre.slice(0, 17)}…` : d.nombre })), [destacados])

  if (!c) {
    return <p className="text-[13px] text-texto-2">{sinConexion ?? 'Cargando…'}</p>
  }

  return (
    <div className="flex flex-col gap-[18px]">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="max-w-xl text-[13px] text-texto-2">Tus clientes ven tus productos y precios desde el celular y te piden solos.</p>
        <div data-ayuda="catalogo-activo" className="flex items-center gap-3 rounded-[14px] border border-borde bg-superficie px-4 py-3">
          <span className="flex flex-col gap-0.5">
            <b className="text-[14px]">{activo ? 'Publicado' : 'Sin publicar'}</b>
            <span className="text-[12.5px] text-texto-2">{activo ? haceCuanto(publicadoEn) : 'Tus clientes ven el catálogo y piden solos'}</span>
          </span>
          <Interruptor activo={activo} etiqueta="Publicar el catálogo online" disabled={bloqueado || guardando || !!sinConexion}
            onCambiar={v => void guardar({ catalogo_activo: v })} />
        </div>
      </div>

      <div className="rounded-[14px] bg-acento-suave px-[18px] py-3.5 text-[13.5px] leading-normal text-texto">
        Se publican solo los productos, precios, fotos y el stock disponible de las categorías que elijas. Tus costos, proveedores y números siguen solo en esta PC.
      </div>

      {lineaError && <p role="alert" className="text-[13px] text-error">{lineaError}</p>}
      {activo && recortados > 0 && (
        <p className="text-[13px] text-alerta">Tenés más de {MAX_PRODUCTOS.toLocaleString('es-AR')} productos para publicar: van los {MAX_PRODUCTOS.toLocaleString('es-AR')} más vendidos ({recortados.toLocaleString('es-AR')} quedan afuera). Apagá las categorías que no hacen falta.</p>
      )}
      {activo && fotosPendientes > 0 && <p className="text-[12.5px] text-texto-2">Subiendo fotos de productos: faltan {fotosPendientes}. Se ven en tu página apenas terminan.</p>}

      <fieldset disabled={bloqueado} title={ed.title} className="m-0 grid min-w-0 grid-cols-1 items-start gap-[18px] border-0 p-0 lg:grid-cols-2 2xl:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-[18px]">
          <div data-ayuda="catalogo-pagina">
            <Tarjeta titulo="Tu página">
              <div className="flex flex-col gap-1.5 pb-3.5 pt-2.5">
                <span className="text-[13px] text-texto-2">Dirección</span>
                {tieneSlug ? (
                  <>
                    <span className="break-all text-[14px] text-texto-2">{SITIO_CATALOGO}/<b className="text-texto">{local?.slug}</b></span>
                    <span className="text-[12.5px] text-texto-2">Es la misma que usás en Reservas. Se cambia en Configuración → Reservas online.</span>
                  </>
                ) : (
                  <>
                    <span className={cn('flex items-center rounded-control border px-3 focus-within:border-texto', slugPedido ? 'border-acento' : 'border-borde-fuerte')}>
                      <span className="shrink-0 text-[14px] text-texto-2">{SITIO_CATALOGO}/</span>
                      <input ref={campoSlug} value={slug} onChange={e => setSlug(e.target.value.toLowerCase().replace(/\s+/g, '-'))}
                        onBlur={() => setSlug(s => sugerirSlug(s))} placeholder="tu-local" maxLength={40}
                        className="h-10 min-w-0 flex-1 bg-transparent font-semibold text-texto outline-none" aria-label="Dirección de tu página" />
                    </span>
                    <span className="text-[12.5px] text-texto-2">La misma dirección sirve para Reservas online. Si ya la usa otro comercio, Velora te avisa al guardar.</span>
                  </>
                )}
              </div>

              <Fila titulo="Usar la portada y el logo de Reservas" ayuda="Cargás una sola vez. Apagalo si querés otra portada para el catálogo.">
                <Interruptor activo={!propia} etiqueta="Usar la portada y el logo de Reservas" disabled={!!sinConexion || subiendo} onCambiar={v => void usarFicha(v)} />
              </Fila>
              {!propia ? (
                <div className="flex gap-3 pb-3.5">
                  <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-[14px] bg-superficie-suave text-[11px] text-texto-2">
                    {ficha?.logo_url ? <img src={ficha.logo_url} alt="Logo" className="h-full w-full object-contain" /> : 'Logo'}
                  </div>
                  <div className="flex h-16 flex-1 items-center justify-center overflow-hidden rounded-[14px] bg-superficie-suave text-[11px] text-texto-2">
                    {ficha?.portada_url ? <img src={ficha.portada_url} alt="Portada de Reservas" className="h-full w-full object-cover" /> : 'Portada de Reservas'}
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-3 pb-3.5">
                  <div className="flex h-16 flex-1 items-center justify-center overflow-hidden rounded-[14px] bg-superficie-suave text-[11px] text-texto-2">
                    {local?.catalogo_portada_url ? <img src={local.catalogo_portada_url} alt="Portada del catálogo" className="h-full w-full object-cover" /> : subiendo ? 'Subiendo…' : 'Portada solo del catálogo'}
                  </div>
                  <span className="flex flex-col gap-1.5">
                    <Boton className="h-9 px-3" disabled={subiendo || !!sinConexion} onClick={() => void elegirPortada()}>Subir foto</Boton>
                    <Boton className="h-9 px-3" disabled={subiendo || !!sinConexion || !local?.catalogo_portada_url} onClick={() => void reencuadrar()}>Ajustar encuadre</Boton>
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between gap-3 border-t border-borde py-3.5">
                <span className="flex flex-col gap-[3px]">
                  <b className="text-[14px]">Color del local</b>
                  <span className="text-[13px] text-texto-2">El mismo de Reservas: si lo cambiás acá, cambia en las dos.</span>
                </span>
                <span className="flex items-center gap-2">
                  <input type="color" value={colorValido ? color : COLOR_FABRICA} aria-label="Elegir color" onChange={e => setColor(e.target.value.toUpperCase())}
                    className="h-11 w-11 cursor-pointer rounded-control border border-borde-fuerte bg-superficie p-0.5" />
                  <input type="text" value={color} aria-label="Código del color" maxLength={7}
                    onChange={e => setColor(e.target.value.startsWith('#') ? e.target.value : `#${e.target.value}`)}
                    className="h-11 w-24 rounded-control border border-borde-fuerte px-2.5 font-mono text-[14px] font-medium text-texto outline-none focus:border-texto" />
                </span>
              </div>

              <div className="flex flex-wrap gap-2.5 border-t border-borde pt-3.5">
                <Boton principal disabled={!url} onClick={() => void copiar()}>Copiar link</Boton>
                <Boton disabled={!url} onClick={() => void qr()}>Descargar QR</Boton>
                <Boton disabled={!url} onClick={() => void pdf()}>Catálogo en PDF</Boton>
                <Boton disabled={!url || !activo} onClick={() => { if (url) void openUrl(url) }}>Ver mi página</Boton>
              </div>
              <span className="mt-2.5 text-[12.5px] text-texto-2">Link para la bio de Instagram y Google Maps. El QR se imprime para la vidriera o el mostrador.</span>
            </Tarjeta>
          </div>

          <div data-ayuda="catalogo-semana">
            <Tarjeta titulo="Esta semana">
              {semana && activo ? (
                <div className="grid grid-cols-3 gap-2.5 pt-1">
                  {([['visitas', semana.visitas], ['pedidos', semana.pedidos], ['buscados sin stock', semana.sinStock]] as const).map(([t, n]) => (
                    <span key={t} className="flex flex-col gap-0.5 rounded-[12px] bg-superficie-suave px-3 py-2.5">
                      <b className="font-mono text-[22px] font-semibold">{n.toLocaleString('es-AR')}</b>
                      <span className="text-[12.5px] text-texto-2">{t}</span>
                    </span>
                  ))}
                </div>
              ) : <span className="text-[13px] text-texto-2">Con el catálogo publicado, acá ves las visitas, los pedidos y lo que buscaron sin stock en los últimos 7 días.</span>}
            </Tarjeta>
          </div>
        </div>

        <div data-ayuda="catalogo-pedidos">
          <Tarjeta titulo="Cómo te piden">
            <div className="flex flex-col gap-2 pb-1 pt-1">
              <Segmentos<ModoCatalogo> opciones={[['mostrar', 'Solo mostrar'], ['whatsapp', 'Por WhatsApp'], ['carrito', 'Carrito y pago']]} valor={c.modo} onCambiar={v => poner('modo', v)} />
              <span className="text-[12.5px] text-texto-2">{AYUDA_MODO[c.modo]}</span>
            </div>

            {c.modo === 'whatsapp' && (
              <div className="flex flex-col gap-1.5 border-t border-borde pt-3.5 mt-2">
                <b className="text-[14px]">WhatsApp que recibe los pedidos</b>
                <input value={c.whatsapp ?? ficha?.whatsapp ?? ''} onChange={e => poner('whatsapp', e.target.value)} placeholder="11 4567-8901" aria-label="WhatsApp del local" className={campo} />
                <span className="text-[12.5px] text-texto-2">El cliente arma la lista y se abre WhatsApp con el pedido escrito. No hay pago online.</span>
              </div>
            )}

            {c.modo === 'carrito' && (
              <div className="flex flex-col">
                <Subtitulo>Entrega</Subtitulo>
                <Fila primera titulo="Retiro en el local" ayuda="Gratis. El cliente pasa a buscarlo."
                  debajo={c.retiro && (
                    <span className="flex items-center gap-2 text-[13px] text-texto-2">Listo en {selector(c.retiro_listo_min, v => poner('retiro_listo_min', v), LISTO_EN, 'w-[110px]')} desde que entra el pedido</span>
                  )}>
                  <Interruptor activo={c.retiro} etiqueta="Retiro en el local" onCambiar={v => poner('retiro', v)} />
                </Fila>
                <Fila titulo="Envío a domicilio" ayuda="Por zonas, con su costo y demora."
                  debajo={c.envio && (
                    <div className="flex flex-col gap-1.5">
                      <div className="grid grid-cols-[1.4fr_0.9fr_1fr_0.9fr_28px] gap-1.5 text-[11.5px] text-texto-3">
                        <span>Zona</span><span>Costo</span><span>Demora</span><span>Gratis desde</span><span />
                      </div>
                      {c.zonas.map((z, i) => (
                        <div key={z.uid} className="grid grid-cols-[1.4fr_0.9fr_1fr_0.9fr_28px] items-center gap-1.5">
                          <input value={z.nombre} onChange={e => zona(i, { nombre: e.target.value })} placeholder="Caballito" aria-label="Zona" className={cn(campo, 'h-9 px-2')} />
                          <input defaultValue={centavosAPesos(z.costo)} onBlur={e => zona(i, { costo: pesosACentavos(e.target.value) ?? 0 })} inputMode="decimal" placeholder="2.500" aria-label="Costo del envío" className={cn(campo, 'h-9 px-2 font-mono')} />
                          <input value={z.demora ?? ''} onChange={e => zona(i, { demora: e.target.value || null })} placeholder="24 a 48 h" aria-label="Demora" className={cn(campo, 'h-9 px-2')} />
                          <input defaultValue={centavosAPesos(z.gratis_desde)} onBlur={e => zona(i, { gratis_desde: pesosACentavos(e.target.value) })} inputMode="decimal" placeholder="Opcional" aria-label="Gratis desde" className={cn(campo, 'h-9 px-2 font-mono')} />
                          <button type="button" aria-label="Quitar la zona" onClick={() => poner('zonas', c.zonas.filter((_, k) => k !== i))} className="h-7 w-7 rounded-control text-texto-3 hover:bg-superficie-suave hover:text-texto">✕</button>
                        </div>
                      ))}
                      <button type="button" disabled={c.zonas.length >= 30} onClick={() => poner('zonas', [...c.zonas, { uid: uidZona(), nombre: '', costo: 0, demora: null, gratis_desde: null }])}
                        className="self-start text-[13px] font-semibold text-acento-texto hover:underline">+ Agregar zona</button>
                    </div>
                  )}>
                  <Interruptor activo={c.envio} etiqueta="Envío a domicilio" onCambiar={v => { poner('envio', v); if (v && !c.zonas.length) poner('zonas', [{ uid: uidZona(), nombre: '', costo: 0, demora: null, gratis_desde: null }]) }} />
                </Fila>

                <Subtitulo>Pago</Subtitulo>
                <Fila primera titulo="Mercado Pago" ayuda="Cobra a tu cuenta. Lo pagado entra solo a la caja al pasar a venta."
                  debajo={!mp && (
                    <span className="flex flex-wrap items-center gap-2 text-[12.5px] text-alerta">
                      Mercado Pago no está conectado: el catálogo no cobra online.
                      <Boton className="h-8 px-3" onClick={() => useNavigationStore.getState().pedir({ modulo: 'configuracion', seccion: 'cobro' })}>Conectar Mercado Pago</Boton>
                    </span>
                  )}>
                  <Interruptor activo={c.pagos.mp && mp} disabled={!mp} etiqueta="Cobrar con Mercado Pago" onCambiar={v => poner('pagos', { ...c.pagos, mp: v })} />
                </Fila>
                <Fila titulo="Transferencia" ayuda="El cliente ve tu alias y puede subir el comprobante."
                  debajo={c.pagos.transferencia && (
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                      <input value={c.transferencia.alias ?? ''} onChange={e => poner('transferencia', { ...c.transferencia, alias: e.target.value || null })} placeholder="Alias" aria-label="Alias" className={cn(campo, 'h-9')} />
                      <input value={c.transferencia.cbu ?? ''} onChange={e => poner('transferencia', { ...c.transferencia, cbu: e.target.value.replace(/\D/g, '').slice(0, 22) || null })} placeholder="CBU o CVU" inputMode="numeric" aria-label="CBU o CVU" className={cn(campo, 'h-9 font-mono')} />
                      <input value={c.transferencia.titular ?? ''} onChange={e => poner('transferencia', { ...c.transferencia, titular: e.target.value || null })} placeholder="Titular" aria-label="Titular de la cuenta" className={cn(campo, 'h-9')} />
                    </div>
                  )}>
                  <Interruptor activo={c.pagos.transferencia} etiqueta="Cobrar por transferencia" onCambiar={v => poner('pagos', { ...c.pagos, transferencia: v })} />
                </Fila>
                <Fila titulo="Pagar al retirar" ayuda="Solo aparece si el cliente elige retiro.">
                  <Interruptor activo={c.pagos.al_retirar} etiqueta="Pagar al retirar" onCambiar={v => poner('pagos', { ...c.pagos, al_retirar: v })} />
                </Fila>

                <Subtitulo>Tiempos</Subtitulo>
                <Fila primera titulo="Reservar el stock por" ayuda="Mientras no se retira ni se paga, nadie más lo puede comprar.">
                  {selector(c.reserva_horas, v => poner('reserva_horas', v), [[12, '12 h'], [24, '24 h'], [48, '48 h'], [72, '72 h'], [168, '7 días']])}
                </Fila>
                <Fila titulo="Tiempo para pagar con Mercado Pago" ayuda="Cuánto se guarda el pedido mientras el cliente paga. Después se libera el stock.">
                  {selector(c.minutos_pago, v => poner('minutos_pago', v), [[10, '10 minutos'], [15, '15 minutos'], [20, '20 minutos'], [30, '30 minutos'], [60, '60 minutos'], [120, '2 horas']])}
                </Fila>
              </div>
            )}
          </Tarjeta>
        </div>

        <div data-ayuda="catalogo-publica">
          <Tarjeta titulo="Qué se publica">
            <div className="flex flex-col gap-2 pb-3.5 pt-1">
              <b className="text-[14px]">Stock</b>
              {STOCKS.map(([v, n, ej]) => <Opcion key={v} activo={c.stock === v} nombre={n} ejemplo={ej} onClick={() => poner('stock', v)} />)}
            </div>

            <div className="flex flex-col gap-1 border-t border-borde py-3.5">
              <div className="flex items-baseline justify-between gap-3">
                <b className="text-[14px]">Categorías</b>
                <span className="text-[12.5px] text-texto-2">{nCats} de {cats.length} publicadas</span>
              </div>
              <span className="text-[12.5px] text-texto-2">Lo que apagues no se ve en la web. Se guarda en el momento.</span>
              <div className="mt-1 flex max-h-[260px] flex-col overflow-y-auto">
                {!cats.length && <span className="py-2 text-[13px] text-texto-2">Sin categorías: se publican todos los productos.</span>}
                {cats.map(x => (
                  <div key={x.id} className="flex items-center justify-between gap-3 border-t border-borde py-2 first:border-0">
                    <span className="text-[13.5px]">{x.nombre} <span className="text-texto-3">· {x.productos}</span></span>
                    <Interruptor activo={x.enCatalogo} etiqueta={`Publicar ${x.nombre}`} onCambiar={v => void cambiarCategoriaCatalogo(x.id, v).then(cargarCats).catch(e => toast.error(e instanceof Error ? e.message : 'No se pudo guardar'))} />
                  </div>
                ))}
              </div>
            </div>

            <div data-ayuda="catalogo-destacados" className="flex flex-col gap-2 border-t border-borde py-3.5">
              <div className="flex items-center justify-between gap-3">
                <span className="flex flex-col gap-[3px]">
                  <b className="text-[14px]">Destacados</b>
                  <span className="text-[13px] text-texto-2">{destacados.length ? `${destacados.length} producto${destacados.length === 1 ? '' : 's'} en el carrusel de arriba` : 'Ninguno: el carrusel de arriba no se muestra'}</span>
                </span>
                <Boton className="h-9 px-3" onClick={() => setElegirDest(true)}>Elegir</Boton>
              </div>
              {!!destCortos.length && (
                <div className="flex flex-wrap gap-1.5">
                  {destCortos.map(d => (
                    <span key={d.n} className="flex items-center gap-1.5 rounded-pastilla bg-superficie-suave px-2.5 py-1 text-[12.5px]">
                      <span className="font-mono text-[11px] text-texto-3">{d.n}</span>{d.corto}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <Fila titulo="Promociones de Velora" ayuda={`3x2, 2da unidad, precio por cantidad y combos se aplican solos en el carrito. ${promosHoy ? `Hoy valen ${promosHoy}.` : 'Hoy no hay ninguna vigente.'} Se cargan en Productos y precios → Precios.`} />
            <Fila titulo="Cupones" ayuda="El cliente usa los cupones de descuento que le diste en el ticket (uno por compra).">
              <Interruptor activo={c.cupones} etiqueta="Cupones en el catálogo" onCambiar={v => poner('cupones', v)} />
            </Fila>
            <Fila titulo="«Avisame cuando llegue»" ayuda="En lo agotado. Te llega la lista en Pedidos online.">
              <Interruptor activo={c.avisame} etiqueta="Avisame cuando llegue" onCambiar={v => poner('avisame', v)} />
            </Fila>
          </Tarjeta>
        </div>
      </fieldset>

      <div className="flex items-center justify-end gap-3">
        <span className="text-[12.5px] text-texto-2">{activo ? 'Al guardar se publica todo de nuevo.' : 'Tu catálogo no está publicado.'}</span>
        <Boton principal disabled={bloqueado || guardando || !!sinConexion} onClick={() => void guardar()}>{guardando ? 'Guardando…' : 'Guardar'}</Boton>
      </div>

      {elegirDest && <ModalDestacados iniciales={destacados} onCerrar={() => setElegirDest(false)} onGuardado={() => { setElegirDest(false); void cargarDest() }} />}

      {portada && (
        <AjustarImagen tipo="portada" archivo={portada}
          actuales={{ portada: local?.catalogo_portada_url ?? ficha?.portada_url ?? null, logo: ficha?.logo_url ?? null, equipo: null, nombre: ficha?.nombre_publico || 'Tu local', color: colorValido ? color : COLOR_FABRICA }}
          onCancelar={() => setPortada(null)} onGuardar={guardarPortada} />
      )}
    </div>
  )
}

