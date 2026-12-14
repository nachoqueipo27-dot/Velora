import { useEffect, useState } from 'react'
import { Check, X } from 'lucide-react'
import { openUrl } from '@tauri-apps/plugin-opener'
import { formatearPesos } from '../../../lib/dinero'
import { toast } from '../../../store/toastStore'
import { autorizar } from '../../../lib/autorizacion'
import { useEdicion } from '../../../lib/permisos'
import { linkWhatsApp } from '../../../lib/whatsapp'
import { guardarArchivo, listarAdjuntos, rutaAbsoluta } from '../../../lib/adjuntos'
import { comprobantePedidoRemoto, type PedidoOnline } from '../../../lib/catalogo/catalogoOnline'
import { confirmarPagoPedido, horaPedido, nombreCliente } from '../../../lib/catalogo/pedidos'
import { Boton } from '../../../components/ui/kit'

// Comprobante de transferencia de un pedido online (52, PedidosOnline.dc.html): la imagen o el PDF que
// subió el cliente (el link de Supabase dura 10 minutos), los datos para controlar en el banco y
// "Ya me llegó, confirmar pago" (permiso de anular ventas) o "Todavía no llegó, escribirle". Al
// confirmar, queda una copia en esta PC con el pedido (adjuntos, entidad 'pedido_online').

interface Archivo { url: string; bytes: Uint8Array; mime: string; nombre: string }

