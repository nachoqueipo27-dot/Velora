import { useEffect, useState } from 'react'
import { getVersion } from '@tauri-apps/api/app'
import { openUrl } from '@tauri-apps/plugin-opener'
import { Info } from 'lucide-react'
import {
  codigoVisible, datosLicencia, desvincularEstaPC, fechaCorta, linkWhatsAppSoporte, obtenerIdEquipo,
  obtenerNombreEquipo, soporteVigente, useLicenciaStore, validarLicencia, vencimientoActual,
} from '../../lib/licencia'
import { PRECIO_MENSUAL, fechaLarga } from '../../lib/vencimiento'
import { listarDispositivos, ultimaListaVista } from '../../lib/dispositivos'
import { formatearPesos } from '../../lib/dinero'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { toast } from '../../store/toastStore'

// Configuración → Licencia y soporte (docs/diseno/Licencia.dc.html). Solo el dueño.
// 47: con el plan mensual, "Vence el …" (o "Vencida"), cuántos dispositivos usa y cómo pagar.

/** Precio del soporte mensual, en centavos. */
const SOPORTE_MENSUAL = 1000000

const Nota = ({ children }: { children: React.ReactNode }) => (
  <div className="flex gap-2 items-start bg-fondo rounded-control px-3 py-2.5 text-[12.5px] leading-relaxed text-texto-2">
    <Info size={14} className="shrink-0 mt-0.5 text-texto-3" aria-hidden="true" />
    <span>{children}</span>
  </div>
)

const Fila = ({ etiqueta, children, mono }: { etiqueta: string; children: React.ReactNode; mono?: boolean }) => (
  <div className="flex justify-between gap-3 py-2.5 border-t border-borde">
    <span className="text-texto-2">{etiqueta}</span>
    <span className={mono ? 'font-mono' : 'font-medium'}>{children}</span>
  </div>
)

const botonSecundario = 'h-[38px] px-4 rounded-pastilla border border-borde-fuerte bg-superficie text-[13px] text-texto hover:bg-fondo disabled:opacity-50'
const ayuda = 'text-[12px] text-texto-3 leading-relaxed'

