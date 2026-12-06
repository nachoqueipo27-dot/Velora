import { useEffect, useState } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import { Copy } from 'lucide-react'
import { Logo } from '../../components/marca/Logo'
import { linkWhatsAppSoporte, useLicenciaStore, validarLicencia, type ContenidoToken } from '../../lib/licencia'
import { PRECIO_MENSUAL, fechaLarga } from '../../lib/vencimiento'
import { formatearPesos } from '../../lib/dinero'
import { BackupDelDueno } from './BackupDelDueno'

// Licencia mensual vencida (47): la pantalla de bloqueo (docs/diseno/Bloqueo.dc.html, adaptada).
// Es lo único que se ve hasta que se registre el pago: cómo transferir, mandar el comprobante,
// "Ya pagué, verificar" y el backup (los datos son del comercio). Velora se fija sola cada 10 minutos
// y, apenas se registra el pago, vuelve a donde estaba (lo que quedó a medio hacer sigue ahí).

/** El WhatsApp de soporte, por si la configuración pública todavía no bajó. */
const WHATSAPP_RESPALDO = '5491173133135'

const reloj = () => new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })
const hoyLargo = () => {
  const t = new Date().toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' })
  return t.charAt(0).toUpperCase() + t.slice(1)
}

const Dato = ({ etiqueta, valor, mono, copiar }: { etiqueta: string; valor: string; mono?: boolean; copiar?: boolean }) => {
  const [copiado, setCopiado] = useState(false)
  return (
    <div className="flex items-center justify-between gap-3 border-t border-borde py-2.5 first:border-t-0">
      <span className="text-[13px] text-texto-2">{etiqueta}</span>
      <span className="flex items-center gap-2">
        <span className={mono ? 'font-mono text-[14px] font-medium' : 'text-[14px] font-medium'}>{valor}</span>
        {copiar && (
          <button type="button" aria-label={`Copiar ${etiqueta.toLowerCase()}`}
            onClick={() => void navigator.clipboard.writeText(valor).then(() => { setCopiado(true); setTimeout(() => setCopiado(false), 1500) }).catch(() => {})}
            className="flex h-7 items-center gap-1 rounded-pastilla border border-borde-fuerte bg-superficie px-2.5 text-[12px] hover:bg-fondo">
            <Copy size={12} aria-hidden="true" />{copiado ? 'Copiado' : 'Copiar'}
          </button>
        )}
      </span>
    </div>
  )
}

