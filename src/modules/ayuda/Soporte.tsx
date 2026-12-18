import { useEffect, useMemo, useState } from 'react'
import { getVersion } from '@tauri-apps/api/app'
import { join } from '@tauri-apps/api/path'
import { copyFile, writeTextFile } from '@tauri-apps/plugin-fs'
import { openUrl } from '@tauri-apps/plugin-opener'
import { cn } from '../../lib/utils'
import { tokens } from '../../lib/tokens'
import { campo } from '../../components/ui/kit'
import { toast } from '../../store/toastStore'
import { useNegocioStore } from '../../store/negocioStore'
import { datosLicencia, linkWhatsAppSoporte, useLicenciaStore } from '../../lib/licencia'
import { capturarVentana, carpetaVelora, copiarArchivos, mostrarEnCarpeta } from '../../lib/documentos/archivos'
import { armarDiagnostico, licenciaEnmascarada } from '../../lib/ayuda/diagnostico'
import { dondeEstaLaPC, juntarDiagnostico, versionWindows } from './diagnosticoPC'
import { problemasVisibles } from './contenido'
import { useAyudaStore } from './store'
import { borrarSiExiste } from '../../lib/ayuda/soporteArchivos'

// Hablar con soporte (42b, Ayuda.dc.html vista "soporte"). El número es el de Licencia y soporte.
// wa.me no puede adjuntar: la captura y el diagnóstico se guardan en Documentos\Velora\Soporte, se
// copian al portapapeles (se pegan juntos con Ctrl V en el chat) y se abre la carpeta.
// 42d: se guardan recién al tocar «Abrir WhatsApp» o «Copiar el mensaje». La captura de la pantalla
// de antes espera en una carpeta temporal de la app; si se sale sin mandar, se borra.

const motivos = () => [
  ...problemasVisibles().map(p => ({ valor: p.opcion, label: `Algo no anda: ${p.titulo.charAt(0).toLowerCase()}${p.titulo.slice(1)}` })),
  { valor: 'Facturación ARCA', label: 'Facturación ARCA' },
  { valor: 'Cobros y Mercado Pago', label: 'Cobros y Mercado Pago' },
  { valor: 'Una consulta', label: 'Tengo una consulta' },
  { valor: 'Una idea para Velora', label: 'Tengo una idea para Velora' },
]

const marca = () => new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-')

// Cuántas pantallas de Soporte hay montadas (React, en desarrollo, monta y desmonta dos veces).
let montados = 0

