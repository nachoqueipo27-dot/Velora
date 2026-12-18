import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { cn } from '../../lib/utils'
import { campo } from '../../components/ui/kit'
import { formatearPesos } from '../../lib/dinero'
import { ticketConfig } from '../../lib/ticket/config'
import { imprimirPrueba } from '../../lib/ticket/imprimir'
import { listarImpresoras } from '../../lib/ticket/impresora'
import { mpDisponible, transferenciasDesde } from '../../lib/mercadopago'
import { useCapturaEscaneo } from '../../lib/escaneo'
import { registrarLector, useRegistroLector, TIEMPOS_LENTO, TIEMPOS_NORMAL, type LineaRegistro } from '../../hooks/useLectorCodigos'
import { useEscaneoStore } from '../../store/escaneoStore'
import { toast } from '../../store/toastStore'
import { sincronizarPronto, useSyncStore } from '../../sync/motor'
import { useNavigationStore } from '../../store/navigationStore'
import { problemasVisibles } from './contenido'
import type { IdPrueba } from './contenido/problemas'
import type { VistaAyuda } from './index'

// Algo no anda (42b, Ayuda.dc.html vista "problemas"): un problema del desplegable y sus chequeos de
// a uno, con "Se solucionó" y "Sigue igual". Los botones de prueba llaman a funciones reales.
// Al final, "Mandar a soporte" lleva lo que se probó.

type Resultado = { ok: boolean; texto: string }

/** Las pruebas de verdad. Las que solo llevan a otra pantalla devuelven null. */
async function probar(id: IdPrueba): Promise<Resultado | null> {
  const nav = useNavigationStore.getState()
  switch (id) {
    case 'ticket': {
      const r = await imprimirPrueba(await ticketConfig())
      return r.ok ? { ok: true, texto: 'Se mandó el ticket de prueba. Si salió en blanco, dale vuelta al rollo.' } : { ok: false, texto: r.mensaje }
    }
    case 'impresora': {
      const elegida = (await ticketConfig()).impresora
      const lista = await listarImpresoras()
      if (!elegida) return { ok: false, texto: 'No hay una impresora elegida. Elegila en Configuración → Ticket e impresora.' }
      return lista.includes(elegida)
        ? { ok: true, texto: `Windows ve la impresora «${elegida}» y es la elegida en Velora.` }
        : { ok: false, texto: `Windows no ve «${elegida}». Revisá el cable o la instalación. Impresoras que ve: ${lista.join(', ') || 'ninguna'}.` }
    }
    case 'transferencia': {
      if (!mpDisponible()) return { ok: false, texto: 'Mercado Pago no está conectado (o no hay internet), así que Velora no puede revisar la cuenta. Mirá la transferencia en el banco.' }
      const lista = await transferenciasDesde(new Date(Date.now() - 60 * 60 * 1000).toISOString())
      if (!lista.length) return { ok: false, texto: 'No entró ninguna transferencia en la última hora.' }
      return { ok: true, texto: `Entraron ${lista.length} en la última hora: ${lista.slice(0, 5).map(t => `${formatearPesos(t.monto)} a las ${new Date(t.fecha).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}`).join(' · ')}.` }
    }
    case 'cola-arca': nav.pedir({ modulo: 'documentos', seccion: 'cola' }); return null
    case 'ficha-cliente': nav.setModule('clientes'); return null
    case 'dispositivos': nav.pedir({ modulo: 'configuracion', seccion: 'locales' }); return null
    case 'sincronizar': {
      const fase = useSyncStore.getState().fase
      if (fase === 'apagado') return { ok: false, texto: 'Esta PC no sincroniza: la licencia es para una sola computadora.' }
      sincronizarPronto()
      await new Promise(r => setTimeout(r, 4000))
      const s = useSyncStore.getState()
      return s.fase === 'error' || s.fase === 'sin_conexion'
        ? { ok: false, texto: s.fase === 'sin_conexion' ? 'Esta PC no tiene conexión con la nube.' : `Error al sincronizar: ${s.error ?? 'sin detalle'}` }
        : { ok: true, texto: `Sincronización pedida. Cambios para subir: ${s.pendientes}.` }
    }
    case 'lector': return null
  }
  return null
}

