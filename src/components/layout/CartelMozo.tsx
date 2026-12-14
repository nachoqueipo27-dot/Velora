import { useEffect, useRef, useState } from 'react'
import { Bell, Volume2 } from 'lucide-react'
import { cn } from '../../lib/utils'
import { toast } from '../../store/toastStore'
import { puede } from '../../lib/permisos'
import { sonarDingDing } from '../../lib/pantalla/sonido'
import { leerPlano, type Plano } from '../../lib/gastronomia/plano'
import { FOTO_VACIA, haceCuanto, leerFoto, listaNombres, marcarAviso, mensajeSalon, mozosDisponibles, traerSalon, useSalon, type Foto } from '../../lib/gastronomia/salon'

// Cartel "Llaman al mozo" (55, Salon.dc.html): encima de todo, en cualquier pantalla, mientras la
// carta está activa y una mesa llama al mozo. No se va solo: suena al aparecer y cada 30 s
// ("Repetir sonido" lo hace ya). Con varios llamados, van en fila. Quién va: con "cada mesa tiene su
// mozo", el de la mesa, cualquiera disponible o Más tarde; con "cualquiera", avisar a los
// disponibles o Más tarde. No hay "Voy yo". Más tarde lo esconde 2 minutos en esta PC.
// El aviso al celular del mozo llega más adelante (app de los mozos): por ahora queda anotado.

