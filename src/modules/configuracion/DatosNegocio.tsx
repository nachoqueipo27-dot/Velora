import { useState } from 'react'
import { AlertTriangle, Check, RotateCcw, Save } from 'lucide-react'
import { useOnboardingStore } from '../../store/onboardingStore'
import { HORARIO_POR_DEFECTO, useNegocioStore, type HorarioLocal } from '../../store/negocioStore'
import { useSessionStore } from '../../store/sessionStore'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { toast } from '../../store/toastStore'
import { esClaveDelDueno } from '../../db/acceso'
import { ImagenCropper } from '../inventario/components/ImagenCropper'
import { registrarActividad } from '../../lib/registrarActividad'
import { realizarBackup } from '../../lib/backup'
import { getDb } from '../../db'
import { exigirEditar } from '../../lib/permisos'
import { cn } from '../../lib/utils'
import { problemaLinkResenas } from '../../lib/ticket/resenas'
import { Boton, Dialogo, campo, etiqueta, panel } from '../../components/ui/kit'

const TABLAS = [
  'clientes', 'log_comunicaciones', 'productos_codigos', 'items_ingreso_stock', 'ingresos_stock', 'items_recepcion', 'recepciones', 'roles', 'permisos', 'empleados', 'horarios_fijos', 'turnos',
  'asignacion_turnos', 'fichajes', 'horas_extras', 'ausencias', 'categorias', 'productos',
  'conjunto_componentes', 'movimientos_stock', 'proveedores', 'ordenes_compra', 'items_orden_compra',
  'historial_precios', 'listas_precios_snapshot', 'presupuestos', 'items_presupuesto', 'etiquetas_ot',
  'plantillas_ot', 'ordenes_trabajo', 'ot_etiquetas', 'ot_notas', 'garantias', 'citas', 'ventas_pos',
  'items_venta_pos', 'cobros_caja', 'gastos_operativos', 'cierres_caja', 'cierres_mes', 'devoluciones',
  'items_devolucion', 'historial_actividad', 'backups', 'configuracion_ticket', 'configuracion_pdf',
  'motivos_cancelacion', 'tipos_cambio', 'configuracion',
  'lotes', 'adjuntos', 'movimientos_fin', 'medios_pago', 'cuentas', 'cobros_deuda', 'por_cobrar', 'pagos_proveedor', 'por_pagar',
  'avisos_ignorados', 'saldo_clientes', 'cambios_pendientes', 'ventas_en_espera', 'permisos_accion', 'cupones',
  'importaciones_items', 'importaciones',
]

// Lunes primero, como la Agenda.
const DIAS: { n: number; label: string }[] = [
  { n: 1, label: 'Lun' }, { n: 2, label: 'Mar' }, { n: 3, label: 'Mié' }, { n: 4, label: 'Jue' },
  { n: 5, label: 'Vie' }, { n: 6, label: 'Sáb' }, { n: 0, label: 'Dom' },
]

const Ayuda = ({ children }: { children: React.ReactNode }) => <span className="text-[12px] text-texto-3">{children}</span>

