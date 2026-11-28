import type { ReactNode } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import { Info } from 'lucide-react'
import { linkWhatsAppSoporte, useLicenciaStore } from '../../lib/licencia'
import { Logo } from '../../components/marca/Logo'

// Piezas comunes de las pantallas de licencia (Activación y licencia bloqueada), según
// docs/diseno/Activacion.dc.html: tarjeta centrada sobre el fondo, sin menú ni sesión.

export const PantallaLicencia = ({ children }: { children: ReactNode }) => (
  <div className="min-h-screen overflow-y-auto bg-superficie-suave font-sans text-texto flex items-center justify-center px-5 py-10">
    <section className="w-[480px] max-w-full bg-superficie border border-borde rounded-panel p-8 flex flex-col gap-5">
      <Logo tamano={32} className="self-center" />
      {children}
    </section>
  </div>
)

export const NotaLicencia = ({ children }: { children: ReactNode }) => (
  <div className="flex gap-2 items-start bg-fondo rounded-control px-3 py-2.5 text-[12.5px] leading-relaxed text-texto-2">
    <Info size={14} className="shrink-0 mt-0.5 text-texto-3" aria-hidden="true" />
    <span>{children}</span>
  </div>
)

/** "Escribinos por WhatsApp" con el número de soporte cargado en Supabase (si lo hay). */
export const LinkWhatsApp = ({ texto, mensaje }: { texto: string; mensaje?: string }) => {
  const numero = useLicenciaStore(s => s.config.whatsapp_soporte)
  const link = linkWhatsAppSoporte(numero, mensaje)
  if (!link) return <span>{texto}</span>
  return (
    <button type="button" onClick={() => openUrl(link).catch(() => {})}
      className="underline underline-offset-2 text-texto font-medium hover:text-acento-texto">
      {texto}
    </button>
  )
}
