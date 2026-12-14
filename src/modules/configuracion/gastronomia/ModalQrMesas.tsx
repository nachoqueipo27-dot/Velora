import { useEffect, useMemo, useRef, useState } from 'react'
import { FileDown, Printer } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { toast } from '../../../store/toastStore'
import { leerPlano, type MesaPlano, type Plano } from '../../../lib/gastronomia/plano'
import {
  FORMATOS_MESA, NEGRO, TEXTO_MESA, imagenLocal, marcarQrImpresos, pdfQrMesas, porNumero, resumenImpresion, type FormatoMesa,
} from '../../../lib/gastronomia/qrCarta'
import { Boton, Dialogo } from '../../../components/ui/kit'
import { Opcion, Segmentos } from '../catalogo/comunes'
import { QrSvg, type MarcaLocal } from './QrSvg'

// Modal «Imprimir QR de las mesas» (54, CartaOnline.dc.html): elegís el salón, qué mesas, el
// formato (cartel de carpa, sticker u hoja A5) y el color. Sale un PDF en hojas A4 con los carteles
// acomodados y las líneas de corte. Las mesas sin QR (el plano no se publicó todavía) no se pueden
// elegir. Al imprimir o descargar, cada mesa anota cuándo y cómo se imprimió su QR.

type Hecho = '' | 'pdf' | 'imp'

