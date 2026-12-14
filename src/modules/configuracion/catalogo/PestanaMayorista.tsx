import { useEffect, useMemo, useState } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import { cn } from '../../../lib/utils'
import { toast } from '../../../store/toastStore'
import { useEdicion, usePermiso } from '../../../lib/permisos'
import { formatearPesos } from '../../../lib/dinero'
import { linkWhatsApp } from '../../../lib/whatsapp'
import {
  SITIO_CATALOGO, TEXTO_ESTADO, bajaMayorista, condicionesDeClientes, desbloquearMayorista, listarMayoristas, mensajeClave, nuevaClaveMayorista, rubrosDeClientes,
  type ConfigMayorista, type LocalCatalogo, type Mayorista,
} from '../../../lib/catalogo/catalogoOnline'
import { guardarCatalogo } from '../../../lib/catalogo/publicar'
import { haceTanto, ultimosPedidos } from '../../../lib/catalogo/pedidos'
import { duplicarLista, listarListasMayorista, productosParaListas, type InfoLista, type ProductoLista } from '../../../lib/catalogo/listasMayorista'
import { Boton, Dialogo, Pastilla, campo } from '../../../components/ui/kit'
import { Chip, Fila, Interruptor, Opcion, Subtitulo, Tarjeta, centavosAPesos, cuitConGuiones, pesosACentavos } from './comunes'
import { ModalClienteComercial, type ClaveNueva } from './ModalClienteComercial'
import { ModalNuevaLista, ModalPreciosLista } from './ModalListas'

// Configuración → Catálogo online → pestaña Catálogo mayorista (51, CatalogoMayorista.dc.html).
// Los clientes comerciales viven en Supabase (con su clave, que se ve una sola vez) y en Clientes.
// Las claves y los clientes solo los ve quien tiene el permiso de Clientes. Las reglas se guardan
// con Guardar; las listas de precios son las de Precios → Listas.

const fecha = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '—' : `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}` }
const TONO: Record<Mayorista['estado'], 'ok' | 'alerta' | 'neutro'> = { activa: 'ok', sin_usar: 'alerta', sin_clave: 'neutro', bloqueada: 'neutro', baja: 'neutro' }

