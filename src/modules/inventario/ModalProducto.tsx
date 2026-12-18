import { ALICUOTAS } from '../../lib/arca/tipos'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { useInventarioStore, type ComponenteInput, type NuevoProducto } from '../../store/inventarioStore'
import {
  TRAZABILIDAD_OPCIONES, UNIDADES_MEDIDA, permiteDecimales,
  type Producto, type Trazabilidad, type UnidadMedida,
} from '../../types/inventario'
import { ImagenCropper } from './components/ImagenCropper'
import { ComponentesList } from './components/ComponentesList'
import { SeccionCodigos } from './components/SeccionCodigos'
import { cargarCodigos, type CodigoProducto } from '../../lib/codigos'
import { toast } from '../../store/toastStore'
import { Plus } from 'lucide-react'
import { aCentavos, aPesos } from '../../lib/dinero'
import { useEdicion } from '../../lib/permisos'
import { Boton, Dialogo, Segmentado, campo } from '../../components/ui/kit'
import { useModulo } from '../../lib/modulos'
import { SeccionGastronomia } from './components/SeccionGastronomia'
import { useNavigationStore } from '../../store/navigationStore'

interface ModalProductoProps {
  open: boolean
  onClose: () => void
  producto?: Producto | null
  tipoInicial?: 'simple' | 'conjunto'
}

const num = (v: string) => (v === '' ? 0 : Number(v))

const AYUDA_TRAZABILIDAD: Record<Trazabilidad, string> = {
  ninguna: 'El stock es un solo número.',
  lote: 'Cada ingreso guarda su lote y su vencimiento; al vender se descuenta primero el que vence antes.',
  serie: 'Queda marcado como producto con número de serie (por ahora Velora no lo pide al vender).',
}

/** Sección del formulario: título y sus campos. */
const Seccion = ({ titulo, children }: { titulo: string; children: ReactNode }) => (
  <section className="flex flex-col gap-3 border-t border-borde pt-4 first:border-0 first:pt-0">
    <h3 className="font-mono text-etiqueta uppercase text-texto-3">{titulo}</h3>
    {children}
  </section>
)

/** Campo con su etiqueta y la línea de ayuda debajo. */
const Campo = ({ label, ayuda, error, children, className }: { label: ReactNode; ayuda?: string; error?: string; children: ReactNode; className?: string }) => (
  <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
    <span className="text-[12px] text-texto-2">{label}</span>
    {children}
    {error ? <span className="text-[12px] text-error">{error}</span> : ayuda && <span className="text-[12px] leading-snug text-texto-3">{ayuda}</span>}
  </div>
)

