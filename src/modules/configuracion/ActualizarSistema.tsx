import { useEffect, useState } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import { relaunch } from '@tauri-apps/plugin-process'
import { AlertTriangle, Check, Download } from 'lucide-react'
import { cn } from '../../lib/utils'
import { toast } from '../../store/toastStore'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { datosLicencia, fechaCorta, linkWhatsAppSoporte, soporteVigente, useLicenciaStore } from '../../lib/licencia'
import {
  MODOS, buscarActualizacion, cambiarModo, estadoServidor, historialLocal, intentarInstalar, puedeActualizar, useActualizacion,
  type EstadoServidor, type ModoInstalacion, type Novedad, type VersionInfo,
} from '../../lib/actualizador'
import { Boton, campo, etiqueta, panel } from '../../components/ui/kit'

// Configuración → Actualizar sistema (ActualizarSistema.dc.html): el estado (al día, descargando,
// lista para instalar o soporte vencido), las novedades de esta versión o de la próxima, las
// versiones anteriores, cómo se instalan, y "Reiniciar Velora". Solo el dueño y el encargado
// instalan o cambian la preferencia; los demás ven el estado.

const TAG: Record<Novedad['tipo'], string> = { Nuevo: 'bg-ok-suave text-ok', Mejora: 'bg-info/10 text-info', Arreglo: 'bg-superficie-suave text-texto-2' }
const MB = (b: number) => (b / 1048576).toLocaleString('es-AR', { maximumFractionDigits: 1 })
const cuando = (iso: string | null) => {
  if (!iso) return '—'
  const d = new Date(iso), hoy = new Date()
  const h = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  return d.toDateString() === hoy.toDateString() ? `Hoy, ${h}` : `${fechaCorta(iso)} ${h}`
}
const resumen = (v: VersionInfo) => v.notas.slice(0, 2).map(n => n.titulo.replace(/\.$/, '')).join(' · ') || 'Mejoras y arreglos'