export const DatosNegocio = () => {
  const { updateData, resetOnboarding, relanzarOnboarding } = useOnboardingStore()
  const { datos, guardar: guardarNegocio } = useNegocioStore()
  const dueno = useAuthGlobalStore(s => s.usuario?.esAdminGeneral ? s.usuario : null)
  const { cerrarSesion } = useSessionStore()
  const [form, setForm] = useState({
    nombreNegocio: datos.nombreNegocio, rubro: datos.rubro, direccion: datos.direccion,
    telefono: datos.telefono, email: datos.email,
  })
  const [logo, setLogo] = useState<string | null>(datos.logo)
  const [horario, setHorario] = useState<HorarioLocal>(datos.horario ?? HORARIO_POR_DEFECTO)
  const [linkResenas, setLinkResenas] = useState(datos.linkResenas ?? '')
  const problemaLink = problemaLinkResenas(linkResenas)
  const [guardado, setGuardado] = useState(false)
  const [resetOpen, setResetOpen] = useState(false)
  const [confirmTexto, setConfirmTexto] = useState('')
  const [reseteando, setReseteando] = useState(false)
  // Resetear y volver a correr la configuración inicial: solo el dueño, con su contraseña.
  const [relanzarOpen, setRelanzarOpen] = useState(false)
  const [clave, setClave] = useState('')
  const [errorClave, setErrorClave] = useState<string | undefined>()

  const set = (k: keyof typeof form, v: string) => setForm(f => ({ ...f, [k]: v }))
  const horarioInvalido = horario.hasta <= horario.desde

  const guardar = async () => {
    exigirEditar('configuracion')
    if (horarioInvalido) { toast.error('El horario tiene que cerrar después de abrir.'); return }
    if (problemaLink) { toast.error(problemaLink); return }
    await guardarNegocio({ ...form, logo, horario, linkResenas: linkResenas.trim() })
    await registrarActividad({ modulo: 'Configuración', accion: 'Editó datos del negocio' })
    setGuardado(true); setTimeout(() => setGuardado(false), 2200)
  }

  const claveCorrecta = async () => {
    const ok = await esClaveDelDueno(dueno?.dni ?? null, clave)
    setErrorClave(ok ? undefined : 'Contraseña incorrecta')
    return ok
  }

  const relanzar = async () => {
    if (!dueno || !(await claveCorrecta())) return
    await registrarActividad({ modulo: 'Configuración', accion: 'Volvió a correr la configuración inicial' })
    // El onboarding arranca con los datos actuales de la base (al terminar se vuelven a guardar ahí).
    updateData({ ...datos, funcionesHabilitadas: datos.funcionesHabilitadas ?? undefined })
    relanzarOnboarding(dueno)
  }

  const ejecutarReset = async () => {
    exigirEditar('configuracion')
    if (confirmTexto !== 'RESETEAR' || !dueno) return
    setReseteando(true)
    try {
      if (!(await claveCorrecta())) { setReseteando(false); return }
      const db = await getDb()
      for (const t of TABLAS) {
        try { await db.execute(`DROP TABLE IF EXISTS ${t}`) } catch (e) { console.warn('drop', t, e) }
      }
      resetOnboarding()
      relanzarOnboarding(dueno)
      cerrarSesion()
      window.location.reload()
    } catch (e) {
      console.error('reset', e)
      setReseteando(false)
    }
  }

  const dato = (k: keyof typeof form, label: string, ayuda: string, extra?: string) => (
    <label className={cn(etiqueta, extra)}>{label}
      <input value={form[k]} onChange={e => set(k, e.target.value)} className={campo} />
      <Ayuda>{ayuda}</Ayuda>
    </label>
  )

  return (
    <div className="flex max-w-2xl flex-col gap-5 text-cuerpo text-texto">
      <header>
        <h2 className="text-titulo font-semibold">Datos del negocio</h2>
        <p className="text-[12px] text-texto-3">Aparecen en PDFs, tickets y documentos.</p>
      </header>

      <div className="grid gap-3.5 sm:grid-cols-2">
        {dato('nombreNegocio', 'Nombre del negocio', 'Encabeza los tickets, presupuestos y PDFs.')}
        {dato('rubro', 'Rubro', 'A qué se dedica el comercio.')}
        {dato('direccion', 'Dirección', 'Sale en los documentos que se imprimen.')}
        {dato('telefono', 'Teléfono', 'Para que los clientes te contacten desde un PDF.')}
        {dato('email', 'Email', 'Opcional. Sale en los documentos.', 'sm:col-span-2')}
      </div>

      <div className={etiqueta}>Logo
        <ImagenCropper value={logo} onChange={setLogo} />
        <Ayuda>Aparece arriba de los PDFs y tickets.</Ayuda>
      </div>

      {/* Horario del local: la Agenda lo usa para la vista semana */}
      <section className={cn(panel, 'flex flex-col gap-3 p-4')}>
        <span className="text-seccion font-semibold">Horario del local</span>
        <div className={etiqueta}>Días que abre
          <div className="flex flex-wrap gap-1.5">
            {DIAS.map(d => {
              const on = horario.dias.includes(d.n)
              return (
                <button key={d.n} type="button" aria-pressed={on}
                  onClick={() => setHorario(h => ({ ...h, dias: on ? h.dias.filter(x => x !== d.n) : [...h.dias, d.n] }))}
                  className={cn('h-9 w-12 rounded-pastilla border text-[13px] transition-colors',
                    on ? 'border-texto bg-texto font-medium text-superficie' : 'border-borde-fuerte bg-superficie text-texto-2 hover:bg-superficie-suave')}>
                  {d.label}
                </button>
              )
            })}
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          <label className={etiqueta}>Abre
            <input type="time" value={horario.desde} onChange={e => setHorario(h => ({ ...h, desde: e.target.value }))} className={cn(campo, 'w-32 font-mono')} />
          </label>
          <label className={etiqueta}>Cierra
            <input type="time" value={horario.hasta} onChange={e => setHorario(h => ({ ...h, hasta: e.target.value }))}
              className={cn(campo, 'w-32 font-mono', horarioInvalido && 'border-error')} />
          </label>
        </div>
        <Ayuda>La Agenda muestra en la semana solo estos días y estas horas. Si hay una cita fuera del horario, se agrega ese día o una hora de margen.</Ayuda>
      </section>

      {/* Link de Google para reseñas: el QR al pie del ticket (Configuración → Ticket). */}
      <section className={cn(panel, 'flex flex-col gap-3 p-4')}>
        <span className="text-seccion font-semibold">Link de Google para reseñas</span>
        <label className={etiqueta}>Link
          <input value={linkResenas} onChange={e => setLinkResenas(e.target.value)} placeholder="https://g.page/r/…/review" className={cn(campo, 'font-mono', problemaLink && 'border-error')} />
          {problemaLink && <span className="text-[12px] text-error">{problemaLink}</span>}
        </label>
        <ol className="ml-4 list-decimal space-y-1 text-[12.5px] text-texto-2">
          <li>Entrá a Google con la cuenta del negocio y buscá el nombre de tu comercio (o abrí tu Perfil de Empresa).</li>
          <li>Tocá <span className="font-medium text-texto">Pedir reseñas</span> y copiá el link que aparece (empieza con <span className="font-mono">g.page/r/</span>).</li>
          <li>Pegalo acá y guardá. También sirve el link de tu negocio en Google Maps (<span className="font-mono">maps.app.goo.gl/…</span> o <span className="font-mono">google.com/maps/…</span>).</li>
        </ol>
        <Ayuda>Con el link cargado podés prender el «QR para reseña en Google» en Configuración → Ticket: se imprime al pie para que el cliente te deje su opinión.</Ayuda>
      </section>

      <div>
        <Boton principal onClick={() => void guardar()}>{guardado ? <><Check size={15} />Guardado</> : <><Save size={15} />Guardar cambios</>}</Boton>
      </div>

      {dueno && <>
        {/* Volver a correr el onboarding, sin borrar nada */}
        <section className={cn(panel, 'mt-2 flex flex-col gap-3 p-4')}>
          <span className="text-seccion font-semibold">Configuración inicial</span>
          <p className="text-[13px] text-texto-2">Vuelve a mostrar los pasos del primer uso (negocio, tu cuenta, preferencias y funciones). No borra ningún dato.</p>
          <Boton className="self-start" onClick={() => { setClave(''); setErrorClave(undefined); setRelanzarOpen(true) }}><RotateCcw size={15} />Volver a correrla</Boton>
        </section>

        <Dialogo abierto={relanzarOpen} titulo="Volver a correr la configuración inicial" onCerrar={() => setRelanzarOpen(false)} ancho="w-[400px]"
          acciones={<><Boton onClick={() => setRelanzarOpen(false)}>Cancelar</Boton><Boton principal onClick={() => void relanzar()} disabled={clave === ''}>Continuar</Boton></>}>
          <label className={cn(etiqueta, 'pb-1')}>Tu contraseña
            <input type="password" value={clave} autoFocus onChange={e => { setClave(e.target.value); setErrorClave(undefined) }} className={cn(campo, errorClave && 'border-error')} />
            {errorClave ? <span className="text-[12px] text-error">{errorClave}</span> : <Ayuda>Solo el dueño puede hacerlo.</Ayuda>}
          </label>
        </Dialogo>

        {/* Zona de peligro */}
        <section className="mt-2 flex flex-col gap-3 rounded-panel border border-error/40 bg-error/5 p-4">
          <div className="flex items-center gap-2 text-error">
            <AlertTriangle size={16} aria-hidden="true" /><span className="font-mono text-etiqueta uppercase">Zona de peligro</span>
          </div>
          <p className="text-[13px] text-texto-2">Resetear Velora elimina todos los datos (clientes, productos, OTs, ventas, caja, configuración) y vuelve al onboarding inicial.</p>
          <Boton peligro className="self-start" onClick={() => { setConfirmTexto(''); setClave(''); setErrorClave(undefined); setResetOpen(true) }}>Resetear Velora</Boton>
        </section>

        <Dialogo abierto={resetOpen} titulo="Resetear Velora" onCerrar={() => setResetOpen(false)} ancho="w-[480px]"
          acciones={<>
            <Boton onClick={() => setResetOpen(false)} disabled={reseteando}>Cancelar</Boton>
            <Boton peligro onClick={() => void ejecutarReset()} disabled={confirmTexto !== 'RESETEAR' || clave === '' || reseteando}>{reseteando ? 'Reseteando…' : 'Resetear todo'}</Boton>
          </>}>
          <div className="flex flex-col gap-3 pb-1">
            <p className="text-[13px] text-texto-2">Se eliminará de forma permanente:</p>
            <ul className="list-disc space-y-0.5 pl-5 text-[12px] text-texto-3">
              <li>Clientes, empleados y proveedores</li>
              <li>Inventario y movimientos de stock</li>
              <li>Presupuestos, OTs, ventas y devoluciones</li>
              <li>Caja, cierres e historial de actividad</li>
              <li>Toda la configuración del sistema</li>
            </ul>
            <Boton className="h-8 self-start px-3" onClick={() => void realizarBackup('manual')}>Hacer backup antes de resetear</Boton>
            <label className={etiqueta}><span className="text-error">Escribí <b>RESETEAR</b> para confirmar</span>
              <input value={confirmTexto} onChange={e => setConfirmTexto(e.target.value)} placeholder="RESETEAR" className={cn(campo, 'font-mono focus:border-error')} />
            </label>
            <label className={etiqueta}>Tu contraseña
              <input type="password" value={clave} onChange={e => { setClave(e.target.value); setErrorClave(undefined) }} className={cn(campo, errorClave && 'border-error')} />
              {errorClave ? <span className="text-[12px] text-error">{errorClave}</span> : <Ayuda>Solo el dueño puede resetear Velora.</Ayuda>}
            </label>
          </div>
        </Dialogo>
      </>}
    </div>
  )
}
