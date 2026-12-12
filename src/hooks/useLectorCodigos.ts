import { useEffect, useSyncExternalStore } from 'react'
import { useNavigationStore } from '../store/navigationStore'
import { useEscaneoStore } from '../store/escaneoStore'
import { buscarPorCodigo, normalizarCodigo } from '../lib/codigos'
import { capturaActiva, emitirEscaneo } from '../lib/escaneo'
import { sonarDesconocido, sonarEncontrado } from '../lib/sonidos'
import { useAuthGlobalStore } from '../store/authGlobalStore'
import { atenderCodigoDeTicket } from '../lib/ticket/escaneo'
import { revisarEtiqueta, type EtiquetaPendiente } from '../lib/balanza'

// Lector de códigos global (se monta una vez en Layout).
//
// Un lector USB "teclea" el código muy rápido y termina con Enter. Se reconoce así:
// 4 o más caracteres con menos de 30 ms entre uno y otro, y Enter enseguida.
// Funciona sin hacer clic en ningún campo. Si el foco está en un input de texto, el
// escaneo NO queda escrito ahí: desde el 2º carácter rápido se intercepta, y al confirmar
// el escaneo el input vuelve al valor que tenía antes del 1º. Si no era un escaneo (alguien
// tecleó dos letras muy rápido), lo interceptado se vuelve a escribir.
// Con «Lector o PC lenta» (Configuración → Pantalla y sonido) se aceptan pausas más largas.

export interface TiemposLector {
  /** Pausa máxima entre dos caracteres del mismo escaneo. */
  entreTeclas: number
  /** Margen para el Enter final (algunos lectores tardan un poco más). */
  enter: number
  /** Sin teclas por este tiempo y sin Enter: no era un escaneo. */
  finRafaga: number
}
export const TIEMPOS_NORMAL: TiemposLector = { entreTeclas: 30, enter: 50, finRafaga: 100 }
export const TIEMPOS_LENTO: TiemposLector = { entreTeclas: 80, enter: 150, finRafaga: 250 }
const MIN_CARACTERES = 4

const tiemposActuales = (): TiemposLector =>
  useEscaneoStore.getState().config.lectorLento ? TIEMPOS_LENTO : TIEMPOS_NORMAL

// ─── Registro para «Probar el lector» (Ayuda → Problemas) ────────────────────
// Solo anota mientras el cuadro de prueba está abierto (nunca guarda lo que se tipea en otro lado):
// cada tecla con la pausa desde la anterior (según cuándo llegó) y la demora del programa en
// atenderla, y si terminó en escaneo o no.

export type LineaRegistro =
  | { tipo: 'tecla'; tecla: string; codigoTecla: string; pausa: number | null; demora: number }
  | { tipo: 'escaneo'; codigo: string }
  | { tipo: 'no-escaneo'; motivo: string }

const MAX_REGISTRO = 200
let registrando = false
let registro: LineaRegistro[] = []
let ultimaRegistrada = 0
const oyentesRegistro = new Set<() => void>()

function anotar(linea: LineaRegistro) {
  if (!registrando) return
  registro = [...registro, linea].slice(-MAX_REGISTRO)
  oyentesRegistro.forEach(f => f())
}

/** Prende (y vacía) o apaga el registro del lector. */
export function registrarLector(activo: boolean) {
  registrando = activo
  registro = []
  ultimaRegistrada = 0
  oyentesRegistro.forEach(f => f())
}

export const leerRegistroLector = (): LineaRegistro[] => registro

export function useRegistroLector(): LineaRegistro[] {
  return useSyncExternalStore(
    f => { oyentesRegistro.add(f); return () => { oyentesRegistro.delete(f) } },
    leerRegistroLector,
  )
}

type Editable = HTMLInputElement | HTMLTextAreaElement

function campoEditable(el: Element | null): Editable | null {
  if (el instanceof HTMLTextAreaElement && !el.readOnly && !el.disabled) return el
  if (el instanceof HTMLInputElement && !el.readOnly && !el.disabled &&
      ['text', 'search', 'tel', 'url', 'email', 'password', 'number', ''].includes(el.type)) return el
  return null
}

/** Cambia el valor de un input controlado por React y avisa el cambio (onChange). */
function fijarValor(el: Editable, valor: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, valor)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

function insertarTexto(el: Editable, texto: string) {
  try {
    el.setRangeText(texto, el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length, 'end')
    el.dispatchEvent(new Event('input', { bubbles: true }))
  } catch {
    fijarValor(el, el.value + texto) // inputs sin selección (number, email)
  }
}

/**
 * Lo que hace un escaneo, venga del lector USB o de la cámara (3.5.0): formulario que lo captura,
 * código de ticket o producto (con su sonido y el evento `codigo-escaneado`).
 */
export async function procesarEscaneo(codigoCrudo: string) {
  const codigo = normalizarCodigo(codigoCrudo)
  if (!codigo) return
  if (!useEscaneoStore.getState().lectorVisto) useEscaneoStore.setState({ lectorVisto: true })

  // Un formulario abierto que quiere el código (ej. Códigos del producto).
  const captura = capturaActiva()
  if (captura) { captura(codigo); return }

  // Lo que imprime el ticket (venta, OT, cupón): se atiende acá, no es un producto.
  if (atenderCodigoDeTicket(codigo)) {
    if (useEscaneoStore.getState().config.sonido) sonarEncontrado()
    return
  }

  const modulo = useNavigationStore.getState().activeModule
  let resultado = null
  try {
    resultado = await buscarPorCodigo(codigo)
  } catch (e) {
    console.error('buscarPorCodigo', e)
  }
  if (useEscaneoStore.getState().config.sonido) {
    if (resultado) sonarEncontrado()
    else sonarDesconocido()
  }
  // Etiqueta de balanza con un PLU que no está cargado (o sin precio): la pantalla lo avisa.
  let etiqueta: EtiquetaPendiente | null = null
  if (!resultado) {
    try { etiqueta = await revisarEtiqueta(codigo, useEscaneoStore.getState().config.balanza) } catch (e) { console.error('etiqueta de balanza', e) }
  }
  emitirEscaneo({ codigo, modulo, resultado, etiqueta })
}

