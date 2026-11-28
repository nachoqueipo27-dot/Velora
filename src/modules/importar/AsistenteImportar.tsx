import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Check, FileUp, Info, X } from 'lucide-react'
import { toast } from '../../store/toastStore'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { Boton, Pastilla, Segmentado, cabeceraTabla, campo, panel } from '../../components/ui/kit'
import { cn } from '../../lib/utils'
import { formatearPesos } from '../../lib/dinero'
import { leerLibro, type Libro, type Tabla } from '../../lib/excel/leer'
import { CAMPOS, adivinarMapeo, faltantes, type Mapeo, type TipoImportacion } from '../../lib/excel/campos'
import { elegirArchivo, useArrastrarArchivo, type ArchivoElegido } from '../../lib/excel/archivo'
import { descargarPlanillaModelo } from '../../lib/excel/modelo'
import {
  OPCIONES_PRODUCTOS, analizarProductos, contextoProductos, importarProductos,
  type Analisis, type Contexto, type EstadoFila, type OpcionesProductos, type PasoImportar, type ResultadoImportacion,
} from '../../lib/excel/productos'
import { analizarContactos, importarContactos, type AnalisisContactos } from '../../lib/excel/contactos'
import { listarImportaciones, type Importacion } from '../../lib/excel/importaciones'
import { ConfirmarDeshacer, ImportacionesAnteriores } from './ImportacionesAnteriores'

// Asistente "Importar desde Excel" (desde 3.4.0), en 4 pasos: elegir el archivo, unir columnas,
// revisar e importar. Diseño: ConectorVista.dc.html (variante Excel) y ConectoresCarga.dc.html.

const TITULO: Record<TipoImportacion, string> = { productos: 'Importar productos', clientes: 'Importar clientes', proveedores: 'Importar proveedores' }
const PASOS = ['Elegir el archivo', 'Unir columnas', 'Revisar', 'Importar']
const EN_PANTALLA = 50

const Ayuda = ({ children }: { children: React.ReactNode }) => (
  <div className="flex items-start gap-2 rounded-control bg-superficie-suave px-3 py-2.5 text-[12.5px] leading-normal text-texto-2">
    <Info size={14} className="mt-0.5 shrink-0 text-texto-3" aria-hidden="true" /><span>{children}</span>
  </div>
)

const TONO: Record<EstadoFila, 'ok' | 'info' | 'neutro' | 'error'> = { nuevo: 'ok', actualiza: 'info', saltea: 'neutro', error: 'error' }
const ETIQUETA: Record<EstadoFila, string> = { nuevo: 'Nuevo', actualiza: 'Actualiza', saltea: 'Se saltea', error: 'Error' }

/** Un ejemplo de lo que hay en la columna (los primeros valores con algo). */
const muestras = (tabla: Tabla, col: number) =>
  tabla.filas.map(f => f.celdas[col]?.w).filter(Boolean).slice(0, 3).join(' · ')

interface Props {
  tipo: TipoImportacion
  /** Archivo ya elegido (desde Conectores → Excel): arranca en "Unir columnas". */
  inicial?: ArchivoElegido | null
  onCerrar: () => void
}

