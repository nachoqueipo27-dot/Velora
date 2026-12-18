// Ayuda (42b): el contenido vive en src/modules/ayuda/contenido/ en Markdown con datos al principio.
// Este archivo es PURO (sin Vite ni base): parsea los textos. La app los carga con import.meta.glob
// (modules/ayuda/contenido/index.ts); las pruebas, con fs.

export type Tema = 'caja' | 'cobros' | 'arca' | 'turnos' | 'stock' | 'locales' | 'documentos' | 'general'
export type Rol = 'dueno' | 'encargado' | 'cajero'

export const TEMAS: { id: Tema; titulo: string; color: string }[] = [
  { id: 'caja', titulo: 'Caja y ventas', color: 'bg-texto-2' },
  { id: 'cobros', titulo: 'Cobros y Mercado Pago', color: 'bg-ok' },
  { id: 'arca', titulo: 'Facturación ARCA', color: 'bg-info' },
  { id: 'turnos', titulo: 'Agenda y turnos', color: 'bg-acento' },
  { id: 'stock', titulo: 'Stock y proveedores', color: 'bg-alerta' },
  { id: 'locales', titulo: 'Varios locales', color: 'bg-acento-texto' },
  { id: 'documentos', titulo: 'Documentos', color: 'bg-texto-3' },
  { id: 'general', titulo: 'Más de Velora', color: 'bg-borde-fuerte' },
]
export const NOMBRE_ROL: Record<Rol, string> = { dueno: 'Dueño', encargado: 'Encargado', cajero: 'Cajero' }

export interface PasoTour { pantalla: string; seccion: string | null; selector: string | null; titulo: string; texto: string }
export interface PasoGuia { titulo: string; texto: string; captura: string | null }

export interface Guia {
  id: string; titulo: string; tema: Tema; roles: Rol[]; minutos: number; nueva: boolean
  pantalla: string | null; ruta: string | null
  /** 59: los módulos de la guía (con uno prendido alcanza). Sin esto, salen de la ruta (lib/ayuda/visibles.ts). */
  modulos: string[]
  resumen: string; ojo: string | null; relacionadas: string[]
  pasos: PasoGuia[]; tour: PasoTour[]
}

export interface Palabra { palabra: string; tema: Tema; donde: string; texto: string; modulos: string[] }
export interface TextoPantalla { modulo: string; titulo: string; tour: string | null; palabra: string | null; texto: string }
export interface Novedad { version: string; items: { texto: string; guia: string | null }[] }

/** Separa los datos del principio (--- clave: valor ---) del cuerpo. Las claves repetidas se juntan. */
export function frontmatter(texto: string): { datos: Record<string, string[]>; cuerpo: string } {
  const t = texto.replace(/\r\n/g, '\n').replace(/^﻿/, '')
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(t)
  if (!m) return { datos: {}, cuerpo: t }
  const datos: Record<string, string[]> = {}
  for (const linea of m[1].split('\n')) {
    const k = /^([a-zA-Z_]+):\s?(.*)$/.exec(linea)
    if (k) (datos[k[1]] ??= []).push(k[2].trim())
  }
  return { datos, cuerpo: m[2] }
}

const uno = (d: Record<string, string[]>, k: string) => d[k]?.[0]?.trim() || null
const lista = (d: Record<string, string[]>, k: string) => (uno(d, k) ?? '').split(',').map(x => x.trim()).filter(Boolean)

/** "pantalla/seccion | selector | Título | Texto" (selector "-" = sin elemento: el globo va al centro). */
function pasoTour(s: string): PasoTour | null {
  const [donde, selector, titulo, ...resto] = s.split('|').map(x => x.trim())
  if (!donde || !titulo) return null
  const [pantalla, seccion] = donde.split('/')
  return { pantalla, seccion: seccion || null, selector: selector && selector !== '-' ? selector : null, titulo, texto: resto.join(' | ') }
}