export const CartelMozo = () => {
  const activa = useSalon(s => s.activa)
  const llamados = useSalon(s => s.llamados)
  const masTarde = useSalon(s => s.masTarde)
  const aQuien = useSalon(s => s.config.mozo.a_quien)
  const version = useSalon(s => s.version)
  const [foto, setFoto] = useState<Foto>(FOTO_VACIA)
  const [plano, setPlano] = useState<Plano | null>(null)
  const [disponibles, setDisponibles] = useState<string[]>([])
  const [ahora, setAhora] = useState(Date.now())
  const [ocupado, setOcupado] = useState(false)
  const sono = useRef<number | null>(null)

  useEffect(() => { const t = setInterval(() => setAhora(Date.now()), 5_000); return () => clearInterval(t) }, [])
  // Llamados "más tarde" desde otra caja: en esta también esperan 2 minutos.
  useEffect(() => {
    const nuevos = llamados.filter(a => a.estado === 'mas_tarde' && masTarde[a.id] === undefined)
    if (nuevos.length) useSalon.setState(s => ({ masTarde: { ...s.masTarde, ...Object.fromEntries(nuevos.map(a => [a.id, Date.now() + 2 * 60_000])) } }))
  }, [llamados, masTarde])

  const fila = activa && puede('gastronomia', 'ver') ? llamados.filter(a => (masTarde[a.id] ?? 0) <= ahora) : []
  const a = fila[0] ?? null

  useEffect(() => {
    if (!a) return
    void Promise.all([leerFoto(), leerPlano().catch(() => null), mozosDisponibles()]).then(([f, p, m]) => {
      setFoto(f); setPlano(p); setDisponibles(m.map(x => x.nombre.split(' ')[0]))
    }).catch(() => {})
  }, [a?.id, version]) // eslint-disable-line react-hooks/exhaustive-deps

  // Suena al aparecer cada llamado y cada 30 s mientras sigue en pantalla.
  useEffect(() => {
    if (!a) { sono.current = null; return }
    if (sono.current !== a.id) { sono.current = a.id; sonarDingDing(90) }
    const t = setInterval(() => sonarDingDing(90), 30_000)
    return () => clearInterval(t)
  }, [a?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!a) return null
  const s = foto.sesiones.find(x => x.id === a.sesion_id)
  const salon = plano?.salones.find(x => x.uid === a.mesas?.salon_uid)?.nombre ?? ''
  const mozo = s?.mozo?.trim() || null
  const personas = s?.personas ?? (s?.mesa_comensales?.length || null)
  const otros = disponibles.filter(n => n !== mozo?.split(' ')[0])
  const todos = listaNombres(disponibles)

  const responder = async (estado: 'avisado' | 'mas_tarde', quien: string | null) => {
    setOcupado(true)
    try { await marcarAviso(a, estado, quien?.slice(0, 40) ?? null) } catch (e) { toast.error(mensajeSalon(e)); void traerSalon() } finally { setOcupado(false) }
  }
  const boton = 'flex min-h-14 flex-col items-center justify-center rounded-[12px] px-3 text-[15px] font-semibold leading-tight disabled:opacity-50'

  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center p-6">
      <div aria-hidden="true" className="absolute inset-0 bg-texto/35" />
      <div role="alertdialog" aria-label={`Mesa ${a.mesas?.numero ?? ''} llama al mozo`}
        className="relative flex w-[620px] max-w-full flex-col gap-5 rounded-[24px] bg-superficie p-[30px] text-texto shadow-2xl animate-modal-in">
        <div className="flex items-center gap-[18px]">
          <span className="inline-flex h-[76px] w-[76px] shrink-0 items-center justify-center rounded-pastilla bg-error text-white animate-llama"><Bell size={36} aria-hidden="true" /></span>
          <span className="flex flex-1 flex-col gap-1">
            <span className="text-[13px] font-semibold uppercase tracking-[0.08em] text-error">Llaman al mozo</span>
            <b className="text-[48px] font-semibold leading-[0.95] tracking-[-0.03em]">Mesa {a.mesas?.numero ?? '?'}</b>
          </span>
          <span className="flex flex-col items-end gap-0.5">
            <b className="text-[15px]">{salon}</b>
            <span className="text-[13px] text-texto-2">{haceCuanto(a.creado_en, ahora)}</span>
            {fila.length > 1 && <span className="text-[12px] font-semibold text-error">{fila.length - 1} más en fila</span>}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <span className="flex flex-col gap-0.5 rounded-[14px] bg-error/10 px-4 py-3.5"><span className="text-[12.5px] text-error">Para qué</span><b className="text-[17px]">{a.motivo?.trim() || 'Que venga a la mesa'}</b></span>
          <span className="flex flex-col gap-0.5 rounded-[14px] bg-fondo px-4 py-3.5">
            <span className="text-[12.5px] text-texto-2">{aQuien === 'mesa' ? 'Mozo de la mesa' : 'Disponibles ahora'}</span>
            <b className="text-[17px]">{aQuien === 'mesa' ? [mozo ?? 'Sin mozo', personas ? `${personas} personas` : null].filter(Boolean).join(' · ') : todos || 'Nadie fichó'}</b>
          </span>
        </div>
        <div className="flex flex-col gap-2">
          <b className="text-[14px]">¿Quién va?</b>
          {aQuien === 'mesa' ? (
            <div className={cn('grid gap-2.5', mozo ? 'grid-cols-[1fr_1fr_0.7fr]' : 'grid-cols-[2fr_1fr]')}>
              {mozo && (
                <button type="button" disabled={ocupado} onClick={() => void responder('avisado', mozo)} className={cn(boton, 'bg-texto text-fondo')}>
                  <span>{mozo.split(' ')[0]}</span><span className="text-[12px] font-medium opacity-80">el mozo de la mesa</span>
                </button>
              )}
              <button type="button" disabled={ocupado} onClick={() => void responder('avisado', listaNombres(otros.length ? otros : disponibles) || 'Cualquiera disponible')}
                className={cn(boton, mozo ? 'border border-borde-fuerte bg-superficie' : 'bg-texto text-fondo')}>
                <span>Cualquiera disponible</span>
                {(otros.length > 0 || disponibles.length > 0) && <span className="text-[12px] font-medium opacity-70">le avisa a {listaNombres(otros.length ? otros : disponibles)}</span>}
              </button>
              <button type="button" disabled={ocupado} onClick={() => void responder('mas_tarde', null)} className={cn(boton, 'border border-borde-fuerte bg-superficie')}>Más tarde</button>
            </div>
          ) : (
            <div className="grid grid-cols-[2fr_1fr] gap-2.5">
              <button type="button" disabled={ocupado} onClick={() => void responder('avisado', todos || 'Los disponibles')} className={cn(boton, 'bg-texto text-fondo')}>
                <span>Avisar a los disponibles</span>
                {todos && <span className="text-[12px] font-medium opacity-80">{todos} · va el primero que lo toma</span>}
              </button>
              <button type="button" disabled={ocupado} onClick={() => void responder('mas_tarde', null)} className={cn(boton, 'border border-borde-fuerte bg-superficie')}>Más tarde</button>
            </div>
          )}
        </div>
        <div className="flex items-center gap-2.5 border-t border-borde pt-3.5 text-[13px] text-texto-2">
          <Volume2 size={16} aria-hidden="true" />
          <span className="flex-1">Sonó en esta PC y vuelve a sonar cada 30 segundos. El cartel no se va solo.</span>
          <button type="button" onClick={() => sonarDingDing(90)} className="min-h-9 px-1 text-[13px] font-semibold text-texto underline">Repetir sonido</button>
        </div>
      </div>
    </div>
  )
}
