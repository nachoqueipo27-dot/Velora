import { getDb } from '../../db'
import { ejecutarScript, entero, fechaSql, textoSql } from '../finanzas/sql'
import { normalizarTelefono } from '../whatsapp/telefono'
import { leerPrecio, leerTexto } from '../excel/valores'
import type { Celda, Tabla } from '../excel/leer'
import { CONFIG_FIDELIDAD_FABRICA, type ConfigFidelidad } from './config'
import { estadoDe, fechaLocal, recalcularMetricas, ritmoDe } from './metricas'
import { listarProgramas, sellosIniciales } from './programas'
import { contarLoHecho } from './historial'
import { sqlNiveles } from './cobro'
import { nombresParecidos, normalizarNombre, normalizarServicio, parecidos, partesDeServicio } from './textos'

// Importar el historial desde Excel (42c, FidelidadImportar.dc.html): archivos → columnas →
// servicios y clientas → revisar e importar. Las visitas importadas NO son ventas: no tocan caja,
// ventas ni lo facturado. Todo en una transacción; se deshace durante 7 días.

export type Campo = 'fecha' | 'clienta' | 'telefono' | 'servicio' | 'profesional' | 'importe' | 'no'
export const CAMPOS: { id: Campo; nombre: string }[] = [
  { id: 'fecha', nombre: 'Fecha' }, { id: 'clienta', nombre: 'Clienta' }, { id: 'telefono', nombre: 'Teléfono' }, { id: 'servicio', nombre: 'Servicio' },
  { id: 'profesional', nombre: 'Profesional' }, { id: 'importe', nombre: 'Importe' }, { id: 'no', nombre: 'No usar' },
]

export interface Hoja { archivo: string; hoja: string; tabla: Tabla }

// ── Columnas ─────────────────────────────────────────────────────────────────

const SINONIMOS: [Campo, RegExp][] = [
  ['fecha', /^(fecha|fec|dia|f|date|fecha del turno|fecha turno|cuando)$/],
  ['clienta', /^(nombre|clienta|cliente|nombre y apellido|apellido y nombre|nombre completo|paciente|senora|sra)$/],
  ['telefono', /^(cel|celular|tel|telefono|tel celular|whatsapp|wsp|wpp|movil|numero|contacto)$/],
  ['servicio', /^(trabajo|servicio|servicios|tratamiento|que|que se hizo|que se hace|detalle|concepto|corte)$/],
  ['profesional', /^(quien|profesional|peluquera|peluquero|estilista|atendio|atiende|empleada|empleado|manicura|con)$/],
  ['importe', /^(\$|monto|importe|total|precio|cobrado|pago|pagado|valor|cobro)$/],
]
const clave = (s: string) => normalizarServicio(s).replace(/\.$/, '')

/** Una fecha de la planilla a 'YYYY-MM-DD' (día/mes primero). null si no es una fecha. */
export function leerFecha(c: Celda | undefined): string | null {
  if (!c || c.v === null || c.w === '') return null
  if (typeof c.v === 'number') {
    // Número de serie de Excel (días desde 1899-12-30).
    if (c.v > 20000 && c.v < 80000) return new Date(Date.UTC(1899, 11, 30) + Math.floor(c.v) * 86_400_000).toISOString().slice(0, 10)
    return null
  }
  const t = String(c.v).trim()
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t)
  if (m) return valida(+m[1], +m[2], +m[3])
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})\b/.exec(t)
  if (m) { const a = m[3].length === 2 ? 2000 + +m[3] : +m[3]; return valida(a, +m[2], +m[1]) ?? valida(a, +m[1], +m[2]) }
  return null
}
function valida(a: number, mes: number, d: number): string | null {
  if (mes < 1 || mes > 12 || d < 1 || d > 31 || a < 1990 || a > 2100) return null
  const f = new Date(Date.UTC(a, mes - 1, d))
  if (f.getUTCMonth() !== mes - 1) return null
  return f.toISOString().slice(0, 10)
}

