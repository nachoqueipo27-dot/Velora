import { useEffect } from 'react'
import { getDb } from '../db'
import { getMasterDb } from '../db/master'
import { llamarConLicencia, marcarDesvinculada, validarLicencia } from '../lib/licencia'
import { realizarBackup } from '../lib/backup'
import { hayDisparadores, quitarDisparadores } from './disparadores'
import { alCambiarLoQueSeComparte, configurarSync, despuesDeCadaCiclo, detener, iniciarSync, sincronizarPronto } from './motor'
import { alCambiarCompartir, aplicarPendiente } from '../lib/compartir'
import { publicarConfig } from '../lib/configuracion/app'
import { tomarRubroDelLocal } from '../lib/rubroCompartido'
import { alLlegarPublicada } from '../lib/gastronomia/cartaPublicar'

// La sincronización dentro de la app (desde 3.7.0): solo con licencia multi-local. Con 1 PC no se
// llama a `sync` ni hay disparadores (si quedaron de antes, se quitan una vez).

let configurado = false
function configurar() {
  if (configurado) return
  configurado = true
  configurarSync({
    db: getDb,
    master: getMasterDb,
    llamar: (funcion, cuerpo) => llamarConLicencia(funcion, cuerpo, { esperaMs: 20_000 }),
    backup: () => realizarBackup('pre_operacion'),
    alDesvincular: marcarDesvinculada,
    alCambiarPlan: async () => { await validarLicencia(true).catch(() => 'error') },
  })
  // 38b: la foto de la configuración de esta PC (si cambió, o una vez por día). 46: lo que se eligió
  // compartir al vincular esta PC se guarda cuando terminó de bajar lo compartido.
  let rubroVisto = false
  despuesDeCadaCiclo(async () => {
    if (await aplicarPendiente().catch(e => { console.error('compartir pendiente', e); return false })) sincronizarPronto()
    await publicarConfig()
    // 61: la primera vez, el rubro de la caja principal queda para las demás.
    if (!rubroVisto) { rubroVisto = true; await tomarRubroDelLocal().catch(e => { rubroVisto = false; console.error('rubro del local', e) }) }
  })
  alCambiarLoQueSeComparte(async () => {
    await alCambiarCompartir()
    // 61: el rubro y sus módulos, y la carta que publicó otra caja del local.
    await tomarRubroDelLocal().catch(e => console.error('rubro del local', e))
    await alLlegarPublicada().catch(e => console.error('carta del local', e))
  })
}

/** Montado una vez en App, con la licencia activa. */
export function useSincronizacion(activa: boolean, multilocal: boolean): void {
  useEffect(() => {
    if (!activa) return
    configurar()
    if (multilocal) { iniciarSync(); return () => detener() }
    // 1 PC: sin disparadores.
    void getDb().then(async db => { if (await hayDisparadores(db)) await quitarDisparadores(db) }).catch(e => console.error('sync: quitar disparadores', e))
    return undefined
  }, [activa, multilocal])
}
