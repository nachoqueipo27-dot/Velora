import { paramsVentaPorNumero, SQL_VENTA_POR_NUMERO } from '../../lib/numeracion'
import { useEffect, useMemo, useRef, useState } from 'react'
import { LifeBuoy, Package, Receipt, Search, Truck, User, X } from 'lucide-react'
import { BotonCamara } from '../escaneo/BotonCamara'
import { getDb } from '../../db'
import { cn } from '../../lib/utils'
import { puede } from '../../lib/permisos'
import { pantallaPrendida } from '../../lib/modulos'
import { formatearPesos } from '../../lib/dinero'
import { buscarPorCodigo, normalizarCodigo } from '../../lib/codigos'
import { useCapturaEscaneo } from '../../lib/escaneo'
import { useAtajosStore } from '../../store/atajosStore'
import { useNavigationStore } from '../../store/navigationStore'
import { useInventarioStore } from '../../store/inventarioStore'
import { useClientesStore } from '../../store/clientesStore'
import { usePosStore } from '../../store/posStore'
import { itemsDeVentas } from '../../store/cajaStore'
import { BotonesVenta } from '../ticket/BotonesVenta'
import { toast } from '../../store/toastStore'
import { UNIDAD_ABREVIADA } from '../../types/inventario'
import type { ItemVentaCaja } from '../../types/caja'
import { buscarAyuda } from '../../modules/ayuda/contenido'
import { abrirAyuda } from '../../modules/ayuda/store'

// Buscador global (barra superior y Ctrl+K): productos (nombre, SKU o código), clientes, ventas
// (por número) y proveedores. Cada grupo aparece solo si el rol ve ese módulo. Enter abre el
// primero (o el marcado con las flechas). Escanear con el lector abre el producto.
// 42b: también la Ayuda (guías, problemas y palabras), al final y sin internet.

type Tipo = 'producto' | 'cliente' | 'venta' | 'proveedor' | 'ayuda'
interface Resultado { tipo: Tipo; id: number; titulo: string; detalle: string; extra?: string; numero?: number; /** Ayuda: 'guia:id', 'problemas:id' o 'glosario:palabra'. */ ayuda?: string }

const GRUPOS: { tipo: Tipo; label: string; icono: typeof Package }[] = [
  { tipo: 'producto', label: 'Productos', icono: Package },
  { tipo: 'cliente', label: 'Clientes', icono: User },
  { tipo: 'venta', label: 'Ventas', icono: Receipt },
  { tipo: 'proveedor', label: 'Proveedores', icono: Truck },
  { tipo: 'ayuda', label: 'Ayuda', icono: LifeBuoy },
]

