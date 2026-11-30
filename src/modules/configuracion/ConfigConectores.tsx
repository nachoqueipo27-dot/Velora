import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Info, Link2, MapPin, Unlink } from 'lucide-react'
import { cn } from '../../lib/utils'
import { toast } from '../../store/toastStore'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { useEdicion } from '../../lib/permisos'
import { soporteVigente } from '../../lib/licencia'
import {
  ErrorMP, PROVINCIAS_MP, conectarMP, desconectarMP, direccionCompleta, guardarSucursalMP, leerDireccionMP,
  parsearDireccion, useMPStore, type DireccionMP,
} from '../../lib/mercadopago'
import { useNegocioStore } from '../../store/negocioStore'
import { Boton, Dialogo, campo, panel } from '../../components/ui/kit'
import { leerConectores } from '../../lib/conectores/datos'
import { ConectorTienda } from './conectores/ConectorTienda'

// Configuración → Conectores (Conectores.dc.html). Mercado Pago y Excel (desde 3.4.0); Tiendanube y
// Mercado Libre (42, ConectorVista.dc.html y ConectoresCarga.dc.html).
// 42d: Conectores se divide en dos ajustes: "Formas de cobro" (Mercado Pago) y "Ventas online"
// (Tiendanube, Mercado Libre y Excel). Cada conector funciona igual que antes.

// Excel se carga recién al abrir la pestaña (SheetJS pesa).
const PanelExcel = lazy(() => import('../importar/PanelExcel'))

type Pestana = 'tiendanube' | 'meli' | 'excel'
const PESTANAS: { id: Pestana; label: string }[] = [
  { id: 'tiendanube', label: 'Tiendanube' }, { id: 'meli', label: 'Mercado Libre' }, { id: 'excel', label: 'Excel' },
]

const Ayuda = ({ children }: { children: ReactNode }) => (
  <div className="flex items-start gap-2 rounded-control bg-superficie-suave px-3 py-2.5 text-[12.5px] leading-normal text-texto-2">
    <Info size={14} className="mt-0.5 shrink-0 text-texto-3" aria-hidden="true" /><span>{children}</span>
  </div>
)

const fecha = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' }) : '')
const textoDireccion = (d: DireccionMP) => `${d.calle} ${d.numero}, ${d.localidad}, ${d.provincia}`

/**
 * Sucursal de Mercado Pago con la dirección real del local (desde 3.2.0). Al conectar se usa la de
 * Datos del negocio; si falta o Mercado Pago la rechaza, se pide acá (con los valores que acepte).
 */