/** Qué es cada columna: por el título (Reconocida) o, si no, por lo que tiene (Revisá esta). */
export function adivinarColumnas(t: Tabla): { campo: Campo; reconocida: boolean }[] {
  const usados = new Set<Campo>()
  const r = t.encabezados.map(h => {
    const k = clave(h)
    const s = SINONIMOS.find(([c, re]) => !usados.has(c) && re.test(k))
    if (s) { usados.add(s[0]); return { campo: s[0], reconocida: true } }
    return { campo: 'no' as Campo, reconocida: false }
  })
  // Lo que no se reconoció por el título: por el contenido de las primeras filas.
  const muestra = t.filas.slice(0, 60)
  r.forEach((x, i) => {
    if (x.reconocida) return
    const celdas = muestra.map(f => f.celdas[i]).filter(c => c && c.w !== '')
    if (!celdas.length) return
    const parte = (fn: (c: Celda) => boolean) => celdas.filter(fn).length / celdas.length
    const candidatos: [Campo, number][] = [
      ['fecha', parte(c => !!leerFecha(c))],
      ['telefono', parte(c => /^[+\d\s()-]{8,}$/.test(c.w) && !!normalizarTelefono(c.w))],
      ['importe', parte(c => { try { return (leerPrecio(c) ?? 0) > 0 && !/^\d{8,}$/.test(c.w) } catch { return false } })],
    ]
    const mejor = candidatos.filter(([c]) => !usados.has(c)).sort((a, b) => b[1] - a[1])[0]
    if (mejor && mejor[1] >= 0.8) { usados.add(mejor[0]); x.campo = mejor[0] }
  })
  return r
}

// ── Filas ────────────────────────────────────────────────────────────────────

export interface Registro {
  archivo: string; fila: number
  fecha: string; nombre: string | null; telefono: string | null; telefonoTexto: string | null
  servicio: string | null; profesional: string | null; importe: number
}

/** Las visitas de una hoja. Sin fecha o sin clienta no cuentan; "cancel" o "no vino" en cualquier texto, tampoco. */
export function leerRegistros(h: Hoja, campos: Campo[]): { registros: Registro[]; sinDatos: number; canceladas: number } {
  const col = (c: Campo) => campos.indexOf(c)
  const iF = col('fecha'), iC = col('clienta'), iT = col('telefono'), iS = col('servicio'), iP = col('profesional'), iI = col('importe')
  const registros: Registro[] = []
  let sinDatos = 0, canceladas = 0
  for (const f of h.tabla.filas) {
    const fecha = iF >= 0 ? leerFecha(f.celdas[iF]) : null
    const nombre = iC >= 0 ? leerTexto(f.celdas[iC], 120) : null
    const telTexto = iT >= 0 ? leerTexto(f.celdas[iT], 40) : null
    const tel = normalizarTelefono(telTexto)
    if (!fecha || (!nombre && !tel)) { sinDatos++; continue }
    if (f.celdas.some(c => typeof c?.v === 'string' && /cancel|no vino|no asisti|ausente/i.test(c.v))) { canceladas++; continue }
    let importe = 0
    if (iI >= 0) { try { importe = leerPrecio(f.celdas[iI], 'importe') ?? 0 } catch { importe = 0 } }
    registros.push({ archivo: h.archivo, fila: f.numero, fecha, nombre, telefono: tel, telefonoTexto: telTexto, servicio: iS >= 0 ? leerTexto(f.celdas[iS], 120) : null, profesional: iP >= 0 ? leerTexto(f.celdas[iP], 60) : null, importe })
  }
  return { registros, sinDatos, canceladas }
}

// ── Servicios y clientas ─────────────────────────────────────────────────────

export interface GrupoServicio { clave: string; ejemplos: string[]; veces: number; sugerido: number | null }
export interface ClientaImport { clave: string; nombre: string; telefono: string | null; telefonoTexto: string | null; existenteId: number | null; existenteNombre: string | null; visitas: number; profesionales: string[] }
export interface Duda { id: string; a: string; b: string; nombreA: string; nombreB: string; por: string; sugerencia: 'unir' | 'distintas' }
export interface Analisis {
  servicios: GrupoServicio[]
  /** Cada parte del servicio de un registro → clave de su grupo. */
  grupoDe: Map<string, string>
  clientas: ClientaImport[]
  /** Registro (índice) → clave de su clienta. */
  clientaDe: number[]
  dudas: Duda[]
  unidasPorTelefono: number
  serviciosVelora: { id: number; nombre: string }[]
}

