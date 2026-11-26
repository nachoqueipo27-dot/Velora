import { useCallback, useEffect, useState } from 'react'
import { formatearPesos } from '../../lib/dinero'
import { TIPOS_CUENTA, crearCuenta, editarCuenta, listarCuentas, type Cuenta, type TipoCuenta } from '../../lib/finanzas/cuentas'
import { toast } from '../../store/toastStore'
import { CampoMonto, campo } from '../../components/finanzas/Dialogos'

/** Pestaña Cuentas: renombrar, cambiar el tipo, desactivar o agregar cuentas. */
export const CuentasConfig = ({ puedeEditar, onCambio }: { puedeEditar: boolean; onCambio: () => void }) => {
  const [cuentas, setCuentas] = useState<Cuenta[]>([])
  const [nueva, setNueva] = useState<{ nombre: string; tipo: TipoCuenta; saldo: number }>({ nombre: '', tipo: 'banco', saldo: 0 })
  const cargar = useCallback(() => { listarCuentas(true).then(setCuentas).catch(e => console.error('cuentas', e)) }, [])
  useEffect(cargar, [cargar])

  const guardar = async (c: Cuenta, cambios: Partial<Cuenta>) => {
    const d = { ...c, ...cambios }
    try { await editarCuenta(c.id, { nombre: d.nombre, tipo: d.tipo, activa: d.activa }); toast.success('Guardado'); cargar(); onCambio() }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar'); cargar() }
  }
  const agregar = async () => {
    try {
      await crearCuenta({ nombre: nueva.nombre, tipo: nueva.tipo, saldoInicial: nueva.saldo })
      setNueva({ nombre: '', tipo: 'banco', saldo: 0 }); toast.success('Cuenta agregada'); cargar(); onCambio()
    } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo agregar') }
  }

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <section className="flex flex-col rounded-panel border border-borde bg-superficie p-5">
        <h2 className="text-titulo font-semibold">Cuentas</h2>
        <p className="mt-1 text-[13px] text-texto-2">Dónde está la plata del negocio. Una cuenta desactivada deja de aparecer, pero sus movimientos quedan.</p>
        {cuentas.map(c => <FilaCuenta key={c.id} c={c} puedeEditar={puedeEditar} onGuardar={cambios => void guardar(c, cambios)} />)}
      </section>

      <fieldset disabled={!puedeEditar} className="m-0 flex flex-col gap-3 rounded-panel border border-borde bg-superficie p-5">
        <h3 className="text-seccion font-semibold">Agregar una cuenta</h3>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-[2_1_180px] flex-col gap-1 text-[12px] text-texto-2">Nombre
            <input value={nueva.nombre} onChange={e => setNueva({ ...nueva, nombre: e.target.value })} className={campo} placeholder="Ej.: Banco Nación" />
          </label>
          <label className="flex flex-col gap-1 text-[12px] text-texto-2">Tipo
            <select value={nueva.tipo} onChange={e => setNueva({ ...nueva, tipo: e.target.value as TipoCuenta })} className={`${campo} w-40`}>
              {TIPOS_CUENTA.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[12px] text-texto-2">Saldo de hoy
            <div className="w-36"><CampoMonto valor={nueva.saldo} onCambiar={v => setNueva({ ...nueva, saldo: v })} /></div>
          </label>
          <button type="button" onClick={() => void agregar()} disabled={!nueva.nombre.trim()}
            className="h-10 rounded-pastilla bg-texto px-4 font-medium text-superficie hover:opacity-90 disabled:opacity-40">Agregar</button>
        </div>
        <p className="text-[12px] text-texto-3">El saldo de hoy es el punto de partida: lo que entre o salga desde ahora se suma o resta solo.</p>
      </fieldset>
    </div>
  )
}

const FilaCuenta = ({ c, puedeEditar, onGuardar }: { c: Cuenta; puedeEditar: boolean; onGuardar: (cambios: Partial<Cuenta>) => void }) => {
  const [nombre, setNombre] = useState(c.nombre)
  useEffect(() => setNombre(c.nombre), [c.nombre])
  return (
    <fieldset disabled={!puedeEditar} className={`m-0 mt-3 flex flex-wrap items-center gap-3 border-t border-borde p-0 pt-3 ${c.activa ? '' : 'opacity-60'}`}>
      <input value={nombre} onChange={e => setNombre(e.target.value)} onBlur={() => { if (nombre.trim() && nombre !== c.nombre) onGuardar({ nombre }) }}
        aria-label="Nombre de la cuenta" className={`${campo} w-auto flex-[2_1_180px] font-medium`} />
      <select value={c.tipo} onChange={e => onGuardar({ tipo: e.target.value as TipoCuenta })} aria-label="Tipo" className={`${campo} w-40`}>
        {TIPOS_CUENTA.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
      </select>
      <span className="w-32 text-right font-medium tabular-nums">{formatearPesos(c.saldo)}</span>
      <label className="flex items-center gap-2 text-[13px]">
        <input type="checkbox" className="accent-acento" checked={c.activa} onChange={e => onGuardar({ activa: e.target.checked })} />Activa
      </label>
    </fieldset>
  )
}
