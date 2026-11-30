import { useEffect, useState } from 'react'
import { save } from '@tauri-apps/plugin-dialog'
import { writeFile } from '@tauri-apps/plugin-fs'
import { cn } from '../../lib/utils'
import { toast } from '../../store/toastStore'
import { esMultilocal, useAlcanceStore } from '../../lib/alcance'
import { abrirWhatsApp, linkSinNumero, linkWhatsApp, mostrarTelefono } from '../../lib/whatsapp'
import { useNegocioStore } from '../../store/negocioStore'
import { armarZipContador, guardarContador, INCLUIR_FABRICA, leerContador, nombreMes, nombreZip, type Contador, type QueIncluir } from '../../lib/documentos/contador'
import { guardarEnCarpeta, mostrarEnCarpeta } from '../../lib/documentos/archivos'
import { Boton, Dialogo, campo, panel } from '../../components/ui/kit'
import { ultimosMeses } from './comun'

// Documentos → Para el contador (Documentos.dc.html, vista "contador"): todo el mes en un ZIP.

const OPCIONES: { k: keyof QueIncluir; t: string; d: string }[] = [
  { k: 'facturas', t: 'Facturas y notas de crédito', d: 'PDF, una por archivo' }, { k: 'libroIva', t: 'Libro IVA Digital', d: 'para subir a ARCA' },
  { k: 'ventas', t: 'Resumen de ventas', d: 'Excel, por día y medio de pago' }, { k: 'gastos', t: 'Gastos con comprobante', d: 'Excel y las fotos' },
  { k: 'cierres', t: 'Cierres de caja', d: 'PDF' }, { k: 'recibos', t: 'Recibos y remitos', d: 'PDF' },
]
/** "11 4•••-•812": el número con el medio tapado. */
const enmascarar = (t: string) => { const m = mostrarTelefono(t) || t; return m.length > 7 ? `${m.slice(0, 4)}${m.slice(4, -3).replace(/\d/g, '•')}${m.slice(-3)}` : m }