import { numeroVenta } from '../../lib/ticket/contenido' // "Caja 2 · N.º 000142" con multi-local
import { filtroModulo } from '../../lib/compartir'
const FORMA: Record<string, string> = { efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta', saldo_favor: 'Saldo a favor', cambio: 'Cambio' }

async function buscar(q: string): Promise<Resultado[]> {
  const db = await getDb()
  const texto = `%${q.replace(/[%_]/g, '')}%`
  // DNI/CUIT: solo con 3 dígitos o más (como en el resto de los buscadores de clientes).
  const digitosDoc = q.replace(/\D/g, '').length >= 3 ? q.replace(/\D/g, '') : ''
  const res: Resultado[] = []
  if (puede('inventario', 'ver') || puede('punto-venta', 'ver')) {
    const codigo = normalizarCodigo(q) ?? q
    const filas = await db.select<any[]>(
      `SELECT p.id, p.nombre, p.precio, p.codigo_sku, p.stock, p.unidad_medida, p.tipo, p.controla_stock FROM productos p
       WHERE COALESCE(p.activo, 1) = 1 AND (p.nombre LIKE ? OR p.codigo_sku LIKE ?
         OR EXISTS (SELECT 1 FROM productos_codigos c WHERE c.producto_id = p.id AND c.codigo = ?))
       ORDER BY p.nombre LIMIT 6`, [texto, texto, codigo])
    for (const p of filas) res.push({
      tipo: 'producto', id: p.id, titulo: p.nombre || 'Producto sin nombre',
      detalle: [p.codigo_sku, p.tipo === 'conjunto' ? 'Conjunto' : p.controla_stock === 0 ? null : `Stock ${p.stock ?? 0} ${UNIDAD_ABREVIADA[p.unidad_medida as keyof typeof UNIDAD_ABREVIADA] ?? ''}`.trim()].filter(Boolean).join(' · '),
      extra: formatearPesos(p.precio ?? 0),
    })
  }
  if (puede('clientes', 'ver')) {
    const filas = await db.select<any[]>(
      // DNI/CUIT: se compara sin puntos, guiones ni espacios.
      `SELECT id, nombre, telefono, email, documento FROM clientes
       WHERE (nombre LIKE ? OR telefono LIKE ? OR email LIKE ?
          OR (? <> '' AND REPLACE(REPLACE(REPLACE(COALESCE(documento, ''), '.', ''), '-', ''), ' ', '') LIKE ?))
         AND ${await filtroModulo('clientes', 'clientes', 'clientes')}
       ORDER BY nombre LIMIT 5`,
      [texto, texto, texto, digitosDoc, `%${digitosDoc}%`])
    for (const c of filas) res.push({ tipo: 'cliente', id: c.id, titulo: c.nombre, detalle: [c.telefono, c.documento, c.email].filter(Boolean).join(' · ') })
  }
  const numero = /^#?\s*(\d{1,7})$/.exec(q.trim())?.[1]
  if (numero && (puede('caja-diaria', 'ver') || puede('reportes', 'ver'))) {
    const filas = await db.select<any[]>(
      `SELECT v.id, v.numero, v.total_final, v.forma_pago, v.fecha, v.empleado_nombre FROM ventas_pos v WHERE ${SQL_VENTA_POR_NUMERO}`, paramsVentaPorNumero(Number(numero)))
    for (const v of filas) res.push({
      tipo: 'venta', id: v.id, numero: v.numero, titulo: `Venta ${numeroVenta(v.numero)}`,
      detalle: `${new Date(v.fecha).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })} · ${FORMA[v.forma_pago] ?? v.forma_pago}${v.empleado_nombre ? ` · ${v.empleado_nombre}` : ''}`,
      extra: formatearPesos(v.total_final),
    })
  }
  if (puede('proveedores', 'ver') && pantallaPrendida('proveedores')) {
    const filas = await db.select<any[]>(
      `SELECT id, nombre, rubro, telefono FROM proveedores WHERE nombre LIKE ? OR rubro LIKE ? ORDER BY nombre LIMIT 5`, [texto, texto])
    for (const p of filas) res.push({ tipo: 'proveedor', id: p.id, titulo: p.nombre, detalle: [p.rubro, p.telefono].filter(Boolean).join(' · ') })
  }
  // Ayuda: las guías que mejor coinciden, un problema y una palabra (sin internet).
  if (puede('ayuda', 'ver') && !numero) {
    const a = buscarAyuda(q)
    const items = [
      ...a.guias.slice(0, 3).map(({ guia: g }) => ({ titulo: g.titulo, detalle: `Guía · ${g.minutos} min`, ayuda: `guia:${g.id}` })),
      ...a.problemas.slice(0, 1).map(({ problema: p }) => ({ titulo: p.titulo, detalle: 'Algo no anda', ayuda: `problemas:${p.id}` })),
      ...a.glosario.slice(0, 1).map(({ palabra: p }) => ({ titulo: p.palabra, detalle: 'En palabras simples', ayuda: `glosario:${p.palabra}` })),
    ]
    items.forEach((it, i) => res.push({ tipo: 'ayuda', id: i, ...it }))
  }
  return res
}

/** Abre un producto: su ficha en Inventario o, sin acceso a Inventario, lo suma a la venta. */
async function abrirProducto(id: number, tipo: 'simple' | 'conjunto') {
  const nav = useNavigationStore.getState()
  if (puede('inventario', 'ver') && pantallaPrendida('inventario/productos')) {
    const inv = useInventarioStore.getState()
    if (inv.productos.length === 0) await inv.cargarProductos()
    const p = useInventarioStore.getState().productos.find(x => x.id === id)
    if (p) { useInventarioStore.getState().seleccionarProducto(p); nav.setModule('inventario'); return }
  }
  if (puede('punto-venta', 'editar')) {
    await usePosStore.getState().agregarProducto(id, tipo)
    nav.setModule('punto-venta')
    return
  }
  toast.info('Tu rol no puede abrir productos')
}

export const BuscadorGlobal = () => {
  const { buscadorAbierto, cerrarBuscador } = useAtajosStore()
  const [q, setQ] = useState('')
  const [resultados, setResultados] = useState<Resultado[]>([])
  const [buscando, setBuscando] = useState(false)
  const [marcado, setMarcado] = useState(0)
  const [venta, setVenta] = useState<{ r: Resultado; items: ItemVentaCaja[] | null } | null>(null)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => { if (buscadorAbierto) { setQ(''); setResultados([]); setVenta(null); setTimeout(() => input.current?.focus(), 0) } }, [buscadorAbierto])

  useEffect(() => {
    if (!buscadorAbierto) return
    const t = q.trim()
    if (t.length < 2 && !/^#?\d+$/.test(t)) { setResultados([]); return }
    let vigente = true
    setBuscando(true)
    const espera = setTimeout(() => {
      buscar(t).then(r => { if (vigente) { setResultados(r); setMarcado(0) } })
        .catch(e => console.error('buscador', e))
        .finally(() => { if (vigente) setBuscando(false) })
    }, 150)
    return () => { vigente = false; clearTimeout(espera) }
  }, [q, buscadorAbierto])

  // Con el buscador abierto, el lector abre el producto escaneado.
  useCapturaEscaneo(buscadorAbierto, codigo => {
    buscarPorCodigo(codigo).then(r => {
      if (!r) { toast.info(`El código ${codigo} no está en el inventario`); return }
      cerrarBuscador()
      void abrirProducto(r.producto.id, r.producto.tipo === 'conjunto' ? 'conjunto' : 'simple')
    }).catch(e => console.error('buscador: escaneo', e))
  })

  // Orden de los resultados en pantalla (agrupados), para las flechas y Enter.
  const ordenados = useMemo(() => GRUPOS.flatMap(g => resultados.filter(r => r.tipo === g.tipo)), [resultados])

  const abrir = async (r: Resultado) => {
    const nav = useNavigationStore.getState()
    try {
      switch (r.tipo) {
        case 'producto': {
          const tipo = (await (await getDb()).select<{ tipo: string }[]>('SELECT tipo FROM productos WHERE id = ?', [r.id]))[0]?.tipo
          cerrarBuscador()
          await abrirProducto(r.id, tipo === 'conjunto' ? 'conjunto' : 'simple')
          break
        }
        case 'cliente': {
          const st = useClientesStore.getState()
          if (st.clientes.length === 0) await st.cargarClientes()
          const c = useClientesStore.getState().clientes.find(x => x.id === r.id)
          cerrarBuscador()
          if (c) { useClientesStore.getState().seleccionarCliente(c); nav.setModule('clientes') }
          break
        }
        case 'venta':
          setVenta({ r, items: null })
          itemsDeVentas([r.id]).then(m => setVenta(v => (v && v.r.id === r.id ? { r, items: m[r.id] ?? [] } : v))).catch(() => setVenta(v => v && { ...v, items: [] }))
          break
        case 'proveedor':
          cerrarBuscador()
          nav.pedir({ modulo: 'proveedores', seccion: 'ficha', id: r.id })
          break
        case 'ayuda': {
          cerrarBuscador()
          const [seccion, ...resto] = (r.ayuda ?? '').split(':')
          abrirAyuda(seccion, resto.join(':'))
          break
        }
      }
    } catch (e) {
      console.error('buscador: abrir', e)
      toast.error('No se pudo abrir')
    }
  }

  if (!buscadorAbierto) return null

  const tecla = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); if (venta) setVenta(null); else cerrarBuscador() }
    if (venta) return
    if (e.key === 'ArrowDown') { e.preventDefault(); setMarcado(m => Math.min(ordenados.length - 1, m + 1)) }
    if (e.key === 'ArrowUp') { e.preventDefault(); setMarcado(m => Math.max(0, m - 1)) }
    if (e.key === 'Enter' && ordenados[marcado]) { e.preventDefault(); void abrir(ordenados[marcado]) }
  }

  return (
    <div className="fixed inset-0 z-[960] flex items-start justify-center bg-texto/30 p-6 pt-[12vh]" onMouseDown={e => { if (e.target === e.currentTarget) cerrarBuscador() }}>
      <div role="dialog" aria-modal="true" aria-label="Buscar" onKeyDown={tecla}
        className="flex max-h-[70vh] w-[600px] max-w-full flex-col overflow-hidden rounded-panel border border-borde bg-superficie text-cuerpo text-texto shadow-lg">
        <label className="flex h-14 shrink-0 items-center gap-3 border-b border-borde px-4">
          <Search size={18} className="shrink-0 text-texto-3" aria-hidden="true" />
          <span className="sr-only">Buscar</span>
          <input ref={input} value={q} onChange={e => setQ(e.target.value)}
            placeholder="Producto, código, cliente, venta (#124), proveedor o ayuda"
            className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-texto-3" />
          <BotonCamara soloIcono className="h-8 px-2.5" />
          <kbd className="rounded-[5px] border border-borde-fuerte bg-fondo px-1.5 py-px font-mono text-[11px] text-texto-2">Esc</kbd>
        </label>

        {venta ? (
          <div className="flex min-h-0 flex-col gap-3 overflow-y-auto p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-titulo font-semibold">{venta.r.titulo}</div>
                <div className="mt-0.5 text-[12px] text-texto-2">{venta.r.detalle}</div>
              </div>
              <button type="button" onClick={() => setVenta(null)} aria-label="Volver a los resultados" className="rounded-control p-1 text-texto-3 hover:bg-superficie-suave hover:text-texto"><X size={16} /></button>
            </div>
            {!venta.items ? <p className="text-texto-3">Cargando…</p> : venta.items.length === 0 ? <p className="text-texto-2">Esta venta no tiene ítems guardados.</p> : (
              <table className="w-full border-collapse text-[13px] tabular-nums">
                <thead><tr className="text-left font-mono text-[11px] uppercase tracking-[0.06em] text-texto-3">
                  <th className="py-2 font-normal">Producto</th><th className="py-2 text-right font-normal">Cant.</th>
                  <th className="py-2 text-right font-normal">Precio</th><th className="py-2 text-right font-normal">Subtotal</th>
                </tr></thead>
                <tbody>
                  {venta.items.map(i => (
                    <tr key={i.id} className="border-t border-borde">
                      <td className="py-2">{i.nombre}</td>
                      <td className="py-2 text-right font-mono">{i.cantidad.toLocaleString('es-AR', { maximumFractionDigits: 3 })}{i.unidadMedida === 'unidad' ? '' : ` ${UNIDAD_ABREVIADA[i.unidadMedida]}`}</td>
                      <td className="py-2 text-right font-mono text-texto-2">{formatearPesos(i.precioUnitario)}</td>
                      <td className="py-2 text-right font-mono font-medium">{formatearPesos(i.subtotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div className="flex justify-between border-t border-borde pt-3 font-medium"><span>Total</span><span className="font-mono">{venta.r.extra}</span></div>
            {venta.r.numero != null && (
              <div className="flex flex-wrap justify-end gap-2 pt-1">
                <BotonesVenta ventaId={venta.r.id} numero={venta.r.numero} onAccion={cerrarBuscador} />
              </div>
            )}
          </div>
        ) : (
          <div className="min-h-0 overflow-y-auto py-2">
            {q.trim().length < 2 && !/^#?\d+$/.test(q.trim()) ? (
              <p className="px-4 py-6 text-center text-texto-3">Escribí al menos 2 letras, o escaneá un código.</p>
            ) : ordenados.length === 0 ? (
              <p className="px-4 py-6 text-center text-texto-3">{buscando ? 'Buscando…' : 'No se encontró nada.'}</p>
            ) : GRUPOS.map(g => {
              const lista = ordenados.filter(r => r.tipo === g.tipo)
              if (lista.length === 0) return null
              return (
                <div key={g.tipo} className="py-1">
                  <div className="px-4 pb-1 pt-2 font-mono text-etiqueta uppercase text-texto-3">{g.label}</div>
                  {lista.map(r => {
                    const i = ordenados.indexOf(r)
                    const Icono = g.icono
                    return (
                      <button key={`${r.tipo}-${r.id}`} type="button" onClick={() => void abrir(r)} onMouseEnter={() => setMarcado(i)}
                        className={cn('flex w-full items-center gap-3 px-4 py-2.5 text-left', i === marcado ? 'bg-superficie-suave' : '')}>
                        <Icono size={15} className="shrink-0 text-texto-3" aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{r.titulo}</span>
                          {r.detalle && <span className="block truncate text-[12px] text-texto-2">{r.detalle}</span>}
                        </span>
                        {r.extra && <span className="shrink-0 font-mono text-[13px] tabular-nums">{r.extra}</span>}
                        {i === marcado && <kbd className="shrink-0 rounded-[5px] border border-borde-fuerte bg-fondo px-1.5 font-mono text-[11px] text-texto-2">Enter</kbd>}
                      </button>
                    )
                  })}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
