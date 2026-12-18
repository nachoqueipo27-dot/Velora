import { useNegocioStore, rubrosDe } from '../store/negocioStore'
import { esMultilocal } from './alcance'
import { guardarValorLocal, leerValorLocal } from './compartir'
import { leerInfoCajas } from './miCaja'
import type { RubrosDelNegocio } from './rubros'

// El rubro viaja solo (61): el rubro, el secundario y los módulos (con por qué está cada uno) son del
// local. Al cambiarlos en una caja, llegan a las otras con lo que ya se comparte (locales_compartir),
// sin pasar por «Copiar configuración». Vale el cambio más nuevo. Con 1 PC no hace nada.

interface RubroDelLocal extends RubrosDelNegocio { en: string }

/** Deja el rubro de esta PC para las otras cajas del local. */
export async function compartirRubro(n: RubrosDelNegocio, en = new Date().toISOString()): Promise<void> {
  if (!esMultilocal(await leerInfoCajas())) return
  await guardarValorLocal('rubro', { rubro: n.rubro, rubroSecundario: n.rubroSecundario, modulos: n.modulos, en } satisfies RubroDelLocal, en)
  await useNegocioStore.getState().guardar({ rubroEn: en })
}

/**
 * Toma el rubro que dejó otra caja del local, si es más nuevo que el de esta PC. Si en el local todavía
 * no lo dejó nadie y esta es la caja de número más bajo, deja el suyo. Devuelve true si cambió.
 */
export async function tomarRubroDelLocal(): Promise<boolean> {
  const info = await leerInfoCajas()
  if (!esMultilocal(info)) return false
  if (!useNegocioStore.getState().cargado) await useNegocioStore.getState().cargar()
  const { datos, guardar } = useNegocioStore.getState()
  const local = await leerValorLocal<RubroDelLocal>('rubro')
  if (!local) {
    const mio = rubrosDe(datos)
    const { esPublicador } = await import('./agenda/reservasOnline')
    if (mio && datos.avisoRubroVisto && await esPublicador()) await compartirRubro(mio)
    return false
  }
  if (!local.rubro || !local.modulos || local.en <= (datos.rubroEn ?? '')) return false
  await guardar({ rubro: local.rubro, rubroSecundario: local.rubroSecundario, modulos: local.modulos, avisoRubroVisto: true, rubroEn: local.en })
  await useNegocioStore.getState().cargar() // deja solo rubros y módulos que esta versión conoce
  return true
}
