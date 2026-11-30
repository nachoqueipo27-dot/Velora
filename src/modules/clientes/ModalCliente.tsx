import { CONDICIONES_RECEPTOR } from '../../lib/arca/tipos'
import { cuitValido, soloDigitos } from '../../lib/arca/cuit'
import { useEffect, useState } from 'react'
import { cn } from '../../lib/utils'
import { useClientesStore } from '../../store/clientesStore'
import { toast } from '../../store/toastStore'
import { CATEGORIAS_CLIENTE, type Cliente, type CategoriaCliente } from '../../types/clientes'
import { normalizarTelefono } from '../../lib/whatsapp/telefono'
import { useEdicion } from '../../lib/permisos'
import { Boton, Dialogo, campo, etiqueta } from '../../components/ui/kit'
import { MINORISTA, useListasPrecio } from '../../lib/listasPrecio'

interface ModalClienteProps {
  open: boolean
  onClose: () => void
  cliente?: Cliente | null
}

const Ayuda = ({ children }: { children: React.ReactNode }) => <span className="text-[12px] text-texto-3">{children}</span>

/** Nuevo cliente / Editar cliente, con una línea de ayuda en cada dato. */
export const ModalCliente = ({ open, onClose, cliente }: ModalClienteProps) => {
  const { crearCliente, actualizarCliente, seleccionarCliente } = useClientesStore()
  const ed = useEdicion('clientes')
  const esEdicion = !!cliente

  const [nombre, setNombre] = useState('')
  const [telefono, setTelefono] = useState('')
  const [email, setEmail] = useState('')
  const [direccion, setDireccion] = useState('')
  const [categoria, setCategoria] = useState<CategoriaCliente>('General')
  const [notas, setNotas] = useState('')
  const [documento, setDocumento] = useState('')
  // 40 (ARCA): tipo de documento y condición frente al IVA.
  const [tipoDoc, setTipoDoc] = useState<number>(96)
  const [condicionIva, setCondicionIva] = useState<number>(5)
  // 42e: su lista de precios por defecto.
  const [listaPrecioId, setListaPrecioId] = useState<number | null>(null)
  const listas = useListasPrecio(s => s.listas)
  useEffect(() => { void useListasPrecio.getState().cargar().catch(() => {}) }, [])
  // 40b: buscar el CUIT en el padrón de ARCA (si esta PC está conectada).
  const [buscandoArca, setBuscandoArca] = useState(false)
  const buscarArca = async () => {
    setBuscandoArca(true)
    try {
      const { buscarEnPadron } = await import('../../lib/arca/padron')
      const d = await buscarEnPadron(documento)
      if (d.razonSocial && (!nombre.trim() || window.confirm(`ARCA dice «${d.razonSocial}». ¿Usar ese nombre?`))) setNombre(d.razonSocial)
      if (d.domicilio && !direccion.trim()) setDireccion(d.domicilio)
      setTipoDoc(80); setCondicionIva(d.condicionIva)
      toast.success(`ARCA: ${d.razonSocial} · ${d.condicionTexto}${d.activo ? '' : ' · CUIT inactivo'}`)
    } catch (e) { toast.error(e instanceof Error ? e.message : String(e)) } finally { setBuscandoArca(false) }
  }
  // null = sin tocar: marcada si tiene teléfono.
  const [acepta, setAcepta] = useState<boolean | null>(null)
  // 39c: cumpleaños (día y mes; el año es opcional).
  const [cumpleDia, setCumpleDia] = useState('')
  const [cumpleMes, setCumpleMes] = useState('')
  const [cumpleAnio, setCumpleAnio] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [touched, setTouched] = useState(false)

  useEffect(() => {
    if (!open) return
    setNombre(cliente?.nombre ?? ''); setTelefono(cliente?.telefono ?? ''); setEmail(cliente?.email ?? '')
    setDireccion(cliente?.direccion ?? ''); setCategoria(cliente?.categoria ?? 'General'); setNotas(cliente?.notas ?? '')
    setDocumento(cliente?.documento ?? '')
    setTipoDoc(cliente?.tipoDoc ?? (soloDigitos(cliente?.documento ?? '').length === 11 ? 80 : 96))
    setCondicionIva(cliente?.condicionIva ?? 5)
    setListaPrecioId(cliente?.listaPrecioId ?? null)
    setAcepta(cliente?.aceptaAvisos ?? null)
    const fn = cliente?.fechaNacimiento ?? ''
    setCumpleAnio(fn && !fn.startsWith('1900') ? fn.slice(0, 4) : ''); setCumpleMes(fn ? String(Number(fn.slice(5, 7))) : ''); setCumpleDia(fn ? String(Number(fn.slice(8, 10))) : '')
    setTouched(false); setGuardando(false)
  }, [open, cliente])

  const nombreInvalido = nombre.trim() === ''

  const guardar = async () => {
    if (nombreInvalido) { setTouched(true); return }
    setGuardando(true)
    try {
      const datos = { nombre: nombre.trim(), telefono: telefono.trim(), email: email.trim(), direccion: direccion.trim(), categoria, notas, documento: documento.trim(), tipoDoc: documento.trim() ? tipoDoc : null, condicionIva, aceptaAvisos: acepta, listaPrecioId,
        fechaNacimiento: cumpleDia && cumpleMes ? `${/^\d{4}$/.test(cumpleAnio) ? cumpleAnio : '1900'}-${cumpleMes.padStart(2, '0')}-${cumpleDia.padStart(2, '0')}` : null }
      if (esEdicion && cliente) {
        await actualizarCliente(cliente.id, datos)
        seleccionarCliente({ ...cliente, ...datos })
      } else {
        await crearCliente(datos)
      }
      toast.success(esEdicion ? 'Cliente guardado' : `Cliente «${datos.nombre}» creado`)
      onClose()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo guardar el cliente')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Dialogo abierto={open} titulo={esEdicion ? 'Editar cliente' : 'Nuevo cliente'} onCerrar={onClose} ancho="w-[520px]"
      acciones={<>
        <Boton onClick={onClose} disabled={guardando}>Cancelar</Boton>
        <Boton principal onClick={() => void guardar()} disabled={guardando} {...ed}>{guardando ? 'Guardando…' : 'Guardar'}</Boton>
      </>}>
      <div className="flex flex-col gap-3.5 pb-1">
        <label className={etiqueta}>Nombre *
          <input value={nombre} onChange={e => setNombre(e.target.value)} onBlur={() => setTouched(true)} autoFocus
            placeholder="Nombre y apellido, o razón social" className={cn(campo, touched && nombreInvalido && 'border-error')} />
          {touched && nombreInvalido ? <span className="text-[12px] text-error">El nombre es obligatorio.</span> : <Ayuda>Así aparece en el punto de venta, los presupuestos y las OT.</Ayuda>}
        </label>
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <label className={etiqueta}>Teléfono
            <input value={telefono} onChange={e => setTelefono(e.target.value)} inputMode="tel" placeholder="11 5555-1234" className={cn(campo, 'font-mono')} />
            {telefono.trim() && !normalizarTelefono(telefono)
              ? <span className="text-[12px] text-alerta">No parece un celular válido: poné la característica y el número, por ejemplo 11 5555-1234.</span>
              : <Ayuda>Con él se abre WhatsApp o la llamada desde la ficha. Sin código de país se toma Argentina.</Ayuda>}
          </label>
          <label className={etiqueta}>Email
            <input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="nombre@mail.com" className={campo} />
            <Ayuda>Opcional. Para mandarle presupuestos o comprobantes.</Ayuda>
          </label>
        </div>
        <div className="grid grid-cols-[110px_1fr] gap-2">
          <label className={etiqueta}>Documento
            <select value={tipoDoc} onChange={e => setTipoDoc(Number(e.target.value))} className={campo}>
              <option value={96}>DNI</option><option value={86}>CUIL</option><option value={80}>CUIT</option>
            </select>
          </label>
          <label className={etiqueta}><span className="flex items-center justify-between">Número
            {tipoDoc !== 96 && cuitValido(documento) && <button type="button" onClick={() => void buscarArca()} disabled={buscandoArca} className="text-[12px] font-medium text-acento-texto underline">{buscandoArca ? 'Buscando…' : 'Buscar en ARCA'}</button>}</span>
            <input value={documento} onChange={e => { setDocumento(e.target.value); if (soloDigitos(e.target.value).length === 11 && tipoDoc === 96) setTipoDoc(80) }} inputMode="numeric" placeholder="30.123.456 o 20-30123456-7" className={cn(campo, 'font-mono')} />
          </label>
        </div>
        {tipoDoc !== 96 && documento.trim() && !cuitValido(documento) && <span className="-mt-2 text-[12px] text-error">El número no es un CUIT/CUIL válido (revisá el último dígito).</span>}
        {listas.length > 0 && (
          <label className={etiqueta}>Lista de precios
            <select value={listaPrecioId ?? ''} onChange={e => setListaPrecioId(e.target.value ? Number(e.target.value) : null)} className={campo}>
              <option value="">{MINORISTA} (el precio de siempre)</option>
              {listas.map(l => <option key={l.id} value={l.id}>{l.nombre}{l.activa ? '' : ' (inactiva)'}</option>)}
            </select>
            <Ayuda>Al elegir este cliente en el punto de venta, los precios pasan a esta lista.</Ayuda>
          </label>
        )}
        <label className={etiqueta}>Condición frente al IVA
          <select value={condicionIva} onChange={e => setCondicionIva(Number(e.target.value))} className={campo}>
            {CONDICIONES_RECEPTOR.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
          <Ayuda>Opcional. Para buscarlo y para facturarle con ARCA: con su CUIT y su condición sale la factura que corresponde.</Ayuda>
        </label>
        <div className={etiqueta}>Cumpleaños
          <div className="flex gap-2">
            <select aria-label="Día" value={cumpleDia} onChange={e => setCumpleDia(e.target.value)} className={cn(campo, 'w-24')}>
              <option value="">Día</option>{Array.from({ length: 31 }, (_, i) => <option key={i} value={String(i + 1)}>{i + 1}</option>)}
            </select>
            <select aria-label="Mes" value={cumpleMes} onChange={e => setCumpleMes(e.target.value)} className={campo}>
              <option value="">Mes</option>{['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'].map((m, i) => <option key={m} value={String(i + 1)}>{m}</option>)}
            </select>
            <input aria-label="Año (opcional)" value={cumpleAnio} onChange={e => setCumpleAnio(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="Año" inputMode="numeric" className={cn(campo, 'w-24 font-mono')} />
          </div>
          <Ayuda>Opcional. En la ficha aparece «Cumpleaños cerca» y, si lo activás, el aviso de cumpleaños por WhatsApp.</Ayuda>
        </div>
        <label className={etiqueta}>Dirección
          <input value={direccion} onChange={e => setDireccion(e.target.value)} placeholder="Calle, número, localidad" className={campo} />
          <Ayuda>Opcional. Útil para envíos o visitas.</Ayuda>
        </label>
        <label className={etiqueta}>Categoría
          <select value={categoria} onChange={e => setCategoria(e.target.value as CategoriaCliente)} className={campo}>
            {CATEGORIAS_CLIENTE.map(x => <option key={x} value={x}>{x}</option>)}
          </select>
          <Ayuda>Para agrupar y filtrar la lista (por ejemplo, mayoristas o frecuentes).</Ayuda>
        </label>
        <label className="flex items-start gap-2.5 text-[13px] text-texto">
          <input type="checkbox" className="mt-0.5 accent-acento" checked={acepta ?? telefono.trim() !== ''} onChange={e => setAcepta(e.target.checked)} />
          <span>Acepta avisos por WhatsApp
            <span className="block text-[12px] text-texto-3">Si está marcada, aparece en «Para avisar hoy» (turnos, órdenes listas, saldos). Desmarcada, nunca se le prepara un aviso.</span>
          </span>
        </label>
        <label className={etiqueta}>Notas
          <textarea value={notas} onChange={e => setNotas(e.target.value)} rows={3}
            placeholder="Preferencias, condiciones de pago…" className={cn(campo, 'h-auto resize-none py-2')} />
          <Ayuda>Solo las ve el equipo, en la ficha del cliente.</Ayuda>
        </label>
      </div>
    </Dialogo>
  )
}