/** Agrupa los servicios (sin mayúsculas ni acentos, los parecidos juntos) y busca el de Velora. */
function agruparServicios(registros: Registro[], velora: { id: number; nombre: string }[]): { grupos: GrupoServicio[]; grupoDe: Map<string, string> } {
  const cuenta = new Map<string, { veces: number; ejemplos: Map<string, number> }>()
  for (const r of registros) for (const p of partesDeServicio(r.servicio ?? '')) {
    const k = normalizarServicio(p)
    if (!k) continue
    const x = cuenta.get(k) ?? { veces: 0, ejemplos: new Map() }
    x.veces++; x.ejemplos.set(p, (x.ejemplos.get(p) ?? 0) + 1)
    cuenta.set(k, x)
  }
  // Los parecidos se juntan con el más usado.
  const orden = [...cuenta.keys()].sort((a, b) => cuenta.get(b)!.veces - cuenta.get(a)!.veces)
  const grupoDe = new Map<string, string>()
  const grupos: GrupoServicio[] = []
  for (const k of orden) {
    const g = grupos.find(x => parecidos(x.clave, k))
    if (g) { g.veces += cuenta.get(k)!.veces; g.ejemplos.push(...cuenta.get(k)!.ejemplos.keys()); grupoDe.set(k, g.clave); continue }
    grupos.push({ clave: k, ejemplos: [...cuenta.get(k)!.ejemplos.keys()], veces: cuenta.get(k)!.veces, sugerido: null })
    grupoDe.set(k, k)
  }
  const nv = velora.map(s => ({ ...s, k: normalizarServicio(s.nombre) }))
  for (const g of grupos) {
    const igual = nv.find(s => s.k === g.clave) ?? nv.find(s => parecidos(s.k, g.clave)) ?? nv.find(s => s.k.startsWith(g.clave + ' ') || g.clave.startsWith(s.k + ' '))
    g.sugerido = igual?.id ?? null
    g.ejemplos = [...new Set(g.ejemplos)].slice(0, 3)
  }
  return { grupos, grupoDe }
}

/** Analiza los registros: servicios agrupados y clientas (mismo teléfono = la misma, también con las de Velora). */
export async function analizar(registros: Registro[]): Promise<Analisis> {
  const db = await getDb()
  const serviciosVelora = await db.select<{ id: number; nombre: string }[]>(`SELECT id, nombre FROM productos WHERE tipo = 'servicio' AND COALESCE(activo, 1) = 1 ORDER BY nombre`)
  const { grupos, grupoDe } = agruparServicios(registros, serviciosVelora)
  const existentes = await db.select<{ id: number; nombre: string; telefono: string | null }[]>('SELECT id, nombre, telefono FROM clientes')
  const porTel = new Map<string, { id: number; nombre: string }>()
  for (const c of existentes) { const t = normalizarTelefono(c.telefono); if (t && !porTel.has(t)) porTel.set(t, c) }

  // Clientas del Excel: por teléfono (normalizado) o, sin teléfono, por el nombre normalizado.
  const clientas = new Map<string, ClientaImport & { nombres: Map<string, number> }>()
  const claveDe: string[] = []
  let unidasPorTelefono = 0
  registros.forEach(r => {
    // Sin teléfono, el nombre tal cual (los parecidos, "camila ruiz" y "Camila Ruiz", se preguntan).
    const k = r.telefono ? `t:${r.telefono}` : `n:${(r.nombre ?? '').trim().replace(/\s+/g, ' ')}`
    let c = clientas.get(k)
    if (!c) {
      const ex = r.telefono ? porTel.get(r.telefono) ?? null : null
      c = { clave: k, nombre: r.nombre ?? '', telefono: r.telefono, telefonoTexto: r.telefonoTexto, existenteId: ex?.id ?? null, existenteNombre: ex?.nombre ?? null, visitas: 0, profesionales: [], nombres: new Map() }
      clientas.set(k, c)
    } else if (r.nombre && !c.nombres.has(r.nombre)) unidasPorTelefono++
    c.visitas++
    if (r.nombre) c.nombres.set(r.nombre, (c.nombres.get(r.nombre) ?? 0) + 1)
    if (r.profesional && !c.profesionales.includes(r.profesional)) c.profesionales.push(r.profesional)
    claveDe.push(k)
  })
  for (const c of clientas.values()) {
    // El nombre más completo de los que usaron (el más largo entre los más usados).
    const nombres = [...c.nombres].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    c.nombre = c.existenteNombre ?? nombres.sort((a, b) => b[0].length - a[0].length)[0]?.[0] ?? c.nombre
  }
  const lista = [...clientas.values()]
  // ¿Son la misma? Nombres parecidos (entre las del Excel y con las de Velora sin teléfono en común).
  const dudas: Duda[] = []
  const porInicial = new Map<string, typeof lista>()
  for (const c of lista) { const k = normalizarNombre(c.nombre).slice(0, 2); porInicial.set(k, [...(porInicial.get(k) ?? []), c]) }
  const telConflicto = (a: string | null, b: string | null) => !!a && !!b && a !== b
  const motivo = (a: string, b: string, telA: string | null, telB: string | null, mismaPro: boolean) => {
    const na = normalizarNombre(a), nb = normalizarNombre(b)
    if (na === nb) return { por: a.trim() === b.trim() ? 'Mismo nombre' : 'Solo cambia la mayúscula o un acento', sug: telConflicto(telA, telB) ? 'distintas' as const : 'unir' as const }
    const incompleto = /\b\w\.?$/.test(a.trim()) || /\b\w\.?$/.test(b.trim())
    if (incompleto) return { por: `Nombre incompleto${!telA || !telB ? ', sin teléfono' : ''}`, sug: 'distintas' as const }
    return { por: `Nombre parecido${mismaPro ? ', misma profesional' : ''}`, sug: telConflicto(telA, telB) ? 'distintas' as const : 'unir' as const }
  }
  const visto = new Set<string>()
  for (const grupo of porInicial.values()) {
    for (let i = 0; i < grupo.length; i++) for (let j = i + 1; j < grupo.length; j++) {
      const a = grupo[i], b = grupo[j]
      if (a.existenteId && a.existenteId === b.existenteId) continue
      const na = normalizarNombre(a.nombre), nb = normalizarNombre(b.nombre)
      const incompleto = (x: string, y: string) => { const px = x.split(' '), py = y.split(' '); return px[0] === py[0] && px.length > 1 && py.length > 1 && (px[1].length <= 2 || py[1].length <= 2) && px[1][0] === py[1][0] }
      if (!(nombresParecidos(na, nb) || incompleto(na, nb))) continue
      const m = motivo(a.nombre, b.nombre, a.telefono, b.telefono, a.profesionales.some(p => b.profesionales.includes(p)))
      const id = `${a.clave}|${b.clave}`
      if (visto.has(id)) continue
      visto.add(id)
      dudas.push({ id, a: a.clave, b: b.clave, nombreA: a.nombre, nombreB: b.nombre, por: m.por, sugerencia: m.sug })
    }
  }
  // Con las clientas de Velora (las que no se unieron por teléfono): por nombre.
  const nombresVelora = new Map<string, { id: number; nombre: string; telefono: string | null }[]>()
  for (const c of existentes) { const k = normalizarNombre(c.nombre).slice(0, 2); nombresVelora.set(k, [...(nombresVelora.get(k) ?? []), c]) }
  for (const c of lista) {
    if (c.existenteId) continue
    const nc = normalizarNombre(c.nombre)
    for (const e of nombresVelora.get(nc.slice(0, 2)) ?? []) {
      const ne = normalizarNombre(e.nombre)
      if (!nombresParecidos(ne, nc)) continue
      const m = motivo(c.nombre, e.nombre, c.telefono, normalizarTelefono(e.telefono), false)
      dudas.push({ id: `${c.clave}|v:${e.id}`, a: c.clave, b: `v:${e.id}`, nombreA: c.nombre, nombreB: `${e.nombre} (ya está en Velora)`, por: m.por, sugerencia: m.sug })
      break
    }
  }
  return {
    servicios: grupos, grupoDe,
    clientas: lista.map(({ nombres: _n, ...c }) => c), clientaDe: (() => { const idx = new Map(lista.map((c, i) => [c.clave, i])); return claveDe.map(k => idx.get(k)!) })(),
    dudas, unidasPorTelefono, serviciosVelora,
  }
}