/** El registro como texto, para mandarlo a soporte. */
function textoRegistro(lineas: LineaRegistro[], lento: boolean): string {
  const nav = navigator as Navigator & { deviceMemory?: number }
  const t = lento ? TIEMPOS_LENTO : TIEMPOS_NORMAL
  const filas = lineas.map(l =>
    l.tipo === 'tecla' ? `${l.tecla.padEnd(10)} ${l.codigoTecla.padEnd(12)} ${String(l.pausa ?? '-').padStart(6)} ms ${String(l.demora).padStart(6)} ms`
      : l.tipo === 'escaneo' ? `→ Escaneo reconocido: ${l.codigo}` : `→ No se tomó como escaneo: ${l.motivo}`)
  return [
    `Prueba del lector · ${new Date().toLocaleString('es-AR')}`,
    `PC: ${navigator.hardwareConcurrency ?? '?'} núcleos${nav.deviceMemory ? `, ${nav.deviceMemory} GB` : ''} · Lector o PC lenta: ${lento ? 'sí' : 'no'} (hasta ${t.entreTeclas} ms entre teclas)`,
    'tecla      código        pausa    demora',
    ...filas,
  ].join('\n')
}

/** Cuadro de prueba del lector: escucha el lector de toda la app y anota cada tecla (solo mientras está abierto). */
const PruebaLector = ({ onLeido }: { onLeido: (codigo: string) => void }) => {
  const [leido, setLeido] = useState<string | null>(null)
  useCapturaEscaneo(true, c => { setLeido(c); onLeido(c) })
  useEffect(() => { registrarLector(true); return () => registrarLector(false) }, [])
  const lineas = useRegistroLector()
  const lento = useEscaneoStore(s => s.config.lectorLento)
  const teclas = lineas.filter(l => l.tipo === 'tecla')
  const ultimoNo = [...lineas].reverse().find(l => l.tipo !== 'tecla')
  const copiar = async () => {
    try { await navigator.clipboard.writeText(textoRegistro(lineas, lento)); toast.success('Registro copiado: pegalo en el mensaje a soporte.') }
    catch { toast.error('No se pudo copiar el registro') }
  }
  return (
    <div className="mt-1 flex flex-col gap-2">
      <div className={cn('flex h-[84px] items-center justify-center rounded-control border-2 border-dashed text-[14px]', leido ? 'border-ok bg-ok-suave text-ok' : 'border-borde-fuerte bg-fondo text-texto-2')}>
        {leido ? <span>Leyó: <span className="font-mono">{leido}</span>. El lector anda.</span> : 'Escaneá cualquier código ahora…'}
      </div>
      {ultimoNo?.tipo === 'no-escaneo' && (
        <div className="rounded-control bg-alerta-suave px-3 py-2 text-[13px] text-alerta">
          Llegaron teclas pero no se tomaron como un escaneo. {ultimoNo.motivo} Probá prender «Lector o PC lenta» en Configuración → Pantalla y sonido.
        </div>
      )}
      {teclas.length > 0 && (
        <details className="rounded-control border border-borde bg-superficie px-3 py-2 text-[13px]">
          <summary className="cursor-pointer text-texto-2">Registro del lector ({teclas.length} teclas)</summary>
          <pre className="mt-2 max-h-48 overflow-auto font-mono text-[12px] leading-snug text-texto-2">{textoRegistro(lineas, lento)}</pre>
          <button type="button" onClick={() => void copiar()}
            className="mt-2 h-[34px] rounded-pastilla border border-borde-fuerte bg-superficie px-3.5 text-[13px]">Copiar el registro</button>
        </details>
      )}
    </div>
  )
}

