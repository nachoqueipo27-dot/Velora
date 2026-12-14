import { useEffect, useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { cuitValido, soloDigitos } from '../../../lib/arca/cuit'
import { useClientesStore } from '../../../store/clientesStore'
import { CONDICIONES_MAYORISTA, guardarClienteComercial, nuevaClaveMayorista, type Mayorista } from '../../../lib/catalogo/catalogoOnline'
import { nombreCondicionReceptor } from '../../../lib/arca/tipos'
import type { InfoLista } from '../../../lib/catalogo/listasMayorista'
import { Boton, Dialogo, campo, etiqueta } from '../../../components/ui/kit'
import { Chip, Interruptor, Subtitulo, centavosAPesos, cuitConGuiones, pesosACentavos } from './comunes'

// Agregar (o editar) un cliente comercial (51, modal de CatalogoMayorista.dc.html). Queda también
// en Clientes (lo busca por CUIT o lo crea). La clave se genera al guardar y se ve una sola vez.

export interface ClaveNueva { nombre: string; contacto: string | null; cuit: string; whatsapp: string | null; clave: string }

export const ModalClienteComercial = ({ mayorista, rubro, condicion = null, listas, pctGeneral, onCerrar, onGuardado }: {
  mayorista: Mayorista | null
  rubro: string
  /** 56: la condición frente al IVA del cliente local (null = falta). */
  condicion?: number | null
  listas: InfoLista[]
  pctGeneral: number
  onCerrar: () => void
  onGuardado: (clave: ClaveNueva | null) => void
}) => {
  const clientes = useClientesStore(s => s.clientes)
  const [buscar, setBuscar] = useState('')
  const [razon, setRazon] = useState(mayorista?.razon_social ?? '')
  const [cuit, setCuit] = useState(mayorista ? cuitConGuiones(mayorista.cuit) : '')
  const [rubroTxt, setRubro] = useState(rubro.split(' · ')[0] ?? '')
  const [localidad, setLocalidad] = useState(rubro.split(' · ')[1] ?? '')
  const [contacto, setContacto] = useState(mayorista?.contacto_nombre ?? '')
  const [whatsapp, setWhatsapp] = useState(mayorista?.whatsapp ?? '')
  const [email, setEmail] = useState(mayorista?.email ?? '')
  // 56: obligatoria; en el alta viene en Responsable inscripto. Al editar uno sin el dato, hay que elegirla.
  const [condicionIva, setCondicionIva] = useState<number | null>(mayorista ? (condicion != null && CONDICIONES_MAYORISTA.includes(condicion) ? condicion : null) : 1)
  const [listaUid, setListaUid] = useState<string | null>(mayorista?.lista_uid ?? null)
  const [minPropio, setMinPropio] = useState(!!mayorista?.minimo_tipo)
  const [minTipo, setMinTipo] = useState<'monto' | 'unidades'>(mayorista?.minimo_tipo ?? 'monto')
  const [minValor, setMinValor] = useState(mayorista?.minimo_valor != null ? (mayorista.minimo_tipo === 'monto' ? centavosAPesos(mayorista.minimo_valor) : String(mayorista.minimo_valor)) : '')
  const [generar, setGenerar] = useState(!mayorista)
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)

  useEffect(() => { if (!clientes.length) void useClientesStore.getState().cargarClientes() }, [clientes.length])

  const encontrados = useMemo(() => {
    const q = buscar.trim().toLowerCase()
    if (q.length < 2) return []
    const dig = soloDigitos(q)
    return clientes.filter(c => c.nombre.toLowerCase().includes(q) || (dig.length >= 3 && soloDigitos(c.documento).includes(dig))).slice(0, 6)
  }, [buscar, clientes])

  const elegirCliente = (id: number) => {
    const c = clientes.find(x => x.id === id)
    if (!c) return
    setRazon(c.nombre); setCuit(c.documento ? cuitConGuiones(c.documento) : ''); setWhatsapp(c.telefono); setEmail(c.email)
    if (c.condicionIva != null && CONDICIONES_MAYORISTA.includes(c.condicionIva)) setCondicionIva(c.condicionIva)
    const r = /Rubro: ([^·\n]+)/.exec(c.notas)?.[1]?.trim(); const l = /Localidad: ([^·\n]+)/.exec(c.notas)?.[1]?.trim()
    if (r) setRubro(r)
    if (l) setLocalidad(l)
    setBuscar('')
  }

  const cuitMal = soloDigitos(cuit).length > 0 && !cuitValido(cuit)

  const guardar = async () => {
    if (!razon.trim()) { setError('Poné la razón social o el nombre del comercio.'); return }
    if (!cuitValido(cuit)) { setError('El CUIT no es válido: revisá los números.'); return }
    if (condicionIva === null) { setError('Elegí la condición frente al IVA.'); return }
    setGuardando(true); setError(null)
    try {
      const valor = minPropio ? (minTipo === 'monto' ? pesosACentavos(minValor) : Math.max(0, Number(minValor.replace(',', '.')) || 0)) : null
      const id = await guardarClienteComercial({
        razonSocial: razon, cuit, rubro: rubroTxt, localidad, contacto, whatsapp, email, listaUid,
        minimoTipo: minPropio ? minTipo : null, minimoValor: valor, condicionIva,
      }, mayorista?.id)
      const clave = generar ? await nuevaClaveMayorista(id) : null
      onGuardado(clave ? { nombre: razon.trim(), contacto: contacto.trim() || null, cuit: cuitConGuiones(cuit), whatsapp: whatsapp.trim() || null, clave } : null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar.')
    } finally { setGuardando(false) }
  }

  return (
    <Dialogo abierto titulo={mayorista ? 'Editar cliente comercial' : 'Agregar cliente comercial'} onCerrar={onCerrar} ancho="w-[640px]"
      acciones={<>
        <span className="mr-auto self-center text-[12.5px] text-texto-2">Queda también en Clientes, con su ficha y su cuenta.</span>
        <Boton onClick={onCerrar}>Cancelar</Boton>
        <Boton principal disabled={guardando} onClick={() => void guardar()}>{guardando ? 'Guardando…' : 'Guardar cliente'}</Boton>
      </>}>
      <p className="mb-3 text-[13px] text-texto-2">Va a poder entrar al catálogo mayorista con su CUIT y una clave.</p>
      {!mayorista && (
        <div className="relative mb-1">
          <label className="flex items-center gap-2 rounded-control border border-borde-fuerte px-3 focus-within:border-texto">
            <Search size={15} className="text-texto-3" aria-hidden="true" />
            <input type="search" value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="¿Ya es cliente? Buscalo por nombre o CUIT en tus Clientes"
              aria-label="Buscar en Clientes" className="h-10 min-w-0 flex-1 bg-transparent outline-none" />
          </label>
          {!!encontrados.length && (
            <div className="absolute left-0 right-0 top-11 z-10 flex flex-col rounded-control border border-borde bg-superficie shadow-lg">
              {encontrados.map(c => (
                <button key={c.id} type="button" onClick={() => elegirCliente(c.id)} className="flex justify-between gap-3 px-3 py-2 text-left text-[13px] hover:bg-superficie-suave">
                  <span className="truncate">{c.nombre}</span><span className="shrink-0 font-mono text-texto-2">{c.documento}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-col gap-2.5 pb-2">
        <Subtitulo>Datos del comercio</Subtitulo>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <label className={etiqueta}>Razón social o nombre<input value={razon} onChange={e => setRazon(e.target.value)} placeholder="Ej.: Corralón Sur SRL" maxLength={120} className={campo} /></label>
          <label className={etiqueta}>CUIT
            <input value={cuit} onChange={e => setCuit(e.target.value)} onBlur={() => setCuit(c => cuitConGuiones(c))} inputMode="numeric" placeholder="30-12345678-9"
              aria-label="CUIT" className={cn(campo, 'font-mono', cuitMal && 'border-error')} />
            {cuitMal && <span className="text-[12px] text-error">El dígito verificador no coincide: revisá el CUIT.</span>}
          </label>
          <label className={cn(etiqueta, 'sm:col-span-2')}>Condición frente al IVA
            <select value={condicionIva ?? ''} onChange={e => setCondicionIva(e.target.value ? Number(e.target.value) : null)} aria-label="Condición frente al IVA" className={cn(campo, condicionIva === null && 'border-error')}>
              {condicionIva === null && <option value="">Elegí la condición</option>}
              {CONDICIONES_MAYORISTA.map(id => <option key={id} value={id}>{nombreCondicionReceptor(id)}</option>)}
            </select>
            <span className="text-[12px] text-texto-3">Queda en su ficha de Clientes: al pasar a venta un pedido suyo, el punto de venta propone la factura que le corresponde (A a un inscripto o monotributista).</span>
          </label>
          <label className={etiqueta}>Rubro<input value={rubroTxt} onChange={e => setRubro(e.target.value)} placeholder="Ej.: Ferretería" maxLength={60} className={campo} /></label>
          <label className={etiqueta}>Localidad<input value={localidad} onChange={e => setLocalidad(e.target.value)} placeholder="Ej.: Lanús" maxLength={60} className={campo} /></label>
        </div>

        <Subtitulo>Contacto</Subtitulo>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <label className={etiqueta}>Nombre<input value={contacto} onChange={e => setContacto(e.target.value)} placeholder="Quién te compra" maxLength={80} className={campo} /></label>
          <label className={etiqueta}>WhatsApp<input type="tel" value={whatsapp} onChange={e => setWhatsapp(e.target.value)} placeholder="11 2345-6789" className={campo} /></label>
          <label className={etiqueta}>Email (opcional)<input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="Para el comprobante" className={campo} /></label>
        </div>

        <Subtitulo>Condiciones</Subtitulo>
        <div className="flex flex-col gap-1.5 text-[12px] text-texto-2">Lista de precios
          <div className="flex flex-wrap gap-1.5">
            <Chip activo={listaUid === null} onClick={() => setListaUid(null)}>Mayorista {pctGeneral}%</Chip>
            {listas.filter(l => l.activa).map(l => <Chip key={l.uid} activo={listaUid === l.uid} onClick={() => setListaUid(l.uid)}>{l.nombre}</Chip>)}
          </div>
        </div>
        <div className="flex flex-col gap-1.5 text-[12px] text-texto-2">Mínimo de compra
          <div className="flex flex-wrap items-center gap-1.5">
            <Chip activo={!minPropio} onClick={() => setMinPropio(false)}>El general</Chip>
            <Chip activo={minPropio} onClick={() => setMinPropio(true)}>Uno propio</Chip>
            {minPropio && (
              <>
                <select value={minTipo} onChange={e => setMinTipo(e.target.value as 'monto' | 'unidades')} aria-label="Tipo de mínimo" className={cn(campo, 'h-9 w-[120px]')}>
                  <option value="monto">Monto ($)</option><option value="unidades">Unidades</option>
                </select>
                <input value={minValor} onChange={e => setMinValor(e.target.value)} inputMode="decimal" placeholder={minTipo === 'monto' ? '80.000' : '12'} aria-label="Mínimo propio" className={cn(campo, 'h-9 w-[120px] font-mono')} />
              </>
            )}
          </div>
        </div>

        <div className="mt-2 flex items-center justify-between gap-4 rounded-[12px] bg-superficie-suave px-3.5 py-3">
          <span className="flex flex-col gap-[3px]">
            <b className="text-[14px]">{mayorista ? 'Generar una clave nueva al guardar' : 'Generar la clave de acceso al guardar'}</b>
            <span className="text-[13px] text-texto-2">Entra con su CUIT y esa clave. Se la mandás por WhatsApp.{mayorista ? ' La anterior deja de funcionar.' : ''}</span>
          </span>
          <Interruptor activo={generar} etiqueta="Generar la clave al guardar" onCambiar={setGenerar} />
        </div>
        {error && <p role="alert" className="text-[13px] text-error">{error}</p>}
      </div>
    </Dialogo>
  )
}
