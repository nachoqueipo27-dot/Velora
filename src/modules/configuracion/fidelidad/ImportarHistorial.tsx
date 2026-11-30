import { useEffect, useMemo, useState } from 'react'
import { Check, FileSpreadsheet } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { toast } from '../../../store/toastStore'
import { autorizar } from '../../../lib/autorizacion'
import { useAuthGlobalStore } from '../../../store/authGlobalStore'
import { useNavigationStore } from '../../../store/navigationStore'
import { elegirArchivos, useArrastrarArchivos, type ArchivoElegido } from '../../../lib/excel/archivo'
import { leerConfigFidelidad } from '../../../lib/fidelidad/config'
import {
  CAMPOS, adivinarColumnas, analizar, deshacerImportacion, importaciones, importar, leerRegistros, resumir,
  type Analisis, type Campo, type Decisiones, type Hoja, type ImportacionHecha, type Registro, type ResultadoImportacion, type ResumenImportacion,
} from '../../../lib/fidelidad/importar'
import { Boton, campo, panel } from '../../../components/ui/kit'
import { AvisarClientas } from '../../clientes/AvisarClientas'

// Importar el historial desde Excel (FidelidadImportar.dc.html): 1 Archivos, 2 Columnas, 3 Servicios
// y clientas, 4 Revisar e importar, y Listo (con Deshacer durante 7 días). Todo se lee en la PC.

type Paso = 'archivo' | 'columnas' | 'unir' | 'resumen' | 'listo'
const PASOS: [Paso, string][] = [['archivo', 'Archivos'], ['columnas', 'Columnas'], ['unir', 'Servicios y clientas'], ['resumen', 'Revisar e importar']]
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const diaMes = (iso: string) => { const d = new Date(iso); return `${d.getDate()} de ${MESES[d.getMonth()]}` }
const mesAnio = (f: string | null) => (f ? `${MESES[+f.slice(5, 7) - 1]} ${f.slice(0, 4)}` : '')
const n = (x: number) => x.toLocaleString('es-AR')

interface HojaArchivo extends Hoja { campos: Campo[]; reconocidas: boolean[] }