const extension = (path: string | null) => (path ?? '').split('.').pop()?.toLowerCase() ?? 'jpg'
const MIME: Record<string, string> = { pdf: 'application/pdf', png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg' }

export const ModalComprobante = ({ pedido: p, alias, onCerrar, onCambio }: {
  pedido: PedidoOnline; alias: string | null; onCerrar: () => void; onCambio: (p: PedidoOnline) => void
}) => {
  const ed = useEdicion('punto-venta')
  const [archivo, setArchivo] = useState<Archivo | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirmando, setConfirmando] = useState(false)
  const confirmado = p.pago_estado === 'pagado'

  useEffect(() => {
    let vivo = true
    let url: string | null = null
    void (async () => {
      const nombre = `comprobante-${p.numero}.${extension(p.comprobante_path)}`
      try {
        const link = await comprobantePedidoRemoto(p.id)
        const r = await fetch(link)
        if (!r.ok) throw new Error('No se pudo bajar el comprobante.')
        const bytes = new Uint8Array(await r.arrayBuffer())
        const mime = r.headers.get('content-type')?.split(';')[0] || MIME[extension(p.comprobante_path)] || 'image/jpeg'
        url = URL.createObjectURL(new Blob([bytes], { type: mime }))
        if (vivo) setArchivo({ url, bytes, mime, nombre })
      } catch (e) {
        // Sin internet (o ya borrado de la nube): la copia que quedó en esta PC al confirmar.
        const copia = (await listarAdjuntos('pedido_online', p.numero).catch(() => []))[0]
        if (copia) {
          const { readFile } = await import('@tauri-apps/plugin-fs')
          const bytes = await readFile(await rutaAbsoluta(copia))
          const mime = copia.tipo === 'pdf' ? 'application/pdf' : 'image/jpeg'
          url = URL.createObjectURL(new Blob([bytes.slice()], { type: mime }))
          if (vivo) setArchivo({ url, bytes, mime, nombre: copia.nombre })
        } else if (vivo) setError(e instanceof Error ? e.message : 'No se pudo traer el comprobante.')
      }
    })()
    return () => { vivo = false; if (url) URL.revokeObjectURL(url) }
  }, [p.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.key === 'Escape') onCerrar() }
    window.addEventListener('keydown', f)
    return () => window.removeEventListener('keydown', f)
  }, [onCerrar])

  const confirmar = async () => {
    const ok = await autorizar({ accion: 'anular_venta', titulo: `Confirmar el pago del pedido #${p.numero}`, resumen: [nombreCliente(p), formatearPesos(p.total)] })
    if (!ok) return
    setConfirmando(true)
    try {
      const nuevo = await confirmarPagoPedido(p)
      if (archivo) {
        await guardarArchivo('pedido_online', p.numero, `adjuntos/pedidos/${p.numero}`, archivo.bytes, archivo.nombre, archivo.mime)
          .catch(e => console.error('copia del comprobante', e))
      }
      onCambio(nuevo)
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo confirmar el pago.') } finally { setConfirmando(false) }
  }
  const escribirle = () => {
    const link = linkWhatsApp(p.cliente_whatsapp, `Hola ${(p.cliente_nombre ?? '').trim().split(/\s+/)[0] || ''}, todavía no vemos la transferencia del pedido #${p.numero}. ¿Nos confirmás cuando la hagas?`.replace('Hola , ', 'Hola, '))
    if (!link) { toast.error('El pedido no tiene un WhatsApp válido.'); return }
    void openUrl(link).catch(() => toast.error('No se pudo abrir WhatsApp.'))
  }
  const descargar = async () => {
    if (!archivo) return
    const { save } = await import('@tauri-apps/plugin-dialog')
    const { writeFile } = await import('@tauri-apps/plugin-fs')
    const ext = archivo.mime === 'application/pdf' ? 'pdf' : extension(archivo.nombre)
    const ruta = await save({ defaultPath: archivo.nombre, filters: [{ name: ext === 'pdf' ? 'PDF' : 'Imagen', extensions: [ext] }] })
    if (!ruta) return
    await writeFile(ruta, archivo.bytes)
    toast.success('Comprobante guardado.')
  }
  const imprimir = async () => {
    if (!archivo) return
    try {
      const { appDataDir, join } = await import('@tauri-apps/api/path')
      const { exists, mkdir, writeFile } = await import('@tauri-apps/plugin-fs')
      const { openPath } = await import('@tauri-apps/plugin-opener')
      const carpeta = await join(await appDataDir(), 'impresiones')
      if (!(await exists(carpeta))) await mkdir(carpeta, { recursive: true })
      const ruta = await join(carpeta, archivo.nombre)
      await writeFile(ruta, archivo.bytes)
      await openPath(ruta)
    } catch (e) { console.error('imprimir comprobante', e); toast.error('No se pudo abrir el comprobante para imprimir.') }
  }

  const dato = (t: string, v: string, mono = false) => (
    <div className="flex items-baseline justify-between gap-3 border-t border-borde py-2.5 first:border-t-0">
      <span className="text-[13px] text-texto-2">{t}</span>
      <span className={mono ? 'font-mono text-[13px] font-semibold' : 'text-[13.5px] font-semibold'}>{v}</span>
    </div>
  )

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-texto/40 p-6 animate-overlay-in" onMouseDown={onCerrar}>
      <div role="dialog" aria-modal="true" aria-label="Comprobante de transferencia" onMouseDown={e => e.stopPropagation()}
        className="flex max-h-[90vh] w-[760px] max-w-full flex-col gap-[18px] rounded-[20px] bg-fondo p-6 text-texto shadow-lg animate-modal-in">
        <div className="flex items-start justify-between gap-3">
          <span className="flex flex-col gap-1">
            <span className="text-[13px] text-texto-2">Pedido #{p.numero} · {nombreCliente(p)}</span>
            <b className="text-[26px] font-semibold leading-none tracking-[-0.02em]">Comprobante de transferencia</b>
          </span>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className="flex h-10 w-10 items-center justify-center rounded-pastilla border border-borde bg-superficie text-texto-2 hover:text-texto"><X size={16} /></button>
        </div>
        <div className="grid min-h-0 grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] gap-5 overflow-y-auto">
          <div className="flex min-h-[420px] items-center justify-center overflow-hidden rounded-[14px] border border-borde bg-superficie">
            {archivo ? (archivo.mime === 'application/pdf'
              ? <iframe title="Comprobante en PDF" src={archivo.url} className="h-[520px] w-full" />
              : <img src={archivo.url} alt="Comprobante que subió el cliente" className="max-h-[520px] w-full object-contain" />)
              : <span className="px-6 text-center text-[13px] text-texto-3">{error ?? 'Trayendo el comprobante…'}</span>}
          </div>
          <div className="flex flex-col gap-3.5">
            <div className="rounded-[14px] border border-borde bg-superficie px-4 py-1.5">
              {dato('Total del pedido', formatearPesos(p.total, { sinCentavosSiCero: true }), true)}
              {dato('Subido', horaPedido(p.actualizado_en))}
              {dato('Archivo', archivo?.nombre ?? `comprobante-${p.numero}.${extension(p.comprobante_path)}`)}
              {dato('A la cuenta', alias?.trim() || 'Sin alias cargado', true)}
            </div>
            <span className="rounded-[12px] bg-alerta-suave px-3.5 py-2.5 text-[13px] text-alerta">Antes de confirmar, fijate en tu banco que la plata haya entrado: un comprobante se puede falsificar.</span>
            {confirmado ? (
              <div role="status" className="flex items-center gap-2.5 rounded-[12px] border border-ok/30 bg-ok-suave px-3.5 py-2.5 text-[13.5px] text-ok">
                <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-pastilla bg-ok text-superficie"><Check size={14} strokeWidth={3} /></span>
                Pago confirmado. El cliente lo ve en su link.
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <Boton principal className="h-12 bg-acento text-[14.5px]" onClick={() => void confirmar()} disabled={confirmando || 'disabled' in ed} title={ed.title}>
                  {confirmando ? 'Confirmando…' : 'Ya me llegó, confirmar pago'}
                </Boton>
                <button type="button" onClick={escribirle} className="h-10 text-[13.5px] font-semibold text-acento-texto hover:underline">Todavía no llegó, escribirle</button>
              </div>
            )}
            <span className="flex-1" />
            <div className="flex gap-2">
              <Boton className="flex-1" onClick={() => void descargar()} disabled={!archivo}>Descargar</Boton>
              <Boton className="flex-1" onClick={() => void imprimir()} disabled={!archivo}>Imprimir</Boton>
            </div>
            <span className="text-[12px] text-texto-3">Al confirmar el pago queda una copia en esta PC, junto con el pedido.</span>
          </div>
        </div>
      </div>
    </div>
  )
}
