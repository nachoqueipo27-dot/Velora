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
import { CUENTA_BANCO_VACIA, bancoListo, cbuValido, guardarCuentaBanco, useCuentaBanco, type CuentaBanco } from '../../lib/transferenciaBanco'

// Configuración → Conectores (Conectores.dc.html). Mercado Pago y Excel (desde 3.4.0).
// 42d: Conectores se divide en dos ajustes: "Formas de cobro" (Mercado Pago) e "Importar y exportar
// con Excel". 42f: las tiendas online se sacaron de la 4.0 (quedan en el historial de git).

// Excel se carga recién al abrir la pestaña (SheetJS pesa).
const PanelExcel = lazy(() => import('../importar/PanelExcel'))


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
      <section data-ayuda="mp-conexion" className={cn(panel, 'flex flex-col gap-3 p-5')}>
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

/**
 * Segunda opción de transferencia (4.0.4): la cuenta de otro banco al que Velora no se conecta. En el
 * punto de venta aparece como «Transferencia <banco>»: Velora muestra los datos y el cajero confirma.
 */
const OtroBanco = () => {
  const { cuenta, listo, cargar } = useCuentaBanco()
  const ed = useEdicion('configuracion')
  const [form, setForm] = useState<CuentaBanco>(CUENTA_BANCO_VACIA)
  const [ocupado, setOcupado] = useState(false)
  useEffect(() => { if (!listo) void cargar().catch(e => console.error('cuenta de banco', e)) }, [listo, cargar])
  useEffect(() => { setForm(cuenta) }, [cuenta])

  const cbu = form.cbu.replace(/\D/g, '')
  const cambiado = JSON.stringify({ ...form, cbu }) !== JSON.stringify(cuenta)
  const completa = bancoListo({ ...form, cbu })
  const cargada = bancoListo(cuenta)
  const cambiar = (c: Partial<CuentaBanco>) => setForm(f => ({ ...f, ...c }))
  const guardar = async (c: CuentaBanco, mensaje: string) => {
    setOcupado(true)
    try { await guardarCuentaBanco(c); toast.success(mensaje) } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar') } finally { setOcupado(false) }
  }
  const off = 'disabled' in ed

  return (
    <section data-ayuda="transferencia-banco" className={cn(panel, 'flex flex-col gap-3 p-5')}>
      <div className="flex flex-wrap items-center gap-3">
        <span className={cn('h-2.5 w-2.5 rounded-full', cargada ? 'bg-ok' : 'bg-texto-3')} aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block text-seccion font-semibold">{cargada ? `Transferencia ${cuenta.banco}` : 'Sin cuenta de otro banco'}</span>
          <span className="block text-[12px] text-texto-2">
            {cargada ? `${cuenta.alias ? `Alias ${cuenta.alias}` : `CBU ${cuenta.cbu}`} · ${cuenta.titular}` : 'Cargala para ofrecer una segunda opción de transferencia en el punto de venta.'}
          </span>
        </span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-[13px] text-texto-2">Banco o billetera
          <input value={form.banco} onChange={e => cambiar({ banco: e.target.value })} maxLength={40} placeholder="Ej.: Galicia, Brubank" className={campo} disabled={off} />
          <span className="text-[12px] text-texto-3">Al cobrar con «Transferencia», el cajero elige entre Mercado Pago y este nombre.</span>
        </label>
        <label className="flex flex-col gap-1.5 text-[13px] text-texto-2">Titular de la cuenta
          <input value={form.titular} onChange={e => cambiar({ titular: e.target.value })} maxLength={80} placeholder="Ej.: María Gómez" className={campo} disabled={off} />
          <span className="text-[12px] text-texto-3">Como lo ve el cliente al transferir, para que confirme que es la cuenta correcta.</span>
        </label>
        <label className="flex flex-col gap-1.5 text-[13px] text-texto-2">Alias
          <input value={form.alias} onChange={e => cambiar({ alias: e.target.value })} maxLength={60} placeholder="almacen.esquina.galicia" className={cn(campo, 'font-mono')} disabled={off} />
          <span className="text-[12px] text-texto-3">El que el cliente escribe para transferirte. Alcanza con el alias o el CBU.</span>
        </label>
        <label className="flex flex-col gap-1.5 text-[13px] text-texto-2">CBU o CVU
          <input value={form.cbu} onChange={e => cambiar({ cbu: e.target.value })} inputMode="numeric" maxLength={30} placeholder="22 números"
            className={cn(campo, 'font-mono', !cbuValido(cbu) && 'border-error')} disabled={off} />
          <span className={cn('text-[12px]', cbuValido(cbu) ? 'text-texto-3' : 'text-error')}>{cbuValido(cbu) ? 'Opcional si cargaste el alias. Se muestra debajo del alias.' : `Tiene ${cbu.length} números: el CBU o CVU lleva 22.`}</span>
        </label>
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        {cargada && <Boton onClick={() => void guardar(CUENTA_BANCO_VACIA, 'Se quitó la cuenta de otro banco')} disabled={ocupado} {...ed}>Quitar la cuenta</Boton>}
        <Boton principal onClick={() => void guardar({ ...form, cbu }, 'Cuenta de otro banco guardada')} disabled={ocupado || !cambiado || !completa || !cbuValido(cbu)} {...ed}>
          {ocupado ? 'Guardando…' : 'Guardar'}
        </Boton>
      </div>
      <Ayuda>
        Velora no se conecta a este banco: en el punto de venta muestra el alias y el CBU (también en la pantalla del cliente) y el cajero
        confirma que la plata entró mirando la app del banco. Queda como transferencia sin verificar y se revisa en el cierre de caja.
        En Finanzas suma en la cuenta de «Transferencia» (Finanzas → Medios de cobro).
      </Ayuda>
    </section>
  )
}

/** Formas de cobro (42d): Mercado Pago, QR y transferencias verificadas; 4.0.4: la transferencia a otro banco. */
export const FormasDeCobro = () => (
  <div className="flex flex-col gap-4 text-cuerpo text-texto">
    <header>
      <h2 className="text-titulo font-semibold">Mercado Pago</h2>
      <p className="text-[12px] text-texto-3">Cobrar con QR y verificar las transferencias al alias del comercio.</p>
    </header>
    <MercadoPago />
    <header className="mt-2">
      <h2 className="text-titulo font-semibold">Transferencia a otro banco</h2>
      <p className="text-[12px] text-texto-3">Una segunda cuenta para recibir transferencias, de un banco al que Velora no se conecta. El cajero confirma a mano que entró.</p>
    </header>
    <OtroBanco />
  </div>
)

/** Importar y exportar con Excel (42f: era "Ventas online"; las tiendas online se sacaron de la 4.0). */
export const VentasOnline = () => (
  <div className="flex flex-col gap-4 text-cuerpo text-texto">
    <Suspense fallback={null}><PanelExcel /></Suspense>
  </div>
)