const SucursalMP = ({ fresca, ed }: { fresca: boolean; ed: ReturnType<typeof useEdicion> }) => {
  const cuenta = useMPStore(s => s.cuenta)
  const negocio = useNegocioStore(s => s.datos)
  const [guardada, setGuardada] = useState<DireccionMP | null>(null)
  const [form, setForm] = useState<DireccionMP | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [opciones, setOpciones] = useState<{ campo: 'localidad' | 'provincia'; valores: string[] } | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const intentado = useRef(false)

  useEffect(() => { leerDireccionMP().then(setGuardada).catch(() => setGuardada(null)) }, [cuenta.sucursal])

  const guardar = useCallback(async (d: DireccionMP, auto = false) => {
    setOcupado(true); setError(null)
    try {
      await guardarSucursalMP(d, negocio.nombreNegocio)
      setGuardada(d); setForm(null); setOpciones(null)
      toast.success(auto ? 'Sucursal de Mercado Pago creada con la dirección de Datos del negocio' : 'Dirección de la sucursal guardada en Mercado Pago')
    } catch (e) {
      setForm(d)
      if (e instanceof ErrorMP && e.codigo === 'direccion_rechazada') {
        const campo = e.datos.campo === 'provincia' ? 'provincia' : 'localidad'
        const valores = Array.isArray(e.datos.opciones) ? (e.datos.opciones as string[]) : []
        setOpciones(valores.length ? { campo, valores } : null)
        setError(valores.length
          ? `Mercado Pago no acepta «${campo === 'provincia' ? d.provincia : d.localidad}» como ${campo}. Elegí ${campo === 'provincia' ? 'la provincia' : 'el barrio o la localidad'} de la lista.`
          : e.message)
      } else setError(e instanceof Error ? e.message : 'No se pudo guardar la dirección')
    } finally { setOcupado(false) }
  }, [negocio.nombreNegocio])

  // Recién conectada y sin sucursal: primero con la dirección de Datos del negocio.
  useEffect(() => {
    if (!fresca || !cuenta.conectada || cuenta.sucursal || intentado.current || 'disabled' in ed) return
    intentado.current = true
    const d = parsearDireccion(negocio.direccion ?? '')
    if (direccionCompleta(d)) void guardar(d, true)
    else setForm(d)
  }, [fresca, cuenta.conectada, cuenta.sucursal, negocio.direccion, guardar, ed])

  const abrir = () => { setError(null); setOpciones(null); setForm(guardada ?? parsearDireccion(negocio.direccion ?? '')) }
  const cambiar = (c: Partial<DireccionMP>) => setForm(f => (f ? { ...f, ...c } : f))
  const pide = fresca && !cuenta.sucursal

  return (
    <div className="flex flex-col gap-3 border-t border-borde pt-3 text-[13px]">
      <div className="flex flex-wrap items-center gap-3">
        <MapPin size={15} className="shrink-0 text-texto-3" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block font-medium">Sucursal del QR</span>
          <span className="block text-texto-2">
            {pide ? 'Falta la dirección del local.' : guardada ? textoDireccion(guardada) : 'Creada con una dirección de referencia (San Nicolás, CABA): cargá la del local.'}
          </span>
        </span>
        {!pide && !form && <Boton onClick={abrir} {...ed}>Actualizar la dirección de la sucursal</Boton>}
      </div>
      {form && (
        <div className="flex flex-col gap-3 rounded-tarjeta border border-borde p-4">
          <div className="grid gap-3 sm:grid-cols-[1fr_110px]">
            <label className="flex flex-col gap-1.5 text-texto-2">Calle
              <input value={form.calle} onChange={e => cambiar({ calle: e.target.value })} maxLength={80} placeholder="Av. Corrientes" className={campo} />
            </label>
            <label className="flex flex-col gap-1.5 text-texto-2">Número
              <input value={form.numero} onChange={e => cambiar({ numero: e.target.value.replace(/[^0-9A-Za-z]/g, '') })} maxLength={10} placeholder="1234" className={cn(campo, 'font-mono')} />
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-texto-2">Provincia
              <select value={form.provincia} onChange={e => cambiar({ provincia: e.target.value })} className={campo}>
                <option value="">Elegí la provincia</option>
                {(opciones?.campo === 'provincia' ? opciones.valores : PROVINCIAS_MP).map(p => <option key={p} value={p}>{p === 'Capital Federal' ? 'Capital Federal (CABA)' : p}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-texto-2">{form.provincia === 'Capital Federal' ? 'Barrio' : 'Localidad'}
              {opciones?.campo === 'localidad' ? (
                <select value={opciones.valores.includes(form.localidad) ? form.localidad : ''} onChange={e => cambiar({ localidad: e.target.value })} className={campo}>
                  <option value="">Elegí de la lista de Mercado Pago</option>
                  {opciones.valores.map(v => <option key={v} value={v}>{v}</option>)}
                </select>
              ) : (
                <input value={form.localidad} onChange={e => cambiar({ localidad: e.target.value })} maxLength={80} placeholder={form.provincia === 'Capital Federal' ? 'San Nicolás' : 'Escobar'} className={campo} />
              )}
            </label>
          </div>
          {error && <p role="alert" className="text-error">{error}</p>}
          <div className="flex justify-end gap-2">
            {!pide && <Boton onClick={() => setForm(null)} disabled={ocupado}>Cancelar</Boton>}
            <Boton principal onClick={() => void guardar(form)} disabled={ocupado || !direccionCompleta(form)} {...ed}>{ocupado ? 'Guardando…' : 'Guardar en Mercado Pago'}</Boton>
          </div>
        </div>
      )}
      <Ayuda>
        Mercado Pago necesita la dirección del local para crear la caja del QR (la usa para los impuestos). Al conectar, Velora toma la de
        Configuración → Datos del negocio; si falta o Mercado Pago no la acepta, cargala acá. En CABA va el barrio (por ejemplo, San Nicolás o Palermo).
      </Ayuda>
    </div>
  )
}

const MercadoPago = () => {
  const { cuenta, cargar, actualizar, guardarTitular } = useMPStore()
  // true cuando la cuenta se leyó de Supabase en esta pantalla (no solo lo guardado en la PC).
  const [fresca, setFresca] = useState(false)
  const ed = useEdicion('configuracion')
  const soyDueno = useAuthGlobalStore(s => s.usuario?.esAdminGeneral ?? false)
  const [esperando, setEsperando] = useState(false)
  const [alias, setAlias] = useState('')
  const [titular, setTitular] = useState('')
  const [desconectar, setDesconectar] = useState(false)
  const espera = useRef<ReturnType<typeof setInterval> | null>(null)
  const soporte = soporteVigente()

  useEffect(() => {
    void cargar().then(() => actualizar().then(() => setFresca(true)).catch(() => { /* sin internet: queda lo guardado */ }))
    return () => { if (espera.current) clearInterval(espera.current) }
  }, [cargar, actualizar])
  useEffect(() => { setAlias(cuenta.alias ?? '') }, [cuenta.alias])
  useEffect(() => { setTitular(cuenta.titular ?? '') }, [cuenta.titular])

  const conectar = async () => {
    try {
      await conectarMP()
      setEsperando(true)
      // Después de autorizar en el navegador, Velora consulta hasta que quede conectada (5 min).
      let vueltas = 0
      espera.current = setInterval(() => {
        vueltas++
        actualizar().then(c => {
          if (c.conectada || vueltas > 100) { clearInterval(espera.current!); setEsperando(false); if (c.conectada) { setFresca(true); toast.success('Mercado Pago conectado') } }
        }).catch(() => {})
      }, 3000)
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo conectar') }
  }

  const guardarAlias = async () => {
    if (!alias.trim() || alias.trim() === (cuenta.alias ?? '')) return
    try { await actualizar(alias.trim()); toast.success('Alias guardado') } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar') }
  }

  const grabarTitular = async () => {
    if (!titular.trim() || titular.trim() === (cuenta.titular ?? '')) return
    try { await guardarTitular(titular); toast.success('Titular guardado') } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar') }
  }

  if (!soporte) {
    return <Ayuda>Mercado Pago funciona con el soporte al día. Renovalo en Configuración → Licencia y soporte para conectar tu cuenta.</Ayuda>
  }

  return (
    <div className="flex flex-col gap-4">
      <section className={cn(panel, 'flex flex-col gap-3 p-5')}>
        {cuenta.conectada ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="h-2.5 w-2.5 rounded-full bg-ok" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-seccion font-semibold">Conectado a {cuenta.nickname ?? cuenta.email ?? 'tu cuenta'}</span>
              <span className="block text-[12px] text-texto-2">{cuenta.alias ? `Alias ${cuenta.alias} · ` : ''}conectado el {fecha(cuenta.conectadoEn)}</span>
            </span>
            {soyDueno && <Boton onClick={() => setDesconectar(true)} {...ed}><Unlink size={14} />Desconectar</Boton>}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <span className="h-2.5 w-2.5 rounded-full bg-texto-3" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-seccion font-semibold">Mercado Pago sin conectar</span>
              <span className="block text-[12px] text-texto-2">{esperando ? 'Autorizá en el navegador; Velora se entera sola cuando termines…' : 'Conectá la cuenta de Mercado Pago del comercio.'}</span>
            </span>
            {soyDueno && <Boton principal onClick={() => void conectar()} disabled={esperando} {...ed}><Link2 size={14} />{esperando ? 'Esperando…' : 'Conectar Mercado Pago'}</Boton>}
          </div>
        )}
        <Ayuda>
          Se abre Mercado Pago en el navegador para que autorices a Velora con la cuenta del comercio. Velora nunca toca el dinero ni guarda
          tu contraseña: solo crea los QR por el monto de cada venta y revisa las transferencias que entran. {!soyDueno && 'Solo el dueño puede conectar o desconectar.'}
        </Ayuda>
      </section>

      {cuenta.conectada && (
        <section className={cn(panel, 'flex flex-col gap-3 p-5')}>
          {!cuenta.alias && (
            <div role="alert" className="rounded-tarjeta border border-alerta/30 bg-alerta-suave px-4 py-3 text-[13px]">
              <span className="font-medium">Falta el alias (obligatorio para cobrar por transferencia)</span>
              <span className="text-texto-2"> · Mercado Pago no lo informó. Escribilo abajo: hasta que lo guardes, «Transferencia» se registra a mano, sin verificar.</span>
            </div>
          )}
          {cuenta.alias && !cuenta.titular && (
            <div role="alert" className="rounded-tarjeta border border-alerta/30 bg-alerta-suave px-4 py-3 text-[13px]">
              <span className="font-medium">Falta el titular de la cuenta (obligatorio para cobrar por transferencia)</span>
              <span className="text-texto-2"> · Hasta que lo guardes, «Transferencia» se registra a mano, sin verificar.</span>
            </div>
          )}
          <label className="flex flex-col gap-1.5 text-[13px] text-texto-2">Alias para transferencias{!cuenta.alias && ' *'}
            <span className="flex gap-2">
              <input value={alias} onChange={e => setAlias(e.target.value)} onBlur={() => { if (cuenta.alias) void guardarAlias() }} placeholder="almacen.esquina.mp" maxLength={60}
                className={cn(campo, 'flex-1 font-mono', !cuenta.alias && 'border-alerta')} disabled={'disabled' in ed} />
              {!cuenta.alias && <Boton principal onClick={() => void guardarAlias()} disabled={!alias.trim()} {...ed}>Guardar alias</Boton>}
            </span>
          </label>
          <Ayuda>
            Es el que Velora muestra cuando el cliente paga por transferencia. Lo ves en la app de Mercado Pago → Tu dinero → Tu CVU y alias.
            Velora espera la transferencia que entre después de tocar «Transferencia», controla el monto y la usa una sola vez. Nunca se acepta una captura.
          </Ayuda>
          <label className="flex flex-col gap-1.5 text-[13px] text-texto-2">Titular de la cuenta (como aparece al transferir){!cuenta.titular && ' *'}
            <span className="flex gap-2">
              <input value={titular} onChange={e => setTitular(e.target.value)} onBlur={() => { if (cuenta.titular) void grabarTitular() }} placeholder="Ej.: María Gómez" maxLength={80}
                className={cn(campo, 'flex-1', !cuenta.titular && 'border-alerta')} disabled={'disabled' in ed} />
              {!cuenta.titular && <Boton principal onClick={() => void grabarTitular()} disabled={!titular.trim()} {...ed}>Guardar titular</Boton>}
            </span>
          </label>
          <Ayuda>
            Es el nombre que el cliente ve en su app cuando escribe el alias (puede ser una persona aunque el negocio tenga otro nombre).
            Velora lo muestra en la pantalla del cliente y en la del cajero, para que el cliente confirme que transfiere a la cuenta correcta.
          </Ayuda>
          <SucursalMP fresca={fresca} ed={ed} />
          <div className="flex flex-col gap-1 border-t border-borde pt-3 text-[13px]">
            <span className="font-medium">Cobrar con QR desde el punto de venta</span>
            <span className="text-texto-2">Al elegir «QR Mercado Pago», Velora muestra un QR por el monto exacto: el cliente lo paga con Mercado Pago o con la app de cualquier banco, y la venta se cierra sola cuando el pago entra.</span>
          </div>
          <div className="flex flex-col gap-1 border-t border-borde pt-3 text-[13px]">
            <span className="font-medium">Cruzar Mercado Pago en el cierre de caja</span>
            <span className="text-texto-2">En el cierre ciego, lo esperado de Mercado Pago sale de los cobros verificados (QR y transferencias al alias), aparte de las transferencias cargadas a mano.</span>
          </div>
        </section>
      )}

      <Dialogo abierto={desconectar} titulo="Desconectar Mercado Pago" onCerrar={() => setDesconectar(false)} ancho="w-[400px]"
        acciones={<>
          <Boton onClick={() => setDesconectar(false)}>Cancelar</Boton>
          <Boton peligro onClick={() => void desconectarMP().then(() => { setDesconectar(false); toast.success('Mercado Pago desconectado') }).catch(e => toast.error(e instanceof Error ? e.message : 'No se pudo'))}>Desconectar</Boton>
        </>}>
        <p className="pb-1 text-[13px] text-texto-2">Se dejan de poder cobrar QR y transferencias verificadas. Los cobros ya registrados quedan como están.</p>
      </Dialogo>
    </div>
  )
}

/** Formas de cobro (42d): Mercado Pago, QR y transferencias verificadas. */
export const FormasDeCobro = () => (
  <div className="flex flex-col gap-4 text-cuerpo text-texto">
    <header>
      <h2 className="text-titulo font-semibold">Mercado Pago</h2>
      <p className="text-[12px] text-texto-3">Cobrar con QR y verificar las transferencias al alias del comercio.</p>
    </header>
    <MercadoPago />
  </div>
)

/** Ventas online (42d): Tiendanube, Mercado Libre y Excel. */
export const VentasOnline = () => {
  const [p, setP] = useState<Pestana>('tiendanube')
  // 42: el punto de cada pestaña (verde: conectado y sincronizando).
  const [activos, setActivos] = useState<Set<string>>(new Set())
  const leerActivos = useCallback(() => { void leerConectores().then(cs => setActivos(new Set(cs.filter(c => c.estado === 'activo').map(c => c.tipo)))) }, [])
  useEffect(() => { leerActivos() }, [leerActivos, p])
  const punto = (id: Pestana) => id === 'excel' ? 'bg-texto-3'
    : activos.has(id === 'tiendanube' ? 'tiendanube' : 'mercadolibre') ? 'bg-ok' : 'bg-borde-fuerte'
  return (
    <div className="flex flex-col gap-4 text-cuerpo text-texto">
      <header>
        <h2 className="text-titulo font-semibold">Tiendas online y Excel</h2>
        <p className="text-[12px] text-texto-3">El stock y las ventas de Tiendanube y Mercado Libre, y la importación con Excel.</p>
      </header>
      <div role="tablist" aria-label="Ventas online" className="flex flex-wrap gap-1 self-start rounded-[12px] bg-superficie-suave p-1">
        {PESTANAS.map(t => (
          <button key={t.id} type="button" role="tab" aria-selected={p === t.id} onClick={() => setP(t.id)}
            className={cn('flex h-8 items-center gap-2 rounded-[9px] px-3.5 text-[13px]', p === t.id ? 'border border-borde bg-superficie font-medium text-texto' : 'border border-transparent text-texto-2 hover:text-texto')}>
            <span className={cn('h-2 w-2 rounded-full', punto(t.id))} aria-hidden="true" />
            {t.label}
          </button>
        ))}
      </div>
      {p === 'excel' ? <Suspense fallback={null}><PanelExcel /></Suspense>
        : <ConectorTienda key={p} tipo={p === 'tiendanube' ? 'tiendanube' : 'mercadolibre'} />}
    </div>
  )
}
