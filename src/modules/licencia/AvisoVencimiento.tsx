import { useEffect, useState } from 'react'
import { Boton, Dialogo } from '../../components/ui/kit'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { useNavigationStore } from '../../store/navigationStore'
import { rolDeFabrica } from '../../lib/roles'
import { useLicenciaStore, vencimientoActual } from '../../lib/licencia'
import { PRECIO_MENSUAL } from '../../lib/vencimiento'
import { formatearPesos } from '../../lib/dinero'

// Licencia mensual (47): el día del vencimiento, al abrir Velora, un aviso al dueño y al encargado
// (una vez por apertura). Los días anteriores el aviso está en "Para atender" del Inicio.

let mostrado = false

export const AvisoVencimiento = () => {
  const usuario = useAuthGlobalStore(s => s.usuario)
  const estado = useLicenciaStore(s => s.estado)
  const [abierto, setAbierto] = useState(false)
  const dueno = !!usuario?.esAdminGeneral
  const ve = dueno || (!!usuario && rolDeFabrica(usuario.rol ?? '') === 'encargado')

  useEffect(() => {
    if (mostrado || !ve || estado?.tipo !== 'activa') return
    if (vencimientoActual()?.dias === 0) { mostrado = true; setAbierto(true) }
  }, [ve, estado])

  if (!abierto || estado?.tipo !== 'activa') return null
  const precio = formatearPesos(PRECIO_MENSUAL, { sinCentavosSiCero: true })
  const concepto = `VELORA ${String(estado.datos.licencia_id).padStart(4, '0')}`
  const cerrar = () => setAbierto(false)
  return (
    <Dialogo abierto titulo="Tu licencia vence hoy" onCerrar={cerrar}
      acciones={<>
        <Boton onClick={cerrar}>Entendido</Boton>
        {dueno && <Boton principal onClick={() => { cerrar(); useNavigationStore.getState().pedir({ modulo: 'configuracion', seccion: 'licencia' }) }}>Ver cómo pagar</Boton>}
      </>}>
      <div className="flex flex-col gap-2 pb-2 text-[13.5px] leading-normal">
        <p>{dueno
          ? <>Transferí <b>{precio}</b> con el concepto <span className="font-mono font-medium">{concepto}</span> para seguir usando Velora mañana.</>
          : <>Avisale al dueño: hay que transferir {precio} para seguir usando Velora mañana.</>}</p>
        <p className="text-texto-2">Si no se registra el pago, desde mañana Velora queda bloqueada en todas las computadoras hasta que se pague. Tus datos no se tocan. Si ya pagaste, se actualiza sola cuando haya internet.</p>
      </div>
    </Dialogo>
  )
}
