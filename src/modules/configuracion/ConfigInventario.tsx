import { useEffect, useState } from 'react'
import { DIAS_AVISO_POR_DEFECTO, guardarDiasAviso, leerDiasAviso } from '../../lib/lotes'
import { useEdicion } from '../../lib/permisos'
import { toast } from '../../store/toastStore'
import { useCodigosStore } from '../../lib/codigosCompartidos'
import { soporteVigente } from '../../lib/licencia'
import { ConfigBalanza } from './ConfigBalanza'
import { ConfigQuePedir } from './ConfigQuePedir'
import { getDb } from '../../db'
import { leerInfoCajas } from '../../lib/miCaja'
import { rehacerStock } from '../../sync/stock'
import { useInventarioStore } from '../../store/inventarioStore'

/** Configuración → Inventario. */
export const ConfigInventario = () => {
  const ed = useEdicion('configuracion')
  const bloqueado = 'disabled' in ed
  const [dias, setDias] = useState(String(DIAS_AVISO_POR_DEFECTO))
  const [guardado, setGuardado] = useState(String(DIAS_AVISO_POR_DEFECTO))

  const codigos = useCodigosStore()
  useEffect(() => { void codigos.cargar().catch(e => console.error('config códigos', e)) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const cambiar = (c: { compartir?: boolean; buscar?: boolean }) =>
    codigos.guardar(c).then(() => toast.success('Guardado')).catch(e => toast.error(e instanceof Error ? e.message : 'No se pudo guardar'))

  useEffect(() => {
    leerDiasAviso().then(n => { setDias(String(n)); setGuardado(String(n)) }).catch(e => console.error('dias aviso', e))
  }, [])

  const guardar = async () => {
    if (dias === guardado) return
    const n = Number(dias)
    try {
      await guardarDiasAviso(n)
      setGuardado(dias)
      toast.success('Guardado')
    } catch (e) {
      setDias(guardado)
      toast.error(e instanceof Error ? e.message : 'No se pudo guardar')
    }
  }

  return (
    <div className="max-w-2xl flex flex-col gap-5 text-cuerpo text-texto">
      <header>
        <h2 className="font-mono text-etiqueta uppercase text-texto-3">Vencimientos y balanza</h2>
        <p className="text-[12px] text-texto-3">Lotes y vencimientos, qué pedir, códigos de balanza y la base compartida de códigos.</p>
      </header>

      <fieldset className="m-0 flex flex-col gap-1 rounded-panel border border-borde bg-superficie px-5 py-4" disabled={bloqueado} title={ed.title}>
        <label className="flex flex-wrap items-center gap-2 text-seccion font-medium">
          Avisar vencimientos con
          <input value={dias} onChange={e => setDias(e.target.value.replace(/\D/g, '').slice(0, 3))} onBlur={() => void guardar()}
            onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
            inputMode="numeric" aria-label="Días de anticipación"
            className="h-9 w-16 rounded-control border border-borde-fuerte bg-superficie px-2 text-center font-mono text-[14px] outline-none focus:border-texto" />
          días de anticipación
        </label>
        <p className="mt-1 text-[13px] text-texto-2">
          En Inicio aparecen los lotes que vencen dentro de esos días («Por vencer») y los que ya vencieron, para venderlos primero o
          darlos de baja. Solo cuenta para los productos con trazabilidad por lote que tienen el vencimiento cargado.
        </p>
      </fieldset>

      <ConfigQuePedir />

      <ConfigBalanza />

      <fieldset className="m-0 flex flex-col gap-3 rounded-panel border border-borde bg-superficie px-5 py-4" disabled={bloqueado} title={ed.title}>
        <legend className="sr-only">Base compartida de códigos</legend>
        <label className="flex cursor-pointer items-start gap-3">
          <input type="checkbox" checked={codigos.buscar} onChange={e => void cambiar({ buscar: e.target.checked })} className="mt-1 accent-acento" />
          <span>
            <span className="block text-seccion font-medium">Buscar el nombre en internet al escanear</span>
            <span className="mt-0.5 block text-[13px] text-texto-2">
              Cuando escaneás un código que no tenés cargado, Velora busca el nombre en la base compartida de Velora y en Open Food Facts
              (hasta 3 segundos) y lo deja escrito en el Alta rápida para que lo revises. Sin internet, lo escribís a mano.
            </span>
          </span>
        </label>
        <label className="flex cursor-pointer items-start gap-3 border-t border-borde pt-3">
          <input type="checkbox" checked={codigos.compartir} onChange={e => void cambiar({ compartir: e.target.checked })} className="mt-1 accent-acento" />
          <span>
            <span className="block text-seccion font-medium">Compartir nombres de productos con la base de Velora</span>
            <span className="mt-0.5 block text-[13px] text-texto-2">
              Al crear o editar un producto, Velora manda solo el código de barras y el nombre, y solo de los códigos de fabricante
              (EAN o UPC; nunca los que empiezan con 20 a 29, que son de balanza o propios). Nunca se comparten precios, costos, stock,
              ventas, clientes ni el nombre de tu negocio. Así otros comercios encuentran el nombre al escanear, y vos el de ellos.
            </span>
          </span>
        </label>
        {!soporteVigente() && <p className="text-[12px] text-texto-3">Necesita el soporte al día: sin soporte, Velora solo busca en tu inventario y el nombre se carga a mano.</p>}
      </fieldset>
      <RecalcularStock bloqueado={bloqueado} />
    </div>
  )
}

/** Multi-local: rehace el stock de este local (y el de "Todos los locales") desde los movimientos. */
const RecalcularStock = ({ bloqueado }: { bloqueado: boolean }) => {
  const [visible, setVisible] = useState(false)
  const [haciendo, setHaciendo] = useState(false)
  useEffect(() => { leerInfoCajas().then(i => setVisible(i.stockPorLocal)).catch(() => setVisible(false)) }, [])
  if (!visible) return null
  const recalcular = async () => {
    setHaciendo(true)
    try {
      await rehacerStock(await getDb(), { todos: true })
      await useInventarioStore.getState().cargarProductos()
      toast.success('Stock recalculado desde los movimientos')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo recalcular el stock') }
    finally { setHaciendo(false) }
  }
  return (
    <fieldset className="m-0 flex flex-col gap-2 rounded-panel border border-borde bg-superficie px-5 py-4" disabled={bloqueado}>
      <legend className="float-left mb-1 p-0 text-[15px] font-semibold">Recalcular stock</legend>
      <p className="clear-both text-[13px] text-texto-2">
        Con varios locales, el stock de cada uno es la suma de sus movimientos (ventas, ingresos, ajustes, traspasos), los de todas las
        cajas del local. Velora lo actualiza solo; usalo si un número te parece raro: lo vuelve a sumar todo. No cambia ningún movimiento.
      </p>
      <button type="button" onClick={() => void recalcular()} disabled={haciendo}
        className="h-10 self-start rounded-pastilla border border-borde-fuerte bg-superficie px-4 text-cuerpo font-medium hover:bg-superficie-suave disabled:opacity-40">
        {haciendo ? 'Recalculando…' : 'Recalcular stock'}
      </button>
    </fieldset>
  )
}