/** Pasos numerados: "1. **Título.** Texto. [captura: lo que se ve]" */
export function pasosDe(cuerpo: string): PasoGuia[] {
  const pasos: PasoGuia[] = []
  for (const bloque of cuerpo.split(/\n(?=\d+\.\s)/)) {
    const m = /^\d+\.\s+\*\*(.+?)\*\*\s*([\s\S]*)$/.exec(bloque.trim())
    if (!m) continue
    let texto = m[2].replace(/\s+/g, ' ').trim()
    let captura: string | null = null
    texto = texto.replace(/\[captura:\s*([^\]]+)\]/i, (_, alt: string) => { captura = alt.trim(); return '' }).trim()
    pasos.push({ titulo: m[1].replace(/[.:]$/, ''), texto, captura })
  }
  return pasos
}

export function parsearGuia(texto: string): Guia | null {
  const { datos: d, cuerpo } = frontmatter(texto)
  const id = uno(d, 'id'), titulo = uno(d, 'titulo')
  if (!id || !titulo) return null
  return {
    id, titulo, tema: (uno(d, 'tema') ?? 'general') as Tema, roles: lista(d, 'roles') as Rol[], minutos: Number(uno(d, 'minutos')) || 1,
    nueva: /^(si|sí|true)$/i.test(uno(d, 'nueva') ?? ''), pantalla: uno(d, 'pantalla'), ruta: uno(d, 'ruta'), modulos: lista(d, 'modulos'),
    resumen: uno(d, 'resumen') ?? '', ojo: uno(d, 'ojo'), relacionadas: lista(d, 'relacionadas'),
    pasos: pasosDe(cuerpo), tour: (d.tour ?? []).map(pasoTour).filter((x): x is PasoTour => !!x),
  }
}

/** glosario.md: "## Palabra" y debajo "tema: …", "donde: …", "modulos: …" (opcional) y el texto. */
export function parsearGlosario(texto: string): Palabra[] {
  return texto.replace(/\r\n/g, '\n').split(/\n(?=## )/).map(b => {
    const m = /^## (.+)\n([\s\S]*)$/.exec(b.trim())
    if (!m) return null
    const lineas = m[2].split('\n')
    const valor = (k: string) => lineas.find(l => l.startsWith(`${k}:`))?.slice(k.length + 1).trim() ?? ''
    const resto = lineas.filter(l => !/^(tema|donde|modulos):/.test(l)).join(' ').replace(/\s+/g, ' ').trim()
    return { palabra: m[1].trim(), tema: (valor('tema') || 'general') as Tema, donde: valor('donde'), texto: resto, modulos: valor('modulos').split(',').map(x => x.trim()).filter(Boolean) }
  }).filter((x): x is Palabra => !!x && !!x.texto)
}

export function parsearPantalla(texto: string): TextoPantalla | null {
  const { datos: d, cuerpo } = frontmatter(texto)
  const modulo = uno(d, 'modulo')
  if (!modulo) return null
  return { modulo, titulo: uno(d, 'titulo') ?? modulo, tour: uno(d, 'tour'), palabra: uno(d, 'palabra'), texto: cuerpo.replace(/\s+/g, ' ').trim() }
}

/** novedades.md: "## 4.0.0" y una lista "- Texto (guia: id)". */
export function parsearNovedades(texto: string): Novedad[] {
  return texto.replace(/\r\n/g, '\n').split(/\n(?=## )/).map(b => {
    const m = /^## (.+)\n([\s\S]*)$/.exec(b.trim())
    if (!m) return null
    const items = m[2].split('\n').filter(l => l.startsWith('- ')).map(l => {
      const g = /\(guia:\s*([\w-]+)\)\s*$/.exec(l)
      return { texto: l.slice(2).replace(/\(guia:[^)]*\)\s*$/, '').trim(), guia: g?.[1] ?? null }
    })
    return { version: m[1].trim(), items }
  }).filter((x): x is Novedad => !!x)
}