// ── Decisiones, resumen e importación ────────────────────────────────────────

export type DestinoServicio = number | 'nuevo' | 'no' | null
export interface Decisiones {
  /** Grupo de servicio → servicio de Velora, uno nuevo o no contar. */
  servicios: Record<string, DestinoServicio>
  /** Duda → unir o distintas (sin elegir: la sugerencia). */
  dudas: Record<string, 'unir' | 'distintas'>
  arranque: 'contar' | 'cero' | 'regalar'
}

/** Clientas finales (después de unir): clave → la clave que queda; las unidas a una de Velora, a 'v:id'. */
function unirClientas(a: Analisis, d: Decisiones): Map<string, string> {
  const padre = new Map<string, string>()
  const raiz = (k: string): string => { let x = k; while (padre.has(x) && padre.get(x) !== x) x = padre.get(x)!; return x }
  for (const c of a.clientas) padre.set(c.clave, c.existenteId ? `v:${c.existenteId}` : c.clave)
  for (const du of a.dudas) {
    if ((d.dudas[du.id] ?? du.sugerencia) !== 'unir') continue
    const ra = raiz(du.a), rb = raiz(du.b)
    if (ra === rb) continue
    // Si una es de Velora, queda esa.
    if (ra.startsWith('v:')) padre.set(rb, ra); else padre.set(ra, rb)
  }
  const r = new Map<string, string>()
  for (const c of a.clientas) r.set(c.clave, raiz(c.clave))
  return r
}

export interface ResumenImportacion {
  clientas: number; nuevas: number; completan: number
  visitas: number; desde: string | null; hasta: string | null
  frecuentes: number; riesgo: number
  serviciosSinElegir: number
  programas: { nombre: string; texto: string }[]
}