export const ParaContador = () => {
  const info = useAlcanceStore(s => s.info)
  const meses = ultimosMeses()
  const [mes, setMes] = useState(meses[1]?.id ?? meses[0].id)
  const [modo, setModo] = useState('todos')
  const [inc, setInc] = useState<QueIncluir>(INCLUIR_FABRICA)
  const [contador, setContador] = useState<Contador | null>(null)
  const [editar, setEditar] = useState(false)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [resumen, setResumen] = useState<string[]>([])
  useEffect(() => { void leerContador().then(setContador); void useAlcanceStore.getState().cargar() }, [])
  const multi = esMultilocal(info)
  const locales = multi ? info!.locales : []
  const armar = async () => {
    setOcupado('Armando…')
    try { const r = await armarZipContador(mes, modo, inc, locales, setOcupado); setResumen(r.resumen); return r } finally { setOcupado(null) }
  }
  const soloZip = async () => {
    const ruta = await save({ defaultPath: nombreZip(mes), filters: [{ name: 'ZIP', extensions: ['zip'] }] })
    if (!ruta) return
    try { const r = await armar(); await writeFile(ruta, r.bytes); toast.success('ZIP guardado') } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo armar el ZIP') }
  }
  const mandar = async () => {
    if (!contador?.telefono) { setEditar(true); return }
    try {
      const r = await armar()
      const ruta = await guardarEnCarpeta('Contador', r.nombre, r.bytes)
      await mostrarEnCarpeta(ruta)
      const negocio = useNegocioStore.getState().datos.nombreNegocio || 'el comercio'
      const texto = `Hola${contador.nombre ? ` ${contador.nombre.split(/\s+/)[0]}` : ''}, te mando todo ${nombreMes(mes)} de ${negocio}: facturas, Libro IVA y resumen. El ZIP va adjunto.`
      await abrirWhatsApp(linkWhatsApp(contador.telefono, texto) ?? linkSinNumero(texto))
      const nuevo = { ...contador, ultimo: { mes, fecha: new Date().toISOString() } }
      await guardarContador(nuevo); setContador(nuevo)
      toast.info('Se abrió la carpeta con el ZIP: arrastralo al chat del contador.')
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo armar el ZIP') }
  }
  const carpetas = resumen.length ? resumen : OPCIONES.filter(o => inc[o.k]).map(o => `${o.t} · ${o.d}`)
  return (
    <div className="flex flex-wrap items-start gap-4">
      <section className={cn(panel, 'flex min-w-0 flex-[1_1_420px] flex-col gap-4 px-6 py-[22px]')}>
        <div><h1 className="text-[24px] font-semibold tracking-tight">Todo el mes para el contador</h1><p className="mt-1.5 text-[14px] text-texto-2">Un solo archivo ZIP con todo ordenado en carpetas.</p></div>
        <div className="grid grid-cols-2 gap-2.5">
          <label className="flex flex-col gap-1.5 text-[13px] font-medium">Mes
            <select value={mes} onChange={e => setMes(e.target.value)} className={cn(campo, 'font-normal')}>{meses.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}</select>
          </label>
          <label className="flex flex-col gap-1.5 text-[13px] font-medium">Locales
            <select value={modo} onChange={e => setModo(e.target.value)} className={cn(campo, 'font-normal')} disabled={!multi}>
              <option value="todos">Todos juntos</option>
              {multi && <option value="por_local">Una carpeta por local</option>}
              {locales.map(l => <option key={l.id} value={l.id}>Solo {l.nombre}</option>)}
            </select>
          </label>
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-[13px] font-medium">Qué va adentro</legend>
          {OPCIONES.map(o => (
            <label key={o.k} className="flex cursor-pointer items-center gap-2.5 rounded-tarjeta border border-borde px-3 py-2.5 text-[14px]">
              <input type="checkbox" className="h-4 w-4 accent-acento" checked={inc[o.k]} onChange={e => setInc({ ...inc, [o.k]: e.target.checked })} />
              <span className="flex-1">{o.t}</span><span className="text-[12.5px] text-texto-3">{o.d}</span>
            </label>
          ))}
        </fieldset>
        <div className="flex flex-wrap items-center gap-3 rounded-tarjeta bg-superficie-suave px-3.5 py-3">
          <span className="flex-[1_1_220px] text-[13.5px]">{contador?.telefono ? <>Contador: <strong className="font-semibold">{contador.nombre || 'Sin nombre'}</strong> · {enmascarar(contador.telefono)}</> : 'Todavía no cargaste el WhatsApp del contador.'}</span>
          <button type="button" onClick={() => setEditar(true)} className="text-[13px] text-texto-2 underline">{contador?.telefono ? 'Cambiar' : 'Cargar'}</button>
        </div>
        <div className="flex flex-wrap gap-2">
          <Boton principal className="h-[46px] flex-1" disabled={!!ocupado} onClick={() => void soloZip()}>Armar el ZIP</Boton>
          <button type="button" disabled={!!ocupado} onClick={() => void mandar()} className="h-[46px] flex-1 rounded-full border border-ok/30 bg-ok-suave text-[14px] text-ok disabled:opacity-50">Armar y mandar al contador</button>
        </div>
        {ocupado && <p role="status" className="text-[13px] text-texto-2">{ocupado}</p>}
      </section>
      <section className={cn(panel, 'flex min-w-0 max-w-[440px] flex-[1_1_360px] flex-col gap-2.5 px-[22px] py-5')}>
        <div className="flex items-center gap-3"><span className="flex h-11 w-11 items-center justify-center rounded-[12px] bg-alerta-suave text-[12px] font-bold text-alerta">ZIP</span>
          <div><div className="font-mono text-[14.5px] font-semibold">{nombreZip(mes)}</div><div className="text-[12.5px] text-texto-3">Se arma en segundos</div></div></div>
        {carpetas.map(c => <div key={c} className="border-t border-borde py-2 font-mono text-[12.5px]">{c}</div>)}
        <div className="border-t border-borde py-2 font-mono text-[12.5px]">LEEME.txt <span className="font-sans text-texto-3">· qué hay en cada carpeta</span></div>
        <div className="border-t border-borde pt-2.5 text-[12.5px] text-texto-3">
          {contador?.ultimo ? `Último envío: ${nombreMes(contador.ultimo.mes)}, el ${new Date(contador.ultimo.fecha).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}.` : 'Todavía no se mandó nada al contador.'}
        </div>
      </section>
      {editar && contador && <DatosContador c={contador} onCerrar={() => setEditar(false)} onGuardado={c => { setContador(c); setEditar(false) }} />}
    </div>
  )
}

const DatosContador = ({ c, onCerrar, onGuardado }: { c: Contador; onCerrar: () => void; onGuardado: (c: Contador) => void }) => {
  const [nombre, setNombre] = useState(c.nombre), [tel, setTel] = useState(c.telefono)
  return (
    <Dialogo abierto titulo="El contador" onCerrar={onCerrar} ancho="w-[420px]"
      acciones={<><Boton onClick={onCerrar}>Cancelar</Boton><Boton principal onClick={() => { const n = { ...c, nombre: nombre.trim(), telefono: tel.trim() }; void guardarContador(n).then(() => onGuardado(n)) }}>Guardar</Boton></>}>
      <div className="flex flex-col gap-3 pb-1">
        <label className="flex flex-col gap-1.5 text-[13px] font-medium">Nombre o estudio<input value={nombre} onChange={e => setNombre(e.target.value)} placeholder="Estudio Ferrari" className={cn(campo, 'font-normal')} /></label>
        <label className="flex flex-col gap-1.5 text-[13px] font-medium">WhatsApp<input value={tel} onChange={e => setTel(e.target.value)} placeholder="11 4567-8812" className={cn(campo, 'font-normal')} /></label>
        <p className="text-[12px] text-texto-3">Queda guardado en esta PC para «Armar y mandar al contador».</p>
      </div>
    </Dialogo>
  )
}
