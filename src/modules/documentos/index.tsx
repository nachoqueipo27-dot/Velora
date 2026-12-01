import { useEffect, useState } from 'react'
import { useNavigationStore } from '../../store/navigationStore'
import { useDisenoDocs } from '../../lib/documentos/diseno'
import { NOMBRE_SUELTO, type DocEmitido, type FiltroEmitidos } from '../../lib/documentos/emitidos'
import type { TipoSuelto } from '../../lib/documentos/sueltos'
import { InicioDocumentos } from './Inicio'
import { Emitidos } from './Emitidos'
import { VerDocumento } from './VerDocumento'
import { Diseno } from './Diseno'
import { FormSuelto, Sueltos } from './Sueltos'
import { ParaContador } from './Contador'
import { Numeracion } from './Numeracion'

// Documentos (42b, Documentos.dc.html): reemplaza a "PDFs". Inicio, Emitidos, Ver, Diseño (antes
// Configuración → Editor de PDFs), Documentos sueltos, Para el contador y Numeración.

export type Vista =
  | { v: 'inicio' } | { v: 'emitidos'; estado?: FiltroEmitidos['estado'] } | { v: 'ver'; doc: DocEmitido; enviar?: boolean }
  | { v: 'diseno' } | { v: 'sueltos' } | { v: 'suelto'; tipo: TipoSuelto } | { v: 'contador' } | { v: 'numeracion' } | { v: 'ayuda' }

const MIGA: Record<string, string> = { emitidos: 'Emitidos', diseno: 'Diseño de los documentos', sueltos: 'Documentos sueltos', contador: 'Para el contador', numeracion: 'Numeración' }

const Documentos = () => {
  const [vista, setVista] = useState<Vista>({ v: 'inicio' })
  const pedido = useNavigationStore(s => s.pedido)
  useEffect(() => { void useDisenoDocs.getState().cargar() }, [])
  // Pedidos desde afuera (Configuración → Diseño de los documentos, Inicio, la Ayuda).
  useEffect(() => {
    const p = useNavigationStore.getState().tomarPedido('documentos')
    if (!p) return
    if (p.seccion === 'diseno' || p.seccion === 'pdf') setVista({ v: 'diseno' })
    else if (p.seccion === 'emitidos') setVista({ v: 'emitidos' })
    else if (p.seccion === 'cola') setVista({ v: 'emitidos', estado: 'cola' })
    else if (p.seccion === 'contador') setVista({ v: 'contador' })
    else if (p.seccion === 'sueltos') setVista({ v: 'sueltos' })
    else if (p.seccion === 'numeracion') setVista({ v: 'numeracion' })
  }, [pedido])
  const ir = (v: Vista) => {
    if (v.v === 'ayuda') { useNavigationStore.getState().pedir({ modulo: 'ayuda', seccion: 'tema', nombre: 'documentos' }); return }
    setVista(v)
  }
  const miga = vista.v === 'ver' ? `Emitidos / ${vista.doc.nombre} ${vista.doc.numero}`
    : vista.v === 'suelto' ? `Documentos sueltos / ${NOMBRE_SUELTO[vista.tipo]}` : MIGA[vista.v]
  const atras = (): Vista => (vista.v === 'ver' ? { v: 'emitidos' } : vista.v === 'suelto' ? { v: 'sueltos' } : { v: 'inicio' })
  return (
    <div className="flex h-full min-w-0 flex-col gap-4 overflow-y-auto bg-fondo p-5 text-cuerpo text-texto" data-ayuda="pantalla-documentos">
      {miga && (
        <div className="flex items-center gap-2 px-1 text-[13px] text-texto-2">
          <button type="button" onClick={() => setVista({ v: 'inicio' })} className="hover:text-texto">← Documentos</button><span>/</span>
          {vista.v === 'ver' || vista.v === 'suelto'
            ? <><button type="button" onClick={() => setVista(atras())} className="hover:text-texto">{vista.v === 'ver' ? 'Emitidos' : 'Documentos sueltos'}</button><span>/</span><span className="text-texto">{miga.split(' / ')[1]}</span></>
            : <span className="text-texto">{miga}</span>}
        </div>
      )}
      {vista.v === 'inicio' && <InicioDocumentos ir={ir} />}
      {vista.v === 'emitidos' && <Emitidos ir={ir} estadoInicial={vista.estado} />}
      {vista.v === 'ver' && <VerDocumento key={vista.doc.clave} doc={vista.doc} enviarAlAbrir={vista.enviar} />}
      {vista.v === 'diseno' && <Diseno />}
      {vista.v === 'sueltos' && <Sueltos ir={ir} />}
      {vista.v === 'suelto' && <FormSuelto key={vista.tipo} tipo={vista.tipo} ir={ir} />}
      {vista.v === 'contador' && <ParaContador />}
      {vista.v === 'numeracion' && <Numeracion />}
    </div>
  )
}

export default Documentos
