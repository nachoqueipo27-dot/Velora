import { useEffect, useState } from 'react'
import { Check, DatabaseBackup, FileClock, Upload } from 'lucide-react'
import { cn } from '../../lib/utils'
import { useConfigStore, type BackupConfig } from '../../store/configStore'
import {
  realizarBackup, restaurarBackup, elegirCarpetaBackup, elegirArchivoBackup, origenDesdeRuta, type OrigenBackup,
} from '../../lib/backup'
import { toast } from '../../store/toastStore'
import { exigirEditar } from '../../lib/permisos'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { CONSERVAR, espacioDeBackups } from '../../lib/retencionBackups'
import { Boton, Dialogo, Pastilla, Segmentado, campo, etiqueta } from '../../components/ui/kit'

const megas = (bytes: number) => `${(bytes / (1024 * 1024)).toLocaleString('es-AR', { maximumFractionDigits: 1 })} MB`
const fechaHora = (iso: string) => new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const TIPO: Record<string, string> = { manual: 'Manual', automatico: 'Automática', pre_operacion: 'Antes de restaurar', pre_actualizacion: 'Antes de actualizar', antes_de_actualizar: 'Antes de instalar una versión' }

const FRECUENCIAS: { id: BackupConfig['frecuencia']; label: string }[] = [
  { id: 'horas', label: 'Cada X horas' },
  { id: 'diario', label: 'Todos los días' },
  { id: 'cierre', label: 'Al cerrar la app' },
]

const Ayuda = ({ children }: { children: React.ReactNode }) => <span className="text-[12px] leading-relaxed text-texto-3">{children}</span>