/** Las visitas a guardar: una por cada parte del servicio (el importe va en la primera). */
function visitasDe(registros: Registro[], a: Analisis, d: Decisiones, union: Map<string, string>) {
  const r: { clienta: string; fecha: string; parte: string | null; grupo: string | null; destino: DestinoServicio; profesional: string | null; importe: number }[] = []
  registros.forEach((x, i) => {
    const clienta = union.get(a.clientas[a.clientaDe[i]].clave)!
    const partes = partesDeServicio(x.servicio ?? '')
    if (!partes.length) { r.push({ clienta, fecha: x.fecha, parte: null, grupo: null, destino: null, profesional: x.profesional, importe: x.importe }); return }
    const vivas = partes.map(p => { const g = a.grupoDe.get(normalizarServicio(p)) ?? null; return { p, g, dest: g ? d.servicios[g] ?? a.servicios.find(s => s.clave === g)?.sugerido ?? null : null } }).filter(x2 => x2.dest !== 'no')
    vivas.forEach((v, j) => r.push({ clienta, fecha: x.fecha, parte: v.p, grupo: v.g, destino: v.dest, profesional: x.profesional, importe: j === 0 ? x.importe : 0 }))
  })
  return r
}

export async function resumir(registros: Registro[], a: Analisis, d: Decisiones, cfg: ConfigFidelidad = CONFIG_FIDELIDAD_FABRICA, hoy = fechaLocal(new Date())): Promise<ResumenImportacion> {
  const union = unirClientas(a, d)
  const vs = visitasDe(registros, a, d, union)
  const finales = new Set(vs.map(v => v.clienta))
  const porClienta = new Map<string, Set<string>>()
  for (const v of vs) porClienta.set(v.clienta, (porClienta.get(v.clienta) ?? new Set()).add(v.fecha))
  let frecuentes = 0, riesgo = 0
  for (const dias of porClienta.values()) {
    const f = [...dias].sort()
    const e = estadoDe({ visitas: f.length, ultima: f[f.length - 1], ritmo: ritmoDe(f).ritmo }, hoy, cfg)
    if (e === 'frecuente') frecuentes++; if (e === 'riesgo') riesgo++
  }
  const fechas = vs.map(v => v.fecha).sort()
  // Cómo arrancan las tarjetas de sellos con "Contar lo que cada clienta ya hizo".
  const programas: ResumenImportacion['programas'] = []
  for (const p of await listarProgramas(true)) {
    if (p.tipo !== 'sellos' || !p.contarHistorial || !p.servicioId) continue
    let con = 0, premio = 0
    if (d.arranque === 'contar') {
      const veces = new Map<string, number>()
      for (const v of vs) if (v.destino === p.servicioId) veces.set(v.clienta, (veces.get(v.clienta) ?? 0) + 1)
      for (const n of veces.values()) { const s = sellosIniciales(n, p.config.sellos, null); if (s > 0) con++; if (s >= p.config.sellos) premio++ }
    } else if (d.arranque === 'regalar') con = frecuentes
    programas.push({ nombre: p.nombre, texto: `${con} clienta${con === 1 ? '' : 's'} con sellos${d.arranque === 'contar' ? ` · ${premio} ya ${premio === 1 ? 'tiene' : 'tienen'} el premio` : ''}` })
  }
  return {
    clientas: finales.size, nuevas: [...finales].filter(k => !k.startsWith('v:')).length, completan: [...finales].filter(k => k.startsWith('v:')).length,
    visitas: new Set(vs.map(v => `${v.clienta}|${v.fecha}`)).size, desde: fechas[0] ?? null, hasta: fechas[fechas.length - 1] ?? null,
    frecuentes, riesgo, serviciosSinElegir: a.servicios.filter(s => (d.servicios[s.clave] ?? s.sugerido) === null).length, programas,
  }
}

export interface ResultadoImportacion { importacionId: number; clientas: number; visitas: number; frecuentes: number; riesgo: number; conPremio: number[]; deshacerHasta: string }

/**
 * Importa todo en una sola transacción: las clientas nuevas, los servicios nuevos, las visitas y el
 * registro de la importación. Después, los sellos iniciales y las métricas. `progreso` recibe el paso.
 */
