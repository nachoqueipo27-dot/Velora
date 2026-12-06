import { useEffect, useState } from 'react'
import {
  activarLicencia, actualizarConfigPublica, claveCompleta, codigoVisible, formatearClave, obtenerIdEquipo,
  type LocalLicencia, type MotivoActivar,
} from '../../lib/licencia'
import { ElegirLocal } from './ElegirLocal'
import { AvisoSincronizar, VincularDispositivo } from './VincularDispositivo'
import { listarDispositivos, type ListaDispositivos } from '../../lib/dispositivos'
import { BackupDelDueno } from './BackupDelDueno'
import { LinkWhatsApp, NotaLicencia, PantallaLicencia } from './PantallaLicencia'

// Pantalla de Activación (docs/diseno/Activacion.dc.html). Va antes del login y del onboarding.

const SUBTITULO: Record<MotivoActivar, string> = {
  'nueva': 'Ingresá la clave que te enviamos por WhatsApp o email al comprar.',
  'gracia-vencida': 'Pasaron los 30 días para activar Velora en esta PC. Tus datos están intactos: ingresá tu clave para seguir.',
  'otra-pc': 'Esta copia de Velora estaba activada en otra computadora. Ingresá tu clave para activarla en esta PC.',
  'desvinculada': 'Esta PC ya no está vinculada a tu licencia. Ingresá la clave para activarla de nuevo.',
}

interface Props {
  motivo: MotivoActivar
  /** La instalación ya tiene datos: se ofrece el backup del dueño. */
  hayDatos: boolean
  /** Abierta desde la barra de los 30 días: se puede volver sin activar. */
  onVolver?: () => void
}

