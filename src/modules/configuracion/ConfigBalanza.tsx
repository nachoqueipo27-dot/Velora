import { useEffect, useState } from 'react'
import { Info } from 'lucide-react'
import { useEscaneoStore } from '../../store/escaneoStore'
import { useEdicion } from '../../lib/permisos'
import { useCapturaEscaneo } from '../../lib/escaneo'
import { toast } from '../../store/toastStore'
import { cn } from '../../lib/utils'
import { formatearPesos, porCantidad } from '../../lib/dinero'
import { verificadorValido } from '../../lib/barras'
import {
  PREFIJOS_BALANZA, cantidadDeEtiqueta, digitosValor, leerEtiqueta, partesCodigo, productoPorPLU, textoValor, type ConfigBalanza as Config,
} from '../../lib/balanza'
import type { Producto } from '../../types/inventario'

// Configuración → Productos y stock → Balanza y venta por peso (Codigos.dc.html, desde 3.5.0). Apagado por defecto.

const campoMono = 'h-10 rounded-control border border-borde-fuerte bg-superficie px-3 font-mono text-[14px] text-texto outline-none focus:border-texto disabled:opacity-50'
const etiqueta = 'flex flex-col gap-1.5 text-[13px] text-texto-2'

const Ayuda = ({ children }: { children: React.ReactNode }) => (
  <div className="flex items-start gap-2 rounded-control bg-superficie-suave px-3 py-2.5 text-[12.5px] leading-normal text-texto-2">
    <Info size={14} className="mt-0.5 shrink-0 text-texto-3" aria-hidden="true" /><span>{children}</span>
  </div>
)

/** Por qué el código de prueba no es una etiqueta, o null. */
function motivoInvalido(codigo: string, c: Config): string | null {
  if (!/^\d+$/.test(codigo)) return 'Solo números.'
  if (codigo.length !== 13) return `Tiene ${codigo.length} dígitos: las etiquetas de balanza tienen 13.`
  if (!codigo.startsWith(c.prefijo)) return `No empieza con ${c.prefijo} (el prefijo elegido).`
  if (!verificadorValido(codigo)) return 'El último dígito (verificador) no coincide: revisá que esté bien escrito.'
  return null
}

