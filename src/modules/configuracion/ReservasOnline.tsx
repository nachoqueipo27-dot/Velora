import { useEffect, useState, type ReactNode } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import { cn } from '../../lib/utils'
import { useNavigationStore } from '../../store/navigationStore'
import { toast } from '../../store/toastStore'
import { useEdicion } from '../../lib/permisos'
import { useMPStore } from '../../lib/mercadopago'
import { formatearPesos } from '../../lib/dinero'
import { valoresDelNegocio } from '../../lib/whatsapp/plantillas'
import { listarServicios, textoSena, type Servicio } from '../../lib/agenda/servicios'
import {
  REGLAS_FABRICA, SITIO_RESERVAS, cargarLocal, descargarQr, guardarImagenLocal, guardarProfesionalOnline, guardarReservas,
  guardarServiciosOnline, leerConfigReservas, listarEquipoOnline, slugValido, subirImagen, sugerirSlug, tintaSobre, useReservasOnline,
  type LocalReservas, type MiembroOnline, type Reglas,
} from '../../lib/agenda/reservasOnline'
import { Boton, Dialogo, campo } from '../../components/ui/kit'
import { AjustarImagen, pedirImagen, type TipoImagen } from './AjustarImagen'

// Configuración → Reservas online (48, ReservasOnline.dc.html): activarlas, la página del local
// (dirección, logo, portada, color), el equipo que se muestra, qué se puede reservar y las reglas
// de seña y cancelación. La ficha y las reglas viven en Supabase; las fotos se achican acá y se
// suben en WebP. Las fotos y el "mostrar" del equipo se guardan solos; lo demás, con Guardar.

const COLOR_FABRICA = '#2F5D50'

const Interruptor = ({ activo, onCambiar, etiqueta, disabled }: { activo: boolean; onCambiar: (v: boolean) => void; etiqueta: string; disabled?: boolean }) => (
  <button type="button" role="switch" aria-checked={activo} aria-label={etiqueta} disabled={disabled} onClick={() => onCambiar(!activo)}
    className={cn('relative h-[26px] w-11 shrink-0 rounded-pastilla transition-colors disabled:opacity-50', activo ? 'bg-acento' : 'bg-borde-fuerte')}>
    <span className={cn('absolute top-[3px] h-5 w-5 rounded-pastilla bg-superficie shadow transition-all', activo ? 'left-[21px]' : 'left-[3px]')} />
  </button>
)

const Tarjeta = ({ titulo, extra, children, ayuda }: { titulo: string; extra?: ReactNode; children: ReactNode; ayuda?: string }) => (
  <div className="flex flex-col rounded-[18px] border border-borde bg-superficie p-[22px]">
    <div className="mb-2 flex items-baseline justify-between gap-3">
      <b className="text-[16px]">{titulo}</b>
      {extra}
    </div>
    {ayuda && <span className="mb-2 text-[12.5px] text-texto-2">{ayuda}</span>}
    {children}
  </div>
)

/** Una fila con título, línea de ayuda y el control a la derecha. */
const Fila = ({ titulo, ayuda, children }: { titulo: string; ayuda: string; children: ReactNode }) => (
  <div className="flex items-center justify-between gap-4 border-t border-borde py-3.5">
    <span className="flex min-w-0 flex-col gap-[3px]">
      <b className="text-[14px] font-semibold">{titulo}</b>
      <span className="text-[13px] text-texto-2">{ayuda}</span>
    </span>
    {children}
  </div>
)

const elegir = (valor: number, onCambiar: (v: number) => void, opciones: [number, string][], disabled?: boolean) => (
  <select value={String(valor)} onChange={e => onCambiar(Number(e.target.value))} disabled={disabled} className={cn(campo, 'w-[190px] shrink-0')}>
    {!opciones.some(([v]) => v === valor) && <option value={String(valor)}>{valor}</option>}
    {opciones.map(([v, t]) => <option key={v} value={String(v)}>{t}</option>)}
  </select>
)

const juntarNombres = (n: string[]) => n.length <= 1 ? n.join('') : `${n.slice(0, -1).join(', ')} y ${n[n.length - 1]}`