export const ModalQrMesas = ({ marca, salonInicial, mesasIniciales, onCerrar, onImpreso }: {
  marca: MarcaLocal
  salonInicial?: string
  /** Si viene, arranca con solo estas mesas elegidas (Reimprimir este QR). */
  mesasIniciales?: string[]
  onCerrar: () => void
  onImpreso?: () => void
}) => {
  const [plano, setPlano] = useState<Plano | null>(null)
  const [salon, setSalon] = useState(salonInicial ?? '')
  const [elegidas, setElegidas] = useState<Record<string, string[]>>({})
  const [formato, setFormato] = useState<FormatoMesa>('carpa')
  const [deLocal, setDeLocal] = useState<'local' | 'negro'>('local')
  const [hecho, setHecho] = useState<Hecho>('')
  const [trabajando, setTrabajando] = useState(false)
  const reloj = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const logo = useRef<Promise<string | null> | null>(null)
  useEffect(() => () => clearTimeout(reloj.current), [])

  useEffect(() => {
    void leerPlano().then(p => {
      setPlano(p)
      const inicial = salonInicial && p.salones.some(s => s.uid === salonInicial) ? salonInicial
        : mesasIniciales?.length ? p.mesas.find(m => m.uid === mesasIniciales[0])?.salonUid ?? p.salones[0].uid : p.salones[0].uid
      setSalon(inicial)
      // De entrada: todas las que tienen QR (o solo las pedidas).
      const sel: Record<string, string[]> = {}
      for (const s of p.salones) {
        const conQr = p.mesas.filter(m => m.salonUid === s.uid && m.qrUrl)
        sel[s.uid] = (mesasIniciales?.length ? conQr.filter(m => mesasIniciales.includes(m.uid)) : conQr).map(m => m.uid)
      }
      setElegidas(sel)
    }).catch(e => { console.error('plano', e); toast.error('No se pudo leer el plano.') })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps -- solo al abrir

  const mesas = useMemo(() => (plano?.mesas ?? []).filter(m => m.salonUid === salon).sort(porNumero), [plano, salon])
  const sel = elegidas[salon] ?? []
  const elegidasMesas = mesas.filter(m => sel.includes(m.uid) && m.qrUrl)
  const sinQr = mesas.filter(m => !m.qrUrl).length
  const color = deLocal === 'local' ? marca.color : NEGRO
  const muestra: MesaPlano | undefined = elegidasMesas[0] ?? mesas.find(m => m.qrUrl) ?? mesas[0]
  const nombreSalon = plano?.salones.find(s => s.uid === salon)?.nombre ?? ''
  const r = resumenImpresion(elegidasMesas.length, formato)

  const poner = (lista: string[]) => setElegidas(e => ({ ...e, [salon]: lista }))
  const alternar = (m: MesaPlano) => { if (!m.qrUrl) return; poner(sel.includes(m.uid) ? sel.filter(x => x !== m.uid) : [...sel, m.uid]) }

  const salir = async (imprimir: boolean) => {
    if (!elegidasMesas.length) return
    setTrabajando(true)
    try {
      logo.current ??= imagenLocal(marca.logoUrl)
      const ok = await pdfQrMesas({
        mesas: elegidasMesas.map(m => ({ uid: m.uid, numero: m.numero, url: m.qrUrl! })), formato, color, nombre: marca.nombre, logo: await logo.current,
      }, imprimir)
      if (!ok) { if (imprimir) toast.error('No se pudo armar el PDF.'); return }
      await marcarQrImpresos(elegidasMesas.map(m => m.uid), formato)
      setHecho(imprimir ? 'imp' : 'pdf'); clearTimeout(reloj.current); reloj.current = setTimeout(() => setHecho(''), 1800)
      onImpreso?.()
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo armar el PDF.') }
    finally { setTrabajando(false) }
  }

  const vistaPrevia = (m: MesaPlano) => {
    const url = m.qrUrl ?? ''
    if (formato === 'sticker') {
      return (
        <div className="flex h-[230px] w-[230px] flex-col items-center justify-center gap-1.5 rounded-pastilla border border-dashed border-borde-fuerte bg-superficie">
          <b className="text-[17px]" style={{ color }}>Mesa {m.numero}</b>
          {url ? <QrSvg datos={url} lado={120} color={color} etiqueta={`QR de la mesa ${m.numero}`} /> : <span className="h-[120px]" />}
          <span className="text-[11px] text-texto-2">Pedí desde acá</span>
        </div>
      )
    }
    if (formato === 'hoja') {
      return (
        <div className="flex aspect-[148/210] w-[240px] flex-col items-center justify-center gap-2 rounded-[8px] border border-dashed border-borde-fuerte bg-superficie p-4 text-center">
          {marca.logoUrl ? <img src={marca.logoUrl} alt="" className="h-10 w-10 object-contain" /> : <span className="text-[11px] text-texto-2">{marca.nombre}</span>}
          <b className="text-[26px] leading-none" style={{ color }}>Mesa {m.numero}</b>
          <span className="text-[11.5px] text-texto-2">{TEXTO_MESA}</span>
          {url && <QrSvg datos={url} lado={130} color={color} etiqueta={`QR de la mesa ${m.numero}`} />}
        </div>
      )
    }
    return (
      <div className="flex w-[300px] flex-col rounded-[8px] border border-dashed border-borde-fuerte bg-superficie">
        <div className="flex rotate-180 items-center gap-3 p-3 opacity-50">
          <span className="flex flex-1 flex-col gap-0.5"><b className="text-[18px]" style={{ color }}>Mesa {m.numero}</b><span className="text-[10px]">{TEXTO_MESA}</span></span>
          {url && <QrSvg datos={url} lado={70} color={color} etiqueta="" />}
        </div>
        <div className="border-t border-dashed border-borde-fuerte" />
        <div className="flex items-center gap-3 p-3">
          <span className="flex flex-1 flex-col gap-0.5">
            {marca.logoUrl ? <img src={marca.logoUrl} alt="" className="h-6 w-12 object-contain object-left" /> : <span className="text-[10.5px] text-texto-2">{marca.nombre}</span>}
            <b className="text-[20px] leading-tight" style={{ color }}>Mesa {m.numero}</b>
            <span className="text-[10.5px] text-texto-2">{TEXTO_MESA}</span>
          </span>
          {url && <QrSvg datos={url} lado={96} color={color} etiqueta={`QR de la mesa ${m.numero}`} />}
        </div>
      </div>
    )
  }

  return (
    <Dialogo abierto titulo="QR de las mesas" onCerrar={onCerrar} ancho="w-[980px]">
      <p className="mb-4 text-[13px] text-texto-2">Cada mesa tiene su QR y se imprime una sola vez. Reimprimí solo si uno se rompe o se pierde.</p>
      {!plano ? <p className="pb-5 text-[13px] text-texto-2">Cargando…</p> : (
        <div className="grid gap-6 pb-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <div className="flex flex-col items-center justify-center gap-3 rounded-[16px] bg-superficie-suave p-5">
            {muestra ? vistaPrevia(muestra) : <span className="text-[13px] text-texto-2">Este salón no tiene mesas.</span>}
            {muestra && <span className="text-center text-[12.5px] text-texto-2">Vista previa de la mesa {muestra.numero} · cada cartel sale con su número y su QR</span>}
          </div>

          <div className="flex flex-col gap-4">
            {plano.salones.length > 1 && (
              <div className="flex flex-col gap-2">
                <b className="text-[14px]">Salón</b>
                <Segmentos<string> opciones={plano.salones.map(s => [s.uid, `${s.nombre} · ${plano.mesas.filter(m => m.salonUid === s.uid).length}`] as [string, string])} valor={salon} onCambiar={setSalon} />
              </div>
            )}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <b className="text-[14px]">Qué mesas</b>
                <span className="flex gap-1.5">
                  <Boton className="h-8 px-3" onClick={() => poner(mesas.filter(m => m.qrUrl).map(m => m.uid))}>Todas</Boton>
                  <Boton className="h-8 px-3" onClick={() => poner([])}>Ninguna</Boton>
                </span>
              </div>
              <div className="grid grid-cols-6 gap-1.5">
                {mesas.map(m => {
                  const on = sel.includes(m.uid) && !!m.qrUrl
                  return (
                    <button key={m.uid} type="button" aria-pressed={on} aria-label={`Mesa ${m.numero}`} disabled={!m.qrUrl} onClick={() => alternar(m)}
                      title={m.qrUrl ? undefined : 'Guardá el plano con internet para crear su QR'}
                      className={cn('min-h-[42px] rounded-[10px] border font-mono text-[14px] font-semibold disabled:cursor-not-allowed disabled:opacity-35',
                        on ? 'border-texto bg-texto text-superficie' : 'border-borde-fuerte bg-superficie text-texto-3')}>
                      {m.numero}
                    </button>
                  )
                })}
              </div>
              {sinQr > 0 && <span className="text-[12.5px] text-alerta">{sinQr === 1 ? 'Una mesa no tiene' : `${sinQr} mesas no tienen`} QR todavía: guardá el plano con internet para crear su QR.</span>}
            </div>
            <div className="flex flex-col gap-2">
              <b className="text-[14px]">Formato</b>
              {FORMATOS_MESA.map(f => <Opcion key={f.id} activo={formato === f.id} nombre={f.nombre} ejemplo={f.ayuda} onClick={() => setFormato(f.id)} />)}
            </div>
            <div className="flex flex-col gap-2">
              <b className="text-[14px]">Color</b>
              <Segmentos<'local' | 'negro'> opciones={[['local', 'Color del local'], ['negro', 'Negro']]} valor={deLocal} onCambiar={setDeLocal} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-borde pt-3">
              <span className="flex flex-col">
                <b className="text-[14px]">{elegidasMesas.length ? `${r.carteles} · ${nombreSalon.toLowerCase()}` : 'Ninguna mesa elegida'}</b>
                <span className="text-[12.5px] text-texto-2">{elegidasMesas.length ? r.hojas : 'Elegí al menos una mesa'}</span>
              </span>
              <span className="flex gap-2">
                <Boton principal={hecho !== 'pdf'} disabled={!elegidasMesas.length || trabajando} onClick={() => void salir(false)}
                  className={cn(hecho === 'pdf' && 'border border-ok/30 bg-ok-suave text-ok')}><FileDown size={15} aria-hidden="true" />{hecho === 'pdf' ? 'Descargado' : 'Descargar PDF'}</Boton>
                <Boton disabled={!elegidasMesas.length || trabajando} onClick={() => void salir(true)}
                  className={cn(hecho === 'imp' && 'border-ok/30 bg-ok-suave text-ok')}><Printer size={15} aria-hidden="true" />{hecho === 'imp' ? 'Abierto para imprimir' : 'Imprimir'}</Boton>
              </span>
            </div>
          </div>
        </div>
      )}
    </Dialogo>
  )
}