export const AsistenteImportar = ({ tipo, inicial, onCerrar }: Props) => {
  const [paso, setPaso] = useState(0)
  const [archivo, setArchivo] = useState<ArchivoElegido | null>(null)
  const [libro, setLibro] = useState<Libro | null>(null)
  const [hoja, setHoja] = useState('')
  const [tabla, setTabla] = useState<Tabla | null>(null)
  const [mapeo, setMapeo] = useState<Mapeo>([])
  const [opciones, setOpciones] = useState<OpcionesProductos>(OPCIONES_PRODUCTOS)
  const [ctx, setCtx] = useState<Contexto | null>(null)
  const [analisis, setAnalisis] = useState<Analisis | AnalisisContactos | null>(null)
  const [analizando, setAnalizando] = useState(false)
  const [filtro, setFiltro] = useState<'todas' | EstadoFila>('todas')
  const [fase, setFase] = useState<PasoImportar | 'error' | null>(null)
  const [resultado, setResultado] = useState<ResultadoImportacion | null>(null)
  const [verMotivos, setVerMotivos] = useState(false)
  const [deshacer, setDeshacer] = useState<Importacion | null>(null)
  const [deshecha, setDeshecha] = useState(false)
  const soyDueno = useAuthGlobalStore(s => s.usuario?.esAdminGeneral ?? false)

  // Esc cierra (salvo mientras importa).
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && fase !== 'copia' && fase !== 'importando' && !deshacer) onCerrar() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [fase, deshacer, onCerrar])

  const abrirArchivo = (a: ArchivoElegido) => {
    try {
      const l = leerLibro(a.nombre, a.bytes)
      setArchivo(a); setLibro(l); setAnalisis(null)
      elegirHoja(l, l.hojas[0])
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo leer el archivo') }
  }
  const elegirHoja = (l: Libro, h: string) => {
    setHoja(h)
    try {
      const t = l.tabla(h)
      setTabla(t); setMapeo(adivinarMapeo(tipo, t))
    } catch (e) { setTabla(null); setMapeo([]); toast.error(e instanceof Error ? e.message : 'No se pudo leer la hoja') }
  }
  useEffect(() => { if (inicial) { abrirArchivo(inicial); setPaso(1) } }, [inicial]) // eslint-disable-line react-hooks/exhaustive-deps

  const elegir = () => elegirArchivo().then(a => { if (a) abrirArchivo(a) }).catch(e => toast.error(e instanceof Error ? e.message : 'No se pudo abrir el archivo'))
  const encima = useArrastrarArchivo(paso === 0, abrirArchivo, e => toast.error(e instanceof Error ? e.message : 'No se pudo abrir el archivo'))

  // Revisar: se analiza al entrar y cada vez que cambian las opciones.
  useEffect(() => {
    if (paso !== 2 || !tabla) return
    let vivo = true
    setAnalizando(true)
    const correr = async () => {
      if (tipo === 'productos') {
        const c = ctx ?? await contextoProductos()
        if (!ctx) setCtx(c)
        return analizarProductos(tabla, mapeo, opciones, c)
      }
      return analizarContactos(tipo, tabla, mapeo)
    }
    correr().then(a => { if (vivo) setAnalisis(a) })
      .catch(e => { console.error('analizar', e); toast.error(e instanceof Error ? e.message : 'No se pudo revisar el archivo') })
      .finally(() => { if (vivo) setAnalizando(false) })
    return () => { vivo = false }
  }, [paso, tabla, mapeo, opciones, tipo]) // eslint-disable-line react-hooks/exhaustive-deps

  const importar = async () => {
    if (!analisis || !archivo) return
    setPaso(3); setFase(tipo === 'productos' ? 'copia' : 'importando')
    try {
      const r = tipo === 'productos'
        ? await importarProductos(analisis as Analisis, opciones, archivo.nombre, ctx!, setFase)
        : await importarContactos(tipo, analisis as AnalisisContactos, archivo.nombre)
      setResultado(r); setFase('listo')
    } catch (e) {
      console.error('importar', e)
      setFase('error')
      toast.error(e instanceof Error ? e.message : 'No se pudo importar. No se cambió nada.')
    }
  }

  const sinColumna = faltantes(tipo, mapeo)
  const aImportar = analisis ? analisis.nuevos + ('actualiza' in analisis ? analisis.actualiza : 0) : 0
  const filasVista = useMemo(() => {
    const todas = analisis?.filas ?? []
    return (filtro === 'todas' ? todas : todas.filter(f => f.estado === filtro)).slice(0, EN_PANTALLA)
  }, [analisis, filtro])
  const ocupado = fase === 'copia' || fase === 'importando'

  return (
    <div className="fixed inset-0 z-[900] flex flex-col overflow-y-auto bg-fondo text-cuerpo text-texto">
      <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-4 p-6">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="font-mono text-etiqueta uppercase text-texto-3">Excel · {archivo?.nombre ?? 'paso 1 de 4'}</div>
            <h1 className="mt-1 text-[22px] font-semibold tracking-[-0.01em]">{TITULO[tipo]}</h1>
          </div>
          <Boton onClick={onCerrar} disabled={ocupado} aria-label="Cerrar"><X size={14} />Cerrar</Boton>
        </header>

        <ol className="grid grid-cols-4 gap-2.5" aria-label="Pasos">
          {PASOS.map((t, i) => (
            <li key={t} aria-current={i === paso ? 'step' : undefined}
              className={cn('rounded-[12px] p-3 text-[13px] leading-snug', i === paso ? 'border border-borde-fuerte bg-superficie font-medium' : 'bg-superficie-suave text-texto-2')}>
              <div className="mb-1 font-mono text-[11px] text-texto-3">PASO {i + 1}{i < paso ? ' ✓' : ''}</div>{t}
            </li>
          ))}
        </ol>

        {/* 1 · Elegir el archivo */}
        {paso === 0 && (
          <div className="flex flex-wrap items-start gap-4">
            <section className={cn(panel, 'flex min-w-0 flex-[999_1_480px] flex-col gap-4 p-[22px]')}>
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <h2 className="text-[17px] font-semibold">{TITULO[tipo]}</h2>
                <Boton className="h-[34px] px-3.5" onClick={() => void descargarPlanillaModelo(tipo).then(ok => { if (ok) toast.success('Planilla modelo guardada') })
                  .catch(e => toast.error(e instanceof Error ? e.message : 'No se pudo guardar'))}>Descargar planilla modelo</Boton>
              </div>
              <button type="button" onClick={() => void elegir()}
                className={cn('flex flex-col items-center gap-2.5 rounded-[14px] border-2 border-dashed px-5 py-10 text-center',
                  encima ? 'border-acento bg-acento-suave' : 'border-borde-fuerte bg-superficie-suave hover:border-texto-3')}>
                <FileUp size={36} strokeWidth={1.6} className="text-texto-2" aria-hidden="true" />
                <span className="text-[16px] font-semibold">Arrastrá tu archivo acá</span>
                <span className="text-[13px] text-texto-2">Excel (.xlsx o .xls) o .csv · hasta 20.000 filas</span>
                <span className="mt-1.5 inline-flex h-10 items-center rounded-pastilla bg-texto px-[18px] text-[13px] font-medium text-superficie">Elegir archivo</span>
              </button>
              {libro && libro.hojas.length > 1 && (
                <label className="flex flex-col gap-1.5 text-[13px] text-texto-2">El archivo tiene varias hojas: ¿cuál importás?
                  <select value={hoja} onChange={e => elegirHoja(libro, e.target.value)} className={cn(campo, 'max-w-sm')}>
                    {libro.hojas.map(h => <option key={h} value={h}>{h}</option>)}
                  </select>
                </label>
              )}
              {archivo && tabla && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-tarjeta border border-borde px-4 py-3">
                  <span><span className="font-medium">{archivo.nombre}</span> · <span className="text-texto-2">{tabla.filas.length.toLocaleString('es-AR')} filas, {tabla.encabezados.length} columnas</span></span>
                  <Boton principal onClick={() => setPaso(1)}>Siguiente</Boton>
                </div>
              )}
              <Ayuda>
                {tipo === 'productos'
                  ? 'Sirve el Excel que exporta tu sistema anterior, aunque las columnas tengan otros nombres: vos indicás cuál es cuál. Si un código de barras o un SKU ya existe en Velora, el producto se actualiza en vez de duplicarse.'
                  : `Sirve el Excel que exporta tu sistema anterior o tu agenda, aunque las columnas tengan otros nombres. Los ${tipo} que ya existen (mismo nombre${tipo === 'clientes' ? ' o mismo DNI/CUIT' : ''}) se saltean.`}
              </Ayuda>
            </section>
            <div className="flex min-w-0 max-w-[400px] flex-[1_1_320px] flex-col gap-4">
              <ImportacionesAnteriores tipo={tipo} />
            </div>
          </div>
        )}

        {/* 2 · Unir columnas */}
        {paso === 1 && tabla && (
          <section className={cn(panel, 'flex flex-col gap-4 p-[22px]')}>
            <div>
              <h2 className="text-[17px] font-semibold">¿Qué dato es cada columna?</h2>
              <p className="mt-1 text-[13px] text-texto-2">Velora adivinó por el título. Corregí lo que haga falta; las columnas que no sirven, en «No importar».</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead><tr className={cabeceraTabla}><th className="py-2 pr-3 font-normal">Columna del archivo</th><th className="px-3 py-2 font-normal">Ejemplos</th><th className="py-2 pl-3 font-normal">Dato de Velora</th></tr></thead>
                <tbody>
                  {tabla.encabezados.map((h, i) => (
                    <tr key={i} className="border-b border-borde last:border-0">
                      <td className="py-2 pr-3 font-medium">{h}</td>
                      <td className="max-w-[360px] truncate px-3 py-2 text-texto-2">{muestras(tabla, i) || '—'}</td>
                      <td className="py-2 pl-3">
                        <select aria-label={`Dato de la columna ${h}`} value={mapeo[i] ?? ''} className={cn(campo, 'h-9 w-[220px]', !mapeo[i] && 'text-texto-3')}
                          onChange={e => {
                            const v = e.target.value || null
                            setMapeo(m => m.map((x, j) => (j === i ? v : x === v ? null : x)))
                            setCtx(null)
                          }}>
                          <option value="">No importar</option>
                          {CAMPOS[tipo].map(c => <option key={c.id} value={c.id}>{c.etiqueta}{c.obligatorio ? ' *' : ''}</option>)}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {sinColumna.length > 0 && (
              <p role="alert" className="rounded-control border border-alerta/30 bg-alerta-suave px-3 py-2 text-[13px] text-alerta">
                Falta indicar la columna de: {sinColumna.map(c => c.etiqueta).join(', ')}.
              </p>
            )}
            {tipo === 'productos' && <Ayuda>Una fila actualiza un producto que ya existe si tiene el mismo código de barras o el mismo SKU. Para actualizar solo precios alcanza con el código y el precio.</Ayuda>}
            <div className="flex justify-between gap-2">
              <Boton onClick={() => setPaso(0)}><ArrowLeft size={14} />Volver</Boton>
              <Boton principal disabled={sinColumna.length > 0} onClick={() => { setFiltro('todas'); setPaso(2) }}>Revisar</Boton>
            </div>
          </section>
        )}

        {/* 3 · Revisar */}
        {paso === 2 && (
          <div className="flex flex-wrap items-start gap-4">
            <section className={cn(panel, 'flex min-w-0 flex-[999_1_560px] flex-col gap-3 p-[22px]')}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-[17px] font-semibold">Vista previa</h2>
                {analisis && (
                  <Segmentado chico etiqueta="Filtrar filas" valor={filtro} onCambiar={setFiltro} opciones={[
                    { id: 'todas', label: `Todas (${analisis.filas.length.toLocaleString('es-AR')})` },
                    { id: 'nuevo', label: `Nuevos (${analisis.nuevos.toLocaleString('es-AR')})` },
                    ...('actualiza' in analisis ? [{ id: 'actualiza' as const, label: `Actualiza (${analisis.actualiza.toLocaleString('es-AR')})` }] : []),
                    { id: 'saltea', label: `Se saltean (${analisis.saltea.toLocaleString('es-AR')})` },
                    { id: 'error', label: `Errores (${analisis.errores.toLocaleString('es-AR')})` },
                  ]} />
                )}
              </div>
              {analizando && !analisis && <p className="py-6 text-center text-texto-3">Revisando cada fila…</p>}
              {analisis && (
                <div className={cn('overflow-x-auto', analizando && 'opacity-60')}>
                  <table className="w-full text-[13px]">
                    <thead>
                      <tr className={cabeceraTabla}>
                        <th className="py-2 pr-2 font-normal">Fila</th><th className="px-2 py-2 font-normal">Qué pasa</th><th className="px-2 py-2 font-normal">Nombre</th>
                        {tipo === 'productos'
                          ? <><th className="px-2 py-2 font-normal">Código</th><th className="px-2 py-2 text-right font-normal">Precio</th><th className="px-2 py-2 text-right font-normal">Stock</th></>
                          : <th className="px-2 py-2 font-normal">{tipo === 'clientes' ? 'DNI / Teléfono' : 'Contacto / Teléfono'}</th>}
                        <th className="py-2 pl-2 font-normal">Detalle</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filasVista.map(f => (
                        <tr key={f.numero} className="border-b border-borde align-top last:border-0">
                          <td className="py-2 pr-2 font-mono text-texto-3">{f.numero}</td>
                          <td className="px-2 py-2"><Pastilla tono={TONO[f.estado]}>{ETIQUETA[f.estado]}</Pastilla></td>
                          {'barras' in f ? (
                            <>
                              <td className="px-2 py-2">{f.nombre ?? '—'}</td>
                              <td className="px-2 py-2 font-mono text-[12px]">{f.barras ?? f.sku ?? '—'}</td>
                              <td className="px-2 py-2 text-right font-mono">{f.precio === null ? '—' : formatearPesos(f.precio)}</td>
                              <td className="px-2 py-2 text-right font-mono">{f.stock === null ? '—' : f.stock.toLocaleString('es-AR')}</td>
                            </>
                          ) : (
                            <>
                              <td className="px-2 py-2">{(f.datos.nombre as string | null) ?? '—'}</td>
                              <td className="px-2 py-2 text-texto-2">{[tipo === 'clientes' ? f.datos.documento : f.datos.contacto, f.datos.telefono].filter(Boolean).join(' · ') || '—'}</td>
                            </>
                          )}
                          <td className={cn('py-2 pl-2', f.estado === 'error' ? 'text-error' : 'text-texto-2')}>{f.motivo}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {(analisis.filas.length > EN_PANTALLA || filasVista.length === EN_PANTALLA) && (
                    <p className="pt-2 text-[12px] text-texto-3">Se muestran las primeras {EN_PANTALLA} filas{filtro === 'todas' ? '' : ' de este filtro'}. Se importan todas.</p>
                  )}
                </div>
              )}
            </section>
            <aside className="flex min-w-0 max-w-[380px] flex-[1_1_300px] flex-col gap-4">
              {tipo === 'productos' && (
                <section className={cn(panel, 'flex flex-col gap-3 px-5 py-[18px]')}>
                  <h2 className="text-[15px] font-semibold">Opciones</h2>
                  <fieldset className="flex flex-col gap-1.5 text-[13px]">
                    <legend className="mb-1 font-medium">Productos que ya existen</legend>
                    {([['precio_stock', 'Actualizar precio y stock'], ['precio', 'Actualizar solo el precio'], ['nada', 'No tocarlos']] as const).map(([id, t]) => (
                      <label key={id} className="flex items-center gap-2"><input type="radio" name="existentes" checked={opciones.existentes === id}
                        onChange={() => setOpciones(o => ({ ...o, existentes: id }))} className="accent-acento" />{t}</label>
                    ))}
                    <span className="text-[12px] text-texto-2">Los que tienen el mismo código de barras o SKU. El precio incluye el costo, si el archivo lo trae. El nombre y la categoría no se cambian.</span>
                  </fieldset>
                  <label className="flex items-start gap-2 border-t border-borde pt-3 text-[13px]">
                    <input type="checkbox" checked={opciones.crearCategorias} onChange={e => setOpciones(o => ({ ...o, crearCategorias: e.target.checked }))} className="mt-0.5 accent-acento" />
                    <span><span className="block font-medium">Crear las categorías que no existen</span>
                      <span className="block text-[12px] text-texto-2">Apagado, esos productos quedan sin categoría.{analisis && 'categoriasNuevas' in analisis && analisis.categoriasNuevas.length > 0 && ` Se crean ${analisis.categoriasNuevas.length}: ${analisis.categoriasNuevas.slice(0, 5).join(', ')}${analisis.categoriasNuevas.length > 5 ? '…' : ''}.`}</span></span>
                  </label>
                  <label className="flex items-start gap-2 border-t border-borde pt-3 text-[13px]">
                    <input type="checkbox" checked={opciones.generarCodigos} onChange={e => setOpciones(o => ({ ...o, generarCodigos: e.target.checked }))} className="mt-0.5 accent-acento" />
                    <span><span className="block font-medium">Generar código interno a los que no tienen</span>
                      <span className="block text-[12px] text-texto-2">Los productos nuevos sin código de barras reciben un código 29… que podés imprimir en una etiqueta.</span></span>
                  </label>
                </section>
              )}
              <section className={cn(panel, 'flex flex-col gap-3 px-5 py-[18px]')}>
                <h2 className="text-[15px] font-semibold">Resumen</h2>
                {analisis ? (
                  <ul className="flex flex-col gap-1.5 text-[13px]">
                    <li className="flex justify-between"><span>Nuevos</span><span className="font-mono">{analisis.nuevos.toLocaleString('es-AR')}</span></li>
                    {'actualiza' in analisis && <li className="flex justify-between"><span>Se actualizan</span><span className="font-mono">{analisis.actualiza.toLocaleString('es-AR')}</span></li>}
                    <li className="flex justify-between"><span>Se saltean</span><span className="font-mono">{analisis.saltea.toLocaleString('es-AR')}</span></li>
                    <li className={cn('flex justify-between', analisis.errores > 0 && 'text-error')}><span>Con errores (no se importan)</span><span className="font-mono">{analisis.errores.toLocaleString('es-AR')}</span></li>
                  </ul>
                ) : <p className="text-[13px] text-texto-3">Revisando…</p>}
                <Ayuda>{tipo === 'productos'
                  ? 'Antes de importar se guarda una copia de seguridad, y la importación queda en «Importaciones anteriores» para deshacerla si algo no te convence.'
                  : 'La importación queda en «Importaciones anteriores» para deshacerla si algo no te convence.'}</Ayuda>
                <div className="flex justify-between gap-2">
                  <Boton onClick={() => setPaso(1)}><ArrowLeft size={14} />Volver</Boton>
                  <Boton principal disabled={!analisis || analizando || aImportar === 0} onClick={() => void importar()}>
                    Importar {aImportar ? aImportar.toLocaleString('es-AR') : ''}
                  </Boton>
                </div>
              </section>
            </aside>
          </div>
        )}

        {/* 4 · Importar */}
        {paso === 3 && (
          <div className="flex flex-wrap items-start gap-4">
            <section className={cn(panel, 'flex min-w-0 flex-[999_1_520px] flex-col gap-4 p-[22px]')} aria-live="polite">
              <div className="flex items-baseline justify-between gap-3">
                <div>
                  <div className="text-[17px] font-semibold">
                    {fase === 'listo' ? 'Listo' : fase === 'error' ? 'No se importó nada' : fase === 'copia' ? 'Copia de seguridad…' : `Importando ${tipo}…`}
                  </div>
                  <div className="mt-0.5 text-[13px] text-texto-2">
                    {fase === 'listo' ? 'Todo quedó registrado en el historial de actividad.' : fase === 'error' ? 'Hubo un problema y no se guardó ningún cambio. Podés volver y probar de nuevo.' : 'Esto puede tardar un poco. No cierres Velora.'}
                  </div>
                </div>
                <span className="font-mono text-[22px] font-semibold tabular-nums">{fase === 'listo' ? '100' : fase === 'importando' ? '70' : fase === 'copia' ? '40' : '0'}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-pastilla bg-superficie-suave" role="progressbar" aria-valuemin={0} aria-valuemax={100}
                aria-valuenow={fase === 'listo' ? 100 : fase === 'importando' ? 70 : fase === 'copia' ? 40 : 0}>
                <div className={cn('h-full rounded-pastilla transition-all duration-500', fase === 'listo' ? 'bg-ok' : fase === 'error' ? 'bg-error' : 'bg-texto')}
                  style={{ width: fase === 'listo' ? '100%' : fase === 'importando' ? '70%' : fase === 'copia' ? '40%' : '4%' }} />
              </div>
              {fase === 'listo' && resultado && (
                <>
                  <div className="grid grid-cols-3 gap-2.5">
                    {[[resultado.creados, 'Se crearon', 'ok'], [resultado.actualizados, 'Se actualizaron', 'neutro'], [resultado.salteados, 'Se saltearon', resultado.salteados ? 'alerta' : 'neutro']].map(([n, l, t]) => (
                      <div key={l as string} className={cn('rounded-[12px] p-3', t === 'ok' ? 'bg-ok-suave' : t === 'alerta' ? 'bg-alerta-suave' : 'bg-superficie-suave')}>
                        <div className="font-mono text-[22px] font-semibold tabular-nums">{(n as number).toLocaleString('es-AR')}</div>
                        <div className="text-[13px] text-texto-2">{l as string}</div>
                      </div>
                    ))}
                  </div>
                  <p className="text-[14px]">
                    Se crearon {resultado.creados.toLocaleString('es-AR')}, se actualizaron {resultado.actualizados.toLocaleString('es-AR')}, se saltearon {resultado.salteados.toLocaleString('es-AR')}
                    {resultado.salteados > 0 && <> (<button type="button" className="underline underline-offset-2" onClick={() => setVerMotivos(v => !v)}>{verMotivos ? 'ocultar motivos' : 'ver motivo'}</button>)</>}.
                    {deshecha && ' Después la deshiciste: todo quedó como antes.'}
                  </p>
                  {verMotivos && analisis && (
                    <ul className="max-h-[260px] overflow-y-auto rounded-tarjeta border border-borde text-[13px]">
                      {analisis.filas.filter(f => f.estado === 'saltea' || f.estado === 'error').map(f => (
                        <li key={f.numero} className="flex gap-3 border-b border-borde px-3 py-2 last:border-0">
                          <span className="w-14 shrink-0 font-mono text-texto-3">Fila {f.numero}</span>
                          <span className={f.estado === 'error' ? 'text-error' : 'text-texto-2'}>{f.motivo}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                {fase === 'error' && <Boton onClick={() => { setFase(null); setPaso(2) }}><ArrowLeft size={14} />Volver a revisar</Boton>}
                {fase === 'listo' && resultado && soyDueno && !deshecha && (
                  <Boton onClick={() => void listarImportaciones(tipo).then(l => setDeshacer(l.find(x => x.id === resultado.id) ?? null))}>Deshacer esta importación</Boton>
                )}
                {(fase === 'listo' || fase === 'error') && <Boton principal onClick={onCerrar}><Check size={14} />Terminar</Boton>}
              </div>
            </section>
            <aside className={cn(panel, 'flex min-w-0 max-w-[340px] flex-[1_1_260px] flex-col gap-2 px-5 py-[18px]')}>
              <div className="font-mono text-etiqueta uppercase text-texto-3">Pasos</div>
              {(tipo === 'productos' ? ['Leer el archivo', 'Revisar cada fila', 'Copia de seguridad', `Importar ${tipo}`, 'Listo'] : ['Leer el archivo', 'Revisar cada fila', `Importar ${tipo}`, 'Listo']).map((t, i, todos) => {
                const actual = fase === 'listo' ? todos.length : fase === 'copia' ? 2 : fase === 'importando' ? todos.length - 2 : 2
                const hecho = i < actual || fase === 'listo'
                return (
                  <div key={t} className={cn('flex items-center gap-2.5 text-[14px]', i === actual && fase !== 'listo' ? 'font-semibold' : hecho ? '' : 'text-texto-3')}>
                    <span className={cn('flex h-5 w-5 items-center justify-center rounded-full text-[11px]', hecho ? 'bg-ok text-superficie' : 'border border-borde-fuerte')}>{hecho ? '✓' : ''}</span>{t}
                  </div>
                )
              })}
            </aside>
          </div>
        )}
      </div>
      <ConfirmarDeshacer imp={deshacer} onCerrar={() => setDeshacer(null)} onHecho={() => { setDeshacer(null); setDeshecha(true) }} />
    </div>
  )
}

export default AsistenteImportar