export async function importar(o: { archivos: string[]; registros: Registro[]; analisis: Analisis; decisiones: Decisiones; usuario: string; progreso?: (texto: string) => void }): Promise<ResultadoImportacion> {
  const { registros, analisis: a, decisiones: d } = o
  if (a.servicios.some(s => (d.servicios[s.clave] ?? s.sugerido) === null)) throw new Error('Elegí qué hacer con todos los servicios.')
  o.progreso?.('Preparando las visitas…')
  const db = await getDb()
  const ahora = new Date().toISOString()
  const hasta = new Date(Date.now() + 7 * 86_400_000).toISOString()
  const union = unirClientas(a, d)
  const vs = visitasDe(registros, a, d, union)
  // Clientas nuevas (con uid propio, para apuntarlas en el mismo script) y las de Velora que se completan.
  const uidDe = new Map<string, string>()
  const s: string[] = []
  const creadas: string[] = [], completadas: { uid: string | null; id: number; telefono: string }[] = []
  const porClave = new Map(a.clientas.map(c => [c.clave, c]))
  for (const final of new Set(vs.map(v => v.clienta))) {
    if (final.startsWith('v:')) {
      // Se completa el teléfono si no tenía (no se pisa nada).
      const id = Number(final.slice(2))
      const conTel = a.clientas.find(c => union.get(c.clave) === final && c.telefono)
      const tel = conTel?.telefonoTexto ?? conTel?.telefono
      if (tel) {
        const [e] = await db.select<{ telefono: string | null; uid: string | null }[]>('SELECT telefono, uid FROM clientes WHERE id = ?', [id])
        if (e && !(e.telefono ?? '').trim()) { s.push(`UPDATE clientes SET telefono = ${textoSql(tel)}, actualizado_en = ${fechaSql(ahora)} WHERE id = ${entero(id, 'clienta')} AND TRIM(COALESCE(telefono, '')) = '';`); completadas.push({ uid: e.uid, id, telefono: tel }) }
      }
      continue
    }
    const c = porClave.get(final)!
    // Se guarda el teléfono como estaba escrito (el normalizado sirve para unir).
    const conTel = c.telefono ? c : a.clientas.find(x => union.get(x.clave) === final && x.telefono)
    const tel = conTel?.telefonoTexto ?? conTel?.telefono ?? null
    const uid = crypto.randomUUID()
    uidDe.set(final, uid); creadas.push(uid)
    s.push(`INSERT INTO clientes (nombre, telefono, categoria, notas, creado_en, actualizado_en, uid) VALUES (${textoSql(c.nombre.slice(0, 120))}, ${textoSql(tel)}, 'General', 'Importada del historial', ${fechaSql(ahora)}, ${fechaSql(ahora)}, ${textoSql(uid)});`)
  }
  // Servicios nuevos ("Crear servicio nuevo"): con el nombre más usado del grupo.
  const servUid = new Map<string, string>(), serviciosCreados: string[] = []
  for (const g of a.servicios) {
    if ((d.servicios[g.clave] ?? g.sugerido) !== 'nuevo') continue
    const uid = crypto.randomUUID()
    servUid.set(g.clave, uid); serviciosCreados.push(uid)
    const nombre = g.ejemplos[0].charAt(0).toUpperCase() + g.ejemplos[0].slice(1)
    s.push(`INSERT INTO productos (nombre, tipo, precio, activo, duracion_min, creado_en, actualizado_en, uid) VALUES (${textoSql(nombre.slice(0, 80))}, 'servicio', 0, 1, 30, ${fechaSql(ahora)}, ${fechaSql(ahora)}, ${textoSql(uid)});`)
  }
  const imp = '(SELECT MAX(id) FROM fidelidad_importaciones)'
  const resumen = { clientesCreados: creadas, serviciosCreados, completadas, visitas: vs.length }
  s.unshift(`INSERT INTO fidelidad_importaciones (archivos, filas, visitas, resumen, estado, deshacer_hasta, usuario, creado_en)
    VALUES (${textoSql(JSON.stringify(o.archivos))}, ${entero(registros.length, 'filas')}, ${entero(vs.length, 'visitas')}, ${textoSql(JSON.stringify(resumen))}, 'hecha', ${fechaSql(hasta)}, ${textoSql(o.usuario)}, ${fechaSql(ahora)});`)
  // Profesionales: por el nombre (o el primer nombre) de los empleados.
  const empleados = await db.select<{ id: number; nombre: string }[]>('SELECT id, nombre FROM empleados')
  const proId = (p: string | null) => {
    if (!p) return null
    const k = normalizarNombre(p)
    return empleados.find(e => normalizarNombre(e.nombre) === k || normalizarNombre(e.nombre).split(' ')[0] === k || (k.length >= 2 && normalizarNombre(e.nombre).startsWith(k)))?.id ?? null
  }
  o.progreso?.(`Guardando ${vs.length.toLocaleString('es-AR')} visitas…`)
  const cli = (final: string) => (final.startsWith('v:') ? String(entero(Number(final.slice(2)), 'clienta')) : `(SELECT id FROM clientes WHERE uid = ${textoSql(uidDe.get(final)!)})`)
  const serv = (v: (typeof vs)[number]) => (typeof v.destino === 'number' ? String(entero(v.destino, 'servicio')) : v.destino === 'nuevo' && v.grupo ? `(SELECT id FROM productos WHERE uid = ${textoSql(servUid.get(v.grupo)!)})` : 'NULL')
  for (let i = 0; i < vs.length; i += 400) {
    const lote = vs.slice(i, i + 400).map(v => `(${cli(v.clienta)}, ${textoSql(v.fecha)}, ${serv(v)}, ${textoSql(v.parte?.slice(0, 80) ?? null)}, ${proId(v.profesional) ?? 'NULL'}, ${textoSql(v.profesional?.slice(0, 60) ?? null)}, ${entero(v.importe, 'importe')}, ${imp}, ${fechaSql(ahora)})`)
    s.push(`INSERT INTO visitas_importadas (cliente_id, fecha, servicio_id, servicio, empleado_id, profesional, importe, importacion_id, creado_en) VALUES ${lote.join(',\n')};`)
  }
  await ejecutarScript(db, s)
  const [{ id }] = await db.select<{ id: number }[]>('SELECT MAX(id) AS id FROM fidelidad_importaciones')
  // Cómo arrancan los premios: contar lo hecho, de cero o 1 sello a las frecuentes.
  o.progreso?.('Calculando ritmos y estados…')
  await recalcularMetricas()
  const deEsta = (await db.select<{ c: number }[]>('SELECT DISTINCT cliente_id AS c FROM visitas_importadas WHERE importacion_id = ?', [id])).map(x => x.c)
  for (const p of await listarProgramas(true)) {
    if ((p.tipo === 'sellos' || p.tipo === 'puntos') && p.contarHistorial) await contarLoHecho(p.id, { modo: d.arranque, usuario: o.usuario, importacionId: id, soloClientas: deEsta })
  }
  const niv = await sqlNiveles(null)
  if (niv.sql.length) await ejecutarScript(db, niv.sql)
  const [e] = await db.select<{ frec: number; riesgo: number }[]>(
    `SELECT SUM(estado = 'frecuente') AS frec, SUM(estado = 'riesgo') AS riesgo FROM fidelidad_metricas WHERE cliente_id IN (SELECT DISTINCT cliente_id FROM visitas_importadas WHERE importacion_id = ?)`, [id])
  const conPremio: number[] = []
  for (const p of await listarProgramas(true)) {
    if (p.tipo !== 'sellos') continue
    for (const f of await db.select<{ cliente_id: number }[]>(`SELECT cliente_id FROM fidelidad_movimientos WHERE programa_id = ? GROUP BY cliente_id HAVING SUM(cantidad) >= ?`, [p.id, p.config.sellos])) if (!conPremio.includes(f.cliente_id)) conPremio.push(f.cliente_id)
  }
  const [cl] = await db.select<{ n: number }[]>('SELECT COUNT(DISTINCT cliente_id) AS n FROM visitas_importadas WHERE importacion_id = ?', [id])
  return { importacionId: id, clientas: cl?.n ?? 0, visitas: vs.length, frecuentes: e?.frec ?? 0, riesgo: e?.riesgo ?? 0, conPremio, deshacerHasta: hasta }
}

