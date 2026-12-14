import { useEffect, useRef, useState } from 'react'
import { Copy, Download, FileDown, Printer } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { toast } from '../../../store/toastStore'
import {
  FORMATOS_GENERAL, NEGRO, TEXTO_GENERAL, guardarPng, imagenLocal, pdfQrGeneral, pngQrGeneral, type FormatoGeneral,
} from '../../../lib/gastronomia/qrCarta'
import { Boton, Dialogo, campo } from '../../../components/ui/kit'
import { Opcion, Segmentos } from '../catalogo/comunes'
import { QrSvg, type MarcaLocal } from './QrSvg'

// Modal «QR general de la carta» (54, CartaOnline.dc.html): para la vidriera, el mostrador, el
// delivery y redes. Formato (solo el QR, cartel A5 o historia de Instagram), color (el del local o
// negro) y el texto de arriba. Sale en PNG (2000 px; historia 1080 × 1920), PDF A5, impreso o el link.

type Hecho = '' | 'png' | 'pdf' | 'imp' | 'link'

export const ModalQrGeneral = ({ url, marca, onCerrar }: { url: string; marca: MarcaLocal; onCerrar: () => void }) => {
  const [formato, setFormato] = useState<FormatoGeneral>('cartel')
  const [deLocal, setDeLocal] = useState<'local' | 'negro'>('local')
  const [texto, setTexto] = useState(TEXTO_GENERAL)
  const [hecho, setHecho] = useState<Hecho>('')
  const [trabajando, setTrabajando] = useState(false)
  const logo = useRef<Promise<string | null> | null>(null)
  const reloj = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(reloj.current), [])

  const color = deLocal === 'local' ? marca.color : NEGRO
  const sitio = url.replace(/^https?:\/\//, '')
  const marcar = (h: Hecho) => { setHecho(h); clearTimeout(reloj.current); reloj.current = setTimeout(() => setHecho(''), 1800) }
  const datos = async () => {
    logo.current ??= imagenLocal(marca.logoUrl)
    return { url, nombre: marca.nombre, texto: texto.trim() || TEXTO_GENERAL, color, logo: await logo.current, formato }
  }
  const correr = async (h: Hecho, f: () => Promise<boolean>) => {
    setTrabajando(true)
    try { if (await f()) marcar(h) } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo armar el QR.') } finally { setTrabajando(false) }
  }
  const png = () => correr('png', async () => guardarPng(await pngQrGeneral(await datos()), `QR carta ${marca.nombre}${formato === 'historia' ? ' historia' : ''}`))
  const pdf = (imprimir: boolean) => correr(imprimir ? 'imp' : 'pdf', async () => {
    const ok = await pdfQrGeneral(await datos(), imprimir)
    if (!ok) toast.error('No se pudo armar el PDF.')
    return ok
  })
  const copiar = () => correr('link', async () => { await navigator.clipboard.writeText(url); return true })

  const boton = (h: Hecho) => cn(hecho === h && 'border border-ok/30 bg-ok-suave text-ok')

  return (
    <Dialogo abierto titulo="QR general de la carta" onCerrar={onCerrar} ancho="w-[900px]">
      <p className="mb-4 text-[13px] text-texto-2">Para la vidriera, el mostrador, el delivery y redes. Abre la carta para mirar y pedir para llevar. No sirve para pedir desde una mesa.</p>
      <div className="grid gap-6 pb-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="flex min-h-[440px] items-center justify-center rounded-[16px] bg-superficie-suave p-5">
          {formato === 'solo' && <QrSvg datos={url} lado={260} color={color} etiqueta="QR de la carta" />}
          {formato === 'cartel' && (
            <div className="flex aspect-[148/210] w-[290px] flex-col items-center justify-center gap-2 rounded-[10px] bg-superficie p-5 text-center shadow">
              {marca.logoUrl && <img src={marca.logoUrl} alt="" className="h-12 w-12 object-contain" />}
              <b className="text-[18px] leading-tight">{marca.nombre}</b>
              <span className="text-[12.5px] text-texto-2">{texto || TEXTO_GENERAL}</span>
              <QrSvg datos={url} lado={150} color={color} etiqueta="QR de la carta" />
              <span className="break-all text-[10.5px] text-texto-2">{sitio}</span>
            </div>
          )}
          {formato === 'historia' && (
            <div className="flex aspect-[9/16] w-[230px] flex-col items-center justify-center gap-2 rounded-[14px] p-5 text-center text-superficie shadow" style={{ background: color }}>
              {marca.logoUrl && <img src={marca.logoUrl} alt="" className="h-10 w-10 object-contain" />}
              <b className="text-[16px] leading-tight">{marca.nombre}</b>
              <span className="text-[12px] opacity-90">{texto || TEXTO_GENERAL}</span>
              <span className="rounded-[10px] bg-superficie p-2"><QrSvg datos={url} lado={120} color={NEGRO} etiqueta="QR de la carta" /></span>
              <span className="break-all text-[10px] opacity-90">{sitio}</span>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <b className="text-[14px]">Formato</b>
            {FORMATOS_GENERAL.map(f => <Opcion key={f.id} activo={formato === f.id} nombre={f.nombre} ejemplo={f.ayuda} onClick={() => setFormato(f.id)} />)}
          </div>
          <div className="flex flex-col gap-2">
            <b className="text-[14px]">Color del QR</b>
            <Segmentos<'local' | 'negro'> opciones={[['local', 'Color del local'], ['negro', 'Negro']]} valor={deLocal} onCambiar={setDeLocal} />
            <span className="text-[12.5px] text-texto-2">Negro se lee mejor en impresoras viejas o con poca luz.</span>
          </div>
          {formato !== 'solo' && (
            <label className="flex flex-col gap-1.5">
              <b className="text-[14px]">Texto arriba del QR</b>
              <input value={texto} onChange={e => setTexto(e.target.value)} maxLength={60} className={campo} />
            </label>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Boton principal={hecho !== 'png'} disabled={trabajando} onClick={() => void png()} className={boton('png')}><Download size={15} aria-hidden="true" />{hecho === 'png' ? 'Descargado' : 'Descargar PNG'}</Boton>
            <Boton disabled={trabajando} onClick={() => void pdf(false)} className={boton('pdf')}><FileDown size={15} aria-hidden="true" />{hecho === 'pdf' ? 'Descargado' : 'Descargar PDF'}</Boton>
            <Boton disabled={trabajando} onClick={() => void pdf(true)} className={boton('imp')}><Printer size={15} aria-hidden="true" />{hecho === 'imp' ? 'Abierto para imprimir' : 'Imprimir'}</Boton>
            <Boton disabled={trabajando} onClick={() => void copiar()} className={boton('link')}><Copy size={15} aria-hidden="true" />{hecho === 'link' ? 'Copiado' : 'Copiar link'}</Boton>
          </div>
          <span className="text-[12.5px] text-texto-2">El PNG sale en alta calidad (2000 px). El PDF sale en A5, listo para imprimir. Este QR no cambia nunca: lo podés imprimir una sola vez.</span>
        </div>
      </div>
    </Dialogo>
  )
}