export const LicenciaVencida = ({ datos }: { datos: ContenidoToken }) => {
  const config = useLicenciaStore(s => s.config)
  const [hora, setHora] = useState(reloj)
  const [verificando, setVerificando] = useState(false)
  const [aviso, setAviso] = useState<string | null>(null)
  useEffect(() => { const t = setInterval(() => setHora(reloj()), 30_000); return () => clearInterval(t) }, [])

  const concepto = `VELORA ${String(datos.licencia_id).padStart(4, '0')}`
  const precio = formatearPesos(PRECIO_MENSUAL, { sinCentavosSiCero: true })
  const whatsapp = linkWhatsAppSoporte(config.whatsapp_soporte || WHATSAPP_RESPALDO,
    `Hola, soy de ${datos.comercio} (cliente ${concepto}). Te mando el comprobante del pago de la licencia de Velora.`)
  const hayDatosDePago = !!config.alias_pago

  const verificar = async () => {
    setVerificando(true)
    setAviso(null)
    const r = await validarLicencia(true)
    setVerificando(false)
    // 'activa': App vuelve sola a donde estaba ("Licencia renovada hasta…").
    if (r === 'vencida') setAviso('Todavía no figura el pago. Si ya transferiste, mandá el comprobante por WhatsApp: apenas se registre, Velora se desbloquea sola.')
    else if (r === 'sin_conexion') setAviso('No hay conexión a internet. Conectate y probá de nuevo.')
    else if (r === 'error' || r === 'omitida') setAviso('No se pudo verificar. Probá de nuevo en un rato.')
  }

  return (
    <div className="flex min-h-screen flex-col gap-7 overflow-y-auto bg-fondo px-10 py-8 font-sans text-texto">
      <header className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-2"><Logo tamano={22} /><span className="text-[18px] font-semibold">{datos.comercio || 'Velora'}</span></div>
        <div className="text-right">
          <div className="font-mono text-[28px] font-semibold tracking-[-0.02em] tabular-nums">{hora}</div>
          <div className="text-[13px] text-texto-2">{hoyLargo()}</div>
        </div>
      </header>

      <div className="flex flex-1 flex-wrap items-center justify-center gap-8">
        <section className="max-w-[560px] flex-[1_1_460px]">
          <h1 className="m-0 mb-3 text-[26px] font-semibold tracking-[-0.02em]">Tu licencia venció el {datos.vence ? fechaLarga(datos.vence) : '—'}</h1>
          <p className="m-0 text-[15px] leading-normal text-texto-2">
            Velora queda en pausa en todas tus computadoras hasta que se registre el pago. Tus datos están guardados y no se tocaron:
            una venta a medio cobrar quedó en espera y la caja sigue como estaba.
          </p>
          <ol className="mt-5 flex list-none flex-col gap-3 p-0 text-[14.5px]">
            {[
              <>Transferí <b>{precio}</b>{hayDatosDePago ? ' a la cuenta de la derecha' : ''} con el concepto <span className="font-mono font-medium">{concepto}</span>.</>,
              <>Mandá el comprobante por WhatsApp.</>,
              <>Tocá «Ya pagué, verificar». Velora también se fija sola cada 10 minutos y se desbloquea apenas se registra el pago.</>,
            ].map((t, i) => (
              <li key={i} className="flex items-start gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-superficie font-mono text-[13px] font-semibold">{i + 1}</span>
                <span className="pt-0.5 leading-normal">{t}</span>
              </li>
            ))}
          </ol>
        </section>

        <section aria-label="Pagar la licencia" className="flex flex-[0_1_380px] flex-col gap-4 rounded-[20px] border border-borde bg-superficie p-7">
          {hayDatosDePago ? (
            <div>
              <div className="mb-1 font-mono text-etiqueta text-texto-3">DATOS PARA TRANSFERIR</div>
              <Dato etiqueta="Alias" valor={config.alias_pago} mono copiar />
              {config.titular_pago && <Dato etiqueta="A nombre de" valor={config.titular_pago} />}
              <Dato etiqueta="Monto" valor={precio} mono />
              <Dato etiqueta="Concepto" valor={concepto} mono copiar />
            </div>
          ) : (
            <p className="m-0 text-[13.5px] leading-normal text-texto-2">Escribinos por WhatsApp y te pasamos los datos para transferir. Poné <span className="font-mono font-medium text-texto">{concepto}</span> en el concepto.</p>
          )}
          {whatsapp && (
            <button type="button" onClick={() => void openUrl(whatsapp).catch(() => {})}
              className="h-[50px] rounded-pastilla bg-texto text-[15px] font-medium text-superficie hover:opacity-90">Mandar el comprobante por WhatsApp</button>
          )}
          <button type="button" onClick={() => void verificar()} disabled={verificando}
            className="h-[46px] rounded-pastilla border border-borde-fuerte bg-superficie text-[14px] text-texto hover:bg-fondo disabled:opacity-50">
            {verificando ? 'Verificando…' : 'Ya pagué, verificar'}
          </button>
          {aviso && <p role="status" className="m-0 rounded-control bg-acento-suave px-3 py-2.5 text-[13px] leading-normal text-acento-texto">{aviso}</p>}
          <BackupDelDueno textoBoton="Hacer un backup ahora" />
        </section>
      </div>
    </div>
  )
}