export const AlgoNoAnda = ({ inicial, ir }: { inicial?: string; ir: (v: VistaAyuda) => void }) => {
  const problemas = problemasVisibles()
  const [id, setId] = useState(inicial && problemas.some(p => p.id === inicial) ? inicial : problemas[0].id)
  const [actual, setActual] = useState(0)
  const [resuelto, setResuelto] = useState(false)
  const [probando, setProbando] = useState(false)
  const [resultados, setResultados] = useState<Record<number, Resultado>>({})
  const [lector, setLector] = useState(false)
  const problema = problemas.find(p => p.id === id) ?? problemas[0]
  useEffect(() => { setActual(0); setResuelto(false); setResultados({}); setLector(false) }, [id])
  const terminado = actual >= problema.chequeos.length

  const prueba = async (i: number, pid: IdPrueba) => {
    if (pid === 'lector') { setLector(true); return }
    setProbando(true)
    try {
      const r = await probar(pid)
      if (r) setResultados(x => ({ ...x, [i]: r }))
    } catch (e) {
      setResultados(x => ({ ...x, [i]: { ok: false, texto: e instanceof Error ? e.message : 'La prueba falló.' } }))
    } finally { setProbando(false) }
  }

  const mandar = () => {
    const lineas = problema.chequeos.slice(0, Math.max(actual, 1)).map((k, i) => `- ${k.titulo}${resultados[i] ? ` → ${resultados[i].texto}` : i < actual ? ' → sigue igual' : ''}`)
    ir({ v: 'soporte', motivo: problema.opcion, detalle: `${problema.titulo}.\nYa probé:\n${lineas.join('\n')}\n` })
  }

  return (
    <section className="flex flex-col gap-[18px] rounded-[20px] border border-borde bg-superficie px-[26px] py-6">
      <div>
        <h1 className="text-[26px] font-semibold tracking-[-0.02em]">Algo no anda</h1>
        <p className="mt-1.5 text-[14px] text-texto-2">Vamos probando de a una cosa. Velora revisa sola lo que puede.</p>
      </div>
      <label className="flex max-w-[460px] flex-col gap-1.5 text-[13px] font-medium">¿Qué está pasando?
        <select value={id} onChange={e => setId(e.target.value)} className={cn(campo, 'h-11 text-[15px] font-normal')}>
          {problemas.map(p => <option key={p.id} value={p.id}>{p.titulo}</option>)}
        </select>
      </label>

      {resuelto ? (
        <div className="flex flex-wrap items-center gap-3 rounded-tarjeta border border-ok/30 bg-ok-suave px-[18px] py-4 text-[14px] text-ok">
          <Check size={18} /> <span className="flex-1">¡Bien! Quedó resuelto.</span>
          <button type="button" onClick={() => ir({ v: 'inicio' })} className="h-9 rounded-pastilla border border-ok/30 bg-superficie px-3.5 text-[13px] text-texto">Volver a la ayuda</button>
        </div>
      ) : (
        <ol className="flex flex-col gap-2.5">
          {problema.chequeos.map((k, i) => {
            const est = i < actual ? 'ok' : i === actual ? 'actual' : 'pend'
            const r = resultados[i]
            return (
              <li key={k.titulo} className={cn('flex gap-3.5 rounded-tarjeta border px-[18px] py-4', est === 'actual' ? 'border-texto' : 'border-borde', est === 'ok' ? 'bg-fondo' : 'bg-superficie', est === 'pend' && 'opacity-60')}>
                <span className={cn('flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full text-[13px] font-semibold',
                  est === 'ok' ? 'bg-ok text-white' : est === 'actual' ? 'bg-texto text-superficie' : 'border-2 border-borde-fuerte text-texto-3')}>
                  {est === 'ok' ? <Check size={15} /> : i + 1}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <div className="text-[15px] font-semibold">{k.titulo}</div>
                  <div className="text-[13.5px] leading-normal text-texto-2">{k.texto}</div>
                  {r && <div className={cn('rounded-control px-3 py-2 text-[13px]', r.ok ? 'bg-ok-suave text-ok' : 'bg-alerta-suave text-alerta')}>{r.texto}</div>}
                  {est === 'actual' && k.prueba === 'lector' && lector && <PruebaLector onLeido={c => setResultados(x => ({ ...x, [i]: { ok: true, texto: `El lector leyó ${c}.` } }))} />}
                  {est === 'actual' && (
                    <div className="mt-1 flex flex-wrap gap-2">
                      {k.prueba && <button type="button" disabled={probando} onClick={() => void prueba(i, k.prueba!)}
                        className="h-[38px] rounded-pastilla bg-texto px-4 text-[13.5px] text-superficie disabled:opacity-50">{probando ? 'Probando…' : k.boton}</button>}
                      <button type="button" onClick={() => setResuelto(true)} className="h-[38px] rounded-pastilla border border-ok/30 bg-ok-suave px-4 text-[13.5px] text-ok">Se solucionó</button>
                      <button type="button" onClick={() => { setActual(a => a + 1); setLector(false) }} className="h-[38px] rounded-pastilla border border-borde-fuerte bg-superficie px-4 text-[13.5px]">Sigue igual</button>
                    </div>
                  )}
                </div>
              </li>
            )
          })}
        </ol>
      )}

      {!resuelto && (
        <div className={cn('flex flex-wrap items-center gap-3.5 rounded-tarjeta px-4 py-3.5', terminado ? 'border border-texto bg-superficie' : 'bg-superficie-suave')}>
          <span className="flex-[1_1_280px] text-[13.5px] text-texto">Si nada funcionó, mandá el caso a soporte. Va con lo que ya probaste y el diagnóstico de la PC.</span>
          <button type="button" onClick={mandar} className={cn('h-[38px] rounded-pastilla px-4 text-[13.5px]', terminado ? 'bg-texto text-superficie' : 'border border-borde-fuerte bg-superficie')}>Mandar a soporte</button>
        </div>
      )}
    </section>
  )
}
