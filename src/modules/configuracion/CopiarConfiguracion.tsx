import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, ChevronDown, ChevronRight, Info, Printer, TriangleAlert } from 'lucide-react'
import { Boton, Dialogo, campo, etiqueta } from '../../components/ui/kit'
import { cn } from '../../lib/utils'
import { toast } from '../../store/toastStore'
import { getDb } from '../../db'
import { confirmarConPinDueno } from '../../lib/autorizacion'
import { registrarActividad } from '../../lib/registrarActividad'
import { ErrorDispositivos, leerConfigDe, type Dispositivo } from '../../lib/dispositivos'
import { GRUPOS, mostrarValor, type GrupoConfig } from '../../lib/configuracion/catalogo'
import { aplicarCopia, cambiosDe, prepararCopia, type Preparacion } from '../../lib/configuracion/copiar'
import { contextoDeEstaPC, esPinDelDueno, recargarConfiguracion } from '../../lib/configuracion/app'
import { useTicketStore } from '../../lib/ticket/config'
import { imprimirPrueba } from '../../lib/ticket/imprimir'

// Configuración → Dispositivos → "Copiar su configuración a esta PC" (38b). Asistente:
//   1. Qué copiar: casillas por grupo con cuántas cosas cambian; cada grupo se abre para ver
//      antes → después en lenguaje claro.
//   2. Adaptar a esta PC: solo si hay algo para elegir o avisar (impresora, pantalla, carpeta).
//   3. Confirmar: con el PIN del dueño. Antes de aplicar se guarda una copia para "Deshacer".

type Paso = 'cargando' | 'que' | 'adaptar' | 'confirmar' | 'listo' | 'error'