/** Crear o editar un producto (o un conjunto), por secciones y con ayuda en cada opción. */
export const ModalProducto = ({ open, onClose, producto, tipoInicial = 'simple' }: ModalProductoProps) => {
  const { productos, categorias, crearProducto, actualizarProducto, crearCategoria, cargarCategorias, cargarComponentes } = useInventarioStore()
  const ed = useEdicion('inventario')
  const esEdicion = !!producto

  const [tipo, setTipo] = useState<'simple' | 'conjunto'>(tipoInicial)
  const [nombre, setNombre] = useState('')
  const [descripcion, setDescripcion] = useState('')
  const [precio, setPrecio] = useState('')
  const [precioCosto, setPrecioCosto] = useState('')
  const [monedaCosto, setMonedaCosto] = useState<'ARS' | 'USD'>('ARS')
  const [codigoSku, setCodigoSku] = useState('')
  const [categoriaId, setCategoriaId] = useState<number | ''>('')
  const [stock, setStock] = useState('')
  const [stockMinimo, setStockMinimo] = useState('')
  const [trazabilidad, setTrazabilidad] = useState<Trazabilidad>('ninguna')
  const [garantiaMeses, setGarantiaMeses] = useState('')
  // 40 (ARCA): '' = la de Configuración → Facturación.
  const [alicuotaIva, setAlicuotaIva] = useState('')
  // 51: catálogo online.
  const [enCatalogo, setEnCatalogo] = useState(true)
  const [descripcionOnline, setDescripcionOnline] = useState('')
  const [plu, setPlu] = useState('')
  const [unidadMedida, setUnidadMedida] = useState<UnidadMedida>('unidad')
  const [imagen, setImagen] = useState<string | null>(null)
  const [componentes, setComponentes] = useState<ComponenteInput[]>([])
  const [codigos, setCodigos] = useState<CodigoProducto[]>([])
  const [nuevaCat, setNuevaCat] = useState('')
  const [mostrarNuevaCat, setMostrarNuevaCat] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [touched, setTouched] = useState(false)
  // 53: "Para gastronomía" (solo con la Carta QR o las Comandas prendidas).
  const conCarta = useModulo('carta'), conComandas = useModulo('comandas')
  const conPeso = useModulo('peso'), conTienda = useModulo('tienda'), conMayorista = useModulo('mayor')
  const gastronomia = conCarta || conComandas
  const sinStock = tipo === 'simple' && producto?.controlaStock === false

  useEffect(() => {
    if (!open) return
    cargarCategorias()
    if (producto) {
      setTipo(producto.tipo === 'conjunto' ? 'conjunto' : 'simple')
      setNombre(producto.nombre)
      setDescripcion(producto.descripcion)
      // El form muestra pesos; la base guarda centavos.
      setPrecio(String(aPesos(producto.precio)))
      setPrecioCosto(String(aPesos(producto.precioCosto)))
      setMonedaCosto(producto.monedaCosto)
      setCodigoSku(producto.codigoSku)
      setCategoriaId(producto.categoriaId ?? '')
      setStock(String(producto.stock))
      setStockMinimo(String(producto.stockMinimo))
      setTrazabilidad(producto.trazabilidad)
      setGarantiaMeses(producto.garantiaMeses != null ? String(producto.garantiaMeses) : '')
      setAlicuotaIva(producto.alicuotaIva ?? '')
      setEnCatalogo(producto.enCatalogo !== false)
      setDescripcionOnline(producto.descripcionOnline ?? '')
      setPlu(producto.plu ?? '')
      setUnidadMedida(producto.unidadMedida)
      setImagen(producto.imagen)
      if (producto.tipo === 'conjunto') {
        cargarComponentes(producto.id).then(comps =>
          setComponentes(comps.map(c => ({ componenteId: c.componenteId, cantidad: c.cantidad }))))
      } else setComponentes([])
      cargarCodigos(producto.id).then(setCodigos).catch(e => { console.error('cargarCodigos', e); setCodigos([]) })
    } else {
      setTipo(tipoInicial); setNombre(''); setDescripcion(''); setPrecio(''); setPrecioCosto('')
      setMonedaCosto('ARS'); setCodigoSku(''); setCategoriaId(''); setStock(''); setStockMinimo('')
      setTrazabilidad('ninguna'); setUnidadMedida('unidad'); setImagen(null); setComponentes([]); setCodigos([]); setPlu('')
      setEnCatalogo(true); setDescripcionOnline('')
    }
    setNuevaCat(''); setMostrarNuevaCat(false); setTouched(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, producto])

  const productosSimples = useMemo(
    () => productos.filter(p => p.tipo === 'simple' && p.id !== producto?.id),
    [productos, producto]
  )

  const nombreInvalido = nombre.trim() === ''
  const conjuntoSinComp = tipo === 'conjunto' && componentes.length === 0
  const stockAceptaDecimales = permiteDecimales(unidadMedida)
  const stockConDecimalInvalido = tipo === 'simple' && !stockAceptaDecimales && stock !== '' && !Number.isInteger(num(stock))
  const invalido = nombreInvalido || conjuntoSinComp || stockConDecimalInvalido

  // Si la unidad pasa a ser entera (Unidad/Caja) y el stock cargado tiene decimales,
  // se redondea al cambiar de unidad en vez de dejar que el usuario choque con el error.
  const handleUnidadMedida = (u: UnidadMedida) => {
    setUnidadMedida(u)
    if (!permiteDecimales(u) && stock !== '' && !Number.isInteger(num(stock))) {
      setStock(String(Math.round(num(stock))))
    }
  }

  const agregarCategoria = async () => {
    if (nuevaCat.trim() === '') return
    const id = await crearCategoria(nuevaCat.trim())
    if (id) setCategoriaId(id)
    setNuevaCat(''); setMostrarNuevaCat(false)
  }

  /** Devuelve si se guardó. */
  const handleGuardar = async (): Promise<boolean> => {
    if (invalido) { setTouched(true); return false }
    setGuardando(true)
    try {
      const payload: NuevoProducto = {
        nombre: nombre.trim(),
        tipo,
        descripcion: descripcion.trim(),
        categoriaId: categoriaId === '' ? null : Number(categoriaId),
        precio: aCentavos(num(precio)),
        precioCosto: aCentavos(num(precioCosto)),
        monedaCosto,
        codigoSku: codigoSku.trim(),
        stock: tipo === 'conjunto' ? 0 : num(stock),
        stockMinimo: num(stockMinimo),
        imagen,
        trazabilidad,
        garantiaMeses: garantiaMeses === '' ? null : Math.max(0, Math.round(Number(garantiaMeses) || 0)),
        alicuotaIva: alicuotaIva || null,
        enCatalogo,
        descripcionOnline,
        plu: tipo === 'simple' ? plu : null,
        unidadMedida,
        activo: producto?.activo ?? true,
        codigos,
      }
      if (esEdicion && producto) await actualizarProducto(producto.id, payload, componentes)
      else await crearProducto(payload, componentes)
      onClose()
      return true
    } catch (e) {
      // Ej.: un código que ya usa otro producto (el store dice cuál).
      console.error('guardar producto', e)
      toast.error(e instanceof Error ? e.message : 'No se pudo guardar el producto')
      return false
    } finally {
      setGuardando(false)
    }
  }
  // 61: el plato se edita en Gastronomía → Carta. Lo que se cambió acá se guarda antes.
  const editarEnLaCarta = async () => {
    if (!producto || (!('disabled' in ed) && !(await handleGuardar()))) return
    useNavigationStore.getState().pedir({ modulo: 'gastronomia', seccion: 'carta', id: producto.id })
  }

  // Margen que queda con lo cargado (solo con costo en pesos).
  const pv = aCentavos(num(precio)), pc = aCentavos(num(precioCosto))
  const margen = monedaCosto === 'ARS' && pv > 0 && pc > 0 ? ((pv - pc) / pv) * 100 : null

  return (
    <Dialogo abierto={open} onCerrar={onClose} ancho="w-[880px]"
      titulo={esEdicion ? 'Editar producto' : tipo === 'conjunto' ? 'Nuevo conjunto' : 'Nuevo producto'}
      acciones={<>
        <Boton onClick={onClose} disabled={guardando}>Cancelar</Boton>
        <Boton principal onClick={() => void handleGuardar()} disabled={guardando} {...ed}>{guardando ? 'Guardando…' : 'Guardar'}</Boton>
      </>}>
      <div className="grid gap-6 pb-1 md:grid-cols-[260px_minmax(0,1fr)]">
        {/* Imagen */}
        <div className="flex flex-col gap-1.5">
          <span className="text-[12px] text-texto-2">Imagen</span>
          <ImagenCropper value={imagen} onChange={setImagen} />
          <span className="text-[12px] text-texto-3">Opcional. Se ve en el punto de venta y en la ficha.</span>
        </div>

        <div className="flex flex-col gap-4">
          <Seccion titulo="Datos">
            <Campo label="Tipo" ayuda={tipo === 'conjunto'
              ? 'Un combo armado con otros productos: al venderlo descuenta el stock de cada componente.'
              : 'Un producto con su propio stock.'}>
              <Segmentado etiqueta="Tipo de producto" valor={tipo} onCambiar={setTipo}
                opciones={[{ id: 'simple', label: 'Simple' }, { id: 'conjunto', label: 'Conjunto' }]} />
            </Campo>
            <Campo label="Nombre *" error={touched && nombreInvalido ? 'Obligatorio' : undefined} ayuda="Como aparece en el punto de venta, el ticket y las etiquetas.">
              <input value={nombre} onChange={e => setNombre(e.target.value)} autoFocus className={campo} />
            </Campo>
            <Campo label="Descripción" ayuda="Opcional. Para detalles que no entran en el nombre.">
              <textarea rows={2} value={descripcion} onChange={e => setDescripcion(e.target.value)} className={cn(campo, 'h-auto resize-none py-2')} />
            </Campo>
            <Campo label={
              <span className="flex items-center justify-between">
                Categoría
                <button type="button" onClick={() => setMostrarNuevaCat(v => !v)} className="flex items-center gap-0.5 text-[12px] text-texto-2 hover:text-texto">
                  <Plus size={11} /> Nueva
                </button>
              </span>} ayuda="Para filtrar el inventario y los reportes.">
              {mostrarNuevaCat ? (
                <div className="flex gap-2">
                  <input value={nuevaCat} onChange={e => setNuevaCat(e.target.value)} placeholder="Nombre de la categoría" className={campo} />
                  <Boton principal onClick={agregarCategoria} {...ed}>Crear</Boton>
                </div>
              ) : (
                <select value={categoriaId} onChange={e => setCategoriaId(e.target.value === '' ? '' : Number(e.target.value))} className={campo}>
                  <option value="">Sin categoría</option>
                  {categorias.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                </select>
              )}
            </Campo>
          </Seccion>

          <Seccion titulo="Precio y costo">
            <div className="grid gap-3 sm:grid-cols-2">
              <Campo label="Precio de venta" ayuda="En pesos. Es el que cobra el punto de venta.">
                <input type="number" value={precio} onChange={e => setPrecio(e.target.value)} className={cn(campo, 'text-right font-mono')} />
              </Campo>
              <Campo label="Costo" ayuda={monedaCosto === 'USD'
                ? 'En dólares: Multimoneda puede recalcular el precio con el tipo de cambio.'
                : margen !== null ? `Lo que te cuesta reponerlo. Margen: ${margen.toLocaleString('es-AR', { maximumFractionDigits: 1 })}%.` : 'Lo que te cuesta reponerlo. Se usa para el margen.'}>
                <div className="flex gap-2">
                  <input type="number" value={precioCosto} onChange={e => setPrecioCosto(e.target.value)} className={cn(campo, 'flex-1 text-right font-mono')} />
                  <select value={monedaCosto} onChange={e => setMonedaCosto(e.target.value as 'ARS' | 'USD')} aria-label="Moneda del costo" className={cn(campo, 'w-20')}>
                    <option value="ARS">ARS</option>
                    <option value="USD">USD</option>
                  </select>
                </div>
              </Campo>
            </div>
          </Seccion>

          <Seccion titulo={tipo === 'simple' ? 'Stock y unidad' : 'Unidad'}>
              <div className="grid gap-3 sm:grid-cols-3">
                <Campo label="Unidad de medida" ayuda={stockAceptaDecimales ? 'Se vende con decimales (ej. 0,25).' : 'Se vende por unidades enteras.'}>
                  <select value={unidadMedida} onChange={e => handleUnidadMedida(e.target.value as UnidadMedida)} className={campo}>
                    {UNIDADES_MEDIDA.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </Campo>
                {/* 61: un plato con «Controlar stock» apagado en la carta no tiene stock que cargar. */}
                {sinStock && <p className="self-center text-[12px] leading-snug text-texto-3 sm:col-span-2">No controla stock: al venderlo no descuenta. Se prende en Gastronomía → Carta, en el plato, en «Avanzado».</p>}
                {tipo === 'simple' && !sinStock && <>
                <Campo label="Stock actual" error={touched && stockConDecimalInvalido ? 'Esta unidad no admite decimales' : undefined}
                  ayuda={esEdicion ? 'Para corregirlo con motivo, mejor "Ajustar stock" en la ficha.' : 'Lo que tenés hoy.'}>
                  <input type="number" step={stockAceptaDecimales ? '0.01' : '1'} value={stock} onChange={e => setStock(e.target.value)}
                    className={cn(campo, 'text-right font-mono')} />
                </Campo>
                <Campo label="Stock mínimo" ayuda="Por debajo de esto aparece como stock bajo.">
                  <input type="number" value={stockMinimo} onChange={e => setStockMinimo(e.target.value)} className={cn(campo, 'text-right font-mono')} />
                </Campo>
                </>}
              </div>
            </Seccion>

          {tipo === 'conjunto' && (
            <Seccion titulo="Componentes">
              <ComponentesList productosSimples={productosSimples} value={componentes} onChange={setComponentes} />
              {touched && conjuntoSinComp && <span className="text-[12px] text-error">Agregá al menos un componente</span>}
            </Seccion>
          )}

          <Seccion titulo="Códigos">
            <Campo label="Código SKU" ayuda="Tu código interno, opcional. Se puede buscar por él.">
              <input value={codigoSku} onChange={e => setCodigoSku(e.target.value)} className={cn(campo, 'font-mono')} />
            </Campo>
            <SeccionCodigos productoId={producto?.id ?? null} value={codigos} onChange={setCodigos} disabled={'disabled' in ed} />
            <span className="-mt-1 text-[12px] text-texto-3">Los códigos de barras que lee el lector. Un producto puede tener varios (otro proveedor, pack).</span>
            {tipo === 'simple' && ((conPeso && unidadMedida === 'kilogramo') || plu !== '') && (
              <Campo label="Código de balanza (PLU)" ayuda="El número de producto que tiene en la balanza que imprime etiquetas. Al escanear la etiqueta, Velora suma el peso (o el importe) de este producto. Se activa en Configuración → Productos y stock → Balanza y venta por peso.">
                <input value={plu} onChange={e => setPlu(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" placeholder="Ej.: 00123" className={cn(campo, 'font-mono')} />
              </Campo>
            )}
          </Seccion>

          <Seccion titulo="Trazabilidad">
            <Campo label="Seguimiento" ayuda={AYUDA_TRAZABILIDAD[trazabilidad]}>
              <select value={trazabilidad} onChange={e => setTrazabilidad(e.target.value as Trazabilidad)} className={campo}>
                {TRAZABILIDAD_OPCIONES.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </Campo>
            <Campo label="Meses de garantía" ayuda="Sale en el ticket con el número de serie (garantía impresa). Vacío: usa el general de Configuración → Ticket.">
              <input value={garantiaMeses} onChange={e => setGarantiaMeses(e.target.value.replace(/\D/g, '').slice(0, 3))} inputMode="numeric" placeholder="General" className={cn(campo, 'font-mono')} />
            </Campo>
          </Seccion>
          <Seccion titulo="Facturación">
            <Campo label="IVA" ayuda="La alícuota con la que se factura en ARCA. «La de siempre» usa la de Configuración → Facturación.">
              <select value={alicuotaIva} onChange={e => setAlicuotaIva(e.target.value)} className={campo}>
                <option value="">La de siempre</option>
                {ALICUOTAS.map(a => <option key={a.id} value={a.id}>{a.t}</option>)}
              </select>
            </Campo>
          </Seccion>
          {gastronomia && (
            <Seccion titulo="Para gastronomía">
              <SeccionGastronomia productoId={producto?.id ?? null} guardando={guardando} onEditar={() => void editarEnLaCarta()} />
            </Seccion>
          )}
          {(conTienda || conMayorista) && <Seccion titulo="Tienda online">
            <Campo label="Mostrar en el catálogo online" ayuda="Apagado, este producto no aparece en tu catálogo de internet aunque su categoría esté publicada.">
              <label className="flex cursor-pointer items-center gap-2 text-cuerpo text-texto">
                <input type="checkbox" checked={enCatalogo} onChange={e => setEnCatalogo(e.target.checked)} className="h-4 w-4 accent-acento" />
                Se muestra en el catálogo
              </label>
            </Campo>
            <Campo label="Descripción para la web" ayuda="Lo que lee el cliente en el catálogo online (y en Reservas, si es un servicio). Vacío: usa la descripción común.">
              <textarea rows={2} maxLength={300} value={descripcionOnline} onChange={e => setDescripcionOnline(e.target.value)}
                placeholder="Ej.: Ideal para hormigón y mampostería. Incluye maletín." className={cn(campo, 'h-auto py-2')} />
            </Campo>
          </Seccion>}
        </div>
      </div>
    </Dialogo>
  )
}