export const PestanaMayorista = ({ local, sinConexion, onLocal }: { local: LocalCatalogo | null; sinConexion: string | null; onLocal: (l: LocalCatalogo) => void }) => {
  const ed = useEdicion('configuracion')
  const bloqueado = 'disabled' in ed
  const nivelClientes = usePermiso('clientes')
  const verClientes = nivelClientes !== 'sin_acceso'
  const editarClientes = nivelClientes === 'editar'
  const nivelListas = usePermiso('lista-precios')
  const [cfg, setCfg] = useState<ConfigMayorista | null>(local?.mayorista_config ?? null)
  const [mayoristas, setMayoristas] = useState<Mayorista[] | null>(null)
  const [rubros, setRubros] = useState<Map<string, string>>(new Map())
  // 56: la condición frente al IVA de cada uno (del cliente local); sin ella no se sabe si va Factura A.
  const [condiciones, setCondiciones] = useState<Map<string, number | null>>(new Map())
  const [ultimos, setUltimos] = useState<Map<string, { creadoEn: string; total: number }>>(new Map())
  const [listas, setListas] = useState<InfoLista[]>([])
  const [productos, setProductos] = useState<ProductoLista[]>([])
  const [clave, setClave] = useState<ClaveNueva | null>(null)
  const [modal, setModal] = useState<{ tipo: 'cliente'; m: Mayorista | null } | { tipo: 'nueva' } | { tipo: 'precios'; l: InfoLista } | { tipo: 'baja'; m: Mayorista } | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [minTxt, setMinTxt] = useState('')

  const cargarMayoristas = async () => {
    if (!verClientes || sinConexion) return
    try {
      const ms = await listarMayoristas()
      setMayoristas(ms)
      const uids = ms.map(m => m.cliente_uid).filter((u): u is string => !!u)
      setRubros(await rubrosDeClientes(uids))
      setCondiciones(await condicionesDeClientes(uids))
      setUltimos(await ultimosPedidos().catch(() => new Map()))
    } catch (e) { setAviso(e instanceof Error ? e.message : 'No se pudieron traer los clientes comerciales.') }
  }
  const cargarListas = () => listarListasMayorista().then(setListas).catch(() => {})

  useEffect(() => {
    void cargarMayoristas(); void cargarListas()
    void productosParaListas().then(setProductos).catch(() => {})
  }, [sinConexion, verClientes]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!local) return
    setCfg(c => c ?? local.mayorista_config)
    if (!cfg) setMinTxt(local.mayorista_config.minimo_tipo === 'monto' ? centavosAPesos(local.mayorista_config.minimo_valor) : local.mayorista_config.minimo_valor ? String(local.mayorista_config.minimo_valor) : '')
  }, [local]) // eslint-disable-line react-hooks/exhaustive-deps

  const activo = local?.mayorista_activo ?? false
  const urlMayorista = local?.slug ? `https://${SITIO_CATALOGO}/${local.slug}/mayorista` : null
  const poner = <K extends keyof ConfigMayorista>(k: K, v: ConfigMayorista[K]) => setCfg(x => (x ? { ...x, [k]: v } : x))
  const ejemplo = useMemo(() => [...productos].sort((a, b) => b.precio - a.precio)[0] ?? null, [productos])
  const listaElegida = listas.find(l => l.uid === cfg?.lista_uid) ?? null
  const nombreLista = (uid: string | null) => (uid ? listas.find(l => l.uid === uid)?.nombre ?? 'Lista borrada' : 'Descuento general')

  const guardar = async (cambio: { mayorista_activo?: boolean } = {}) => {
    if (!cfg) return
    if (cambio.mayorista_activo && !local?.slug) { setAviso('Primero elegí la dirección de tu página en la pestaña Catálogo.'); return }
    if (cfg.precios === 'lista' && !cfg.lista_uid) { setAviso('Elegí la lista propia o pasá a "Descuento sobre el precio de venta".'); return }
    setGuardando(true); setAviso(null)
    try {
      const minimo = cfg.minimo_tipo === 'monto' ? pesosACentavos(minTxt) ?? 0 : cfg.minimo_tipo === 'unidades' ? Math.max(0, Number(minTxt.replace(',', '.')) || 0) : 0
      const l = await guardarCatalogo({ mayorista_config: { ...cfg, minimo_valor: minimo }, ...cambio },
        cambio.mayorista_activo === true ? 'Activó el catálogo mayorista' : cambio.mayorista_activo === false ? 'Apagó el catálogo mayorista' : 'Guardó el catálogo mayorista')
      onLocal(l); setCfg(l.mayorista_config)
      toast.success(cambio.mayorista_activo === true ? 'Catálogo mayorista activado' : cambio.mayorista_activo === false ? 'Catálogo mayorista apagado' : 'Guardado')
    } catch (e) { setAviso(e instanceof Error ? e.message : 'No se pudo guardar.') }
    finally { setGuardando(false) }
  }

  const otraClave = async (m: Mayorista) => {
    try {
      const c = await nuevaClaveMayorista(m.id)
      setClave({ nombre: m.razon_social, contacto: m.contacto_nombre, cuit: cuitConGuiones(m.cuit), whatsapp: m.whatsapp, clave: c })
      void cargarMayoristas()
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo generar la clave') }
  }
  const accion = async (f: () => Promise<void>, ok: string) => {
    try { await f(); toast.success(ok); void cargarMayoristas() } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo hacer') }
  }
  const copiar = async (t: string, ok: string) => { try { await navigator.clipboard.writeText(t); toast.success(ok) } catch { toast.error('No se pudo copiar') } }
  const textoClave = clave && urlMayorista ? mensajeClave(clave.contacto, urlMayorista, clave.cuit, clave.clave) : ''

  if (!cfg) return <p className="text-[13px] text-texto-2">{sinConexion ?? 'Cargando…'}</p>

  return (
    <div className="flex flex-col gap-[18px]">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="max-w-xl text-[13px] text-texto-2">Para comercios que te compran por mayor: entran con su CUIT y una clave, y ven tus precios mayoristas.</p>
        <div data-ayuda="mayorista-activo" className="flex items-center gap-3 rounded-[14px] border border-borde bg-superficie px-4 py-3">
          <span className="flex flex-col gap-0.5">
            <b className="text-[14px]">{activo ? 'Activado' : 'Apagado'}</b>
            <span className="text-[12.5px] text-texto-2">Para comercios que te compran por mayor</span>
          </span>
          <Interruptor activo={activo} etiqueta="Activar el catálogo mayorista" disabled={bloqueado || guardando || !!sinConexion} onCambiar={v => void guardar({ mayorista_activo: v })} />
        </div>
      </div>

      <div className="rounded-[14px] bg-acento-suave px-[18px] py-3.5 text-[13.5px] leading-normal text-texto">
        Usa los mismos productos y fotos del catálogo, con tus precios por mayor. Nadie sin clave puede ver esos precios.
      </div>
      {(aviso ?? sinConexion) && <p role="alert" className="text-[13px] text-error">{aviso ?? sinConexion}</p>}
      {activo && !local?.catalogo_activo && <p className="text-[13px] text-alerta">El catálogo común está apagado: los productos se publican recién cuando lo actives en la pestaña Catálogo.</p>}

      <div className="grid min-w-0 grid-cols-1 items-start gap-[18px] xl:grid-cols-[1.5fr_1fr]">
        <div className="flex min-w-0 flex-col gap-[18px]">
          <div data-ayuda="mayorista-clientes">
            <Tarjeta titulo="Clientes comerciales" extra={editarClientes && <Boton principal className="h-9 px-3" disabled={!!sinConexion} onClick={() => setModal({ tipo: 'cliente', m: null })}>+ Agregar cliente</Boton>}
              ayuda="Cada uno entra con su CUIT y una clave. Ve tus precios mayoristas y pide igual que en el catálogo.">
              {!verClientes ? (
                <p className="py-2 text-[13px] text-texto-2">Los clientes comerciales y sus claves solo los ve quien tiene permiso de Clientes.</p>
              ) : (
                <>
                  {clave && (
                    <div className="mb-2 flex flex-wrap items-center gap-2 rounded-[12px] bg-ok-suave px-3.5 py-2.5 text-[13px]">
                      <span className="min-w-0 flex-1">Clave nueva para <b>{clave.nombre}</b>: <b className="font-mono text-[14px]">{clave.clave}</b> · Mandásela por WhatsApp. La anterior deja de funcionar.</span>
                      <Boton className="h-8 px-3" onClick={() => void copiar(textoClave || clave.clave, 'Clave copiada')}>Copiar</Boton>
                      <Boton className="h-8 px-3" disabled={!linkWhatsApp(clave.whatsapp, textoClave)} onClick={() => { const l = linkWhatsApp(clave.whatsapp, textoClave); if (l) void openUrl(l) }}>Mandar por WhatsApp</Boton>
                      <Boton principal className="h-8 px-3" onClick={() => setClave(null)}>Listo</Boton>
                    </div>
                  )}
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[640px] text-[13px]">
                      <thead>
                        <tr className="border-b border-borde text-left text-[11.5px] text-texto-3">
                          <th className="py-2 pr-2 font-normal">Comercio</th><th className="pr-2 font-normal">CUIT</th><th className="pr-2 font-normal">Lista</th>
                          <th className="pr-2 font-normal">Acceso</th><th className="pr-2 font-normal">Último pedido</th><th className="text-right font-normal">Acciones</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(mayoristas ?? []).map(m => (
                          <tr key={m.id} className={cn('border-b border-borde last:border-0', m.estado === 'baja' && 'text-texto-3')}>
                            <td className="py-2.5 pr-2"><b className="font-semibold">{m.razon_social}</b><br /><span className="text-[12px] text-texto-2">{(m.cliente_uid && rubros.get(m.cliente_uid)) || '—'}</span>
                              {m.estado !== 'baja' && (!m.cliente_uid || condiciones.get(m.cliente_uid) == null) && (
                                <span className="block text-[12px] text-alerta">Falta la condición de IVA{editarClientes && <> · <button type="button" onClick={() => setModal({ tipo: 'cliente', m })} className="font-semibold text-acento-texto hover:underline">Completarla</button></>}</span>
                              )}
                            </td>
                            <td className="pr-2 font-mono text-[12.5px]">{cuitConGuiones(m.cuit)}</td>
                            <td className="pr-2">{nombreLista(m.lista_uid)}</td>
                            <td className="pr-2">
                              <span className="flex items-center gap-1.5"><Pastilla tono={TONO[m.estado]}>{TEXTO_ESTADO[m.estado]}</Pastilla>
                                {m.estado === 'bloqueada' && editarClientes && <button type="button" onClick={() => void accion(() => desbloquearMayorista(m.id), 'Desbloqueado')} className="text-[12px] font-semibold text-acento-texto hover:underline">Desbloquear</button>}
                              </span>
                            </td>
                            <td className="pr-2 text-texto-2">{(() => { const u = m.cliente_uid ? ultimos.get(m.cliente_uid) : undefined; return u ? `${haceTanto(u.creadoEn)} · ${formatearPesos(u.total, { sinCentavosSiCero: true })}` : '—' })()}</td>
                            <td className="text-right">
                              {editarClientes && (
                                <span className="inline-flex gap-1">
                                  <Boton className="h-8 px-2.5 text-[12.5px]" onClick={() => void otraClave(m)}>Nueva clave</Boton>
                                  <Boton className="h-8 px-2.5 text-[12.5px]" onClick={() => setModal({ tipo: 'cliente', m })}>Editar</Boton>
                                  {m.estado !== 'baja' && <Boton className="h-8 px-2.5 text-[12.5px]" onClick={() => setModal({ tipo: 'baja', m })}>Dar de baja</Boton>}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {mayoristas && !mayoristas.length && <p className="py-3 text-[13px] text-texto-2">Todavía no agregaste clientes comerciales.</p>}
                    {!mayoristas && !sinConexion && <p className="py-3 text-[13px] text-texto-2">Cargando…</p>}
                  </div>
                </>
              )}
            </Tarjeta>
          </div>

          <div data-ayuda="mayorista-link" className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-borde bg-superficie p-[22px]">
            <span className="flex min-w-0 flex-col gap-1">
              <b className="text-[16px]">Link del mayorista</b>
              <span className="break-all text-[14px] text-texto-2">{local?.slug ? <>{SITIO_CATALOGO}/{local.slug}/<b className="text-texto">mayorista</b></> : 'Primero elegí la dirección en la pestaña Catálogo.'}</span>
              <span className="text-[12.5px] text-texto-2">No aparece en el catálogo común: se lo pasás solo a tus clientes comerciales.</span>
            </span>
            <Boton disabled={!urlMayorista} onClick={() => urlMayorista && void copiar(urlMayorista, 'Link copiado')}>Copiar link</Boton>
          </div>

          <div data-ayuda="mayorista-listas">
            <Tarjeta titulo="Listas de precios" ayuda="Para darle a cada cliente sus precios. Se usan cuando elegís «Lista propia» o en la ficha de cada cliente comercial."
              extra={nivelListas === 'editar' && <Boton className="h-9 px-3" onClick={() => setModal({ tipo: 'nueva' })}>+ Crear lista</Boton>}>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-[13px]">
                  <thead>
                    <tr className="border-b border-borde text-left text-[11.5px] text-texto-3">
                      <th className="py-2 pr-2 font-normal">Lista</th><th className="pr-2 font-normal">Para quién</th><th className="pr-2 font-normal">Productos</th>
                      <th className="pr-2 font-normal">Clientes</th><th className="pr-2 font-normal">Actualizada</th><th />
                    </tr>
                  </thead>
                  <tbody>
                    {listas.map(l => (
                      <tr key={l.id} className="border-b border-borde last:border-0">
                        <td className="py-2.5 pr-2"><b className="font-semibold">{l.nombre}</b>{!l.activa && <span className="text-texto-3"> · inactiva</span>}</td>
                        <td className="pr-2 text-texto-2">{l.paraQuien || '—'}</td>
                        <td className="pr-2">{l.productos ? l.productos.toLocaleString('es-AR') : l.ajustePct ? `Venta ${l.ajustePct > 0 ? '+' : '−'}${Math.abs(l.ajustePct)} %` : 'Sin precios'}</td>
                        <td className="pr-2">{l.clientes + (mayoristas ?? []).filter(m => m.lista_uid === l.uid && m.activo).length}</td>
                        <td className="pr-2 text-texto-2">{fecha(l.actualizada)}</td>
                        <td className="text-right">
                          {nivelListas === 'editar' && (
                            <span className="inline-flex gap-1">
                              <Boton className="h-8 px-2.5 text-[12.5px]" onClick={() => setModal({ tipo: 'precios', l })}>Editar precios</Boton>
                              <Boton className="h-8 px-2.5 text-[12.5px]" onClick={() => void duplicarLista(l).then(() => { toast.success('Lista duplicada'); void cargarListas() }).catch(e => toast.error(e instanceof Error ? e.message : 'No se pudo duplicar'))}>Duplicar</Boton>
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!listas.length && <p className="py-3 text-[13px] text-texto-2">No hay listas todavía. Con «Descuento sobre el precio de venta» no hace falta ninguna.</p>}
              </div>
            </Tarjeta>
          </div>
        </div>

        <fieldset disabled={bloqueado} title={ed.title} data-ayuda="mayorista-reglas" className="m-0 min-w-0 border-0 p-0">
          <Tarjeta titulo="Reglas del mayorista">
            <div className="flex flex-col gap-2 pb-3.5 pt-1">
              <b className="text-[14px]">Precios</b>
              <Opcion activo={cfg.precios === 'pct'} nombre="Descuento sobre el precio de venta" ejemplo={`${cfg.pct}% menos que el precio de venta, sobre todos los productos`} onClick={() => poner('precios', 'pct')} />
              {cfg.precios === 'pct' && (
                <div className="flex flex-col gap-1.5 rounded-[12px] bg-superficie-suave px-3 py-2.5">
                  <span className="flex items-center gap-2 text-[13px]">Descuento
                    <input value={String(cfg.pct)} onChange={e => poner('pct', Math.min(90, Number(e.target.value.replace(/\D/g, '')) || 0))} inputMode="numeric" aria-label="Porcentaje de descuento mayorista" className={cn(campo, 'h-9 w-16 font-mono')} />%
                  </span>
                  {ejemplo && (
                    <span className="text-[12.5px] text-texto-2">Ejemplo: {ejemplo.nombre} <s>{formatearPesos(ejemplo.precio, { sinCentavosSiCero: true })}</s> → <b className="text-texto">{formatearPesos(Math.round(ejemplo.precio * (100 - cfg.pct) / 100), { sinCentavosSiCero: true })}</b> para mayoristas</span>
                  )}
                  <span className="text-[12.5px] text-texto-2">Se aplica a todos los productos. Si cambiás el precio de venta, el mayorista se actualiza solo.</span>
                </div>
              )}
              <Opcion activo={cfg.precios === 'lista'} nombre="Lista propia" ejemplo="Precios cargados uno por uno, o con un % por categoría" onClick={() => poner('precios', 'lista')} />
              {cfg.precios === 'lista' && (
                <div className="flex flex-col gap-2 rounded-[12px] bg-superficie-suave px-3 py-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {listas.filter(l => l.activa).map(l => <Chip key={l.uid} activo={cfg.lista_uid === l.uid} onClick={() => poner('lista_uid', l.uid)}>{l.nombre}</Chip>)}
                    {nivelListas === 'editar' && <Chip activo={false} onClick={() => setModal({ tipo: 'nueva' })}>+ Nueva lista</Chip>}
                  </div>
                  {listaElegida && (
                    <>
                      <span className="text-[12.5px] text-texto-2"><b className="text-texto">{listaElegida.nombre}</b> · {[listaElegida.paraQuien, listaElegida.productos ? `${listaElegida.productos.toLocaleString('es-AR')} productos con precio` : 'todavía sin precios', `actualizada el ${fecha(listaElegida.actualizada)}`].filter(Boolean).join(' · ')}</span>
                      {nivelListas === 'editar' && <Boton className="h-9 self-start px-3" onClick={() => setModal({ tipo: 'precios', l: listaElegida })}>Editar precios de la lista</Boton>}
                    </>
                  )}
                </div>
              )}
              <span className="text-[12.5px] text-texto-2">Cada cliente puede tener otra lista: se elige al agregarlo o con «Editar».</span>
            </div>

            <Fila titulo="Mostrar precios sin IVA" ayuda={`Con la aclaración «+ IVA» al lado de cada precio (IVA del ${cfg.iva_pct}%).`}>
              <Interruptor activo={cfg.mas_iva} etiqueta="Mostrar precios sin IVA" onCambiar={v => poner('mas_iva', v)} />
            </Fila>
            <Fila titulo="Mínimo de compra" ayuda="Hasta llegar al mínimo, el botón de pedir queda apagado y avisa cuánto falta."
              debajo={
                <span className="flex flex-wrap items-center gap-2">
                  <select value={cfg.minimo_tipo ?? ''} onChange={e => { poner('minimo_tipo', (e.target.value || null) as ConfigMayorista['minimo_tipo']); setMinTxt('') }} aria-label="Tipo de mínimo" className={cn(campo, 'h-9 w-[150px]')}>
                    <option value="">Sin mínimo</option><option value="monto">Un monto ($)</option><option value="unidades">Unidades</option>
                  </select>
                  {cfg.minimo_tipo && <input value={minTxt} onChange={e => setMinTxt(e.target.value)} inputMode="decimal" placeholder={cfg.minimo_tipo === 'monto' ? '150.000' : '12'} aria-label="Mínimo de compra" className={cn(campo, 'h-9 w-[130px] font-mono')} />}
                </span>
              } />

            <Subtitulo>Entrega</Subtitulo>
            <Fila primera titulo="Retiro en el depósito" ayuda="Pasan a buscar el pedido. Pueden tener otra dirección y horario que el local.">
              <Interruptor activo={cfg.retiro} etiqueta="Retiro en el depósito" onCambiar={v => poner('retiro', v)} />
            </Fila>
            <Fila titulo="Envío con flete a coordinar" ayuda="El costo lo arreglan por WhatsApp después del pedido.">
              <Interruptor activo={cfg.flete} etiqueta="Envío con flete a coordinar" onCambiar={v => poner('flete', v)} />
            </Fila>

            <Subtitulo>Pago</Subtitulo>
            <Fila primera titulo="Transferencia" ayuda="Al mismo alias del catálogo.">
              <Interruptor activo={cfg.pagos.transferencia} etiqueta="Pago por transferencia" onCambiar={v => poner('pagos', { ...cfg.pagos, transferencia: v })} />
            </Fila>
            <Fila titulo="Al retirar" ayuda="Efectivo o cheque en el depósito.">
              <Interruptor activo={cfg.pagos.al_retirar} etiqueta="Pago al retirar" onCambiar={v => poner('pagos', { ...cfg.pagos, al_retirar: v })} />
            </Fila>
            <div className="flex justify-end pt-2">
              <Boton principal disabled={bloqueado || guardando || !!sinConexion} onClick={() => void guardar()}>{guardando ? 'Guardando…' : 'Guardar'}</Boton>
            </div>
          </Tarjeta>
        </fieldset>
      </div>

      {modal?.tipo === 'cliente' && (
        <ModalClienteComercial mayorista={modal.m} rubro={(modal.m?.cliente_uid && rubros.get(modal.m.cliente_uid)) || ''}
          condicion={modal.m?.cliente_uid ? condiciones.get(modal.m.cliente_uid) ?? null : null} listas={listas} pctGeneral={cfg.pct}
          onCerrar={() => setModal(null)}
          onGuardado={c => { setModal(null); if (c) setClave(c); toast.success('Cliente comercial guardado'); void cargarMayoristas() }} />
      )}
      {modal?.tipo === 'nueva' && (
        <ModalNuevaLista listas={listas} productos={productos} onCerrar={() => setModal(null)}
          onCreada={id => void listarListasMayorista().then(ls => { setListas(ls); const l = ls.find(x => x.id === id); setModal(l ? { tipo: 'precios', l } : null) })} />
      )}
      {modal?.tipo === 'precios' && (
        <ModalPreciosLista lista={modal.l} productos={productos} onCerrar={() => setModal(null)} onGuardada={() => { setModal(null); void cargarListas() }} />
      )}
      <Dialogo abierto={modal?.tipo === 'baja'} titulo="Dar de baja" onCerrar={() => setModal(null)}
        acciones={<>
          <Boton onClick={() => setModal(null)}>Cancelar</Boton>
          <Boton peligro onClick={() => { if (modal?.tipo === 'baja') { const m = modal.m; setModal(null); void accion(() => bajaMayorista(m.id), 'Cliente dado de baja') } }}>Dar de baja</Boton>
        </>}>
        <p className="pb-2 text-[13px] text-texto-2">{modal?.tipo === 'baja' ? `${modal.m.razon_social} ya no va a poder entrar al catálogo mayorista y su clave deja de funcionar. Sigue en Clientes. Para que vuelva, generale una clave nueva.` : ''}</p>
      </Dialogo>
    </div>
  )
}