export const AsistenteCopiarConfig = ({ d, nombre, haceCuanto, onCerrar, onListo }: {
  d: Dispositivo; nombre: string; haceCuanto: (iso: string | null) => string; onCerrar: () => void; onListo: () => void
}) => {
  const [paso, setPaso] = useState<Paso>('cargando')
  const [error, setError] = useState('')
  const [prep, setPrep] = useState<Preparacion | null>(null)
  const [subida, setSubida] = useState<string | null>(null)
  const [grupos, setGrupos] = useState<Set<GrupoConfig>>(() => new Set(GRUPOS.map(g => g.id)))
  const [abiertos, setAbiertos] = useState<Set<GrupoConfig>>(new Set())
  const [elegidas, setElegidas] = useState<Record<string, string>>({})
  const [aplicando, setAplicando] = useState(false)
  const [conImpresora, setConImpresora] = useState(false)

  useEffect(() => {
    let vivo = true
    void (async () => {
      try {
        const r = await leerConfigDe(d.id)
        const p = await prepararCopia(await getDb(), r.datos, await contextoDeEstaPC())
        if (!vivo) return
        setPrep(p); setSubida(r.actualizado_en)
        setElegidas(Object.fromEntries(p.elecciones.map(e => [e.id, e.porDefecto])))
        setPaso('que')
      } catch (e) {
        if (!vivo) return
        setError(e instanceof ErrorDispositivos && e.codigo === 'no_encontrado'
          ? `«${nombre}» todavía no subió su configuración. Abrí Velora en esa PC con internet y probá en unos minutos.`
          : e instanceof Error ? e.message : 'No se pudo leer la configuración.')
        setPaso('error')
      }
    })()
    return () => { vivo = false }
  }, [d.id, nombre])

  const cambios = useMemo(() => (prep ? cambiosDe(prep, elegidas) : []), [prep, elegidas])
  const elegidos = cambios.filter(c => grupos.has(c.ajuste.grupo))
  const porGrupo = (g: GrupoConfig) => cambios.filter(c => c.ajuste.grupo === g)
  const hayQueAdaptar = !!prep && (prep.elecciones.length > 0 || prep.avisos.length > 0)

  const aplicar = async () => {
    if (!prep || !elegidos.length) return
    const pin = await confirmarConPinDueno({ accion: 'copiar_configuracion', titulo: `Copiar la configuración de «${nombre}» a esta PC`, resumen: ['Cambios', String(elegidos.length)] })
    if (!pin) return
    setAplicando(true)
    try {
      await aplicarCopia(await getDb(), elegidos, { origen: nombre, dni: pin.dni, pin: pin.pin, verificar: esPinDelDueno })
      await recargarConfiguracion()
      await registrarActividad({ modulo: 'Configuración', accion: 'Copió la configuración de otra computadora', detalle: `${nombre} · ${elegidos.length} cambios` })
      setConImpresora(elegidos.some(c => c.ajuste.id === 'ticket_config.impresora') && !!useTicketStore.getState().config.impresora)
      setPaso('listo')
      onListo()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo copiar la configuración: no cambió nada.')
    } finally { setAplicando(false) }
  }

  const probar = async () => {
    const r = await imprimirPrueba(useTicketStore.getState().config)
    if (r.ok) toast.success('Ticket de prueba enviado')
    else toast.error(r.mensaje)
  }

  const alternar = (s: Set<GrupoConfig>, g: GrupoConfig) => { const n = new Set(s); if (n.has(g)) n.delete(g); else n.add(g); return n }
  const pasos: { id: Paso; texto: string }[] = [{ id: 'que', texto: 'Qué copiar' }, ...(hayQueAdaptar ? [{ id: 'adaptar' as Paso, texto: 'Adaptar a esta PC' }] : []), { id: 'confirmar', texto: 'Confirmar' }]

  const acciones = paso === 'que' ? <>
    <Boton onClick={onCerrar}>Cancelar</Boton>
    <Boton principal disabled={!elegidos.length} onClick={() => setPaso(hayQueAdaptar ? 'adaptar' : 'confirmar')}>Siguiente</Boton>
  </> : paso === 'adaptar' ? <>
    <Boton onClick={() => setPaso('que')}>Atrás</Boton>
    <Boton principal disabled={!elegidos.length} onClick={() => setPaso('confirmar')}>Siguiente</Boton>
  </> : paso === 'confirmar' ? <>
    <Boton onClick={() => setPaso(hayQueAdaptar ? 'adaptar' : 'que')} disabled={aplicando}>Atrás</Boton>
    <Boton principal disabled={!elegidos.length || aplicando} onClick={() => void aplicar()}>{aplicando ? 'Copiando…' : `Copiar ${elegidos.length} cambio${elegidos.length === 1 ? '' : 's'}`}</Boton>
  </> : <Boton principal onClick={onCerrar}>Cerrar</Boton>

  return (
    <Dialogo abierto titulo="Copiar su configuración a esta PC" onCerrar={onCerrar} ancho="w-[620px]" acciones={acciones}>
      <div className="flex flex-col gap-4 pb-2 text-[13px]">
        {paso === 'cargando' && <p className="text-texto-2">Leyendo la configuración de «{nombre}»…</p>}
        {paso === 'error' && <p role="alert" className="text-error">{error}</p>}

        {prep && paso !== 'listo' && paso !== 'error' && (
          <>
            <div className="flex flex-col gap-1 rounded-[12px] bg-superficie-suave px-3.5 py-3">
              <div className="text-[14px] font-medium">{nombre}</div>
              <div className="text-texto-2">
                Configuración {haceCuanto(subida).replace(/^hace/, 'de hace').replace(/^ayer/, 'de ayer')}
                {!d.en_linea && ' · esa PC está apagada: se usa la última que subió'}
                {prep.foto.version ? ` · Velora ${prep.foto.version}` : ''}
              </div>
            </div>
            <ol className="m-0 flex list-none gap-2 p-0" aria-label="Pasos">
              {pasos.map((p, i) => (
                <li key={p.id} className={cn('flex items-center gap-1.5 rounded-pastilla border px-3 py-1 text-[12px]',
                  p.id === paso ? 'border-texto bg-texto text-superficie' : 'border-borde text-texto-2')}>
                  <span className="font-mono">{i + 1}</span>{p.texto}
                </li>
              ))}
            </ol>
            {prep.desconocidos.length > 0 && (
              <p className="flex items-start gap-2 rounded-[12px] border border-alerta/30 bg-alerta-suave px-3.5 py-2.5">
                <TriangleAlert size={14} className="mt-0.5 shrink-0 text-alerta" aria-hidden="true" />
                {prep.desconocidos.length === 1 ? '1 ajuste no se puede copiar' : `${prep.desconocidos.length} ajustes no se pueden copiar`} a esta versión de Velora: esa PC tiene una más nueva.
              </p>
            )}
          </>
        )}

        {prep && paso === 'que' && (
          <div className="flex flex-col">
            {!cambios.length && <p className="text-texto-2">Esta PC ya tiene la misma configuración: no hay nada para copiar.</p>}
            {GRUPOS.map(g => {
              const lista = porGrupo(g.id)
              if (!lista.length) return null
              const abierto = abiertos.has(g.id)
              return (
                <div key={g.id} className="border-b border-borde py-2 last:border-b-0">
                  <div className="flex items-center gap-3">
                    <input type="checkbox" checked={grupos.has(g.id)} onChange={() => setGrupos(s => alternar(s, g.id))} className="accent-acento" aria-label={g.nombre} />
                    <button type="button" onClick={() => setAbiertos(s => alternar(s, g.id))} aria-expanded={abierto}
                      className="flex flex-1 items-center justify-between gap-2 rounded-control py-1 text-left hover:text-texto">
                      <span><span className="font-medium">{g.nombre}</span><span className="text-texto-2"> · {lista.length} cambio{lista.length === 1 ? '' : 's'}</span></span>
                      {abierto ? <ChevronDown size={15} className="text-texto-3" /> : <ChevronRight size={15} className="text-texto-3" />}
                    </button>
                  </div>
                  {abierto && (
                    <ul className="m-0 mt-1 flex list-none flex-col gap-1.5 p-0 pl-7">
                      {lista.map(c => (
                        <li key={c.ajuste.id} className="flex flex-col gap-0.5">
                          <span className="text-texto-2">{c.ajuste.nombre}</span>
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span className="text-texto-3 line-through decoration-texto-3/40">{mostrarValor(c.ajuste, c.antes)}</span>
                            <ArrowRight size={12} className="text-texto-3" aria-label="pasa a" />
                            <span className="font-medium">{mostrarValor(c.ajuste, c.despues)}</span>
                          </span>
                          {c.nota && <span className="text-[12px] text-texto-3">{c.nota}</span>}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )
            })}
            <p className="mt-2 text-[12px] text-texto-3">
              No se copia nada de esta PC: su número de caja, su local, la licencia, la sincronización ni la cámara. Los videos e imágenes de la pantalla externa tampoco viajan.
            </p>
          </div>
        )}

        {prep && paso === 'adaptar' && (
          <div className="flex flex-col gap-3">
            {prep.elecciones.map(e => (
              <label key={e.id} className={etiqueta}>
                <span className="text-[13px] font-medium text-texto">{e.titulo}</span>
                <select value={elegidas[e.id] ?? e.porDefecto} onChange={ev => setElegidas(s => ({ ...s, [e.id]: ev.target.value }))} className={campo}>
                  {e.opciones.map(o => <option key={o.valor} value={o.valor}>{o.texto}</option>)}
                </select>
                <span className="text-[12px] text-texto-3">{e.ayuda}</span>
              </label>
            ))}
            {prep.avisos.map(a => (
              <p key={a} className="flex items-start gap-2 rounded-[12px] border border-alerta/30 bg-alerta-suave px-3.5 py-2.5">
                <TriangleAlert size={14} className="mt-0.5 shrink-0 text-alerta" aria-hidden="true" />{a}
              </p>
            ))}
            {prep.resueltas.map(r => <p key={r} className="flex items-start gap-2 text-texto-2"><Info size={14} className="mt-0.5 shrink-0 text-texto-3" aria-hidden="true" />{r}</p>)}
          </div>
        )}

        {prep && paso === 'confirmar' && (
          <div className="flex flex-col gap-3">
            <p>Se van a copiar <span className="font-medium">{elegidos.length} cambio{elegidos.length === 1 ? '' : 's'}</span> de «{nombre}»:</p>
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {GRUPOS.filter(g => grupos.has(g.id) && porGrupo(g.id).length).map(g => (
                <li key={g.id} className="flex justify-between gap-3"><span>{g.nombre}</span><span className="font-mono text-texto-2">{porGrupo(g.id).length}</span></li>
              ))}
            </ul>
            {!hayQueAdaptar && prep.resueltas.map(r => <p key={r} className="flex items-start gap-2 text-texto-2"><Info size={14} className="mt-0.5 shrink-0 text-texto-3" aria-hidden="true" />{r}</p>)}
            <p className="text-texto-2">Antes se guarda una copia de la configuración actual de esta PC: la podés deshacer desde Dispositivos durante 7 días. Te pide el PIN del dueño.</p>
          </div>
        )}

        {paso === 'listo' && (
          <div className="flex flex-col gap-3">
            <p className="text-[14px]">Listo: esta PC ya tiene la configuración de «{nombre}». No hace falta reiniciar.</p>
            <p className="text-texto-2">Si algo no quedó como querías, tocá «Deshacer» arriba en Dispositivos.</p>
            {conImpresora && <Boton className="self-start" onClick={() => void probar()}><Printer size={14} />Imprimir ticket de prueba</Boton>}
          </div>
        )}
      </div>
    </Dialogo>
  )
}
