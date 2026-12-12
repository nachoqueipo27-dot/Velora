// Lector de códigos en una PC lenta: el 1º carácter escrito en el buscador del Punto de venta filtra
// la grilla (acá, una espera de 80 ms por cada letra escrita) y las teclas siguientes se atienden
// tarde, pero llegaron rápido (e.timeStamp). Tiene que reconocerse igual como escaneo; lo tecleado a
// mano tiene que seguir escribiéndose normal.
import { crearLectorTeclado, leerRegistroLector as leerRegistro, registrarLector } from '../../src/hooks/useLectorCodigos'
import { useEscaneoStore } from '../../src/store/escaneoStore'
import { useAuthGlobalStore } from '../../src/store/authGlobalStore'

const ok = (c: boolean, m: string) => { if (!c) { console.error('✗ ' + m); process.exit(1) } console.log('✓ ' + m) }
const esperar = (ms: number) => new Promise(r => setTimeout(r, ms))
const ocupar = (ms: number) => { const fin = performance.now() + ms; while (performance.now() < fin) { /* la PC está ocupada */ } }

// ── Un input mínimo (lo justo que usa el lector) ─────────────────────────────
let costoRender = 0 // ms que tarda la pantalla en reaccionar a cada cambio del buscador
class InputFalso {
  _v = ''; readOnly = false; disabled = false; type = 'text'
  selectionStart: number | null = 0; selectionEnd: number | null = 0
  get value() { return this._v }
  set value(v: string) { this._v = v; this.selectionStart = this.selectionEnd = v.length }
  setRangeText(t: string, a: number, b: number) { this.value = this._v.slice(0, a) + t + this._v.slice(b) }
  dispatchEvent() { ocupar(costoRender); return true }
}
const g = globalThis as any
g.HTMLInputElement = InputFalso
g.HTMLTextAreaElement = class {}
g.Event = class { constructor(public type: string) {} }
let teclasEsperando = false
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { scheduling: { isInputPending: () => teclasEsperando } } })

const buscador = new InputFalso()
g.document = { activeElement: buscador }

/** Manda las teclas como las manda Windows: `llegada` es cuándo llegó cada una; se atienden en orden y, si
 *  no se cancelan, se escriben en el buscador (y la pantalla tarda `costoRender` en reaccionar). */
function teclear(lector: ReturnType<typeof crearLectorTeclado>, texto: string, entreTeclas: number, conTimeStamp = true) {
  const t0 = performance.now()
  let enterLlego = false
  ;[...texto, 'Enter'].forEach((key, i) => {
    let cancelada = false
    const e = {
      key, timeStamp: conTimeStamp ? t0 + i * entreTeclas : 0, ctrlKey: false, altKey: false, metaKey: false, isComposing: false,
      preventDefault: () => { cancelada = true }, stopImmediatePropagation: () => {},
    }
    lector.onKeyDown(e as any)
    if (cancelada) return
    if (key === 'Enter') enterLlego = true
    else { buscador.setRangeText(key, buscador.selectionStart!, buscador.selectionEnd!); buscador.dispatchEvent() }
  })
  return { enterLlego }
}

const CODIGO = '7790001234567'
let leidos: string[] = []
useAuthGlobalStore.setState({ bloqueado: false }) // con la sesión abierta
const lector = crearLectorTeclado(c => leidos.push(c))
const reiniciar = () => { leidos = []; buscador.value = '' }

// 1. PC rápida
reiniciar(); costoRender = 2
let r = teclear(lector, CODIGO, 4)
ok(leidos[0] === CODIGO && buscador.value === '' && !r.enterLlego, 'PC rápida: lee el código completo y el buscador queda vacío')

// 2. PC lenta: antes fallaba
reiniciar(); costoRender = 80
r = teclear(lector, CODIGO, 4, false) // sin timeStamp = como medía antes (cuando se atiende la tecla)
await esperar(150)
ok(leidos.length === 0 && r.enterLlego, 'PC lenta, midiendo como antes: no se reconoce (el problema de las PCs lentas)')

