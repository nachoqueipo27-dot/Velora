import { useMemo } from 'react'
import { useNegocioStore, rubrosDe, type DatosDelNegocio } from '../store/negocioStore'
import { registrarActividad } from './registrarActividad'
import { sincronizarPronto } from '../sync/motor'
import { compartirRubro } from './rubroCompartido'
import { MODULOS, convertirFunciones, esDisponible, prendido, seVe, type ModuloId, type RubrosDelNegocio } from './rubros'

// Qué tiene prendido este negocio (59). El único lugar para preguntar: moduloPrendido(id) (o useModulo en
// una pantalla). Los datos y las cuentas están en lib/rubros.ts.

/** Mientras no se eligió el rubro (o si se perdieron los datos): lo de siempre, todo menos Gastronomía. */
const DE_FABRICA: RubrosDelNegocio = convertirFunciones(null)

const negocioDe = (d: DatosDelNegocio): RubrosDelNegocio => rubrosDe(d) ?? DE_FABRICA
const esta = (n: RubrosDelNegocio, id: ModuloId) => esDisponible(id) && prendido(n.modulos, id)

/** Los rubros y los módulos de este negocio. */
export const rubrosDelNegocio = (): RubrosDelNegocio => negocioDe(useNegocioStore.getState().datos)
export function useRubros(): RubrosDelNegocio {
  const datos = useNegocioStore(s => s.datos)
  return useMemo(() => negocioDe(datos), [datos])
}

/** ¿Está prendido (y ya tiene pantallas)? */
export const moduloPrendido = (id: ModuloId): boolean => esta(rubrosDelNegocio(), id)
export const useModulo = (id: ModuloId): boolean => useNegocioStore(s => esta(negocioDe(s.datos), id))

/** Los que se ven: prendidos y con pantallas. */
export const modulosVisiblesDe = (n: RubrosDelNegocio): ModuloId[] => MODULOS.map(m => m.id).filter(id => esta(n, id))

/** ¿Se ve esta pantalla ("inventario" o "inventario/etiquetas") con lo prendido en este negocio? */
export const pantallaPrendida = (ruta: string): boolean => seVe(ruta, moduloPrendido)

/** Guarda los rubros y los módulos, los deja para las otras cajas del local (61) y lo anota en el historial. */
export async function guardarRubros(n: RubrosDelNegocio, accion: string, detalle?: string): Promise<void> {
  await useNegocioStore.getState().guardar({ rubro: n.rubro, rubroSecundario: n.rubroSecundario, modulos: n.modulos, avisoRubroVisto: true })
  await compartirRubro(n).then(sincronizarPronto).catch(e => console.error('rubros: compartir', e))
  await registrarActividad({ modulo: 'Configuración', accion, detalle }).catch(e => console.error('rubros: historial', e))
}