/** Copias de seguridad (Backup.dc.html): la última, las automáticas y manuales, y restaurar. */
export const Backup = () => {
  const { backupCfg, guardarBackupCfg, backups, cargarBackups } = useConfigStore()
  const [cfg, setCfg] = useState<BackupConfig>(backupCfg)
  const [ok, setOk] = useState(false)
  const [restaurar, setRestaurar] = useState<{ ruta: string } | null>(null)
  const [trabajando, setTrabajando] = useState(false)
  const soyDueno = useAuthGlobalStore(s => s.usuario?.esAdminGeneral ?? false)
  const exportar = soyDueno ? {} : { disabled: true, title: 'Solo el dueño puede exportar la base' }
  const restaurarProps = soyDueno ? {} : { disabled: true, title: 'Solo el dueño puede restaurar un backup' }

  useEffect(() => { setCfg(backupCfg) }, [backupCfg])
  useEffect(() => { void cargarBackups() }, [cargarBackups])
  // Lo que ocupan los backups de la carpeta de Velora (se recalcula cuando cambia el historial).
  const [espacio, setEspacio] = useState<number | null>(null)
  useEffect(() => { espacioDeBackups().then(setEspacio).catch(e => { console.error('espacio de backups', e); setEspacio(null) }) }, [backups])

  const guardarCfg = async () => { await guardarBackupCfg(cfg); setOk(true); setTimeout(() => setOk(false), 2000) }

  const backupAhora = async () => {
    setTrabajando(true)
    const r = await realizarBackup('manual')
    setTrabajando(false)
    if (r) { toast.success('Copia creada'); void cargarBackups() }
    else toast.info('Copia cancelada')
  }

  // Restaurar reemplaza las bases y reinicia la app (restaurarBackup no vuelve si sale bien).
  const restaurarDesde = async (obtenerOrigen: () => Promise<OrigenBackup | null>) => {
    exigirEditar('configuracion')
    setTrabajando(true)
    try {
      const origen = await obtenerOrigen()
      if (!origen) { toast.info('Restauración cancelada'); return }
      toast.success('Restaurando la copia. Velora se va a reiniciar…')
      await restaurarBackup(origen)
    } catch (e) {
      console.error('restaurar', e)
      toast.error(e instanceof Error ? e.message : 'Error al restaurar')
    } finally { setTrabajando(false) }
  }
  const restaurarFila = async () => {
    if (!restaurar) return
    const { ruta } = restaurar
    setRestaurar(null)
    await restaurarDesde(() => origenDesdeRuta(ruta))
  }

  const num = (k: keyof BackupConfig, v: string) => setCfg(c => ({ ...c, [k]: Number(v) }))
  const ultima = backups[0]
  const destinos = cfg.destinos.filter(d => d?.trim()).length

  return (
    <div className="flex flex-col gap-5 text-cuerpo text-texto">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-titulo font-semibold">Copias de seguridad</h2>
          <p className="text-[12px] text-texto-3">Tus datos viven en esta PC: las copias son lo que te salva si se rompe o se pierde.</p>
        </div>
        <Boton principal onClick={() => void backupAhora()} disabled={trabajando} {...exportar}><DatabaseBackup size={15} />Hacer una copia ahora</Boton>
      </header>

      <div className={cn('flex items-center gap-2.5 rounded-tarjeta border px-4 py-3 text-seccion', ultima?.estado === 'ok' ? 'border-ok/30 bg-ok-suave' : 'border-alerta/30 bg-alerta-suave')}>
        <span className={cn('h-2 w-2 shrink-0 rounded-full', ultima?.estado === 'ok' ? 'bg-ok' : 'bg-alerta')} />
        <span>
          {ultima ? <><strong className="font-semibold">Última copia: {fechaHora(ultima.creadoEn)}</strong>{ultima.estado !== 'ok' && ' · la copia está dañada'}</> : <strong className="font-semibold">Todavía no hay copias</strong>}
          {espacio !== null && <> · todas ocupan {megas(espacio)}</>}
          {destinos > 0 && <> · se guarda en {destinos + 1} lugar{destinos ? 'es' : ''}</>}
        </span>
      </div>

      <div className="flex flex-wrap items-start gap-4">
        <section className="flex min-w-0 flex-[1_1_380px] flex-col rounded-panel border border-borde px-5">
          <div className="flex flex-col gap-2 border-b border-borde py-4">
            <span className="text-seccion font-medium">Copia automática</span>
            <Segmentado etiqueta="Frecuencia" chico valor={cfg.frecuencia} onCambiar={f => setCfg(c => ({ ...c, frecuencia: f }))} opciones={FRECUENCIAS} />
            {cfg.frecuencia === 'horas' && (
              <label className={etiqueta}>Cada cuántas horas
                <input type="number" min={1} value={cfg.cadaHoras} onChange={e => num('cadaHoras', e.target.value)} className={cn(campo, 'w-28 font-mono')} />
              </label>
            )}
            {cfg.frecuencia === 'diario' && (
              <label className={etiqueta}>A qué hora
                <input type="time" value={cfg.horaDiaria} onChange={e => setCfg(c => ({ ...c, horaDiaria: e.target.value }))} className={cn(campo, 'w-32 font-mono')} />
              </label>
            )}
            <Ayuda>Velora hace la copia sola, sin cortar lo que estés haciendo. Además siempre guarda una antes de cada actualización.</Ayuda>
          </div>

          <div className="flex flex-col gap-2 border-b border-borde py-4">
            <span className="text-seccion font-medium">Cuántas copias guardar</span>
            <div className="flex flex-wrap gap-3">
              <label className={etiqueta}>Límite de copias
                <input type="number" min={1} value={cfg.limite} onChange={e => num('limite', e.target.value)} className={cn(campo, 'w-28 font-mono')} />
              </label>
              <label className={etiqueta}>Avisar con menos de (MB libres)
                <input type="number" min={0} value={cfg.umbralEspacioMB} onChange={e => num('umbralEspacioMB', e.target.value)} className={cn(campo, 'w-28 font-mono')} />
              </label>
            </div>
            <Ayuda>
              Se conservan las últimas {CONSERVAR.automatico} automáticas y las últimas {CONSERVAR.pre_actualizacion} previas a una actualización; las manuales
              nunca se borran solas. Si el disco se queda con poco espacio, Velora avisa.
            </Ayuda>
          </div>

          <div className="flex flex-col gap-2 border-b border-borde py-4">
            <span className="text-seccion font-medium">Otros lugares donde guardarla</span>
            {[0, 1, 2].map(i => (
              <input key={i} value={cfg.destinos[i] ?? ''} aria-label={`Destino ${i + 1}`}
                onChange={e => setCfg(c => { const d = [...c.destinos]; d[i] = e.target.value; return { ...c, destinos: d } })}
                placeholder={`Destino ${i + 1} (ej.: D:\\Copias o \\\\servidor\\copias)`} className={cn(campo, 'font-mono text-[12px]')} />
            ))}
            <Ayuda>Hasta 3 carpetas más (un pendrive, otro disco o una carpeta de red). Mejor si al menos una no está en esta PC.</Ayuda>
          </div>

          <div className="flex flex-col gap-2 py-4">
            <span className="text-seccion font-medium">Recuperar desde una copia</span>
            <div className="flex flex-wrap gap-2">
              <Boton onClick={() => void restaurarDesde(elegirCarpetaBackup)} disabled={trabajando} {...restaurarProps}><Upload size={14} />Elegir una carpeta de copia</Boton>
              <Boton onClick={() => void restaurarDesde(elegirArchivoBackup)} disabled={trabajando} {...restaurarProps}><FileClock size={14} />Un .db de versiones viejas</Boton>
            </div>
            <Ayuda>
              La carpeta de copia trae los datos y los usuarios; un .db viejo, solo los datos. Antes de restaurar se guarda una copia de lo actual y Velora se reinicia.
            </Ayuda>
          </div>

          <div className="pb-4"><Boton principal onClick={() => void guardarCfg()}>{ok ? <><Check size={15} />Guardado</> : 'Guardar configuración'}</Boton></div>
        </section>

        <section className="flex min-w-0 flex-[1_1_320px] flex-col rounded-panel border border-borde">
          <h3 className="border-b border-borde px-5 py-4 text-[15px] font-semibold">Copias guardadas</h3>
          {backups.length === 0 && <p className="px-5 py-8 text-center text-[13px] text-texto-3">Sin copias registradas.</p>}
          <div className="max-h-[560px] overflow-y-auto">
            {backups.map(b => (
              <div key={b.id} className="flex items-center gap-3 border-b border-borde px-5 py-3 last:border-0">
                <span className="min-w-0 flex-1">
                  <span className="block text-seccion font-medium">{fechaHora(b.creadoEn)}</span>
                  <span className="block truncate text-[12px] text-texto-3" title={b.ruta}>{TIPO[b.tipo] ?? b.tipo} · {b.tamanio ? megas(b.tamanio) : ''} {b.ruta}</span>
                </span>
                {b.estado !== 'ok' && <Pastilla tono="error">Dañada</Pastilla>}
                <Boton className="h-8 px-3" onClick={() => setRestaurar({ ruta: b.ruta })} {...restaurarProps}>Restaurar</Boton>
              </div>
            ))}
          </div>
        </section>
      </div>

      <Dialogo abierto={restaurar != null} titulo="Restaurar esta copia" onCerrar={() => setRestaurar(null)}
        acciones={<><Boton onClick={() => setRestaurar(null)} disabled={trabajando}>Cancelar</Boton>
          <Boton principal onClick={() => void restaurarFila()} disabled={trabajando}>{trabajando ? 'Restaurando…' : 'Restaurar'}</Boton></>}>
        <div className="flex flex-col gap-2 pb-1">
          <p className="text-[13px] text-texto-2">Se guarda una copia de lo actual y se reemplazan los datos (y los usuarios, si la copia los incluye). Velora se reinicia.</p>
          <p className="break-all font-mono text-[11px] text-texto-3">{restaurar?.ruta}</p>
        </div>
      </Dialogo>
    </div>
  )
}