export const ImportarHistorial = ({ onVolver }: { onVolver: () => void }) => {
  const [paso, setPaso] = useState<Paso>('archivo')
  const [archivos, setArchivos] = useState<{ nombre: string; estado: string; error?: boolean }[]>([])
  const [hojas, setHojas] = useState<HojaArchivo[]>([])
  const [hojaSel, setHojaSel] = useState(0)
  const [analisis, setAnalisis] = useState<Analisis | null>(null)
  const [registros, setRegistros] = useState<Registro[]>([])
  const [salteadas, setSalteadas] = useState({ sinDatos: 0, canceladas: 0 })
  const [dec, setDec] = useState<Decisiones>({ servicios: {}, dudas: {}, arranque: 'contar' })
  const [resumen, setResumen] = useState<ResumenImportacion | null>(null)
  const [todasDudas, setTodasDudas] = useState(false)
  const [trabajando, setTrabajando] = useState<string | null>(null)
  const [hecho, setHecho] = useState<ResultadoImportacion | null>(null)
  const [anteriores, setAnteriores] = useState<ImportacionHecha[]>([])
  const [avisar, setAvisar] = useState<number[] | null>(null)
  useEffect(() => { void importaciones().then(setAnteriores).catch(() => {}) }, [hecho])

  const agregar = async (a: ArchivoElegido) => {
    setArchivos(l => [...l.filter(x => x.nombre !== a.nombre), { nombre: a.nombre, estado: 'Leyendo…' }])
    try {
      const { leerLibro } = await import('../../../lib/excel/leer')
      const libro = leerLibro(a.nombre, a.bytes)
      const nuevas: HojaArchivo[] = []
      for (const h of libro.hojas) {
        try {
          const tabla = libro.tabla(h)
          const cols = adivinarColumnas(tabla)
          nuevas.push({ archivo: a.nombre, hoja: h, tabla, campos: cols.map(c => c.campo), reconocidas: cols.map(c => c.reconocida) })
        } catch { /* hoja vacía: se saltea */ }
      }
      if (!nuevas.length) throw new Error('No tiene hojas con datos.')
      setHojas(l => [...l.filter(x => x.archivo !== a.nombre), ...nuevas])
      setArchivos(l => l.map(x => (x.nombre === a.nombre ? { nombre: a.nombre, estado: nuevas.map(h => `${n(h.tabla.filas.length)} filas · hoja "${h.hoja}"`).join(' · ') } : x)))
    } catch (e) {
      setArchivos(l => l.map(x => (x.nombre === a.nombre ? { nombre: a.nombre, estado: e instanceof Error ? e.message : 'No se pudo leer', error: true } : x)))
    }
  }
  const encima = useArrastrarArchivos(paso === 'archivo', a => void agregar(a), e => toast.error(e instanceof Error ? e.message : 'No se pudo leer el archivo'))
  const elegir = async () => { try { for (const a of await elegirArchivos()) await agregar(a) } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo abrir el archivo') } }

  const hoja = hojas[hojaSel]
  const cambiarCampo = (i: number, c: Campo) => setHojas(l => l.map((h, k) => (k !== hojaSel ? h : { ...h, campos: h.campos.map((x, j) => (j === i ? c : x === c && c !== 'no' ? 'no' : x)), reconocidas: h.reconocidas.map((x, j) => (j === i ? true : x)) })))

  const aUnir = async () => {
    setTrabajando('Leyendo las filas…')
    try {
      let todos: Registro[] = [], sinDatos = 0, canceladas = 0
      for (const h of hojas) { const r = leerRegistros(h, h.campos); todos = todos.concat(r.registros); sinDatos += r.sinDatos; canceladas += r.canceladas }
      if (!todos.length) { toast.error('No quedó ninguna visita: revisá que haya una columna de fecha y otra de clienta o teléfono.'); return }
      setRegistros(todos); setSalteadas({ sinDatos, canceladas })
      setTrabajando('Juntando servicios y clientas…')
      setAnalisis(await analizar(todos))
      setPaso('unir')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo leer') } finally { setTrabajando(null) }
  }
  useEffect(() => {
    if (paso !== 'resumen' || !analisis) return
    void leerConfigFidelidad().then(cfg => resumir(registros, analisis, dec, cfg)).then(setResumen)
  }, [paso, analisis, registros, dec])

  const hacerImportacion = async () => {
    if (!analisis) return
    if (!(await autorizar({ accion: 'configurar_fidelidad', titulo: `Importar ${n(resumen?.visitas ?? 0)} visitas del historial` }))) return
    setTrabajando('Preparando…')
    try {
      const r = await importar({ archivos: [...new Set(hojas.map(h => h.archivo))], registros, analisis, decisiones: dec, usuario: useAuthGlobalStore.getState().usuario?.nombre ?? 'Administrador', progreso: setTrabajando })
      setHecho(r); setPaso('listo')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo importar: no se guardó nada.') } finally { setTrabajando(null) }
  }
  const deshacer = async (id: number) => {
    if (!(await autorizar({ accion: 'configurar_fidelidad', titulo: 'Deshacer la importación del historial' }))) return
    try {
      const r = await deshacerImportacion(id)
      toast.success(`Importación deshecha: ${n(r.visitas)} visitas y ${r.clientasBorradas} clientas creadas${r.clientasQuedan ? ` (${r.clientasQuedan} quedan: tuvieron movimientos después)` : ''}.`)
      setHecho(null); setPaso('archivo'); setArchivos([]); setHojas([]); setAnalisis(null)
      setAnteriores(await importaciones())
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo deshacer') }
  }

  const idx = PASOS.findIndex(p => p[0] === paso)
  const reconocidas = hoja ? hoja.reconocidas.filter(Boolean).length : 0
  const sinElegir = analisis ? analisis.servicios.filter(s => (dec.servicios[s.clave] ?? s.sugerido) === null).length : 0
  const dudas = useMemo(() => (analisis ? (todasDudas ? analisis.dudas : analisis.dudas.slice(0, 4)) : []), [analisis, todasDudas])
  const vigentes = anteriores.filter(a => a.estado === 'hecha' && a.deshacerHasta && a.deshacerHasta > new Date().toISOString())

  return (
    <div className="flex flex-col gap-4 text-cuerpo text-texto" data-ayuda="importar-historial-pantalla">
      <div className="flex items-center gap-2 text-[13px] text-texto-2">
        <button type="button" onClick={onVolver} className="hover:text-texto">← Fidelidad</button><span>/</span><span className="text-texto">Importar historial</span>
      </div>
      <header>
        <h2 className="text-lg font-semibold">Importar historial desde Excel</h2>
        <p className="mt-1 text-[13px] text-texto-2">Velora lee tus planillas viejas, arma las clientas con sus visitas y ya sabe quién es frecuente.</p>
      </header>
      {paso !== 'listo' && (
        <ol className="flex flex-wrap gap-2" aria-label="Pasos">
          {PASOS.map(([id, t], i) => (
            <li key={id} aria-current={i === idx ? 'step' : undefined} className={cn('flex items-center gap-2 rounded-pastilla border px-3 py-1.5 text-[13px]', i === idx ? 'border-texto bg-superficie font-semibold' : 'border-borde text-texto-3', i < idx && 'text-texto')}>
              <span className={cn('flex h-5 w-5 items-center justify-center rounded-full text-[11px]', i < idx ? 'bg-ok text-superficie' : i === idx ? 'bg-texto text-superficie' : 'border-2 border-borde-fuerte')}>{i < idx ? '✓' : i + 1}</span>{t}
            </li>
          ))}
        </ol>
      )}

      {paso === 'archivo' && <>
        <section className={cn('flex flex-col items-center gap-2 rounded-panel border-2 border-dashed px-6 py-8 text-center', encima ? 'border-texto bg-superficie-suave' : 'border-borde-fuerte')}>
          <FileSpreadsheet size={30} className="text-texto-2" aria-hidden="true" />
          <div className="text-[16px] font-semibold">Arrastrá tus Excel acá</div>
          <div className="max-w-xl text-[13px] text-texto-2">Sirve cualquier planilla: la agenda que llevabas, una lista de ventas o de clientas. Pueden ser varias. Velora mira las columnas y las entiende sola.</div>
          <Boton principal onClick={() => void elegir()}>Elegir archivos</Boton>
          <div className="text-[12px] text-texto-3">.xlsx, .xls o .csv</div>
        </section>
        {archivos.length > 0 && (
          <section className="flex flex-col gap-2">
            {archivos.map(a => (
              <div key={a.nombre} className={cn(panel, 'flex items-center gap-3 px-4 py-2.5')}>
                <span className="rounded-control bg-ok-suave px-2 py-1 font-mono text-[11px] font-semibold text-ok">XLS</span>
                <div className="min-w-0 flex-1"><div className="truncate text-[14px] font-medium">{a.nombre}</div><div className={cn('truncate text-[12.5px]', a.error ? 'text-error' : 'text-texto-2')}>{a.estado}</div></div>
                <span className={cn('rounded-pastilla px-2.5 py-0.5 text-[12px] font-medium', a.error ? 'bg-acento-suave text-acento-texto' : a.estado === 'Leyendo…' ? 'bg-superficie-suave text-texto-2' : 'bg-ok-suave text-ok')}>{a.error ? 'Error' : a.estado === 'Leyendo…' ? 'Leyendo…' : 'Leído'}</span>
              </div>
            ))}
          </section>
        )}
        {vigentes.length > 0 && (
          <section className={cn(panel, 'flex flex-col gap-2 px-4 py-3')}>
            <h3 className="text-[14px] font-semibold">Importaciones que se pueden deshacer</h3>
            {vigentes.map(a => (
              <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                <span>{a.archivos.join(', ')} · {n(a.visitas)} visitas · {diaMes(a.creadoEn)}</span>
                <button type="button" onClick={() => void deshacer(a.id)} className="text-[12.5px] text-acento-texto underline">Deshacer (hasta el {diaMes(a.deshacerHasta!)})</button>
              </div>
            ))}
          </section>
        )}
      </>}

      {paso === 'columnas' && hoja && <>
        <section className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1.5 text-[12.5px] text-texto-2">Archivo
            <select value={hojaSel} onChange={e => setHojaSel(Number(e.target.value))} className={cn(campo, 'min-w-[280px]')}>
              {hojas.map((h, i) => <option key={i} value={i}>{h.archivo} · hoja "{h.hoja}"</option>)}
            </select>
          </label>
          <div className="pb-2 text-[13px] text-texto-2">Velora reconoció {reconocidas} de {hoja.campos.length} columnas. Revisá las marcadas y cambiá lo que haga falta.</div>
        </section>
        <section className={cn(panel, 'overflow-x-auto')}>
          <table className="w-full min-w-[720px] border-collapse text-[13px]">
            <thead><tr>
              {hoja.tabla.encabezados.map((h, i) => (
                <th key={i} scope="col" className={cn('border-b border-borde px-3 py-2.5 text-left align-top font-normal', !hoja.reconocidas[i] && 'bg-acento-suave/50')}>
                  <div className="font-mono text-[11px] uppercase tracking-[0.04em] text-texto-3">Columna "{h}"</div>
                  <select aria-label={`Qué es la columna ${h}`} value={hoja.campos[i]} onChange={e => cambiarCampo(i, e.target.value as Campo)}
                    className={cn('mt-1 h-8 w-full rounded-control border bg-superficie px-2 text-[13px]', hoja.reconocidas[i] ? 'border-borde-fuerte' : 'border-acento')}>
                    {CAMPOS.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                  </select>
                  <div className={cn('mt-1 text-[11.5px]', hoja.reconocidas[i] ? 'text-ok' : 'text-acento-texto')}>{hoja.reconocidas[i] ? 'Reconocida' : 'Revisá esta'}</div>
                </th>
              ))}
            </tr></thead>
            <tbody>
              {hoja.tabla.filas.slice(0, 6).map(f => (
                <tr key={f.numero} className="border-b border-borde last:border-0">{hoja.tabla.encabezados.map((_, i) => <td key={i} className="px-3 py-2 text-texto-2">{f.celdas[i]?.w ?? ''}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </section>
        <div className="flex flex-col gap-1 text-[12.5px] text-texto-2">
          <span>· Las fechas están como día/mes/año.</span>
          <span>· {n(hojas.reduce((t, h) => t + h.tabla.filas.length, 0))} filas en total; las vacías se saltean.</span>
          <span>· Las filas con "cancelado" o "no vino" en cualquier columna no cuentan como visita.</span>
        </div>
      </>}

      {paso === 'unir' && analisis && (
        <div className="flex flex-wrap items-start gap-4">
          <section className={cn(panel, 'flex min-w-0 flex-[1_1_420px] flex-col gap-2.5 px-5 py-4')}>
            <h3 className="text-[15px] font-semibold">Servicios del Excel → servicios de Velora</h3>
            <p className="text-[12.5px] text-texto-2">Así cada visita suma en el servicio correcto. «Color + corte» cuenta en los 2.</p>
            {analisis.servicios.map(s => {
              const v = dec.servicios[s.clave] ?? s.sugerido
              return (
                <div key={s.clave} className="grid grid-cols-[minmax(0,1fr)_16px_minmax(0,1fr)] items-center gap-2 border-t border-borde pt-2.5 text-[13px]">
                  <span className="min-w-0"><span className="block truncate">"{s.ejemplos.join(' / ')}"</span><span className="text-[12px] text-texto-3">{n(s.veces)} veces</span></span>
                  <span className="text-texto-3">→</span>
                  <select value={v === null ? '' : String(v)} onChange={e => setDec(d => ({ ...d, servicios: { ...d.servicios, [s.clave]: e.target.value === 'nuevo' || e.target.value === 'no' ? e.target.value : Number(e.target.value) } }))}
                    className={cn('h-9 rounded-control border bg-superficie px-2 text-[13px]', v === null ? 'border-acento' : 'border-borde-fuerte')}>
                    {v === null && <option value="">Elegí un servicio…</option>}
                    {analisis.serviciosVelora.map(x => <option key={x.id} value={x.id}>{x.nombre}</option>)}
                    <option value="nuevo">Crear servicio nuevo</option><option value="no">No contar</option>
                  </select>
                </div>
              )
            })}
          </section>
          <section className={cn(panel, 'flex min-w-0 flex-[1_1_380px] flex-col gap-2.5 px-5 py-4')}>
            <h3 className="text-[15px] font-semibold">¿Son la misma clienta?</h3>
            <p className="text-[12.5px] text-texto-2">{analisis.dudas.length ? `Encontramos ${analisis.dudas.length} posibles repetidas.` : 'No encontramos repetidas.'} Las que tienen el mismo teléfono ya se unieron solas ({analisis.unidasPorTelefono}).</p>
            {dudas.map(d => (
              <div key={d.id} className="flex flex-col gap-1.5 border-t border-borde pt-2.5 text-[13px]">
                <div className="flex flex-wrap items-center gap-1.5"><strong className="font-semibold">{d.nombreA}</strong><span className="text-texto-3">y</span><strong className="font-semibold">{d.nombreB}</strong></div>
                <div className="text-[12px] text-texto-2">{d.por}</div>
                <select value={dec.dudas[d.id] ?? d.sugerencia} onChange={e => setDec(x => ({ ...x, dudas: { ...x.dudas, [d.id]: e.target.value as 'unir' | 'distintas' } }))} className="h-9 rounded-control border border-borde-fuerte bg-superficie px-2 text-[13px]">
                  <option value="unir">Es la misma: unir</option><option value="distintas">Son distintas</option>
                </select>
              </div>
            ))}
            {!todasDudas && analisis.dudas.length > 4 && <Boton className="self-start" onClick={() => setTodasDudas(true)}>Ver las {analisis.dudas.length - 4} restantes</Boton>}
          </section>
        </div>
      )}

      {paso === 'resumen' && resumen && <>
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[['Clientas', n(resumen.clientas), `${n(resumen.nuevas)} nuevas · ${n(resumen.completan)} se completan`], ['Visitas', n(resumen.visitas), resumen.desde ? `de ${mesAnio(resumen.desde)} a ${mesAnio(resumen.hasta)}` : ''],
            ['Frecuentes', n(resumen.frecuentes), 'según su ritmo'], ['En riesgo', n(resumen.riesgo), 'se están atrasando']].map(([t, v, d]) => (
            <div key={t} className={cn(panel, 'px-4 py-3')}><div className="text-[12.5px] text-texto-2">{t}</div><div className="mt-1 font-mono text-[24px] font-semibold tabular-nums">{v}</div><div className="text-[12px] text-texto-3">{d}</div></div>
          ))}
        </section>
        <div className="flex flex-wrap items-start gap-4">
          <section className={cn(panel, 'flex min-w-0 flex-[1_1_380px] flex-col gap-2.5 px-5 py-4')}>
            <h3 className="text-[15px] font-semibold">Cómo arrancan los premios</h3>
            <label className="flex flex-col gap-1.5 text-[12.5px] text-texto-2">Con lo importado
              <select value={dec.arranque} onChange={e => setDec(d => ({ ...d, arranque: e.target.value as Decisiones['arranque'] }))} className={campo}>
                <option value="contar">Contar los sellos que ya tienen (desde su último premio)</option><option value="cero">Que todas arranquen de cero</option><option value="regalar">Regalar 1 sello a las frecuentes</option>
              </select>
            </label>
            {resumen.programas.map(p => <div key={p.nombre} className="flex justify-between gap-2 border-t border-borde pt-2 text-[13px]"><span>{p.nombre}</span><span className="text-texto-2">{p.texto}</span></div>)}
            {!resumen.programas.length && <p className="text-[12.5px] text-texto-3">No hay tarjetas de sellos con «Contar lo que cada clienta ya hizo».</p>}
          </section>
          <section className={cn(panel, 'flex min-w-0 flex-[1_1_380px] flex-col gap-2.5 px-5 py-4')}>
            <h3 className="text-[15px] font-semibold">Para que estés tranquilo</h3>
            <div className="text-[13px] text-texto-2">Las visitas importadas solo sirven para el historial y la fidelidad. <strong className="font-semibold text-texto">No entran en la caja, ni en las ventas, ni en lo facturado.</strong></div>
            <div className="text-[13px] text-texto-2">Las clientas que ya estaban en Velora se completan, no se pisan.</div>
            <div className="text-[13px] text-texto-2">Durante 7 días podés deshacer la importación entera.</div>
            {salteadas.canceladas + salteadas.sinDatos > 0 && <div className="text-[12.5px] text-texto-3">No se importan {n(salteadas.canceladas)} canceladas y {n(salteadas.sinDatos)} filas sin fecha o sin clienta.</div>}
            <Boton principal disabled={!!trabajando} onClick={() => void hacerImportacion()}>{trabajando ?? `Importar ${n(resumen.visitas)} visitas`}</Boton>
          </section>
        </div>
      </>}

      {paso === 'listo' && hecho && (
        <section className={cn(panel, 'flex flex-col items-center gap-3 px-6 py-8 text-center')}>
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-ok-suave text-ok"><Check size={30} aria-hidden="true" /></span>
          <div className="text-[20px] font-semibold">Listo: {n(hecho.clientas)} clientas con su historial</div>
          <div className="max-w-xl text-[13.5px] text-texto-2">{n(hecho.frecuentes)} ya son frecuentes, {n(hecho.riesgo)} están en riesgo y {n(hecho.conPremio.length)} tienen un premio esperándolas. Podés mandarles un aviso ahora.</div>
          <div className="flex flex-wrap justify-center gap-2">
            <Boton onClick={() => useNavigationStore.getState().pedir({ modulo: 'clientes', seccion: 'lista' })}>Ver las clientas</Boton>
            {hecho.conPremio.length > 0 && <Boton principal onClick={() => setAvisar(hecho.conPremio)}>Avisar a las {n(hecho.conPremio.length)} que tienen premio</Boton>}
          </div>
          <button type="button" onClick={() => void deshacer(hecho.importacionId)} className="text-[13px] text-acento-texto underline">Deshacer esta importación (hasta el {diaMes(hecho.deshacerHasta)})</button>
        </section>
      )}

      {paso !== 'listo' && paso !== 'resumen' && (
        <div className="flex justify-between gap-2">
          <Boton onClick={() => (idx === 0 ? onVolver() : setPaso(PASOS[idx - 1][0]))}>Atrás</Boton>
          <Boton principal disabled={!!trabajando || (paso === 'archivo' && !hojas.length) || (paso === 'unir' && sinElegir > 0)}
            title={paso === 'unir' && sinElegir > 0 ? `Elegí qué hacer con ${sinElegir} servicio${sinElegir === 1 ? '' : 's'}` : undefined}
            onClick={() => (paso === 'archivo' ? setPaso('columnas') : paso === 'columnas' ? void aUnir() : setPaso('resumen'))}>
            {trabajando ?? (paso === 'unir' && sinElegir > 0 ? `Elegí ${sinElegir} servicio${sinElegir === 1 ? '' : 's'}` : 'Siguiente')}
          </Boton>
        </div>
      )}
      {paso === 'resumen' && <div><Boton onClick={() => setPaso('unir')}>Atrás</Boton></div>}
      <AvisarClientas ids={avisar} estado="todas" tipoInicial="fid_premio" onCerrar={() => setAvisar(null)} />
    </div>
  )
}
