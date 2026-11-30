import { useEffect, useState } from 'react'
import { toast } from '../../store/toastStore'
import { avisosFidelidad } from '../../lib/fidelidad/avisos'
import { DEF, leerConfigAvisos, valoresDelNegocio, type TipoAviso } from '../../lib/whatsapp/plantillas'
import type { Mensaje } from '../../lib/whatsapp/mensajes'
import type { EstadoClienta } from '../../lib/fidelidad/metricas'
import { BandejaAvisos } from '../dashboard/BandejaAvisos'
import { Boton, Dialogo, campo, etiqueta } from '../../components/ui/kit'

// Clientes → "Mandar aviso a estas N" (42c): se elige el aviso de fidelidad y queda la lista para
// mandar uno por uno por WhatsApp (como "Para avisar hoy"). Solo a las que aceptan avisos y a las
// que no recibieron uno de fidelidad hace poco (el máximo de Configuración → Fidelidad).

const TIPOS: TipoAviso[] = ['fid_extranamos', 'fid_ritmo', 'fid_falta_uno', 'fid_premio', 'fid_cumple', 'fid_nivel']
const PORESTADO: Partial<Record<EstadoClienta | 'todas', TipoAviso>> = { riesgo: 'fid_extranamos', perdida: 'fid_extranamos', frecuente: 'fid_ritmo', nueva: 'fid_ritmo' }

export const AvisarClientas = ({ ids, estado, tipoInicial, onCerrar }: { ids: number[] | null; estado: EstadoClienta | 'todas'; tipoInicial?: TipoAviso; onCerrar: () => void }) => {
  const [tipo, setTipo] = useState<TipoAviso>('fid_extranamos')
  const [lista, setLista] = useState<Mensaje[] | null>(null)
  const [armando, setArmando] = useState(false)
  useEffect(() => { if (ids) { setTipo(tipoInicial ?? PORESTADO[estado] ?? 'fid_extranamos'); setLista(null) } }, [ids, estado, tipoInicial])
  if (!ids) return null
  const armar = async () => {
    setArmando(true)
    try {
      const [cfg, negocio] = await Promise.all([leerConfigAvisos(), valoresDelNegocio()])
      const r = await avisosFidelidad({ cfg, negocio, soloClientas: ids, tipo })
      const fuera = [r.sinPermiso ? `${r.sinPermiso} no acepta${r.sinPermiso === 1 ? '' : 'n'} avisos` : '', r.recientes ? `${r.recientes} ya recibi${r.recientes === 1 ? 'ó' : 'eron'} uno hace poco` : ''].filter(Boolean)
      if (fuera.length) toast.info(`Quedan afuera: ${fuera.join(' y ')}.`)
      if (!r.mensajes.length) { toast.info('No queda ninguna para avisar.'); onCerrar(); return }
      setLista(r.mensajes)
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo armar la lista') } finally { setArmando(false) }
  }
  if (lista) return <BandejaAvisos abierta lista={lista} titulo={`${DEF[tipo].nombre} · ${lista.length} clienta${lista.length === 1 ? '' : 's'}`} onCerrar={onCerrar} />
  return (
    <Dialogo abierto titulo={`Mandar aviso a estas ${ids.length}`} onCerrar={onCerrar}
      acciones={<><Boton onClick={onCerrar}>Cancelar</Boton><Boton principal disabled={armando} onClick={() => void armar()}>{armando ? 'Armando…' : 'Armar la lista'}</Boton></>}>
      <div className="flex flex-col gap-3">
        <label className={etiqueta}>Qué aviso
          <select value={tipo} onChange={e => setTipo(e.target.value as TipoAviso)} className={campo}>
            {TIPOS.map(t => <option key={t} value={t}>{DEF[t].nombre}</option>)}
          </select>
        </label>
        <p className="text-[13px] text-texto-2">Se arma la lista con el texto de cada una para mandarlo por WhatsApp, una por una. Solo a las que aceptan avisos y que no recibieron un aviso de fidelidad hace poco.</p>
      </div>
    </Dialogo>
  )
}