// 3. PC lenta con e.timeStamp
reiniciar(); costoRender = 80
r = teclear(lector, CODIGO, 4)
ok(leidos[0] === CODIGO && buscador.value === '' && !r.enterLlego, 'PC lenta con e.timeStamp: lee el código completo y el buscador queda vacío')

// 4. Con algo escrito antes en el buscador
reiniciar(); costoRender = 80; buscador.value = 'coca'
r = teclear(lector, CODIGO, 4)
ok(leidos[0] === CODIGO && buscador.value === 'coca', 'PC lenta: lo que ya estaba escrito en el buscador queda igual')

// 5. Una persona tecleando
reiniciar(); costoRender = 80
r = teclear(lector, 'hola', 150)
await esperar(150)
ok(leidos.length === 0 && buscador.value === 'hola' && r.enterLlego, 'a mano (150 ms entre teclas): se escribe normal y el Enter llega a la pantalla')

// 6. Dos letras rápidas a mano (sin Enter): la 2ª vuelve al buscador
reiniciar(); costoRender = 2
const t0 = performance.now()
for (const [i, key] of ['a', 'b'].entries()) {
  let cancelada = false
  lector.onKeyDown({ key, timeStamp: t0 + i * 10, ctrlKey: false, altKey: false, metaKey: false, isComposing: false, preventDefault: () => { cancelada = true }, stopImmediatePropagation: () => {} } as any)
  if (!cancelada) buscador.setRangeText(key, buscador.selectionStart!, buscador.selectionEnd!)
}
await esperar(150)
ok(buscador.value === 'ab' && leidos.length === 0, 'dos letras rápidas a mano: quedan las dos en el buscador')

// 7. El temporizador vence con las teclas del lector todavía esperando: no corta el escaneo
reiniciar(); costoRender = 0
const t1 = performance.now()
const tecla = (key: string, i: number) => {
  let cancelada = false
  lector.onKeyDown({ key, timeStamp: t1 + i * 4, ctrlKey: false, altKey: false, metaKey: false, isComposing: false, preventDefault: () => { cancelada = true }, stopImmediatePropagation: () => {} } as any)
  if (!cancelada && key !== 'Enter') buscador.setRangeText(key, buscador.selectionStart!, buscador.selectionEnd!)
}
tecla(CODIGO[0], 0)
teclasEsperando = true
await esperar(140) // vence el temporizador de 100 ms, pero hay teclas esperando
teclasEsperando = false
;[...CODIGO.slice(1), 'Enter'].forEach((k, i) => tecla(k, i + 1))
ok(leidos[0] === CODIGO && buscador.value === '', 'el temporizador espera a las teclas pendientes: el código llega completo')

// 8. Un lector que manda cada número cada 50 ms: normal no lo toma; con «Lector o PC lenta», sí
reiniciar(); costoRender = 0
registrarLector(true)
r = teclear(lector, CODIGO, 50)
await esperar(150)
const lineas = leerRegistro()
ok(leidos.length === 0 && r.enterLlego, 'lector de 50 ms entre teclas, modo normal: no se toma como escaneo')
ok(lineas.filter(l => l.tipo === 'tecla').length === CODIGO.length + 1 && lineas.some(l => l.tipo === 'no-escaneo'),
  'el registro anota cada tecla y por qué no se tomó como escaneo')
reiniciar()
useEscaneoStore.setState(s => ({ config: { ...s.config, lectorLento: true } }))
r = teclear(lector, CODIGO, 50)
ok(leidos[0] === CODIGO && buscador.value === '' && !r.enterLlego, 'con «Lector o PC lenta»: lo toma completo')
ok(leerRegistro().some(l => l.tipo === 'escaneo'), 'el registro anota el escaneo reconocido')
reiniciar(); costoRender = 0
r = teclear(lector, 'hola', 150)
await esperar(300)
ok(leidos.length === 0 && buscador.value === 'hola' && r.enterLlego, 'con «Lector o PC lenta», lo tecleado a mano sigue escribiéndose normal')
registrarLector(false)
ok(leerRegistro().length === 0, 'al cerrar la prueba, el registro se borra')

lector.cerrar()
console.log('\nLector: todo OK')
process.exit(0)