export const ActualizarSistema = () => {
  const a = useActualizacion()
  const u = useAuthGlobalStore(s => s.usuario)
  const config = useLicenciaStore(s => s.config)
  const puede = puedeActualizar(u)
  const [srv, setSrv] = useState<EstadoServidor | null>(null)
  const [local, setLocal] = useState<VersionInfo[]>([])
  const [instalando, setInstalando] = useState(false)

  useEffect(() => {
    void estadoServidor().then(setSrv).catch(() => setSrv(null))
    void historialLocal().then(setLocal).catch(() => setLocal([]))
  }, [a.fase])

  const vencido = a.fase === 'vencido' || (srv ? !srv.soporteVigente : !soporteVigente())
  const hasta = srv?.soporteHasta ?? datosLicencia()?.soporte_hasta ?? null
  const proxima = a.proxima ?? srv?.disponible ?? null
  const estado: 'aldia' | 'bajando' | 'lista' | 'vencido' = vencido ? 'vencido' : a.fase === 'descargando' ? 'bajando' : a.fase === 'lista' || a.fase === 'instalando' ? 'lista' : 'aldia'
  const actual = srv?.versiones.find(v => v.version === a.instalada) ?? local.find(v => v.version === a.instalada) ?? null
  const anteriores = (srv?.versiones ?? local).filter(v => v.version !== a.instalada && v.version !== proxima?.version).slice(0, 6)
  const mostrar = estado !== 'aldia' && proxima ? proxima : actual
  const whatsapp = linkWhatsAppSoporte(config.whatsapp_soporte, 'Hola, quiero renovar el soporte de Velora para recibir las actualizaciones.')

  const instalarAhora = async () => {
    setInstalando(true)
    try {
      if (!(await intentarInstalar('manual'))) toast.error(useActualizacion.getState().espera ?? useActualizacion.getState().error ?? 'Ahora no se puede instalar.')
    } finally { setInstalando(false) }
  }
  const renovar = () => { if (whatsapp) openUrl(whatsapp).catch(() => toast.error('No se pudo abrir WhatsApp')); else toast.info('Escribinos por WhatsApp para renovar el soporte.') }

  const caja = {
    aldia: { fondo: 'bg-ok-suave border-ok/30', icono: 'bg-ok', titulo: 'Velora está al día', sub: `Tenés la versión ${a.instalada || '—'}, la última. La próxima se instala sola.` },
    bajando: { fondo: 'bg-acento-suave border-acento/30', icono: 'bg-acento', titulo: `Descargando la versión ${proxima?.version ?? ''}`, sub: 'Se va a instalar sola en un momento tranquilo.' },
    lista: { fondo: 'bg-acento-suave border-acento/30', icono: 'bg-acento', titulo: `La versión ${proxima?.version ?? ''} está lista`, sub: 'Se instala al cerrar Velora o después del cierre de caja. Si preferís, instalala ahora: tarda menos de un minuto y vuelve a abrirse sola.' },
    vencido: { fondo: 'bg-error/10 border-error/30', icono: 'bg-error', titulo: `Tu soporte venció${hasta ? ` el ${fechaCorta(hasta)}` : ''}`, sub: `Velora sigue funcionando igual, pero no recibe actualizaciones ni la base compartida de códigos.${proxima ? ` Hay una versión nueva (${proxima.version}) esperándote.` : ''}` },
  }[estado]
  const p = a.progreso

  return (
    <div className="flex flex-col gap-4">
      <p className="text-[14px] text-texto-2">Velora se actualiza sola, sin descargar nada y sin cortar una venta.</p>

      <section className={cn('flex flex-wrap items-center gap-4 rounded-panel border px-6 py-5', caja.fondo)}>
        <span className={cn('flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-white', caja.icono)}>
          {estado === 'bajando' ? <span className="h-6 w-6 animate-spin rounded-full border-[3px] border-white/40 border-t-white" />
            : estado === 'aldia' ? <Check size={26} /> : estado === 'lista' ? <Download size={26} /> : <AlertTriangle size={26} />}
        </span>
        <div className="min-w-[280px] flex-1">
          <div className="text-[20px] font-semibold tracking-[-0.01em]">{caja.titulo}</div>
          <div className="mt-1 text-[14px] leading-relaxed text-texto">{caja.sub}</div>
          {estado === 'bajando' && (
            <>
              <div className="mt-3 h-2 max-w-[460px] overflow-hidden rounded-full bg-texto/10">
                <div className="h-full rounded-full bg-acento transition-[width]" style={{ width: `${p?.total ? Math.round((p.bajado / p.total) * 100) : 10}%` }} />
              </div>
              <div className="mt-1.5 text-[12.5px] text-texto-2">
                {p?.total ? `${MB(p.bajado)} de ${MB(p.total)} MB` : p ? `${MB(p.bajado)} MB` : 'Empezando'} · en segundo plano, podés seguir vendiendo
              </div>
            </>
          )}
          {a.espera && estado === 'lista' && <div className="mt-2 text-[12.5px] text-texto-2">Esperando: {a.espera}</div>}
          {a.error && <div className="mt-2 text-[12.5px] text-error">{a.error}</div>}
        </div>
        <div className="flex flex-wrap gap-2">
          {estado === 'aldia' && <Boton onClick={() => void buscarActualizacion()} disabled={a.fase === 'buscando'}>{a.fase === 'buscando' ? 'Buscando…' : 'Buscar ahora'}</Boton>}
          {estado === 'lista' && puede && <Boton principal onClick={() => void instalarAhora()} disabled={instalando || a.fase === 'instalando'}>{a.fase === 'instalando' ? 'Instalando…' : 'Instalar ahora'}</Boton>}
          {estado === 'vencido' && <Boton principal onClick={renovar}>Renovar el soporte</Boton>}
        </div>
      </section>

      <div className="flex flex-wrap items-start gap-4">
        <section aria-label="Novedades" className={cn(panel, 'flex min-w-0 flex-[999_1_480px] flex-col gap-3.5 px-5 py-4')}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-[16px] font-semibold">{mostrar === proxima && proxima && estado !== 'aldia' ? `Qué trae la versión ${proxima.version}` : `Novedades de tu versión (${a.instalada || '—'})`}</h2>
            {mostrar?.fecha && <span className="text-[12.5px] text-texto-3">Publicada el {fechaCorta(mostrar.fecha)}</span>}
          </div>
          {!mostrar || !mostrar.notas.length
            ? <p className="text-[13.5px] text-texto-3">Las novedades se ven cuando hay conexión con el servidor de Velora.</p>
            : mostrar.notas.map((n, i) => (
              <div key={i} className="flex items-start gap-3">
                <span className={cn('whitespace-nowrap rounded-pastilla px-2.5 py-0.5 text-[11px] font-semibold', TAG[n.tipo] ?? TAG.Mejora)}>{n.tipo}</span>
                <div className="text-[14px] leading-relaxed"><strong className="font-semibold">{n.titulo}</strong>{n.detalle && <span className="text-texto-2"> {n.detalle}</span>}</div>
              </div>
            ))}
          {anteriores.length > 0 && (
            <details className="border-t border-borde pt-3">
              <summary className="cursor-pointer text-[13.5px] font-medium">Versiones anteriores</summary>
              <div className="mt-2.5 flex flex-col gap-1.5 text-[13px] text-texto-2">
                {anteriores.map(v => <div key={v.version}><strong className="font-semibold text-texto">{v.version}</strong>{v.fecha ? ` · ${fechaCorta(v.fecha)}` : ''} · {resumen(v)}</div>)}
              </div>
            </details>
          )}
        </section>

        <aside className="flex max-w-[420px] flex-[1_1_320px] flex-col gap-4">
          <section aria-label="Preferencias" className={cn(panel, 'flex flex-col gap-3.5 p-[18px]')}>
            <h2 className="text-[16px] font-semibold">Cómo se actualiza</h2>
            <label className={etiqueta}>Instalar las actualizaciones
              <select value={a.modo} disabled={!puede} onChange={e => void cambiarModo(e.target.value as ModoInstalacion).then(() => toast.success('Guardado')).catch(() => toast.error('No se pudo guardar'))} className={cn(campo, 'h-11')}>
                {MODOS.map(m => <option key={m.id} value={m.id}>{m.texto}</option>)}
              </select>
            </label>
            <p className="text-[12.5px] leading-relaxed text-texto-2">"Momento tranquilo" es al cerrar Velora, al abrirla al día siguiente o después del cierre de caja. Nunca en medio de una venta. Antes de instalar se hace un backup.{!puede && ' Solo el dueño y el encargado cambian esto.'}</p>
            <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3.5 gap-y-[7px] border-t border-borde pt-3 text-[13px]">
              <dt className="text-texto-3">Versión instalada</dt><dd className="m-0 text-right font-mono">{a.instalada || '—'}</dd>
              <dt className="text-texto-3">Última búsqueda</dt><dd className="m-0 text-right">{cuando(a.ultimaBusqueda)}</dd>
              <dt className="text-texto-3">Próxima búsqueda</dt><dd className="m-0 text-right">En 6 h o al abrir</dd>
              <dt className="text-texto-3">Último backup antes de actualizar</dt><dd className="m-0 text-right">{a.ultimoBackup ? fechaCorta(a.ultimoBackup) : '—'}</dd>
            </dl>
          </section>

          <section aria-label="Licencia" className={cn(panel, 'flex flex-col gap-2.5 p-[18px]')}>
            <h2 className="text-[16px] font-semibold">Soporte y actualizaciones</h2>
            <div className="flex items-center gap-2.5 text-[14px]"><span className={cn('h-2.5 w-2.5 rounded-full', vencido ? 'bg-error' : 'bg-ok')} /><strong className="font-semibold">{vencido ? 'Soporte vencido' : `Soporte al día${hasta ? ` hasta el ${fechaCorta(hasta)}` : ''}`}</strong></div>
            <p className="text-[13px] leading-relaxed text-texto-2">{vencido ? 'Renová el soporte para volver a recibir actualizaciones. Escribinos y lo activamos en el momento.' : 'Con el soporte al día recibís todas las actualizaciones sin hacer nada.'}</p>
          </section>

          <section aria-label="Reiniciar" className={cn(panel, 'flex flex-col gap-2.5 p-[18px]')}>
            <h2 className="text-[16px] font-semibold">Reiniciar Velora</h2>
            <p className="text-[13px] leading-relaxed text-texto-2">Cierra y vuelve a abrir la app. Para refrescar datos alcanza con el botón ↻ de arriba (F5).</p>
            <Boton className="self-start" onClick={() => void relaunch().catch(() => toast.error('No se pudo reiniciar'))}>Reiniciar ahora</Boton>
          </section>
        </aside>
      </div>
    </div>
  )
}
