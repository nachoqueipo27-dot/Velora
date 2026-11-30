import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, Check, MessageCircle, Pencil, X } from 'lucide-react'
import { cn } from '../../lib/utils'
import { toast } from '../../store/toastStore'
import { abrirWhatsApp, linkWhatsApp, mostrarTelefono, normalizarTelefono } from '../../lib/whatsapp'
import { claveAviso, useBandejaStore } from '../../lib/whatsapp/bandeja'
import { textoMensaje, textoParaEnviar, type Mensaje } from '../../lib/whatsapp/mensajes'
import { DEF, useConfigAvisosStore } from '../../lib/whatsapp/plantillas'
import { registrarAviso } from '../../lib/whatsapp/registro'
import { Boton, Dialogo, Pastilla, campo } from '../../components/ui/kit'
import { TelefonoInvalido, corregirCliente } from '../../components/whatsapp/TelefonoInvalido'

/**
 * Bandeja "Para avisar hoy" (39): cada aviso con el cliente, el tipo y el texto. "Enviar" abre
 * WhatsApp, lo marca como enviado y pasa al siguiente. "Editar texto" cambia solo ese envío,
 * "Ya lo avisé" lo marca sin abrir y "No avisar" lo saca de la lista.
 */
export const BandejaAvisos = ({ abierta, onCerrar, lista, titulo }: {
  abierta: boolean; onCerrar: () => void
  /** 42c: una lista propia (Clientes → "Mandar aviso a estas N") en lugar de "Para avisar hoy". */
  lista?: Mensaje[]; titulo?: string
}) => {
  const store = useBandejaStore()
  const [hechas, setHechas] = useState<Set<string>>(new Set())
  const pendientes = lista ? lista.filter(m => !hechas.has(claveAviso(m))) : store.pendientes
  const calcular = store.calcular
  const calculando = lista ? false : store.calculando
  const cfg = useConfigAvisosStore(s => s.cfg)
  const cargarCfg = useConfigAvisosStore(s => s.cargar)
  /** Textos cambiados para este envío (por aviso). */
  const [editados, setEditados] = useState<Record<string, string>>({})
  const [editando, setEditando] = useState<string | null>(null)
  const [actual, setActual] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const refs = useRef<Record<string, HTMLDivElement | null>>({})

  useEffect(() => {
    if (!abierta) return
    setEditados({}); setEditando(null); setActual(null); setHechas(new Set())
    void cargarCfg().catch(() => undefined)
    if (!lista) void calcular()
  }, [abierta, calcular, cargarCfg]) // eslint-disable-line react-hooks/exhaustive-deps

  // El actual es el primero que queda (después de enviar, pasa al siguiente).
  const claves = pendientes.map(claveAviso)
  const enFoco = actual && claves.includes(actual) ? actual : claves[0] ?? null
  useEffect(() => { if (enFoco) refs.current[enFoco]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [enFoco])

  if (!abierta) return null
  const texto = (m: Mensaje) => editados[claveAviso(m)] ?? textoMensaje(m, cfg)
  const siguiente = (k: string) => { const i = claves.indexOf(k); setActual(claves[i + 1] ?? null) }

  /** abrir: Enviar; abierto: ya se abrió sin número (Elegir contacto); sin: Ya lo avisé o No avisar. */
  const marcar = async (m: Mensaje, estado: 'enviado' | 'descartado', modo: 'abrir' | 'abierto' | 'sin') => {
    const k = claveAviso(m)
    setOcupado(k)
    try {
      // 39c: el cupón de cumpleaños se genera recién al mandarlo.
      const final = estado === 'enviado' && modo !== 'sin' ? await textoParaEnviar(m, texto(m), cfg.cuponCumplePct) : texto(m)
      if (modo === 'abrir') {
        const link = linkWhatsApp(m.telefono, final)
        if (!link) return
        await abrirWhatsApp(link)
      }
      siguiente(k)
      await registrarAviso(m, estado, estado === 'enviado' ? final : null, modo === 'sin')
      if (lista) setHechas(h => new Set(h).add(k))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo abrir WhatsApp')
    } finally { setOcupado(null) }
  }

  return (
    <Dialogo abierto titulo={titulo ?? 'Para avisar hoy'} onCerrar={onCerrar} ancho="w-[720px]"
      acciones={<Boton onClick={onCerrar}>Cerrar</Boton>}>
      <div className="flex flex-col gap-3 pb-1">
        <p className="text-[13px] text-texto-2">
          {pendientes.length
            ? `${pendientes.length} aviso${pendientes.length === 1 ? '' : 's'} para mandar por WhatsApp. «Enviar» abre el chat con el texto listo: revisalo y apretá Enviar en WhatsApp.`
            : calculando ? 'Buscando qué avisar…' : ''}
        </p>
        {!pendientes.length && !calculando && (
          <p className="flex items-center gap-2 border-t border-borde py-3 text-seccion text-ok"><CheckCircle2 size={16} /> {lista ? 'Listo: no quedan avisos en esta lista.' : 'No hay nada para avisar hoy.'}</p>
        )}
        {pendientes.map(m => {
          const k = claveAviso(m)
          const numero = normalizarTelefono(m.telefono)
          const foco = k === enFoco
          const t = texto(m)
          return (
            <div key={k} ref={el => { refs.current[k] = el }} onClick={() => setActual(k)}
              className={cn('flex flex-col gap-2 rounded-tarjeta border px-4 py-3', foco ? 'border-acento bg-superficie' : 'border-borde bg-superficie')}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="min-w-0">
                  <span className="text-seccion font-medium">{m.nombre}</span>
                  {numero && <span className="ml-2 font-mono text-[12px] text-texto-3">{mostrarTelefono(numero)}</span>}
                  <span className="block text-[12px] text-texto-2">{m.detalle}</span>
                </span>
                <Pastilla tono={m.tipo === 'saldo' ? 'alerta' : m.tipo === 'turno' ? 'info' : 'acento'}>{DEF[m.tipo].nombre}</Pastilla>
              </div>
              {editando === k ? (
                <textarea value={t} autoFocus rows={4} aria-label={`Texto para ${m.nombre}`}
                  onChange={e => setEditados(x => ({ ...x, [k]: e.target.value }))}
                  className={cn(campo, 'h-auto resize-y py-2 text-[13px] leading-relaxed')} />
              ) : (
                <p className="whitespace-pre-wrap rounded-control bg-fondo px-3 py-2 text-[13px] leading-relaxed text-texto-2">{t}</p>
              )}
              {!numero && <TelefonoInvalido chico nombre={m.nombre} telefono={m.telefono} texto={t}
                onCorregir={m.clienteId ? () => { onCerrar(); corregirCliente(m.clienteId!) } : undefined}
                onAbierto={() => void marcar(m, 'enviado', 'abierto')} />}
              <div className="flex flex-wrap items-center gap-2">
                {numero && (
                  <Boton principal={foco} className="h-8 px-3 text-[12px]" disabled={ocupado === k || !t.trim()} onClick={e => { e.stopPropagation(); void marcar(m, 'enviado', 'abrir') }}>
                    <MessageCircle size={13} />Enviar
                  </Boton>
                )}
                <Boton className="h-8 px-3 text-[12px]" onClick={e => { e.stopPropagation(); setEditando(editando === k ? null : k) }}>
                  <Pencil size={13} />{editando === k ? 'Listo' : 'Editar texto'}
                </Boton>
                <Boton className="h-8 px-3 text-[12px]" disabled={ocupado === k} onClick={e => { e.stopPropagation(); void marcar(m, 'enviado', 'sin') }}
                  title="Lo marca como avisado sin abrir WhatsApp (por ejemplo, si lo llamaste)"><Check size={13} />Ya lo avisé</Boton>
                <Boton className="h-8 px-3 text-[12px]" disabled={ocupado === k} onClick={e => { e.stopPropagation(); void marcar(m, 'descartado', 'sin') }}
                  title={m.tipo === 'saldo' ? 'Lo saca de la lista hasta que pasen los días del aviso de saldo' : 'Lo saca de la lista'}><X size={13} />No avisar</Boton>
              </div>
            </div>
          )
        })}
        {pendientes.length > 0 && (
          <p className="text-[12px] text-texto-3">
            Lo que cambies con «Editar texto» vale solo para ese envío. Los textos de cada aviso se editan en Configuración → Avisos por WhatsApp.
          </p>
        )}
      </div>
    </Dialogo>
  )
}
