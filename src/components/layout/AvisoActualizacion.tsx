import { useEffect, useState } from 'react'
import type { Update } from '@tauri-apps/plugin-updater'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { usePosStore } from '../../store/posStore'
import {
  buscarActualizacion,
  instalarActualizacion,
  puedeActualizar,
  INTERVALO_BUSQUEDA_MS,
} from '../../lib/actualizador'
import { soporteVigente, useLicenciaStore } from '../../lib/licencia'
import { BotonAviso, ChipAviso } from './ChipAviso'

// "Más tarde" esconde el aviso hasta el próximo inicio de Velora.
// Vive fuera del componente para que no reaparezca al cerrar y abrir sesión.
let postergadoHastaProximoInicio = false

type Estado =
  | { tipo: 'aviso' }
  | { tipo: 'venta-en-curso' }
  | { tipo: 'descargando'; porcentaje: number | null }
  | { tipo: 'instalando' }
  | { tipo: 'error' }

/** Aviso en la barra superior cuando hay una versión nueva de Velora (al tocarlo, el detalle). */
export const AvisoActualizacion = () => {
  const rol = useAuthGlobalStore(s => s.usuario?.rol)
  const [update, setUpdate] = useState<Update | null>(null)
  const [estado, setEstado] = useState<Estado>({ tipo: 'aviso' })
  // Suscripción para que el aviso cambie si la validación trae el soporte renovado.
  const licencia = useLicenciaStore(s => s.estado)
  const config = useLicenciaStore(s => s.config)

  // Busca al montar (ya pasado el login) y cada 6 horas.
  useEffect(() => {
    let activo = true
    const buscar = async () => {
      if (postergadoHastaProximoInicio) return
      const encontrada = await buscarActualizacion()
      if (activo && encontrada) setUpdate(encontrada)
    }
    buscar()
    const id = setInterval(buscar, INTERVALO_BUSQUEDA_MS)
    return () => { activo = false; clearInterval(id) }
  }, [])

  if (!update || postergadoHastaProximoInicio) return null

  const ocupado = estado.tipo === 'descargando' || estado.tipo === 'instalando'

  const actualizarAhora = async () => {
    if (usePosStore.getState().carrito.length > 0) {
      setEstado({ tipo: 'venta-en-curso' })
      return
    }
    setEstado({ tipo: 'descargando', porcentaje: null })
    try {
      await instalarActualizacion(update, porcentaje => {
        setEstado(porcentaje === 100 ? { tipo: 'instalando' } : { tipo: 'descargando', porcentaje })
      })
    } catch {
      setEstado({ tipo: 'error' })
    }
  }

  const masTarde = () => {
    postergadoHastaProximoInicio = true
    setUpdate(null)
  }

  // Soporte vencido (o licencia sin activar): Velora sigue andando, pero no se instala la versión nueva.
  if (!soporteVigente()) {
    const sinActivar = licencia?.tipo !== 'activa'
    return (
      <ChipAviso etiqueta="Versión nueva">
        <div role="status" className="text-[13px] text-texto-2">
          <span className="font-medium text-texto">
            {sinActivar
              ? 'Hay una versión nueva. Activá tu licencia para instalarla.'
              : 'Hay una versión nueva. Renová el soporte para instalarla.'}
          </span>
          {!sinActivar && config.alias_pago && (
            <span>
              {' '}Transferí al alias <span className="font-mono font-medium text-texto">{config.alias_pago}</span>
              {config.titular_pago && <> ({config.titular_pago})</>}.
            </span>
          )}
        </div>
        <div className="flex justify-end"><BotonAviso onClick={masTarde}>Más tarde</BotonAviso></div>
      </ChipAviso>
    )
  }

  const mensaje = (() => {
    if (!puedeActualizar(rol)) return 'Hay una actualización: avisale al encargado.'
    switch (estado.tipo) {
      case 'venta-en-curso':
        return 'Hay una venta en curso en el Punto de venta. Terminala o cancelala antes de actualizar.'
      case 'descargando':
        return estado.porcentaje === null
          ? 'Descargando la actualización…'
          : `Descargando la actualización… ${estado.porcentaje}%`
      case 'instalando':
        return 'Instalando. Velora se va a reiniciar en unos segundos.'
      case 'error':
        return 'No se pudo instalar la actualización. Revisá la conexión y probá de nuevo.'
      default:
        return `Hay una versión nueva de Velora (${update.version}).`
    }
  })()

  // Pastilla corta; el mensaje completo y los botones, al tocarla.
  const etiqueta = estado.tipo === 'descargando'
    ? `Descargando${estado.porcentaje === null ? '…' : ` ${estado.porcentaje}%`}`
    : estado.tipo === 'instalando' ? 'Instalando…'
    : estado.tipo === 'error' ? 'No se pudo actualizar'
    : `Versión nueva ${update.version}`
  // Barra de progreso de la descarga (en la pastilla).
  const progreso = !ocupado ? undefined
    : estado.tipo === 'descargando' && estado.porcentaje !== null ? estado.porcentaje
    : estado.tipo === 'descargando' ? null : 100

  return (
    <ChipAviso etiqueta={<span className="tabular-nums">{etiqueta}</span>} progreso={progreso}>
      <div role="status" className="text-[13px] font-medium tabular-nums text-texto">{mensaje}</div>
      {puedeActualizar(rol) && !ocupado && (
        <div className="flex justify-end gap-2">
          <BotonAviso onClick={masTarde}>Más tarde</BotonAviso>
          <BotonAviso principal onClick={actualizarAhora}>Actualizar ahora</BotonAviso>
        </div>
      )}
    </ChipAviso>
  )
}