export const Soporte = ({ motivoInicial, detalleInicial }: { motivoInicial?: string; detalleInicial?: string }) => {
  const negocio = useNegocioStore(s => s.datos.nombreNegocio)
  const numero = useLicenciaStore(s => s.config.whatsapp_soporte)
  const captura = useAyudaStore(s => s.captura)
  const [motivo, setMotivo] = useState(() => { const l = motivos(); return l.some(m => m.valor === motivoInicial) ? motivoInicial! : l[0].valor })
  const [texto, setTexto] = useState(detalleInicial ?? '')
  const [conCaptura, setConCaptura] = useState(true)
  const [conDiag, setConDiag] = useState(true)
  const [ocupado, setOcupado] = useState(false)
  const [listo, setListo] = useState<string | null>(null)
  const [pc, setPc] = useState<{ version: string; windows: string; donde: string }>({ version: '', windows: '', donde: '' })
  useEffect(() => {
    void (async () => {
      const [version, windows, d] = await Promise.all([getVersion().catch(() => '?'), versionWindows(), dondeEstaLaPC()])
      setPc({ version, windows, donde: [d.pc, d.local].filter(Boolean).join(' · ') })
    })()
  }, [])

  const adjuntos = [conCaptura && 'captura.png', conDiag && 'diagnóstico.txt'].filter(Boolean) as string[]
  const mensaje = useMemo(() => [
    `Hola, soy de ${negocio || 'mi comercio'}.`,
    `Tema: ${motivo}`,
    `Qué pasó: ${texto.trim() || '(contanos qué pasó)'}`,
    '',
    `Velora ${pc.version} · Licencia ${licenciaEnmascarada(datosLicencia()?.clave_final)}`,
    `PC: ${[pc.donde, pc.windows].filter(Boolean).join(' · ')}`,
    ...(adjuntos.length ? [`📎 ${adjuntos.join(' · ')}`] : []),
  ].join('\n'), [negocio, motivo, texto, pc, adjuntos.join()])
  const link = linkWhatsAppSoporte(numero, mensaje)

  // Si se sale de Soporte sin mandar, la captura temporal se borra.
  useEffect(() => {
    montados++
    return () => {
      montados--
      setTimeout(() => {
        const c = useAyudaStore.getState().captura
        if (montados === 0 && c) { useAyudaStore.setState({ captura: null }); void borrarSiExiste(c.ruta) }
      }, 500)
    }
  }, [])

  /** Guarda los adjuntos tildados en Documentos\Velora\Soporte (recién ahora). Devuelve las rutas. */
  const guardarAdjuntos = async (): Promise<string[]> => {
    const carpeta = await carpetaVelora('Soporte')
    const archivos: string[] = []
    if (conCaptura) {
      const r = await join(carpeta, `captura-${marca()}.png`)
      // La de la pantalla donde estaba (si vino del ?); si no, la de ahora.
      if (captura) {
        await copyFile(captura.ruta, r).then(() => archivos.push(r)).catch(e => console.error('captura', e))
        useAyudaStore.setState({ captura: null })
        void borrarSiExiste(captura.ruta)
      } else await capturarVentana(r).then(() => archivos.push(r)).catch(e => console.error('captura', e))
    }
    if (conDiag) {
      const r = await join(carpeta, `diagnostico-${marca()}.txt`)
      await writeTextFile(r, armarDiagnostico(await juntarDiagnostico()))
      archivos.push(r)
    }
    return archivos
  }

  const abrir = async () => {
    setOcupado(true)
    try {
      const archivos = await guardarAdjuntos()
      const copiados = archivos.length ? await copiarArchivos(archivos) : false
      if (archivos.length) await mostrarEnCarpeta(archivos[archivos.length - 1])
      if (link) await openUrl(link)
      setListo(!archivos.length ? null : copiados
        ? 'Pegá los adjuntos con Ctrl V en el chat de soporte y apretá Enviar.'
        : 'Arrastrá los adjuntos desde la carpeta que se abrió al chat de soporte.')
    } catch (e) {
      console.error('soporte', e)
      toast.error('No se pudo preparar el mensaje')
    } finally { setOcupado(false) }
  }

  // Copiar el mensaje: el texto va al portapapeles y los adjuntos quedan en la carpeta (para arrastrarlos).
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(mensaje)
      const archivos = await guardarAdjuntos()
      if (archivos.length) { await mostrarEnCarpeta(archivos[archivos.length - 1]); setListo('Pegá el mensaje en el chat de soporte y arrastrá los adjuntos desde la carpeta que se abrió.') }
      toast.success('Mensaje copiado')
    } catch (e) { console.error('soporte: copiar', e); toast.error('No se pudo copiar') }
  }

  return (
    <div className="flex flex-wrap items-start gap-4">
      <section className="flex flex-[1_1_420px] flex-col gap-4 rounded-[20px] border border-borde bg-superficie px-[26px] py-6">
        <div>
          <h1 className="text-[24px] font-semibold tracking-[-0.02em]">Hablar con soporte</h1>
          <p className="mt-1.5 text-[14px] text-texto-2">Te respondemos por WhatsApp. Lunes a sábado de 9 a 20 h.</p>
        </div>
        <label className="flex flex-col gap-1.5 text-[13px] font-medium">¿Sobre qué es?
          <select value={motivo} onChange={e => setMotivo(e.target.value)} className={cn(campo, 'h-11 text-[14.5px] font-normal')}>
            {motivos().map(m => <option key={m.valor} value={m.valor}>{m.label}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-[13px] font-medium">Contanos qué pasó
          <textarea rows={4} value={texto} onChange={e => setTexto(e.target.value)}
            className="resize-none rounded-control border border-borde-fuerte bg-superficie px-3 py-2.5 text-[14px] font-normal text-texto outline-none focus:border-texto" />
        </label>
        <div className="flex flex-col gap-2 text-[13.5px]">
          <label className="flex cursor-pointer items-center gap-2.5"><input type="checkbox" checked={conCaptura} onChange={e => setConCaptura(e.target.checked)} className="h-4 w-4 accent-[rgb(var(--acento))]" />
            Adjuntar una captura de la pantalla{captura ? ` (${captura.pantalla})` : ''}</label>
          <label className="flex cursor-pointer items-center gap-2.5"><input type="checkbox" checked={conDiag} onChange={e => setConDiag(e.target.checked)} className="h-4 w-4 accent-[rgb(var(--acento))]" />
            Adjuntar el diagnóstico de la PC (no lleva datos de clientes ni ventas)</label>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button type="button" onClick={() => void abrir()} disabled={ocupado || !link}
            className="h-11 rounded-pastilla bg-ok px-5 text-[14px] font-medium text-white disabled:opacity-50">{ocupado ? 'Preparando…' : 'Abrir WhatsApp'}</button>
          <button type="button" onClick={() => void copiar()} className="h-11 rounded-pastilla border border-borde-fuerte bg-superficie px-[18px] text-[14px]">Copiar el mensaje</button>
        </div>
        {!link && <p className="text-[12.5px] text-alerta">Todavía no hay un número de soporte cargado. Copiá el mensaje y mandalo por donde nos escribas siempre.</p>}
        {listo && <p className="rounded-control bg-ok-suave px-3 py-2 text-[13px] text-ok">{listo} Quedaron guardados en Documentos\Velora\Soporte.</p>}
      </section>

      <section aria-label="Así va a llegar el mensaje" className="flex max-w-[460px] flex-[1_1_380px] flex-col gap-2.5">
        <div className="flex flex-col items-end gap-1.5 rounded-[20px] px-[18px] py-[22px]" style={{ background: tokens.whatsapp.fondo }}>
          <div className="max-w-[92%] whitespace-pre-line rounded-[14px] rounded-tr-[4px] px-3.5 py-3 text-[13.5px] leading-normal" style={{ background: tokens.whatsapp.burbuja, color: tokens.whatsapp.texto }}>{mensaje}</div>
          <span className="text-[11px] text-texto-2">{new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}</span>
        </div>
        <span className="text-center text-[12.5px] text-texto-2">Así le va a llegar a soporte. La licencia va con los números del medio ocultos.</span>
      </section>
    </div>
  )
}
