// ZIP mínimo (42b, el ZIP del contador): archivos "guardados" (sin comprimir), con carpetas y nombres
// en UTF-8. Los PDF y los Excel ya vienen comprimidos, así que no hace falta comprimir de nuevo.

const TABLA = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

export function crc32(b: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < b.length; i++) c = TABLA[(c ^ b[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function fechaDos(d: Date): { hora: number; dia: number } {
  return {
    hora: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    dia: ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  }
}

export interface ArchivoZip { ruta: string; datos: Uint8Array | string }

export function armarZip(archivos: ArchivoZip[], fecha = new Date()): Uint8Array {
  const enc = new TextEncoder()
  const { hora, dia } = fechaDos(fecha)
  const locales: Uint8Array[] = []
  const centrales: Uint8Array[] = []
  let offset = 0
  for (const a of archivos) {
    const nombre = enc.encode(a.ruta.replace(/\\/g, '/'))
    const datos = typeof a.datos === 'string' ? enc.encode(a.datos) : a.datos
    const crc = crc32(datos)
    const local = new Uint8Array(30 + nombre.length)
    const v = new DataView(local.buffer)
    v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(6, 0x0800, true); v.setUint16(8, 0, true)
    v.setUint16(10, hora, true); v.setUint16(12, dia, true); v.setUint32(14, crc, true)
    v.setUint32(18, datos.length, true); v.setUint32(22, datos.length, true); v.setUint16(26, nombre.length, true); v.setUint16(28, 0, true)
    local.set(nombre, 30)
    const central = new Uint8Array(46 + nombre.length)
    const w = new DataView(central.buffer)
    w.setUint32(0, 0x02014b50, true); w.setUint16(4, 20, true); w.setUint16(6, 20, true); w.setUint16(8, 0x0800, true); w.setUint16(10, 0, true)
    w.setUint16(12, hora, true); w.setUint16(14, dia, true); w.setUint32(16, crc, true)
    w.setUint32(20, datos.length, true); w.setUint32(24, datos.length, true); w.setUint16(28, nombre.length, true)
    w.setUint32(42, offset, true)
    central.set(nombre, 46)
    locales.push(local, datos)
    centrales.push(central)
    offset += local.length + datos.length
  }
  const tamCentral = centrales.reduce((t, c) => t + c.length, 0)
  const fin = new Uint8Array(22)
  const f = new DataView(fin.buffer)
  f.setUint32(0, 0x06054b50, true); f.setUint16(8, archivos.length, true); f.setUint16(10, archivos.length, true)
  f.setUint32(12, tamCentral, true); f.setUint32(16, offset, true)
  const total = new Uint8Array(offset + tamCentral + 22)
  let p = 0
  for (const x of [...locales, ...centrales, fin]) { total.set(x, p); p += x.length }
  return total
}