/** ¿Hay teclas esperando a que el programa las atienda? (WebView2/Chromium; en otro navegador, no se sabe). */
function hayTeclasEsperando(): boolean {
  try {
    return (navigator as Navigator & { scheduling?: { isInputPending?: (o?: object) => boolean } })
      .scheduling?.isInputPending?.({ includeContinuous: false }) ?? false
  } catch { return false }
}

/**
 * El detector de escaneos del teclado. Los tiempos entre teclas salen de `e.timeStamp` (cuándo
 * llegó la tecla a la PC) y no de cuándo el programa la atiende: en una PC lenta, el 1º carácter
 * escrito en el buscador del Punto de venta filtra la grilla y las teclas siguientes esperan, pero
 * llegaron igual de rápido y se siguen reconociendo como escaneo.
 */
export function crearLectorTeclado(alEscanear: (codigo: string) => void, tiempos: () => TiemposLector = tiemposActuales) {
  let rafaga = ''
  let ultimo = 0
  let campo: Editable | null = null
  let valorAntes: string | null = null
  let interceptado = ''
  let temporizador: ReturnType<typeof setTimeout> | undefined

  const limpiar = () => {
    rafaga = ''; campo = null; valorAntes = null; interceptado = ''
    clearTimeout(temporizador)
  }
  // No era un escaneo: lo interceptado vuelve al input donde iba.
  const descartar = () => {
    if (campo && interceptado) insertarTexto(campo, interceptado)
    limpiar()
  }
  // Si la PC estuvo ocupada, el temporizador puede vencer con las teclas del lector todavía en
  // espera: primero se atienden ellas, y recién después se decide que no era un escaneo.
  const alVencer = () => {
    if (hayTeclasEsperando()) { temporizador = setTimeout(alVencer, 10); return }
    descartar()
  }
  const programarFin = () => {
    clearTimeout(temporizador)
    temporizador = setTimeout(alVencer, tiempos().finRafaga)
  }

  const onKeyDown = (e: KeyboardEvent) => {
    // Bloqueada: el lector no suma nada a la venta de abajo.
    if (useAuthGlobalStore.getState().bloqueado) { limpiar(); return }
    if (registrando) {
      const llego = e.timeStamp || performance.now()
      anotar({ tipo: 'tecla', tecla: e.key, codigoTecla: e.code, pausa: ultimaRegistrada ? Math.round(llego - ultimaRegistrada) : null, demora: Math.max(0, Math.round(performance.now() - llego)) })
      ultimaRegistrada = llego
    }
    // Los lectores mandan Shift para las mayúsculas: las teclas modificadoras solas no cortan la ráfaga.
    if (e.key === 'Shift' || e.key === 'CapsLock') return
    if (e.ctrlKey || e.altKey || e.metaKey || e.isComposing) { descartar(); return }
    // Cuándo llegó la tecla (no cuándo se atiende); misma escala que performance.now().
    const ahora = e.timeStamp || performance.now()
    const pausa = ahora - ultimo
    const t = tiempos()

    if (e.key === 'Enter') {
      if (rafaga.length >= MIN_CARACTERES && pausa <= t.enter) {
        // Es un escaneo: que el Enter no llegue a la pantalla y el input quede como estaba.
        e.preventDefault()
        e.stopImmediatePropagation()
        if (campo && valorAntes !== null) fijarValor(campo, valorAntes)
        const codigo = rafaga
        limpiar()
        anotar({ tipo: 'escaneo', codigo })
        alEscanear(codigo)
      } else {
        anotar({ tipo: 'no-escaneo', motivo: rafaga.length < MIN_CARACTERES
          ? `Antes del Enter llegaron ${rafaga.length} caracteres seguidos rápidos (hacen falta ${MIN_CARACTERES}, con menos de ${t.entreTeclas} ms entre uno y otro).`
          : `El Enter llegó ${Math.round(pausa)} ms después del último carácter (el máximo es ${t.enter} ms).` })
        descartar()
      }
      return
    }

    if (e.key.length !== 1) { descartar(); return }

    if (rafaga.length > 0 && pausa < t.entreTeclas) {
      // Sigue la ráfaga: desde el 2º carácter rápido no se escribe en el input.
      rafaga += e.key
      if (campo) { e.preventDefault(); interceptado += e.key }
    } else {
      // Empieza una ráfaga nueva (el 1º carácter sí se escribe: todavía no sabemos si es escaneo).
      descartar()
      rafaga = e.key
      campo = campoEditable(document.activeElement)
      valorAntes = campo ? campo.value : null
    }
    ultimo = ahora
    programarFin()
  }

  return { onKeyDown, cerrar: () => clearTimeout(temporizador) }
}

export function useLectorCodigos(): void {
  useEffect(() => {
    const lector = crearLectorTeclado(codigo => { void procesarEscaneo(codigo) })
    window.addEventListener('keydown', lector.onKeyDown, true)
    return () => {
      window.removeEventListener('keydown', lector.onKeyDown, true)
      lector.cerrar()
    }
  }, [])
}
