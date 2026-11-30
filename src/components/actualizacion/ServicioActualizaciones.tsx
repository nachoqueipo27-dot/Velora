import { useEffect } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { getDb } from '../../db'
import { usePosStore } from '../../store/posStore'
import { useNavigationStore } from '../../store/navigationStore'
import { useSyncStore, sincronizarPronto } from '../../sync/motor'
import { useMPStore } from '../../lib/mercadopago'
import { useBandejaStore } from '../../lib/whatsapp/bandeja'
import { alRefrescar } from '../../lib/refrescar'
import {
  INTERVALO_BUSQUEDA_MS, buscarActualizacion, cerrarNovedades, configurarContexto, iniciarActualizaciones, intentarInstalar, marcarUso,
  useActualizacion,
} from '../../lib/actualizador'
import { Boton } from '../ui/kit'
import { Logo } from '../marca/Logo'

// Lo que hace andar las actualizaciones (lib/actualizador) mientras Velora está abierta:
//  - al abrir, la versión instalada, las novedades si se acaba de actualizar y la primera búsqueda;
//    después, cada 6 h;
//  - instalar al cerrar Velora (se intercepta el cierre), después del cierre de caja y a la noche;
//  - qué cuenta como "ocupado" (carrito, venta en espera, sincronización);
//  - el refresco suave de siempre (sincronizar, Mercado Pago y los avisos de Inicio, 41).
// Muestra la pantalla de espera ("Actualizando Velora…") y el modal "Velora se actualizó a la X".

const SINCRONIZANDO = ['sincronizando', 'subiendo_inicial', 'bajando_inicial']
const ESPERA_DESPUES_DEL_CIERRE_MS = 3 * 60 * 1000

export const ServicioActualizaciones = () => {
  const { bloqueando, proxima, progreso, novedades, fase } = useActualizacion()

  useEffect(() => {
    // Qué tiene abierto la app (para no instalar en medio de algo).
    configurarContexto(async () => {
      let esperaHaceMin: number | null = null
      try {
        const db = await getDb()
        const f = (await db.select<{ f: string | null }[]>('SELECT MAX(creado_en) AS f FROM ventas_en_espera'))[0]?.f
        if (f) esperaHaceMin = (Date.now() - Date.parse(f)) / 60000
      } catch { /* sin base: no cuenta */ }
      return { carrito: usePosStore.getState().carrito.length, esperaHaceMin, sincronizando: SINCRONIZANDO.includes(useSyncStore.getState().fase) }
    })
    void iniciarActualizaciones().catch(e => console.error('actualizaciones', e))
    const buscar = setInterval(() => void buscarActualizacion(), INTERVALO_BUSQUEDA_MS)
    // A la noche (3 a 5, sin uso hace 30 min): se revisa cada 5 minutos.
    const noche = setInterval(() => void intentarInstalar('noche'), 5 * 60 * 1000)
    const uso = () => marcarUso()
    window.addEventListener('pointerdown', uso, true)
    window.addEventListener('keydown', uso, true)
    // Después del cierre de caja (lib/caja/cierre avisa): unos minutos después, si sigue tranquilo.
    let tCierre: ReturnType<typeof setTimeout> | null = null
    const cierre = () => { if (tCierre) clearTimeout(tCierre); tCierre = setTimeout(() => void intentarInstalar('cierre_caja'), ESPERA_DESPUES_DEL_CIERRE_MS) }
    window.addEventListener('velora:cierre-caja', cierre)
    // Refresco suave (F5 / ↻): siempre sincroniza, revisa Mercado Pago y los avisos de Inicio.
    const quitarRefresco = alRefrescar(async () => {
      sincronizarPronto()
      await Promise.all([
        useMPStore.getState().actualizar().catch(() => null),
        useBandejaStore.getState().calcular().catch(() => null),
      ])
    })
    // Al cerrar Velora: si hay una versión lista y corresponde, se instala en silencio y se sale.
    let quitarCierre: (() => void) | null = null
    void getCurrentWindow().onCloseRequested(async ev => {
      const s = useActualizacion.getState()
      if (s.fase !== 'lista') return
      ev.preventDefault()
      try {
        // Una sincronización en curso: se espera un poco a que termine.
        for (let i = 0; i < 10 && SINCRONIZANDO.includes(useSyncStore.getState().fase); i++) await new Promise(r => setTimeout(r, 500))
        if (await intentarInstalar('cierre_app')) return
      } catch (e) { console.error('instalar al cerrar', e) }
      await getCurrentWindow().destroy()
    }).then(f => { quitarCierre = f }).catch(e => console.error('cierre de la ventana', e))
    return () => {
      clearInterval(buscar); clearInterval(noche)
      window.removeEventListener('pointerdown', uso, true)
      window.removeEventListener('keydown', uso, true)
      window.removeEventListener('velora:cierre-caja', cierre)
      if (tCierre) clearTimeout(tCierre)
      quitarRefresco()
      quitarCierre?.()
    }
  }, [])

  const pct = progreso?.total ? Math.min(100, Math.round((progreso.bajado / progreso.total) * 100)) : null
  return (
    <>
      {/* Al abrir otro día: se instala antes de usar la caja. */}
      {bloqueando && (
        <div className="fixed inset-0 z-[200] flex flex-col items-center justify-center gap-4 bg-fondo text-texto">
          <Logo tamano={44} />
          <div className="text-[18px] font-semibold">Actualizando Velora{proxima ? ` a la ${proxima.version}` : ''}…</div>
          <div className="text-[13px] text-texto-2">{fase === 'instalando' ? 'Se hizo un backup. Velora se vuelve a abrir sola en unos segundos.' : 'Tarda menos de un minuto. No hace falta tocar nada.'}</div>
          {fase === 'descargando' && (
            <div className="h-2 w-72 overflow-hidden rounded-full bg-superficie-suave">
              <div className="h-full rounded-full bg-acento transition-[width]" style={{ width: `${pct ?? 30}%` }} />
            </div>
          )}
        </div>
      )}
      {novedades && <ModalNovedades onCerrar={cerrarNovedades} />}
    </>
  )
}