/** Elegir una imagen de la PC. */
export const ReservasOnline = () => {
  const ed = useEdicion('configuracion')
  const bloqueado = 'disabled' in ed
  const error = useReservasOnline(s => s.error)
  const mp = useMPStore(s => s.cuenta.conectada)
  const [local, setLocal] = useState<LocalReservas | null>(null)
  const [cargando, setCargando] = useState(true)
  const [sinConexion, setSinConexion] = useState<string | null>(null)
  const [slug, setSlug] = useState('')
  const [color, setColor] = useState(COLOR_FABRICA)
  const [reglas, setReglas] = useState<Reglas>(REGLAS_FABRICA)
  const [equipo, setEquipo] = useState<MiembroOnline[]>([])
  const [servicios, setServicios] = useState<Servicio[]>([])
  const [elegirServicios, setElegirServicios] = useState<Set<number> | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [subiendo, setSubiendo] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  /** Imagen elegida, esperando el encuadre (50). */
  const [ajuste, setAjuste] = useState<{ tipo: TipoImagen; archivo: File; miembro?: MiembroOnline } | null>(null)

  const cargarEquipo = () => listarEquipoOnline().then(setEquipo).catch(() => {})
  const cargarServicios = () => listarServicios().then(s => setServicios(s.filter(x => x.activo))).catch(() => {})
  const ponerLocal = (l: LocalReservas) => {
    setLocal(l)
    setColor(l.color || COLOR_FABRICA)
    setReglas(r => ({ ...r, ...(l.reservas_config ?? {}) }))
  }

  useEffect(() => {
    void useMPStore.getState().cargar()
    void cargarEquipo()
    void cargarServicios()
    void (async () => {
      const c = await leerConfigReservas()
      setReglas(c.reglas)
      if (c.local) ponerLocal(c.local)
      const { negocio } = await valoresDelNegocio()
      setSlug(c.local?.slug ?? (negocio && negocio !== 'el negocio' ? sugerirSlug(negocio) : ''))
      try {
        const l = await cargarLocal()
        ponerLocal(l)
        if (l.slug) setSlug(l.slug)
        setSinConexion(null)
      } catch (e) {
        setSinConexion(e instanceof Error ? e.message : 'No se pudo hablar con el servidor de reservas.')
      } finally { setCargando(false) }
    })()
  }, [])

  const activas = local?.reservas_activas ?? false
  const url = local?.slug ? `${SITIO_RESERVAS}/${local.slug}` : null
  const reservables = servicios.filter(s => s.reservaOnline)
  const soloLocal = servicios.filter(s => !s.reservaOnline)
  const visibles = equipo.filter(m => m.mostrar)
  const idsReservables = new Set(reservables.map(s => s.id))
  const conSena = reservables.filter(s => s.senaTipo !== 'no')

  const guardar = async (cambio: Partial<LocalReservas> = {}) => {
    const s = slug.trim().toLowerCase()
    if ((cambio.reservas_activas ?? activas) && !slugValido(s)) {
      setAviso('Elegí la dirección de tu página: en minúsculas, sin acentos ni espacios (letras, números y guiones), de 3 a 40 letras.')
      return
    }
    if (!/^#[0-9A-Fa-f]{6}$/.test(color)) { setAviso('El color tiene que ser un código como #2F5D50.'); return }
    setGuardando(true)
    setAviso(null)
    try {
      const l = await guardarReservas({ ...(s ? { slug: s } : {}), color, ...cambio }, reglas)
      ponerLocal(l)
      toast.success(cambio.reservas_activas === true ? 'Reservas online activadas' : cambio.reservas_activas === false ? 'Reservas online desactivadas' : 'Guardado')
    } catch (e) {
      setAviso(e instanceof Error ? e.message : 'No se pudo guardar.')
    } finally { setGuardando(false) }
  }

  // Elegir el archivo abre el modal de encuadre; Guardar ahí recorta y sube (50).
  const subirLocal = async (campoImg: 'logo_url' | 'portada_url') => {
    const archivo = await pedirImagen()
    if (archivo) { setAviso(null); setAjuste({ tipo: campoImg === 'portada_url' ? 'portada' : 'logo', archivo }) }
  }

  const subirFoto = async (m: MiembroOnline) => {
    const archivo = await pedirImagen()
    if (archivo) { setAviso(null); setAjuste({ tipo: 'equipo', archivo, miembro: m }) }
  }

  /** La imagen ya recortada (WebP): se sube y se guarda. Si falla, el error queda en el modal. */
  const guardarAjuste = async (img: Blob) => {
    if (!ajuste) return
    const { tipo, miembro } = ajuste
    setSubiendo(tipo === 'equipo' && miembro ? `equipo-${miembro.id}` : tipo === 'portada' ? 'portada_url' : 'logo_url')
    try {
      const urlImg = await subirImagen(tipo, img)
      if (tipo === 'equipo' && miembro) {
        await guardarProfesionalOnline(miembro.id, { fotoUrl: urlImg })
        await cargarEquipo()
        toast.success(`Foto de ${miembro.nombre} guardada`)
      } else {
        ponerLocal(await guardarImagenLocal(tipo === 'portada' ? 'portada_url' : 'logo_url', urlImg))
        toast.success(tipo === 'portada' ? 'Foto de portada guardada' : 'Logo guardado')
      }
      setAjuste(null)
    } finally { setSubiendo(null) }
  }

  const cambiarMiembro = async (m: MiembroOnline, cambio: { rolPublico?: string; mostrar?: boolean }) => {
    try { await guardarProfesionalOnline(m.id, cambio); await cargarEquipo() }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar') }
  }

  const regla = <K extends keyof Reglas>(k: K, v: Reglas[K]) => { setReglas(r => ({ ...r, [k]: v })) }
  const tinta = tintaSobre(color) === 'negro' ? 'text-texto' : 'text-superficie'

  const copiar = async () => {
    if (!url) return
    try { await navigator.clipboard.writeText(url); toast.success('Link copiado') } catch { toast.error('No se pudo copiar el link') }
  }
  const qr = async () => {
    if (!url || !local?.slug) return
    try { if (await descargarQr(url, `QR reservas ${local.slug}`)) toast.success('QR guardado') }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar el QR') }
  }

  const lineaError = aviso ?? sinConexion ?? (activas ? error : null)

  return (
    <div className="flex flex-col gap-[18px] text-cuerpo text-texto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="max-w-xl text-[13px] text-texto-2">
          Tus clientes eligen el servicio, el profesional y el horario desde el celular. Los turnos llegan solos a la Agenda.
        </p>
        <div data-ayuda="reservas-activadas" className="flex items-center gap-3 rounded-[14px] border border-borde bg-superficie px-4 py-3">
          <span className="flex flex-col gap-0.5">
            <b className="text-[14px]">Activadas</b>
            <span className="text-[12.5px] text-texto-2">Tus clientes pueden reservar solos</span>
          </span>
          <Interruptor activo={activas} etiqueta="Activar las reservas online" disabled={bloqueado || guardando || cargando || !!sinConexion}
            onCambiar={v => void guardar({ reservas_activas: v })} />
        </div>
      </div>

      <div className="rounded-[14px] bg-acento-suave px-[18px] py-3.5 text-[13.5px] leading-normal text-texto">
        Al activarlas, tus servicios, profesionales, horarios y turnos ocupados se publican en internet para que la página sepa qué horarios mostrar. Los datos de tus clientes y tus números siguen solo en esta PC.
      </div>

      {lineaError && <p role="alert" className="text-[13px] text-error">{lineaError}</p>}
      {activas && !mp && conSena.length > 0 && (
        <p className="text-[13px] text-alerta">Mercado Pago no está conectado: las reservas por internet entran sin seña. Conectalo en Configuración → Formas de cobro.</p>
      )}

      <fieldset disabled={bloqueado} title={ed.title} className="m-0 grid min-w-0 grid-cols-1 items-start gap-[18px] border-0 p-0 lg:grid-cols-2 2xl:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-[18px]">
          <div data-ayuda="reservas-pagina">
            <Tarjeta titulo="Tu página">
              <label className="flex flex-col gap-1.5 pb-3.5 pt-2.5">
                <span className="text-[13px] text-texto-2">Dirección</span>
                <span className="flex items-center rounded-control border border-borde-fuerte px-3 focus-within:border-texto">
                  <span className="shrink-0 text-[14px] text-texto-2">{SITIO_RESERVAS.replace('https://', '')}/</span>
                  <input value={slug} onChange={e => { setSlug(e.target.value.toLowerCase().replace(/\s+/g, '-')) }}
                    onBlur={() => setSlug(s => sugerirSlug(s))} placeholder="tu-local" maxLength={40}
                    className="h-10 min-w-0 flex-1 bg-transparent font-semibold text-texto outline-none" aria-label="Dirección de tu página" />
                </span>
                <span className="text-[12.5px] text-texto-2">El nombre de tu página. Si ya la usa otro comercio, Velora te avisa al guardar.</span>
              </label>

              <div className="flex gap-3 border-t border-borde py-3.5">
                <button type="button" onClick={() => void subirLocal('logo_url')} disabled={!!subiendo || !!sinConexion}
                  className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-[14px] bg-superficie-suave text-[11px] text-texto-2 hover:opacity-80" title="Subir el logo">
                  {local?.logo_url ? <img src={local.logo_url} alt="Logo" className="h-full w-full object-contain" /> : subiendo === 'logo_url' ? 'Subiendo…' : 'Logo'}
                </button>
                <button type="button" onClick={() => void subirLocal('portada_url')} disabled={!!subiendo || !!sinConexion}
                  className="flex h-16 flex-1 items-center justify-center overflow-hidden rounded-[14px] bg-superficie-suave text-[11px] text-texto-2 hover:opacity-80" title="Subir la foto de portada">
                  {local?.portada_url ? <img src={local.portada_url} alt="Foto de portada" className="h-full w-full object-cover" /> : subiendo === 'portada_url' ? 'Subiendo…' : 'Foto de portada'}
                </button>
              </div>
              <p className="-mt-1.5 mb-1 text-[12.5px] text-texto-2">Tocá el cuadro para elegir la imagen. Velora la achica antes de subirla.</p>

              <div className="flex items-center justify-between gap-3 border-t border-borde py-3.5">
                <b className="text-[14px]">Color del local</b>
                <span className="flex items-center gap-2">
                  <input type="color" value={/^#[0-9A-Fa-f]{6}$/.test(color) ? color : COLOR_FABRICA} aria-label="Elegir color"
                    onChange={e => { setColor(e.target.value.toUpperCase()) }}
                    className="h-11 w-11 cursor-pointer rounded-control border border-borde-fuerte bg-superficie p-0.5" />
                  <input type="text" value={color} aria-label="Código del color" maxLength={7}
                    onChange={e => { setColor(e.target.value.startsWith('#') ? e.target.value : `#${e.target.value}`) }}
                    className="h-11 w-24 rounded-control border border-borde-fuerte px-2.5 font-mono text-[14px] font-medium text-texto outline-none focus:border-texto" />
                  {/* El color lo elige el comercio: es dato, no un color del diseño de Velora. */}
                  <span className={cn('rounded-control px-3 py-[9px] text-[13px] font-semibold', tinta)} style={{ background: /^#[0-9A-Fa-f]{6}$/.test(color) ? color : COLOR_FABRICA }}>Reservar</span>
                </span>
              </div>
              <p className="mb-3.5 text-[12.5px] leading-snug text-texto-2">Elegí el que quieras. Si es muy claro, Velora pone el texto de los botones en negro para que se lea.</p>

              <div className="flex flex-wrap gap-2.5 border-t border-borde pt-3.5">
                <Boton principal disabled={!url} onClick={() => void copiar()}>Copiar link</Boton>
                <Boton disabled={!url} onClick={() => void qr()}>Descargar QR</Boton>
                <Boton disabled={!url} onClick={() => { if (url) void openUrl(url) }}>Ver mi página</Boton>
              </div>
            </Tarjeta>
          </div>

          <div data-ayuda="reservas-equipo">
            <Tarjeta titulo="El equipo en tu página" extra={<span className="text-[12.5px] text-texto-2">Foto · mostrar</span>}
              ayuda="Foto cuadrada, de frente. Sin foto se muestra la inicial. Qué servicios hace cada uno se elige en Empleados → Agenda del profesional, o en cada servicio, en «Quién lo hace».">
              {!equipo.length && <p className="border-t border-borde py-3 text-[13px] text-texto-2">Nadie atiende turnos todavía. Se marca en la ficha de cada empleado (Atiende turnos).</p>}
              {equipo.map(m => (
                <div key={m.id} className="flex items-center gap-3 border-t border-borde py-3">
                  {m.fotoUrl
                    ? <img src={m.fotoUrl} alt={m.nombre} className="h-[52px] w-[52px] shrink-0 rounded-pastilla object-cover" />
                    : <div className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-pastilla border-[1.5px] border-dashed border-borde-fuerte bg-superficie-suave text-[18px] font-semibold text-texto-2">{m.nombre.trim().charAt(0).toUpperCase()}</div>}
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <b className="truncate text-[14px]">{m.nombre}</b>
                    <span className="flex min-w-0 items-baseline gap-1 text-[12.5px]">
                      <input defaultValue={m.rolPublico} placeholder="Rol en la página (ej.: Barbero)" maxLength={60} aria-label={`Rol público de ${m.nombre}`}
                        onBlur={e => { if (e.target.value.trim() !== m.rolPublico) void cambiarMiembro(m, { rolPublico: e.target.value }) }}
                        className="min-w-[3ch] max-w-full shrink bg-transparent text-texto-2 outline-none [field-sizing:content] placeholder:text-texto-3 focus:text-texto" />
                      {(() => {
                        // Los servicios reservables online que hace (sin ninguno, no aparece en la web).
                        const n = m.servicios.filter(id => idsReservables.has(id)).length
                        return (
                          <button type="button" onClick={() => useNavigationStore.getState().pedir({ modulo: 'empleados', seccion: 'servicios', id: m.id })}
                            title="Ver los servicios que hace" className={cn('shrink-0 whitespace-nowrap hover:underline', n ? 'text-texto-2' : 'text-alerta')}>
                            · {n ? `hace ${n} servicio${n === 1 ? '' : 's'}` : 'no hace ningún servicio online'}
                          </button>
                        )
                      })()}
                    </span>
                  </span>
                  <Boton className="h-9 px-3" disabled={!!subiendo || !!sinConexion} onClick={() => void subirFoto(m)}>
                    {subiendo === `equipo-${m.id}` ? 'Subiendo…' : m.fotoUrl ? 'Cambiar' : 'Subir foto'}
                  </Boton>
                  <Interruptor activo={m.mostrar} etiqueta={`Mostrar a ${m.nombre} en la web`} onCambiar={v => void cambiarMiembro(m, { mostrar: v })} />
                </div>
              ))}
            </Tarjeta>
          </div>
        </div>

        <Tarjeta titulo="Qué se puede reservar">
          <Fila titulo="Servicios" ayuda={servicios.length
            ? `${juntarNombres(reservables.map(s => s.nombre)) || 'Ninguno'}${soloLocal.length ? ` · ${juntarNombres(soloLocal.map(s => s.nombre))} solo en el local` : ''}`
            : 'Todavía no cargaste servicios (Inventario → Servicios).'}>
            <Boton className="h-9 shrink-0 px-3" disabled={!servicios.length} onClick={() => setElegirServicios(new Set(reservables.map(s => s.id)))}>Elegir</Boton>
          </Fila>
          <Fila titulo="Profesionales" ayuda={visibles.length ? `${juntarNombres(visibles.map(m => m.nombre))}. Se eligen en "El equipo en tu página".` : 'Nadie se muestra en la página.'}>
            <span />
          </Fila>
          <Fila titulo='Elegir "Cualquiera disponible"' ayuda="El sistema asigna el primero libre">
            <Interruptor activo={reglas.cualquiera} etiqueta='Permitir "Cualquiera disponible"' onCambiar={v => regla('cualquiera', v)} />
          </Fila>
          <Fila titulo="Con cuánta anticipación" ayuda="Hasta cuántos días para adelante se puede reservar.">
            {elegir(reglas.anticipacion_dias, v => regla('anticipacion_dias', v), [[7, 'Hasta 7 días antes'], [14, 'Hasta 14 días antes'], [30, 'Hasta 30 días antes'], [60, 'Hasta 60 días antes'], [90, 'Hasta 90 días antes']])}
          </Fila>
          <Fila titulo="Último momento para reservar" ayuda="Cuánto antes del turno se deja de poder reservar.">
            {elegir(reglas.minimo_horas, v => regla('minimo_horas', v), [[0, 'Hasta último momento'], [1, '1 hora antes'], [2, '2 horas antes'], [4, '4 horas antes'], [12, '12 horas antes'], [24, '24 horas antes'], [48, '48 horas antes']])}
          </Fila>
        </Tarjeta>

        <Tarjeta titulo="Seña y cancelación">
          <Fila titulo="Seña" ayuda={conSena.length
            ? `Según cada servicio: ${conSena.slice(0, 3).map(s => `${s.nombre} (${textoSena(s, c => formatearPesos(c))})`).join(', ')}${conSena.length > 3 ? '…' : ''}. Se cambia en la ficha del servicio.`
            : 'Según cada servicio: ninguno pide seña. Se cambia en la ficha del servicio.'}>
            <span />
          </Fila>
          <Fila titulo="Cancelar sin costo" ayuda="Hasta cuándo el cliente puede cancelar o cambiar el turno sin perder la seña.">
            {elegir(reglas.cancelar_horas, v => regla('cancelar_horas', v), [[0, 'Hasta el último momento'], [2, 'Hasta 2 h antes'], [6, 'Hasta 6 h antes'], [12, 'Hasta 12 h antes'], [24, 'Hasta 24 h antes'], [48, 'Hasta 48 h antes'], [72, 'Hasta 72 h antes']])}
          </Fila>
          <Fila titulo="Devolver la seña sola" ayuda="Si cancelan a tiempo, vuelve a su Mercado Pago">
            <Interruptor activo={reglas.devolver_auto} etiqueta="Devolver la seña sola" onCambiar={v => regla('devolver_auto', v)} />
          </Fila>
          <Fila titulo="Tiempo para pagar" ayuda="Cuánto se guarda el horario mientras el cliente paga la seña.">
            {elegir(reglas.minutos_pago, v => regla('minutos_pago', v), [[10, '10 minutos'], [15, '15 minutos'], [20, '20 minutos'], [30, '30 minutos'], [60, '60 minutos']])}
          </Fila>
          <span className="border-t border-borde pt-3 text-[13px] text-texto-2">Feriados y vacaciones: se cargan en Agenda → Bloqueos y no se pueden reservar.</span>
        </Tarjeta>
      </fieldset>

      <div className="flex items-center justify-end gap-3">
        {local?.slug && <span className="text-[12.5px] text-texto-2">{activas ? 'Tu página está publicada.' : 'Tu página no está publicada.'}</span>}
        <Boton principal disabled={bloqueado || guardando || cargando || !!sinConexion} onClick={() => void guardar()}>{guardando ? 'Guardando…' : 'Guardar'}</Boton>
      </div>

      <Dialogo abierto={!!elegirServicios} titulo="Qué servicios se reservan por internet" onCerrar={() => setElegirServicios(null)}
        acciones={<>
          <Boton onClick={() => setElegirServicios(null)}>Cancelar</Boton>
          <Boton principal onClick={() => void (async () => {
            try { await guardarServiciosOnline([...(elegirServicios ?? [])]); await cargarServicios(); setElegirServicios(null); toast.success('Guardado') }
            catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar') }
          })()}>Guardar</Boton>
        </>}>
        <p className="mb-2 text-[13px] text-texto-2">Los que no marques se siguen dando en el local, pero no aparecen en tu página.</p>
        <div className="flex flex-col">
          {servicios.map(s => (
            <label key={s.id} className="flex cursor-pointer items-center gap-3 border-t border-borde py-2.5 first:border-0">
              <input type="checkbox" checked={elegirServicios?.has(s.id) ?? false} className="accent-acento"
                onChange={e => setElegirServicios(prev => { const n = new Set(prev ?? []); if (e.target.checked) n.add(s.id); else n.delete(s.id); return n })} />
              <span className="flex-1">{s.nombre}</span>
              <span className="font-mono text-[12.5px] text-texto-2">{formatearPesos(s.precio)}</span>
            </label>
          ))}
        </div>
      </Dialogo>

      {ajuste && (
        <AjustarImagen tipo={ajuste.tipo} archivo={ajuste.archivo} quien={ajuste.miembro?.nombre}
          actuales={{
            portada: local?.portada_url ?? null, logo: local?.logo_url ?? null, equipo: ajuste.miembro?.fotoUrl ?? visibles[0]?.fotoUrl ?? null,
            nombre: local?.nombre_publico || 'Tu local', color: color || COLOR_FABRICA,
          }}
          onCancelar={() => setAjuste(null)} onGuardar={guardarAjuste} />
      )}
    </div>
  )
}
