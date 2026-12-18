import { parsearGlosario, parsearGuia, parsearNovedades, parsearPantalla, type Guia, type Palabra, type TextoPantalla } from '../../../lib/ayuda/contenido'
import { buscarEnAyuda, normalizar } from '../../../lib/ayuda/buscar'
import { guiaSeVe, palabraSeVe, problemaSeVe } from '../../../lib/ayuda/visibles'
import { moduloPrendido, pantallaPrendida } from '../../../lib/modulos'
import { PROBLEMAS } from './problemas'
import glosarioMd from './glosario.md?raw'
import novedadesMd from './novedades.md?raw'

// Contenido de la Ayuda (42b), en archivos de texto de esta carpeta. Se empaqueta con la app:
// funciona sin internet. Para sumar una guía, agregá un .md en guias/ (ver cualquiera de ejemplo).

const guiasMd = import.meta.glob('./guias/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
// 44: capturas de los pasos (las hace `npm run capturas`), dentro de la app: la Ayuda anda sin internet.
const capturasImg = import.meta.glob('../capturas/*.{webp,png}', { query: '?url', import: 'default', eager: true }) as Record<string, string>
const CAPTURA_POR_ID = new Map(Object.entries(capturasImg).map(([ruta, url]) => [ruta.split('/').pop()!.replace(/\.(webp|png)$/, ''), url]))
/** La imagen del paso (desde 1) de una guía, o null si todavía no tiene captura. */
export const imagenCaptura = (guia: string, paso: number): string | null => CAPTURA_POR_ID.get(`${guia}-${paso}`) ?? null
const pantallasMd = import.meta.glob('./pantallas/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

// 59: las pantallas muestran solo lo de los módulos prendidos: los `…Visibles()`, guiaPorId y buscarAyuda.
const GUIAS: Guia[] = Object.values(guiasMd).map(parsearGuia).filter((g): g is Guia => !!g).sort((a, b) => a.titulo.localeCompare(b.titulo, 'es'))
const GLOSARIO: Palabra[] = parsearGlosario(glosarioMd).sort((a, b) => a.palabra.localeCompare(b.palabra, 'es'))
const PANTALLAS: TextoPantalla[] = Object.values(pantallasMd).map(parsearPantalla).filter((p): p is TextoPantalla => !!p)
export const NOVEDADES = parsearNovedades(novedadesMd)
export const guiasVisibles = () => GUIAS.filter(g => guiaSeVe(g, moduloPrendido))
export const glosarioVisible = () => GLOSARIO.filter(p => palabraSeVe(p, moduloPrendido))
export const problemasVisibles = () => PROBLEMAS.filter(p => problemaSeVe(p, moduloPrendido))
export { ATAJOS } from './atajos'

/** "Lo más buscado" del inicio (fijo, sin lo de módulos apagados). */
const MAS_BUSCADO: { texto: string; guia: string }[] = [
  { texto: 'Cobrar con QR', guia: 'cobrar-qr' },
  { texto: 'Cerrar la caja', guia: 'abrir-cerrar-caja' },
  { texto: 'Nota de crédito', guia: 'nota-credito' },
  { texto: 'Cargar un gasto', guia: 'cargar-gasto' },
  { texto: 'Imprimir etiquetas', guia: 'imprimir-etiquetas' },
]

export const masBuscado = () => MAS_BUSCADO.filter(m => guiaPorId(m.guia))

/** La guía, o null si no existe o es de un módulo apagado. */
export const guiaPorId = (id: string) => GUIAS.find(g => g.id === id && guiaSeVe(g, moduloPrendido)) ?? null
export const pantallaDe = (modulo: string) => PANTALLAS.find(p => p.modulo === modulo) ?? null
export const guiasDePantalla = (modulo: string) => guiasVisibles().filter(g => g.pantalla === modulo)

/** Palabras del glosario que aparecen en un texto (para "En palabras simples" de la guía). */
export function palabrasEn(texto: string): Palabra[] {
  const plano = (s: string) => ` ${normalizar(s).split(/\s+/).filter(Boolean).join(' ')} `
  const t = plano(texto)
  // "Factura A, B y C" se busca como "factura a"; el resto, la palabra entera.
  return glosarioVisible().filter(p => t.includes(plano(p.palabra.split(',')[0])))
}

export const buscarAyuda = (q: string) => buscarEnAyuda(q, {
  guias: guiasVisibles(), problemas: problemasVisibles(), glosario: glosarioVisible(), pantallas: PANTALLAS.filter(p => pantallaPrendida(p.modulo)),
})
