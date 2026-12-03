import { useEffect, useState } from 'react'
import { cn } from '../../lib/utils'
import { useCajaStore } from '../../store/cajaStore'
import { useAtajosStore } from '../../store/atajosStore'
import { useNavigationStore } from '../../store/navigationStore'
import { useMenuSimple } from '../../lib/permisos'
import { useEdicion } from '../../lib/permisos'
import { RegistroCobros } from './RegistroCobros'
import { GastosOperativos } from './GastosOperativos'
import { CierreCaja } from './CierreCaja'
import { CierreMes } from './CierreMes'
import { Historial } from './Historial'
import { ResumenDia } from './components/ResumenDia'
import { Boton } from './ui'
import { pedirApertura, useAperturaStore } from '../../lib/caja/apertura'
import { formatearPesos } from '../../lib/dinero'
import { usePuedoVerDiferencias } from '../../lib/caja/usoDiferencias'
import { AvisoSinVenta } from './components/CobrosSinVenta'

// Caja (Caja.dc.html): encabezado con el estado del día y las acciones, el resumen del día y un
// panel con pestañas: cobros (las ventas del POS se despliegan), gastos, cierres e historial.

type Seccion = 'cobros' | 'gastos' | 'cierre' | 'mes' | 'historial'

const PESTANAS: { id: Seccion; label: string }[] = [
  { id: 'cobros',    label: 'Cobros' },
  { id: 'gastos',    label: 'Gastos' },
  { id: 'cierre',    label: 'Cierre de caja' },
  { id: 'mes',       label: 'Cierre de mes' },
  { id: 'historial', label: 'Historial' },
]

const fechaLarga = () => {
  const s = new Date().toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' })
  return s.charAt(0).toUpperCase() + s.slice(1)
}

const CajaDiaria = () => {
  const { cargarCajaHoy, resumenHoy, diaYaCerrado } = useCajaStore()
  // 42d: con el menú simple es "Mi caja": la caja de esta PC (abrir, cerrar, cobros y gastos de hoy y
  // sus cierres). Sin "Cierre de mes", que suma el local o todos los locales.
  const miCaja = useMenuSimple()
  const pestanas = miCaja ? PESTANAS.filter(t => t.id !== 'mes') : PESTANAS
  const abrirGasto = useAtajosStore(s => s.abrirGasto)
  const ed = useEdicion('caja-diaria')
  const [seccion, setSeccion] = useState<Seccion>('cobros')
  // Cierre ciego: sin "Ver diferencias del cierre" no se ven los totales del día (se sumarían a lo esperado).
  const ve = usePuedoVerDiferencias()

  useEffect(() => { cargarCajaHoy() }, [cargarCajaHoy])
  // Pedidos desde afuera (Ayuda: "Llevarme ahí" y el tour): abrir una pestaña.
  const pedido = useNavigationStore(s => s.pedido)
  useEffect(() => {
    const p = useNavigationStore.getState().tomarPedido('caja-diaria')
    if (p && pestanas.some(t => t.id === p.seccion)) setSeccion(p.seccion as Seccion)
  }, [pedido])
  const { apertura, cargar: cargarApertura } = useAperturaStore()
  useEffect(() => { cargarApertura().catch(e => console.error('apertura', e)) }, [cargarApertura])
  const horaApertura = apertura ? new Date(apertura.abiertaEn).toLocaleTimeString('es-AR', { hour: 'numeric', minute: '2-digit' }) : ''

  const renderContenido = () => {
    switch (seccion) {
      case 'cobros':    return <RegistroCobros />
      case 'gastos':    return <GastosOperativos />
      case 'cierre':    return <CierreCaja />
      case 'mes':       return <CierreMes />
      case 'historial': return <Historial />
    }
  }

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto bg-fondo p-5 text-cuerpo text-texto">
      <header className="flex flex-wrap items-end justify-between gap-4 px-1">
        <p className="text-seccion text-texto-2">
          {fechaLarga()} · {diaYaCerrado ? <span className="text-texto-3">caja cerrada</span>
            : apertura ? <span className="text-ok">Caja abierta desde las {horaApertura} por {apertura.empleadoNombre}<span className="text-texto-2"> · fondo {formatearPesos(apertura.fondoInicial)}</span></span>
            : <span className="text-alerta">caja sin abrir</span>}
        </p>
        <div className="flex flex-wrap gap-2">
          <Boton onClick={abrirGasto} disabled={diaYaCerrado} {...ed} title={diaYaCerrado ? 'La caja de hoy ya está cerrada' : ed.title}>
            Registrar gasto <kbd className="rounded-[4px] bg-superficie-suave px-1.5 font-mono text-[11px] text-texto-2">F4</kbd>
          </Boton>
          {!apertura && !diaYaCerrado
            ? <Boton principal onClick={() => void pedirApertura()} {...ed} data-ayuda="caja-abrir-cerrar">Abrir caja</Boton>
            : <Boton principal onClick={() => setSeccion('cierre')} disabled={diaYaCerrado} data-ayuda="caja-abrir-cerrar">Cerrar caja</Boton>}
        </div>
      </header>

      <AvisoSinVenta />

      {resumenHoy && ve && <ResumenDia resumen={resumenHoy} />}
      {resumenHoy && ve === false && (
        <p className="rounded-tarjeta border border-borde bg-superficie px-4 py-3 text-[13px] text-texto-2">
          Los totales del día los ve el encargado: el cierre de caja es ciego. Abajo están todos los cobros, uno por uno.
        </p>
      )}

      {/* flex-[1_0_auto]: llena lo que queda de la pantalla, pero con muchos cobros crece con ellos y
          scrollea la página. Con flex-1 + overflow-hidden se achicaba al alto libre y cortaba la lista. */}
      <section className="flex min-h-[420px] flex-[1_0_auto] flex-col overflow-hidden rounded-panel border border-borde bg-superficie">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-borde px-[18px] py-3.5">
          <div role="tablist" aria-label="Caja" className="flex flex-wrap gap-1 rounded-[12px] bg-superficie-suave p-1">
            {pestanas.map(p => (
              <button key={p.id} type="button" role="tab" aria-selected={seccion === p.id} onClick={() => setSeccion(p.id)}
                className={cn('h-8 rounded-[9px] px-3.5 text-[13px] transition-colors',
                  seccion === p.id ? 'border border-borde bg-superficie font-medium text-texto' : 'border border-transparent text-texto-2 hover:text-texto')}>
                {p.label}
              </button>
            ))}
          </div>
          {seccion === 'cobros' && resumenHoy && (
            <span className="font-mono text-etiqueta uppercase text-texto-3">
              {resumenHoy.cobros.length} cobro{resumenHoy.cobros.length === 1 ? '' : 's'} · tocá una venta para ver el detalle
            </span>
          )}
        </div>
        <div className="min-h-0 flex-1">{renderContenido()}</div>
      </section>
    </div>
  )
}

export default CajaDiaria