export const ConfigBalanza = () => {
  const ed = useEdicion('configuracion')
  const bloqueado = 'disabled' in ed
  const { config, guardar } = useEscaneoStore()
  const c = config.balanza
  const cambiar = (cambios: Partial<Config>) =>
    guardar({ balanza: { ...c, ...cambios } }).then(() => toast.success('Guardado')).catch(e => toast.error(e instanceof Error ? e.message : 'No se pudo guardar'))

  const [prueba, setPrueba] = useState('')
  const [enfocado, setEnfocado] = useState(false)
  const [producto, setProducto] = useState<Producto | null | undefined>(undefined)
  // Con el campo de prueba enfocado, la etiqueta escaneada se escribe acá.
  useCapturaEscaneo(enfocado, codigo => setPrueba(codigo))

  const probar = { ...c, activo: true }
  const leida = prueba ? leerEtiqueta(prueba, probar) : null
  const motivo = prueba ? motivoInvalido(prueba, probar) : null
  useEffect(() => {
    setProducto(undefined)
    if (!leida) return
    let vivo = true
    productoPorPLU(leida.plu).then(p => { if (vivo) setProducto(p) }).catch(() => { if (vivo) setProducto(null) })
    return () => { vivo = false }
  }, [leida?.codigo, leida?.plu]) // eslint-disable-line react-hooks/exhaustive-deps

  const partes = partesCodigo(prueba.padEnd(13, '·'), c)
  const nValor = digitosValor(c)
  const cantidad = leida && producto ? cantidadDeEtiqueta(leida, producto) : null
  const seCobra = leida && producto
    ? (leida.trae === 'precio' ? leida.importe : cantidad !== null ? porCantidad(producto.precio, cantidad) : null)
    : null

  return (
    <fieldset className="m-0 flex flex-col gap-3.5 rounded-panel border border-borde bg-superficie px-5 py-[18px]" disabled={bloqueado} title={ed.title}>
      <legend className="sr-only">Códigos de balanza</legend>
      <label className="flex cursor-pointer items-start gap-3">
        <input type="checkbox" checked={c.activo} onChange={e => void cambiar({ activo: e.target.checked })} className="mt-1 accent-acento" />
        <span>
          <span className="block text-[15px] font-semibold">Códigos de balanza</span>
          <span className="mt-0.5 block text-[13px] text-texto-2">Para carnicerías, fiambrerías y verdulerías. El código trae el peso o el precio.</span>
        </span>
      </label>
      <Ayuda>
        Las balanzas que imprimen etiquetas ponen dentro del código qué producto es y cuánto pesa (o cuánto cuesta). Activalo si usás una.
        Los valores de abajo sirven para la mayoría; si tu balanza usa otro formato, pegá un código real en «Probar código» y ajustalos hasta que el
        resultado coincida con la etiqueta. A cada producto le cargás su número de la balanza en «Código de balanza (PLU)».
      </Ayuda>

      <div className={cn('grid grid-cols-2 gap-3', !c.activo && 'opacity-60')}>
        <label className={etiqueta}>Prefijo
          <select value={c.prefijo} onChange={e => void cambiar({ prefijo: e.target.value })} className={cn(campoMono, 'px-2.5')}>
            {PREFIJOS_BALANZA.map(p => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>
        <label className={etiqueta}>Dígitos del producto
          <select value={c.digitosProducto} onChange={e => void cambiar({ digitosProducto: Number(e.target.value) })} className={cn(campoMono, 'px-2.5')}>
            {[4, 5, 6].map(n => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <label className={etiqueta}>El código trae
          <select value={c.trae} onChange={e => { const trae = e.target.value as Config['trae']; void cambiar({ trae, decimales: trae === 'peso' ? 3 : 0 }) }}
            className={cn(campoMono, 'px-2.5 font-sans')}>
            <option value="precio">Precio</option>
            <option value="peso">Peso</option>
          </select>
        </label>
        <label className={etiqueta}>Decimales
          <select value={c.decimales} onChange={e => void cambiar({ decimales: Number(e.target.value) })} className={cn(campoMono, 'px-2.5')}>
            {(c.trae === 'peso' ? [2, 3] : [0, 1, 2]).map(n => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      </div>
      <Ayuda>
        <strong className="font-medium">Prefijo:</strong> los primeros dígitos que marcan que es un código de balanza (casi siempre 20; el 29 queda para los códigos
        internos de Velora). <strong className="font-medium">Dígitos del producto:</strong> el número de producto (PLU) que cargaste en la balanza; el valor usa
        los {nValor} que siguen. <strong className="font-medium">Decimales:</strong> {c.trae === 'peso' ? `con 3, "00750" se lee como 0,750 kg.` : `con 0, "08450" se lee como $ 8.450; con 2, como $ 84,50.`}
      </Ayuda>

      <div className="flex flex-col gap-2.5 border-t border-borde pt-3.5">
        <div className="text-[13px] text-texto-2">
          Formato: <span className="font-mono text-texto">PP {'C'.repeat(c.digitosProducto)} {'V'.repeat(nValor)} D</span> · prefijo, producto, {c.trae === 'peso' ? 'peso' : 'precio'} y dígito verificador
        </div>
        <label className={etiqueta}>Probar código
          <input value={prueba} onChange={e => setPrueba(e.target.value.replace(/\s/g, '').slice(0, 13))} onFocus={() => setEnfocado(true)} onBlur={() => setEnfocado(false)}
            placeholder="Escaneá o escribí una etiqueta" inputMode="numeric"
            className="h-11 rounded-control border-2 border-texto bg-superficie px-3 font-mono text-[16px] text-texto outline-none" />
        </label>
        <div aria-hidden="true" className="flex gap-0.5 font-mono text-[16px]">
          <span className="rounded-[6px] bg-superficie-suave px-2 py-1.5">{partes.prefijo}</span>
          <span className="rounded-[6px] bg-acento-suave px-2 py-1.5">{partes.producto}</span>
          <span className="rounded-[6px] bg-ok-suave px-2 py-1.5">{partes.valor}</span>
          <span className="rounded-[6px] bg-superficie-suave px-2 py-1.5">{partes.verificador}</span>
        </div>
        {prueba && motivo && <p role="alert" className="text-[13px] text-error">{motivo}</p>}
        {leida && (
          <div className="flex flex-col text-[14px]" role="status">
            <div className="flex justify-between border-b border-borde py-2">
              <span className="text-texto-2">Producto ({leida.pluEtiqueta})</span>
              <span className={cn(producto === null && 'text-alerta')}>{producto === undefined ? '…' : producto ? producto.nombre : 'No hay ningún producto con ese PLU'}</span>
            </div>
            <div className="flex justify-between border-b border-borde py-2">
              <span className="text-texto-2">{leida.trae === 'peso' ? 'Peso' : 'Precio'} ({leida.partes.valor})</span>
              <span className="font-mono">{textoValor(leida)}</span>
            </div>
            {producto && leida.trae === 'precio' && (
              <div className="flex justify-between border-b border-borde py-2">
                <span className="text-texto-2">Cantidad</span>
                <span className="font-mono">{cantidad === null ? 'sin precio por kg' : `${cantidad.toLocaleString('es-AR', { minimumFractionDigits: 3 })} kg`}</span>
              </div>
            )}
            <div className="flex justify-between py-2">
              <span className="text-texto-2">Se cobra</span>
              <span className="font-mono font-semibold">{seCobra === null ? '—' : formatearPesos(seCobra)}</span>
            </div>
          </div>
        )}
        {!c.activo && <p className="text-[12px] text-texto-3">Está apagado: el lector todavía no reconoce las etiquetas. La prueba funciona igual.</p>}
      </div>
    </fieldset>
  )
}