export interface ImportacionHecha { id: number; archivos: string[]; visitas: number; creadoEn: string; deshacerHasta: string | null; estado: string }

export async function importaciones(): Promise<ImportacionHecha[]> {
  const db = await getDb()
  const f = await db.select<{ id: number; archivos: string; visitas: number; creado_en: string; deshacer_hasta: string | null; estado: string }[]>('SELECT id, archivos, visitas, creado_en, deshacer_hasta, estado FROM fidelidad_importaciones ORDER BY id DESC')
  return f.map(x => { let archivos: string[] = []; try { archivos = JSON.parse(x.archivos) } catch { /* nada */ } return { id: x.id, archivos, visitas: x.visitas, creadoEn: x.creado_en, deshacerHasta: x.deshacer_hasta, estado: x.estado } })
}

/**
 * Deshacer (hasta 7 días): borra las visitas importadas, los movimientos que generó y las clientas
 * que creó si no tuvieron nada después; las clientas que ya estaban quedan como estaban.
 */
export async function deshacerImportacion(id: number): Promise<{ visitas: number; clientasBorradas: number; clientasQuedan: number }> {
  const db = await getDb()
  const [i] = await db.select<{ estado: string; deshacer_hasta: string | null; resumen: string | null; visitas: number }[]>('SELECT estado, deshacer_hasta, resumen, visitas FROM fidelidad_importaciones WHERE id = ?', [id])
  if (!i) throw new Error('No se encontró esa importación.')
  if (i.estado !== 'hecha') throw new Error('Esa importación ya se deshizo.')
  if (i.deshacer_hasta && i.deshacer_hasta < new Date().toISOString()) throw new Error('Pasaron los 7 días: esa importación ya no se puede deshacer.')
  let r: { clientesCreados?: string[]; serviciosCreados?: string[]; completadas?: { uid: string | null; id: number; telefono: string }[] } = {}
  try { r = i.resumen ? JSON.parse(i.resumen) : {} } catch { /* sin resumen */ }
  const ahora = new Date().toISOString()
  const n = entero(id, 'importación')
  const deEsta = (await db.select<{ c: number }[]>('SELECT DISTINCT cliente_id AS c FROM visitas_importadas WHERE importacion_id = ?', [id])).map(x => x.c)
  const s = [
    `DELETE FROM visitas_importadas WHERE importacion_id = ${n};`,
    `DELETE FROM fidelidad_movimientos WHERE importacion_id = ${n};`,
  ]
  // Una clienta creada por la importación se borra solo si no tuvo nada después.
  const ACTIVIDAD = (c: string) => `NOT EXISTS (SELECT 1 FROM ventas_pos WHERE cliente_id = ${c}) AND NOT EXISTS (SELECT 1 FROM citas WHERE cliente_id = ${c})
    AND NOT EXISTS (SELECT 1 FROM ordenes_trabajo WHERE cliente_id = ${c}) AND NOT EXISTS (SELECT 1 FROM presupuestos WHERE cliente_id = ${c})
    AND NOT EXISTS (SELECT 1 FROM por_cobrar WHERE cliente_id = ${c}) AND NOT EXISTS (SELECT 1 FROM saldo_clientes WHERE cliente_id = ${c})
    AND NOT EXISTS (SELECT 1 FROM visitas_importadas WHERE cliente_id = ${c} AND COALESCE(importacion_id, 0) <> ${n})
    AND NOT EXISTS (SELECT 1 FROM fidelidad_movimientos WHERE cliente_id = ${c} AND COALESCE(importacion_id, 0) <> ${n} AND tipo NOT IN ('inicial', 'nivel'))`
  const uids = (r.clientesCreados ?? []).map(u => textoSql(u)).join(',')
  let borradas = 0, quedan = 0
  if (uids) {
    const [b] = await db.select<{ n: number; total: number }[]>(`SELECT SUM(CASE WHEN ${ACTIVIDAD('clientes.id')} THEN 1 ELSE 0 END) AS n, COUNT(*) AS total FROM clientes WHERE uid IN (${uids})`)
    borradas = b?.n ?? 0; quedan = (b?.total ?? 0) - borradas
    s.push(`DELETE FROM fidelidad_metricas WHERE cliente_id IN (SELECT id FROM clientes WHERE uid IN (${uids}) AND ${ACTIVIDAD('clientes.id')});`)
    s.push(`DELETE FROM fidelidad_movimientos WHERE tipo IN ('inicial', 'nivel') AND cliente_id IN (SELECT id FROM clientes WHERE uid IN (${uids}) AND ${ACTIVIDAD('clientes.id')});`)
    s.push(`DELETE FROM clientes WHERE uid IN (${uids}) AND ${ACTIVIDAD('clientes.id')};`)
  }
  const servs = (r.serviciosCreados ?? []).map(u => textoSql(u)).join(',')
  if (servs) s.push(`DELETE FROM productos WHERE uid IN (${servs}) AND NOT EXISTS (SELECT 1 FROM items_venta_pos WHERE producto_id = productos.id) AND NOT EXISTS (SELECT 1 FROM cita_servicios WHERE servicio_id = productos.id)
    AND NOT EXISTS (SELECT 1 FROM visitas_importadas WHERE servicio_id = productos.id) AND NOT EXISTS (SELECT 1 FROM fidelidad_programas WHERE servicio_id = productos.id OR premio_producto_id = productos.id);`)
  // El teléfono que se completó vuelve a quedar vacío (si nadie lo cambió después).
  for (const c of r.completadas ?? []) s.push(`UPDATE clientes SET telefono = NULL WHERE id = ${entero(c.id, 'clienta')} AND telefono = ${textoSql(c.telefono)};`)
  s.push(`UPDATE fidelidad_importaciones SET estado = 'deshecha', deshecha_en = ${fechaSql(ahora)} WHERE id = ${n};`)
  await ejecutarScript(db, s)
  // Los sellos iniciales se vuelven a contar sin lo importado.
  const siguen = (await db.select<{ id: number }[]>(`SELECT id FROM clientes WHERE id IN (${deEsta.map(c => entero(c, 'clienta')).join(',') || '0'})`)).map(x => x.id)
  for (const p of await listarProgramas(true)) if ((p.tipo === 'sellos' || p.tipo === 'puntos') && p.contarHistorial && siguen.length) await contarLoHecho(p.id, { soloClientas: siguen })
  await recalcularMetricas()
  // Sin lo importado, el nivel de las que quedan puede bajar.
  if (siguen.length) { const niv = await sqlNiveles(siguen); if (niv.sql.length) await ejecutarScript(db, niv.sql) }
  return { visitas: i.visitas, clientasBorradas: borradas, clientasQuedan: quedan }
}

