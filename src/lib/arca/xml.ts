// XML mínimo para los SOAP de ARCA (40): escapar, leer el texto de una etiqueta y los bloques
// que se repiten. Sin DOMParser, para que corra igual en la app y en las pruebas de node.

export const esc = (s: string | number) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
export const desescapar = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')

const etiqueta = (nombre: string) => new RegExp(`<(?:[\\w-]+:)?${nombre}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${nombre}>`, 'g')

/** El texto de la primera <nombre> (o null). */
export function texto(xml: string, nombre: string): string | null {
  const m = etiqueta(nombre).exec(xml)
  return m ? desescapar(m[1].trim()) : null
}

/** El contenido de cada <nombre> (sin desescapar). */
export function bloques(xml: string, nombre: string): string[] {
  return [...xml.matchAll(etiqueta(nombre))].map(m => m[1])
}
