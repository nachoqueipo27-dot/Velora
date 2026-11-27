import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Info, Link2, Unlink } from 'lucide-react'
import { cn } from '../../lib/utils'
import { toast } from '../../store/toastStore'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { useEdicion } from '../../lib/permisos'
import { soporteVigente } from '../../lib/licencia'
import { conectarMP, desconectarMP, useMPStore } from '../../lib/mercadopago'
import { Boton, Dialogo, Pastilla, campo, panel } from '../../components/ui/kit'

// Configuración → Conectores (Conectores.dc.html). Por ahora se activa Mercado Pago; Tiendanube,
// Mercado Libre y Excel siguen "Próximamente".

type Pestana = 'mp' | 'tiendanube' | 'meli' | 'excel'
const PESTANAS: { id: Pestana; label: string }[] = [
  { id: 'mp', label: 'Mercado Pago' }, { id: 'tiendanube', label: 'Tiendanube' }, { id: 'meli', label: 'Mercado Libre' }, { id: 'excel', label: 'Excel' },
]

const Ayuda = ({ children }: { children: ReactNode }) => (
  <div className="flex items-start gap-2 rounded-control bg-superficie-suave px-3 py-2.5 text-[12.5px] leading-normal text-texto-2">
    <Info size={14} className="mt-0.5 shrink-0 text-texto-3" aria-hidden="true" /><span>{children}</span>
  </div>
)

const fecha = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' }) : '')

const MercadoPago = () => {
  const { cuenta, cargar, actualizar } = useMPStore()
  const ed = useEdicion('configuracion')
  const soyDueno = useAuthGlobalStore(s => s.usuario?.esAdminGeneral ?? false)
  const [esperando, setEsperando] = useState(false)
  const [alias, setAlias] = useState('')
  const [desconectar, setDesconectar] = useState(false)
  const espera = useRef<ReturnType<typeof setInterval> | null>(null)
  const soporte = soporteVigente()

  useEffect(() => {
    void cargar().then(() => actualizar().catch(() => { /* sin internet: queda lo guardado */ }))
    return () => { if (espera.current) clearInterval(espera.current) }
  }, [cargar, actualizar])
  useEffect(() => { setAlias(cuenta.alias ?? '') }, [cuenta.alias])

  const conectar = async () => {
    try {
      await conectarMP()
      setEsperando(true)
      // Después de autorizar en el navegador, Velora consulta hasta que quede conectada (5 min).
      let vueltas = 0
      espera.current = setInterval(() => {
        vueltas++
        actualizar().then(c => {
          if (c.conectada || vueltas > 100) { clearInterval(espera.current!); setEsperando(false); if (c.conectada) toast.success('Mercado Pago conectado') }
        }).catch(() => {})
      }, 3000)
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo conectar') }
  }

  const guardarAlias = async () => {
    if (alias.trim() === (cuenta.alias ?? '')) return
    try { await actualizar(alias.trim()); toast.success('Alias guardado') } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar') }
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
          <label className="flex flex-col gap-1.5 text-[13px] text-texto-2">Alias para transferencias
            <input value={alias} onChange={e => setAlias(e.target.value)} onBlur={() => void guardarAlias()} placeholder="almacen.esquina.mp" maxLength={60} className={cn(campo, 'font-mono')} disabled={'disabled' in ed} />
          </label>
          <Ayuda>
            Es el que Velora muestra cuando el cliente paga por transferencia. Lo ves en la app de Mercado Pago → Tu dinero → Tu CVU y alias.
            Velora espera la transferencia que entre después de tocar «Transferencia», controla el monto y la usa una sola vez. Nunca se acepta una captura.
          </Ayuda>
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

export const ConfigConectores = () => {
  const [p, setP] = useState<Pestana>('mp')
  return (
    <div className="flex flex-col gap-4 text-cuerpo text-texto">
      <header>
        <h2 className="text-titulo font-semibold">Conectores</h2>
        <p className="text-[12px] text-texto-3">Todo lo que Velora conecta con otros servicios.</p>
      </header>
      <div role="tablist" aria-label="Conectores" className="flex flex-wrap gap-1 self-start rounded-[12px] bg-superficie-suave p-1">
        {PESTANAS.map(t => (
          <button key={t.id} type="button" role="tab" aria-selected={p === t.id} onClick={() => setP(t.id)}
            className={cn('h-8 rounded-[9px] px-3.5 text-[13px]', p === t.id ? 'border border-borde bg-superficie font-medium text-texto' : 'border border-transparent text-texto-2 hover:text-texto')}>
            {t.label}
          </button>
        ))}
      </div>
      {p === 'mp' ? <MercadoPago /> : (
        <section className={cn(panel, 'flex items-center justify-between gap-3 p-5')}>
          <span className="text-[13px] text-texto-2">{PESTANAS.find(t => t.id === p)?.label}: llega en una próxima versión.</span>
          <Pastilla>Próximamente</Pastilla>
        </section>
      )}
    </div>
  )
}
