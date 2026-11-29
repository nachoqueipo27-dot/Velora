import { useEffect, useState } from 'react'
import { AlertTriangle, CloudOff, RefreshCw } from 'lucide-react'
import { useLicenciaStore } from '../../lib/licencia'
import { sincronizarPronto, useSyncStore } from '../../sync/motor'
import { cn } from '../../lib/utils'

// Barra superior, solo con licencia multi-local (desde 3.7.0): cómo está la sincronización.
//  verde "Sincronizado · hace 10 s" · gris "Sin conexión · 12 cambios para subir" · ámbar "Error al sincronizar".

function hace(iso: string | null): string {
  if (!iso) return 'todavía no'
  const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000))
  if (s < 60) return `hace ${s} s`
  if (s < 3600) return `hace ${Math.floor(s / 60)} min`
  return `hace ${Math.floor(s / 3600)} h`
}

export const IndicadorSync = () => {
  const multilocal = useLicenciaStore(s => s.estado?.tipo === 'activa' && s.estado.datos.plan === 'multilocal')
  const { fase, ultimaSync, pendientes, error } = useSyncStore()
  const [, setTic] = useState(0)
  const [detalle, setDetalle] = useState(false)
  useEffect(() => { const t = setInterval(() => setTic(x => x + 1), 5000); return () => clearInterval(t) }, [])
  if (!multilocal || fase === 'apagado') return null

  const cambios = `${pendientes} cambio${pendientes === 1 ? '' : 's'} para subir`
  const [tono, texto, Icono] =
    fase === 'error' ? ['alerta', 'Error al sincronizar', AlertTriangle] as const
    : fase === 'sin_conexion' ? ['neutro', `Sin conexión${pendientes ? ` · ${cambios}` : ''}`, CloudOff] as const
    : fase === 'sin_local' ? ['alerta', 'Falta elegir el local', AlertTriangle] as const
    : fase === 'requiere_union' ? ['alerta', 'Falta unir esta PC', AlertTriangle] as const
    : fase === 'sincronizando' || fase === 'esperando' || fase === 'subiendo_inicial' || fase === 'bajando_inicial' ? ['ok', 'Sincronizando…', RefreshCw] as const
    : ['ok', `Sincronizado · ${hace(ultimaSync)}${pendientes ? ` · ${cambios}` : ''}`, null] as const

  return (
    <div className="relative">
      <button type="button" onClick={() => (fase === 'error' ? setDetalle(d => !d) : sincronizarPronto())}
        title={fase === 'error' ? 'Ver el detalle' : 'Sincronizar ahora'}
        className={cn('flex h-8 items-center gap-1.5 rounded-pastilla border px-2.5 text-[12px]',
          tono === 'ok' ? 'border-ok/30 bg-ok-suave text-ok' : tono === 'alerta' ? 'border-alerta/30 bg-alerta-suave text-alerta' : 'border-borde bg-superficie-suave text-texto-2')}>
        {Icono ? <Icono size={13} className={cn(fase === 'sincronizando' && 'animate-spin')} aria-hidden="true" /> : <span aria-hidden="true" className="h-2 w-2 rounded-full bg-ok" />}
        <span className="max-w-[260px] truncate">{texto}</span>
      </button>
      {detalle && fase === 'error' && (
        <div role="dialog" aria-label="Detalle del error" className="absolute right-0 top-10 z-[700] w-[320px] rounded-tarjeta border border-borde bg-superficie p-3.5 text-[12.5px] text-texto shadow-lg">
          <div className="font-medium">No se pudo sincronizar</div>
          <p className="mt-1 break-words text-texto-2">{error ?? 'Error desconocido'}</p>
          <p className="mt-1.5 text-texto-3">Velora vuelve a intentar solo (cada vez más espaciado, hasta cada 5 minutos). {pendientes ? `Quedan ${cambios}.` : ''}</p>
          <button type="button" onClick={() => { setDetalle(false); sincronizarPronto() }} className="mt-2 text-texto underline underline-offset-2">Reintentar ahora</button>
        </div>
      )}
    </div>
  )
}
