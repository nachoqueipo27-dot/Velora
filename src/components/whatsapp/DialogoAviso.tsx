import { useEffect, useState, type ReactNode } from 'react'
import { MessageCircle } from 'lucide-react'
import { abrirWhatsApp, linkWhatsApp, mostrarTelefono, normalizarTelefono } from '../../lib/whatsapp'
import { textoMensaje, textoParaEnviar, type Mensaje } from '../../lib/whatsapp/mensajes'
import { DEF, useConfigAvisosStore } from '../../lib/whatsapp/plantillas'
import { registrarAviso } from '../../lib/whatsapp/registro'
import { toast } from '../../store/toastStore'
import { Boton, Dialogo, campo } from '../ui/kit'
import { TelefonoInvalido, corregirCliente, corregirProveedor } from './TelefonoInvalido'

/**
 * Un aviso por WhatsApp desde su pantalla (39): a quién va, el texto de la plantilla (se puede
 * cambiar solo para este envío) y "Abrir WhatsApp". Al abrirlo queda registrado (y en la ficha
 * del cliente). Con un teléfono que no sirve: Corregir o Elegir contacto en WhatsApp.
 */
export const DialogoAviso = ({ abierto, cargar, onCerrar, onEnviado, extra, antesDeAbrir, armarTexto }: {
  abierto: boolean
  cargar: () => Promise<Mensaje | null>
  onCerrar: () => void
  /** Después de abrir WhatsApp y registrar el envío. */
  onEnviado?: () => void
  /** Algo más debajo del texto (ej. el aviso del PDF del presupuesto). */
  extra?: ReactNode
  /** Antes de abrir WhatsApp (ej. guardar el PDF en Descargas). */
  antesDeAbrir?: () => Promise<void>
  /** 39b: otro texto a partir del de la plantilla (ej. la confirmación del turno con el link de la seña). */
  armarTexto?: (plantilla: string, m: Mensaje) => string
}) => {
  const cfg = useConfigAvisosStore(s => s.cfg)
  const cargarCfg = useConfigAvisosStore(s => s.cargar)
  const listo = useConfigAvisosStore(s => s.listo)
  const [m, setM] = useState<Mensaje | null>(null)
  const [texto, setTexto] = useState('')
  const [cargando, setCargando] = useState(false)
  const [abriendo, setAbriendo] = useState(false)

  useEffect(() => {
    if (!abierto) { setM(null); return }
    let vivo = true
    setCargando(true)
    void (async () => {
      try {
        const c = listo ? cfg : await cargarCfg()
        const r = await cargar()
        if (!vivo) return
        setM(r)
        setTexto(r ? (armarTexto ? armarTexto(textoMensaje(r, c), r) : textoMensaje(r, c)) : '')
      } catch (e) {
        console.error('aviso por WhatsApp', e)
        if (vivo) toast.error('No se pudo preparar el mensaje')
      } finally { if (vivo) setCargando(false) }
    })()
    return () => { vivo = false }
  }, [abierto]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!abierto) return null
  const numero = m ? normalizarTelefono(m.telefono) : null
  const link = m ? linkWhatsApp(m.telefono, texto) : null

  const registrar = async () => {
    if (!m) return
    try { await registrarAviso(m, 'enviado', texto) } catch (e) { console.error('aviso: registrar', e) }
    onEnviado?.()
    onCerrar()
  }
  const abrir = async () => {
    if (!link || !m) return
    setAbriendo(true)
    try {
      await antesDeAbrir?.()
      // 39c: el cupón de cumpleaños se genera recién al mandarlo.
      const final = await textoParaEnviar(m, texto, cfg.cuponCumplePct)
      await abrirWhatsApp(linkWhatsApp(m.telefono, final) ?? link)
      await registrar()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo abrir WhatsApp')
    } finally { setAbriendo(false) }
  }
  const corregir = m?.clienteId ? () => { onCerrar(); corregirCliente(m.clienteId!) }
    : m?.proveedorId ? () => { onCerrar(); corregirProveedor(m.proveedorId!) } : undefined

  return (
    <Dialogo abierto titulo={m ? DEF[m.tipo].nombre : 'Avisar por WhatsApp'} onCerrar={onCerrar} ancho="w-[520px]"
      acciones={<>
        <Boton onClick={onCerrar}>Cancelar</Boton>
        <Boton principal onClick={() => void abrir()} disabled={!link || abriendo || !texto.trim()}><MessageCircle size={14} />{abriendo ? 'Abriendo…' : 'Abrir WhatsApp'}</Boton>
      </>}>
      <div className="flex flex-col gap-3 pb-1">
        {cargando ? <p className="text-[13px] text-texto-3">Preparando el mensaje…</p> : !m ? (
          <p className="text-[13px] text-texto-2">No hay datos para este aviso.</p>
        ) : <>
          <p className="text-[13px] text-texto-2">
            Para <span className="font-medium text-texto">{m.nombre}</span>
            {numero && <> · <span className="font-mono">{mostrarTelefono(numero)}</span></>}
            <span className="block text-[12px] text-texto-3">{m.detalle}</span>
          </p>
          {!numero && <TelefonoInvalido nombre={m.nombre} telefono={m.telefono} texto={texto} onCorregir={corregir} onAbierto={() => void registrar()} />}
          <label className="flex flex-col gap-1.5 text-[12px] text-texto-2">Mensaje
            <textarea value={texto} onChange={e => setTexto(e.target.value)} rows={5} className={`${campo} h-auto resize-y py-2 text-[13px] leading-relaxed`} />
            <span className="text-[12px] text-texto-3">Lo que cambies acá vale solo para este envío. La plantilla se edita en Configuración → Avisos por WhatsApp.</span>
          </label>
          {extra}
          <p className="text-[12px] text-texto-3">Se abre WhatsApp con el chat y el texto listos: revisalo y apretá Enviar.{m.clienteId ? ' Queda anotado en la ficha del cliente.' : ''}</p>
        </>}
      </div>
    </Dialogo>
  )
}