export const Activacion = ({ motivo, hayDatos, onVolver }: Props) => {
  const [clave, setClave] = useState('')
  const [codigoPC, setCodigoPC] = useState<string | null>(null)
  const [copiado, setCopiado] = useState(false)
  const [activando, setActivando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Multi-local: después de activar se elige el local de esta PC.
  const [elegirLocal, setElegirLocal] = useState<{ locales: LocalLicencia[]; localId: string | null; alias: string | null } | null>(null)
  // 46: si la licencia ya tiene otros dispositivos (y esta PC está vacía), se vincula en vez del onboarding.
  const [vincular, setVincular] = useState<ListaDispositivos | null>(null)
  // 47: plan mensual con 1 PC que suma otra: primero se acepta sincronizar.
  const [aceptarSync, setAceptarSync] = useState<{ otros: number } | null>(null)

  useEffect(() => {
    obtenerIdEquipo().then(id => setCodigoPC(codigoVisible(id))).catch(() => setCodigoPC(null))
    // Para el link de WhatsApp de soporte. Sin internet no pasa nada.
    actualizarConfigPublica().catch(() => {})
  }, [])

  const escribir = (valor: string) => {
    const f = formatearClave(valor)
    setClave(f === 'VLRA' ? '' : f)
    setError(null)
  }

  const copiar = async () => {
    if (!codigoPC) return
    try { await navigator.clipboard.writeText(codigoPC); setCopiado(true); setTimeout(() => setCopiado(false), 1500) } catch { /* sin portapapeles */ }
  }

  const activar = async (e: React.FormEvent) => {
    e.preventDefault()
    if (activando) return
    setActivando(true)
    setError(null)
    const r = await activarLicencia(clave)
    // Si salió bien, App pasa sola a la pantalla siguiente (multi-local: antes, el local).
    if (!r.ok) { setError(r.mensaje); setActivando(false); return }
    if (!r.multilocal) { if (r.aceptarSync) setAceptarSync(r.aceptarSync); return }
    // 46: PC nueva (sin datos) y la licencia ya tiene otros dispositivos → Vincular (3 pasos). Si ya
    // tenía local (reinstalación) o sin internet para leer la lista, el paso de siempre.
    if (!hayDatos && !r.localId) {
      const lista = await listarDispositivos().catch(() => null)
      if (lista && lista.dispositivos.some(d => !d.es_esta)) { setVincular(lista); return }
    }
    setElegirLocal({ locales: r.locales, localId: r.localId, alias: r.alias })
  }

  if (aceptarSync) {
    return <AvisoSincronizar otros={aceptarSync.otros}
      onCancelado={() => { setAceptarSync(null); setActivando(false) }}
      onAceptado={() => void (async () => {
        const lista = await listarDispositivos().catch(() => null)
        setAceptarSync(null)
        if (!hayDatos && lista && lista.dispositivos.some(d => !d.es_esta)) setVincular(lista)
        else setElegirLocal({ locales: lista?.locales ?? [], localId: null, alias: null })
      })()} />
  }
  if (vincular && elegirLocal === null) {
    return <VincularDispositivo lista={vincular} onSinOtros={() => setElegirLocal({ locales: vincular.locales, localId: null, alias: null })} />
  }
  if (elegirLocal) return <ElegirLocal {...elegirLocal} />

  return (
    <PantallaLicencia>
      <div>
        <h1 className="m-0 text-[26px] font-semibold tracking-tight">Activá tu licencia</h1>
        <p className="mt-1.5 text-[14px] text-texto-2 leading-normal">{SUBTITULO[motivo]}</p>
      </div>

      <form onSubmit={activar} className="flex flex-col gap-5">
        <label className="flex flex-col gap-1.5 text-[13px] text-texto-2">Clave de licencia
          <input
            value={clave}
            onChange={e => escribir(e.target.value)}
            placeholder="VLRA-XXXX-XXXX-XXXX"
            autoFocus
            spellCheck={false}
            autoComplete="off"
            aria-invalid={error ? true : undefined}
            className="h-[52px] rounded-tarjeta border-2 border-texto bg-superficie px-4 font-mono text-[18px] tracking-[0.06em] text-texto outline-none placeholder:text-texto-3"
          />
        </label>

        <div className="bg-fondo rounded-tarjeta p-3.5 flex justify-between items-center gap-3">
          <div>
            <div className="font-mono text-etiqueta text-texto-3">CÓDIGO DE ESTA PC</div>
            <div className="font-mono text-[15px] mt-1">{codigoPC ?? '—'}</div>
          </div>
          <button type="button" onClick={copiar} disabled={!codigoPC}
            className="h-[34px] px-3.5 rounded-pastilla border border-borde-fuerte bg-superficie text-[13px] text-texto hover:bg-fondo disabled:opacity-50">
            {copiado ? 'Copiado' : 'Copiar'}
          </button>
        </div>

        <NotaLicencia>
          Necesitás internet solo para activar. La clave queda atada a esta computadora y después Velora funciona sin
          conexión. Si soporte te pide el código de esta PC, es el de arriba.
        </NotaLicencia>

        {error && (
          <p role="alert" className="m-0 rounded-control bg-acento-suave px-3 py-2.5 text-[13px] leading-relaxed text-error">{error}</p>
        )}

        <button type="submit" disabled={activando || !claveCompleta(clave)}
          className="h-[50px] rounded-pastilla bg-texto text-superficie text-[15px] font-medium transition-opacity duration-150 hover:opacity-90 disabled:opacity-40">
          {activando ? 'Activando…' : 'Activar'}
        </button>
      </form>

      <p className="m-0 text-[13px] text-texto-2 text-center">
        ¿No tenés clave? <LinkWhatsApp texto="Escribinos por WhatsApp" mensaje="Hola, quiero una clave de licencia de Velora." />
      </p>

      {onVolver && (
        <button type="button" onClick={onVolver} className="self-center text-[13px] text-texto-2 hover:text-texto">
          Volver a Velora
        </button>
      )}
      {hayDatos && !onVolver && <BackupDelDueno />}
    </PantallaLicencia>
  )
}