/** "Velora se actualizó a la X" (BotonActualizar.dc.html), una vez, al abrir después de actualizar. */
const ModalNovedades = ({ onCerrar }: { onCerrar: () => void }) => {
  const v = useActualizacion(s => s.novedades)
  if (!v) return null
  const verTodas = () => { onCerrar(); useNavigationStore.getState().pedir({ modulo: 'configuracion', seccion: 'actualizar' }) }
  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center bg-texto/30 p-6 animate-overlay-in" onMouseDown={onCerrar}>
      <div role="dialog" aria-modal="true" aria-labelledby="nov-tit" onMouseDown={e => e.stopPropagation()}
        className="flex w-[520px] max-w-full flex-col gap-4 rounded-panel bg-superficie p-6 text-texto shadow-lg animate-modal-in">
        <div className="flex items-center gap-3.5">
          <Logo variante="icono" tamano={48} />
          <div>
            <h2 id="nov-tit" className="text-[20px] font-semibold">Velora se actualizó a la {v.version}</h2>
            <div className="text-[13px] text-texto-2">Se hizo un backup antes de instalar. Todo sigue donde estaba.</div>
          </div>
        </div>
        {v.notas.length > 0 && (
          <ul className="m-0 flex list-disc flex-col gap-1.5 pl-5 text-[14px] leading-relaxed">
            {v.notas.slice(0, 5).map((n, i) => <li key={i}><strong className="font-semibold">{n.titulo}</strong>{n.detalle ? ` ${n.detalle}` : ''}</li>)}
          </ul>
        )}
        <div className="flex justify-end gap-2">
          <Boton onClick={verTodas}>Ver todas las novedades</Boton>
          <Boton principal onClick={onCerrar}>Entendido</Boton>
        </div>
      </div>
    </div>
  )
}