export const Licencia = () => {
  const soyDueno = useAuthGlobalStore(s => s.usuario?.esAdminGeneral ?? false)
  const estado = useLicenciaStore(s => s.estado)
  const config = useLicenciaStore(s => s.config)
  const abrirActivacion = useLicenciaStore(s => s.setMostrarActivacion)
  const [equipo, setEquipo] = useState({ nombre: '', codigo: '' })
  const [version, setVersion] = useState('')
  const [verificando, setVerificando] = useState(false)
  const [confirmarPase, setConfirmarPase] = useState(false)
  const [pasando, setPasando] = useState(false)
  // 47: cuántos dispositivos usa la licencia (con 1 PC que no sincroniza, esta sola).
  const [usados, setUsados] = useState<number | null>(null)
  const sincroniza = estado?.tipo === 'activa' && estado.datos.plan === 'multilocal'
  useEffect(() => {
    if (!sincroniza) { setUsados(1); return }
    listarDispositivos().then(l => setUsados(l.dispositivos.length))
      .catch(() => ultimaListaVista().then(l => setUsados(l?.dispositivos.length ?? null)).catch(() => setUsados(null)))
  }, [sincroniza])

  useEffect(() => {
    obtenerIdEquipo().then(id => setEquipo(e => ({ ...e, codigo: codigoVisible(id) }))).catch(() => {})
    obtenerNombreEquipo().then(nombre => setEquipo(e => ({ ...e, nombre })))
    getVersion().then(setVersion).catch(() => {})
  }, [])

  if (!soyDueno) {
    return <p className="text-[13px] text-texto-3">Solo el dueño puede ver la licencia.</p>
  }

  const datos = datosLicencia()

  const verificar = async () => {
    setVerificando(true)
    const r = await validarLicencia(true)
    setVerificando(false)
    if (r === 'activa') toast.success(vencimientoActual()?.mensual ? `Licencia verificada: al día hasta el ${fechaLarga(vencimientoActual()!.vence!)}` : 'Licencia verificada: está todo al día')
    else if (r === 'sin_conexion') toast.error('No hay conexión a internet. Probá de nuevo cuando tengas.')
    else if (r === 'error' || r === 'omitida') toast.error('No se pudo verificar. Probá de nuevo en un rato.')
    // 'bloqueada' o 'desvinculada': la app cambia de pantalla sola.
  }

  const pasarAOtraPC = async () => {
    setPasando(true)
    const r = await desvincularEstaPC()
    setPasando(false)
    if (!r.ok) { toast.error(r.mensaje); return }
    // Listo: App muestra la pantalla de Activación.
  }

  const copiar = async (texto: string) => {
    try { await navigator.clipboard.writeText(texto); toast.success('Copiado') } catch { toast.error('No se pudo copiar') }
  }

  const numeroCliente = datos ? String(datos.licencia_id).padStart(4, '0') : null
  const alDia = soporteVigente()
  const venc = vencimientoActual()
  const mensual = !!venc?.mensual
  const precioMensual = formatearPesos(PRECIO_MENSUAL, { sinCentavosSiCero: true })
  const whatsapp = linkWhatsAppSoporte(config.whatsapp_soporte, !datos ? undefined : mensual
    ? `Hola, soy de ${datos.comercio} (cliente VELORA ${numeroCliente}). Te mando el comprobante del pago de la licencia.`
    : `Hola, soy de ${datos.comercio} (licencia …${datos.clave_final}).`)

  return (
    <div className="max-w-5xl flex flex-col gap-4 text-texto">
      <header>
        <div className="font-mono text-etiqueta text-texto-3">CONFIGURACIÓN</div>
        <h2 className="mt-1 text-[22px] font-semibold tracking-tight">Licencia y soporte</h2>
      </header>

      <div className="flex flex-wrap gap-4 items-start">
        {/* Licencia */}
        <section className="flex-[1_1_420px] min-w-0 bg-superficie border border-borde rounded-panel p-5 flex flex-col gap-3.5">
          {datos ? (
            <>
              <div className="flex items-center gap-2.5">
                <span className={`w-2.5 h-2.5 rounded-full ${mensual && venc!.dias !== null && venc!.dias <= 5 ? 'bg-alerta' : 'bg-ok'}`} aria-hidden="true" />
                <h3 className="m-0 text-[17px] font-semibold">{mensual ? 'Plan mensual' : 'Licencia activa'}</h3>
              </div>
              <p className="m-0 text-[14px] text-texto-2 leading-normal">
                {mensual
                  ? `${precioMensual} por mes, con hasta ${datos.max_equipos ?? 4} dispositivos. Cada pago la renueva por 30 días. Funciona sin internet hasta la fecha de vencimiento.`
                  : 'Velora es tuyo para siempre en esta PC. Funciona sin internet y no depende del soporte.'}
              </p>
              <div className="flex flex-col text-[14px]">
                <Fila etiqueta="Comercio">#{numeroCliente} · {datos.comercio}</Fila>
                {mensual && <Fila etiqueta="Vence">{venc!.vencida ? 'Vencida' : venc!.dias === 0 ? 'Hoy' : venc!.vence ? `El ${fechaLarga(venc!.vence)}` : '—'}</Fila>}
                {mensual && <Fila etiqueta="Dispositivos">{usados ?? '—'} de {datos.max_equipos ?? 4}</Fila>}
                <Fila etiqueta="Clave" mono>VLRA-••••-••••-{datos.clave_final}</Fila>
                <Fila etiqueta="PC vinculada" mono>{[equipo.nombre, equipo.codigo].filter(Boolean).join(' · ') || '—'}</Fila>
                <Fila etiqueta="Versión">Velora {version || '—'}</Fila>
              </div>

              <div className="flex flex-col gap-1">
                <button type="button" onClick={verificar} disabled={verificando} className={`${botonSecundario} self-start`}>
                  {verificando ? 'Verificando…' : 'Verificar ahora'}
                </button>
                <p className={ayuda}>{mensual
                  ? 'Consulta si ya se registró tu pago y trae la fecha nueva (necesita internet). Velora también lo hace sola: todos los días cuando faltan 5 días o menos.'
                  : 'Consulta el estado de la licencia y del soporte (necesita internet). Velora ya lo hace sola una vez por semana.'}</p>
              </div>

              <div className="flex flex-col gap-1">
                {!confirmarPase ? (
                  <button type="button" onClick={() => setConfirmarPase(true)} className={`${botonSecundario} self-start`}>
                    Pasar la licencia a otra PC
                  </button>
                ) : (
                  <div className="flex flex-col gap-2 rounded-tarjeta border border-borde-fuerte bg-fondo p-3">
                    <p className="m-0 text-[13px] leading-relaxed">
                      Esta PC deja de tener licencia y Velora te pide la clave para volver a entrar. ¿Seguro? Hacé un backup antes si vas a llevar los datos.
                    </p>
                    <div className="flex gap-2">
                      <button type="button" onClick={pasarAOtraPC} disabled={pasando}
                        className="h-[34px] px-4 rounded-pastilla bg-texto text-superficie text-[13px] font-medium hover:opacity-90 disabled:opacity-50">
                        {pasando ? 'Liberando…' : 'Sí, liberar esta PC'}
                      </button>
                      <button type="button" onClick={() => setConfirmarPase(false)} disabled={pasando} className="h-[34px] px-4 rounded-pastilla text-[13px] hover:bg-superficie">
                        Cancelar
                      </button>
                    </div>
                  </div>
                )}
                <p className={ayuda}>Libera la clave de esta computadora para activarla en otra. Necesita internet.</p>
              </div>

              <Nota>
                Si cambiás o formateás la computadora, pasá la licencia desde acá y activá Velora en la nueva con la misma clave.
                Tus datos no se pasan solos: antes hacé un backup desde Configuración → Backup y restauralo en la nueva.
              </Nota>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2.5">
                <span className="w-2.5 h-2.5 rounded-full bg-alerta" aria-hidden="true" />
                <h3 className="m-0 text-[17px] font-semibold">Licencia sin activar</h3>
              </div>
              <p className="m-0 text-[14px] text-texto-2 leading-normal">
                {estado?.tipo === 'gracia'
                  ? `Quedan ${estado.diasRestantes} ${estado.diasRestantes === 1 ? 'día' : 'días'} para activar Velora en esta PC. Después te va a pedir la clave para entrar (tus datos no se tocan).`
                  : 'Activá Velora con la clave que te enviamos al comprar.'}
              </p>
              <div className="flex flex-col gap-1">
                <button type="button" onClick={() => abrirActivacion(true)}
                  className="self-start h-[38px] px-4 rounded-pastilla bg-texto text-superficie text-[13px] font-medium hover:opacity-90">
                  Activar ahora
                </button>
                <p className={ayuda}>Abre la pantalla para ingresar la clave. Necesita internet solo esa vez.</p>
              </div>
            </>
          )}
        </section>

        {/* Soporte */}
        <section className="flex-[1_1_420px] min-w-0 bg-superficie border border-borde rounded-panel p-5 flex flex-col gap-3.5">
          <div className="flex justify-between items-baseline gap-3 flex-wrap">
            <h3 className="m-0 text-[17px] font-semibold">{mensual ? 'Pago mensual' : 'Soporte'}</h3>
            {datos && mensual && venc!.vence && (
              <span className={`text-[13px] font-medium rounded-pastilla px-2.5 py-1 ${venc!.dias !== null && venc!.dias > 5 ? 'text-ok bg-ok-suave' : 'text-alerta bg-alerta-suave'}`}>
                Al día hasta el {fechaCorta(venc!.vence)}
              </span>
            )}
            {datos && !mensual && (
              <span className={`text-[13px] font-medium rounded-pastilla px-2.5 py-1 ${alDia ? 'text-ok bg-ok-suave' : 'text-alerta bg-alerta-suave'}`}>
                {alDia ? `Al día hasta el ${fechaCorta(datos.soporte_hasta)}` : `Vencido desde el ${fechaCorta(datos.soporte_hasta)}`}
              </span>
            )}
          </div>
          <p className="m-0 text-[14px] text-texto-2 leading-normal">
            {mensual
              ? 'Incluye la atención por WhatsApp y las actualizaciones. Cada pago suma 30 días desde el vencimiento (o desde hoy, si ya venció). Sin pago, desde el día siguiente al vencimiento Velora se bloquea en todas tus computadoras hasta que se registre; tus datos no se tocan.'
              : 'Incluye atención por WhatsApp y las actualizaciones con funciones nuevas. Sin soporte, Velora sigue funcionando igual: solo no se instalan las versiones nuevas.'}
          </p>

          <div className="bg-fondo rounded-tarjeta p-3.5 flex flex-col gap-2 text-[14px]">
            <div className="font-mono text-etiqueta text-texto-3">CÓMO PAGAR · {mensual ? precioMensual : formatearPesos(SOPORTE_MENSUAL)} POR MES</div>
            {config.alias_pago ? (
              <div className="flex justify-between items-center gap-3">
                <span className="text-texto-2">Transferí al alias</span>
                <span className="flex items-center gap-2">
                  <span className="font-mono font-medium">{config.alias_pago}</span>
                  <button type="button" onClick={() => copiar(config.alias_pago)}
                    className="h-[28px] px-3 rounded-pastilla border border-borde-fuerte bg-superficie text-[12px] hover:bg-fondo">
                    Copiar
                  </button>
                </span>
              </div>
            ) : (
              <div className="text-texto-2">Pedile el alias a soporte por WhatsApp.</div>
            )}
            {config.titular_pago && (
              <div className="flex justify-between gap-3">
                <span className="text-texto-2">A nombre de</span>
                <span className="font-medium">{config.titular_pago}</span>
              </div>
            )}
            {numeroCliente && (
              <div className="flex justify-between gap-3">
                <span className="text-texto-2">En el concepto poné</span>
                <span className="font-mono font-medium">VELORA {numeroCliente}</span>
              </div>
            )}
          </div>

          <Nota>
            Poné siempre tu número de cliente en el concepto: así el pago se acredita a tu nombre y la fecha de “al día” se
            actualiza en Velora la próxima vez que haya internet.{mensual ? ' Mandá el comprobante por WhatsApp para que lo registremos más rápido.' : ''}
          </Nota>

          {whatsapp && (
            <button type="button" onClick={() => openUrl(whatsapp).catch(() => toast.error('No se pudo abrir WhatsApp'))}
              className="self-start h-10 px-4 rounded-pastilla bg-texto text-superficie text-[13px] font-medium hover:opacity-90">
              {mensual ? 'Mandar el comprobante por WhatsApp' : 'Escribir a soporte por WhatsApp'}
            </button>
          )}
        </section>
      </div>
    </div>
  )
}
