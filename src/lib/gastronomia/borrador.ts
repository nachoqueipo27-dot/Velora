import { getDb } from '../../db'
import { esMultilocal } from '../alcance'
import { guardarValorLocal, leerValorLocal } from '../compartir'
import { leerInfoCajas } from '../miCaja'
import type { ProductoOnline } from '../catalogo/publicar'
import type { Horario, ModGrupo, ModOpcion } from './cartaOnline'

// El borrador y lo publicado de la carta (61). Todo lo que se edita en Gastronomía → Carta queda en la
// base de esta PC en el momento: eso es el borrador. Lo último que se publicó queda guardado aparte, como
// una foto (FotoCarta): qué categorías y platos están en la carta y cómo se ven.
//  - La carta se vuelve a publicar sola muchas veces (al abrir, cada 5 minutos, al cambiar el stock del
//    catálogo): siempre con la foto, nunca con el borrador. Solo «Publicar» saca una foto nueva.
//  - «Agotado» y «Sugerido» no son parte del borrador: se publican al instante, con lo vivo.
//  - Un producto que también está en el Catálogo online comparte la fila en internet: su nombre, precio,
//    descripción y foto se publican solos, como siempre, y acá se actualizan en la foto.
//  - Con varias cajas en el local, la foto viaja entre ellas (locales_compartir, 'carta_publicada'):
//    «Publicar» en una caja que no es la que publica deja la foto nueva, y la otra la sube al recibirla.
// Este archivo no habla con Supabase ni importa publicar.ts (publicar.ts lo importa a él).

export const CLAVE_PUBLICADA = 'carta_publicada'

export interface CategoriaPublicada {
  uid: string; nombre: string; nombre_en: string | null; orden: number
  /** Los nombres de sus turnos: el horario se calcula al publicar (por si cambió el turno). */
  turnos: string[]
  estacion: string
}
export interface PlatoPublicado { p: ProductoOnline; /** La huella de su imagen (null = sin foto). */ img: string | null }
export interface FotoCarta {
  /** Cuándo se tocó «Publicar». */
  en: string
  /** El último cambio de la foto (vale la más nueva). */
  act: string
  /** Las categorías tienen un orden puesto a mano (sin eso, alfabético). */
  ordenCats: boolean
  categorias: CategoriaPublicada[]
  platos: PlatoPublicado[]
  mods: { mod_grupos: ModGrupo[]; mod_opciones: ModOpcion[] }
}

// ── Guardar y leer ──────────────────────────────────────────────────────────

async function leerLocal(): Promise<FotoCarta | null> {
  const db = await getDb()
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE_PUBLICADA])
  try {
    const x = f[0] ? JSON.parse(f[0].valor) as FotoCarta : null
    return x && Array.isArray(x.platos) && Array.isArray(x.categorias) ? x : null
  } catch { return null }
}
export async function guardarEnEstaPC(f: FotoCarta): Promise<void> {
  const db = await getDb()
  await db.execute('INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor', [CLAVE_PUBLICADA, JSON.stringify(f)])
}

/** Lo último publicado (null = nunca se publicó). Con varias cajas, la más nueva entre la de esta PC y la del local. */
export async function leerPublicada(): Promise<FotoCarta | null> {
  const mia = await leerLocal()
  if (!esMultilocal(await leerInfoCajas())) return mia
  const local = await leerValorLocal<FotoCarta>('carta_publicada')
  return local && (!mia || local.act > mia.act) ? local : mia
}

export async function guardarPublicada(f: FotoCarta): Promise<void> {
  await guardarEnEstaPC(f)
  if (esMultilocal(await leerInfoCajas())) await guardarValorLocal('carta_publicada', f, f.act)
}

/** Vuelve a la foto de antes (no se pudo publicar). */
export async function restaurarPublicada(antes: FotoCarta | null): Promise<void> {
  if (antes) { await guardarPublicada({ ...antes, act: new Date().toISOString() }); return }
  const db = await getDb()
  await db.execute('DELETE FROM configuracion WHERE clave = ?', [CLAVE_PUBLICADA])
}

/** Llegó algo de otra caja del local: si es una foto más nueva, la toma. Devuelve true si cambió. */
export async function tomarPublicadaDelLocal(): Promise<boolean> {
  if (!esMultilocal(await leerInfoCajas())) return false
  const [mia, local] = await Promise.all([leerLocal(), leerValorLocal<FotoCarta>('carta_publicada')])
  if (!local || (mia && local.act <= mia.act)) return false
  await guardarEnEstaPC(local)
  return true
}

// ── Lo que se manda: lo vivo del catálogo con la foto de la carta (puro) ────

export interface CategoriaOnline {
  uid: string; nombre: string; nombre_en?: string; orden: number; en_catalogo: boolean; en_carta: boolean; horario: Horario[] | null
}

/** Las categorías a publicar: de la carta, las de la foto; lo demás, como está ahora. */
export function categoriasConFoto(vivas: CategoriaOnline[], foto: FotoCarta, conCatalogo: boolean, horarioDe: (turnos: string[]) => Horario[] | null): CategoriaOnline[] {
  const deFoto = new Map(foto.categorias.map(c => [c.uid, c]))
  const armar = (f: CategoriaPublicada, enCatalogo: boolean, nombre: string): CategoriaOnline => ({
    uid: f.uid, nombre, ...(f.nombre_en ? { nombre_en: f.nombre_en } : {}), orden: f.orden, en_catalogo: enCatalogo, en_carta: true, horario: horarioDe(f.turnos),
  })
  const r = vivas.map(c => {
    const f = deFoto.get(c.uid)
    if (!f) return { uid: c.uid, nombre: c.nombre, orden: c.orden, en_catalogo: c.en_catalogo, en_carta: false, horario: null }
    return armar(f, c.en_catalogo, conCatalogo && c.en_catalogo ? c.nombre : f.nombre)
  })
  const hay = new Set(vivas.map(c => c.uid))
  return [...r, ...foto.categorias.filter(f => !hay.has(f.uid)).map(f => armar(f, false, f.nombre))]
}

/** Lo que hace falta saber de cada producto vivo además de su fila. */
export interface ExtraProducto { img: string | null; destacado: number | null; sugerido: number | null }

/**
 * Los productos a publicar: los de la carta, con lo de la foto (y su stock, vendidos, agotado y sugerido
 * de ahora); los que además están en el catálogo, con el nombre, precio, descripción y foto de ahora; los
 * que solo están en el catálogo, como siempre. Devuelve también la foto con lo del catálogo al día.
 */
export function productosConFoto(vivos: ProductoOnline[], extra: Map<string, ExtraProducto>, foto: FotoCarta, urlDe: (huella: string) => string | undefined): { productos: ProductoOnline[]; foto: FotoCarta } {
  const deFoto = new Map(foto.platos.map(x => [x.p.uid, x]))
  const alDia = new Map<string, PlatoPublicado>()
  const fotosDe = (x: PlatoPublicado) => { const u = x.img ? urlDe(x.img) : undefined; return u ? [u] : x.img ? x.p.fotos : [] }
  const productos: ProductoOnline[] = []
  for (const v of vivos) {
    const f = deFoto.get(v.uid), e = extra.get(v.uid)
    if (!f) {
      if (!v.en_catalogo) continue // está en el borrador: todavía no se publicó
      const { nombre_en: _a, descripcion_en: _b, etiquetas: _c, sector: _d, grupos: _e, ...solo } = v
      productos.push({ ...solo, destacado: e?.destacado ?? null, orden: 0, en_carta: false })
      continue
    }
    const x = v.en_catalogo
      ? { p: { ...f.p, nombre: v.nombre, descripcion: v.descripcion, categoria_uid: v.categoria_uid, precio: v.precio, fotos: v.fotos }, img: e?.img ?? null }
      : { p: { ...f.p, fotos: fotosDe(f) }, img: f.img }
    alDia.set(v.uid, x)
    productos.push({
      ...x.p, stock: v.stock, stock_otros: v.stock_otros, vendidos: v.vendidos, alta: v.alta, codigo_barras: v.codigo_barras, unidad: v.unidad,
      destacado: e?.sugerido ?? null, en_catalogo: v.en_catalogo, en_carta: true,
    })
  }
  for (const f of foto.platos) {
    if (alDia.has(f.p.uid)) continue
    const x = { p: { ...f.p, fotos: fotosDe(f) }, img: f.img }
    alDia.set(f.p.uid, x)
    productos.push({ ...x.p, stock: null, stock_otros: null, destacado: null, en_catalogo: false, en_carta: true })
  }
  return { productos, foto: { ...foto, platos: foto.platos.map(f => alDia.get(f.p.uid) ?? f) } }
}

/** Las opciones de la foto, con lo agotado de ahora. */
export function modsConAgotado(mods: FotoCarta['mods'], agotadas: Set<string>): FotoCarta['mods'] {
  return { mod_grupos: mods.mod_grupos, mod_opciones: mods.mod_opciones.map(o => ({ ...o, agotado: agotadas.has(o.uid) })) }
}

// ── El contador «Tenés N cambios sin publicar» (puro) ───────────────────────

const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const enOrden = <T extends { uid: string }>(l: T[], orden: (x: T) => number) => l.map((x, i) => ({ x, i })).sort((a, b) => orden(a.x) - orden(b.x) || a.i - b.i).map(y => y.x.uid)

/**
 * Cuántos cambios hay entre el borrador y lo publicado. Cuenta 1 por cada plato nuevo, cambiado o sacado;
 * 1 por cada categoría nueva, cambiada o sacada (con todos sus platos); 1 por cada grupo de opciones
 * cambiado, se use en los platos que se use; y 1 por cada lista que se reordenó. No cuentan el stock, lo
 * agotado ni lo sugerido.
 */
export function contarCambios(borrador: FotoCarta, publicada: FotoCarta): number {
  let n = 0
  const ca = new Map(borrador.categorias.map(c => [c.uid, c])), cp = new Map(publicada.categorias.map(c => [c.uid, c]))
  const catNueva = (u: string | null) => !!u && ca.has(u) && !cp.has(u)
  const catSacada = (u: string | null) => !!u && cp.has(u) && !ca.has(u)
  for (const [u, c] of ca) {
    const p = cp.get(u)
    if (!p || !igual([c.nombre, c.nombre_en ?? null, [...c.turnos].sort(), c.estacion], [p.nombre, p.nombre_en ?? null, [...p.turnos].sort(), p.estacion])) n++
  }
  for (const u of cp.keys()) if (!ca.has(u)) n++

  const ver = (x: PlatoPublicado) => [x.p.nombre, x.p.descripcion, x.p.precio, x.p.categoria_uid, x.p.nombre_en ?? null, x.p.descripcion_en ?? null, [...(x.p.etiquetas ?? [])].sort(), x.p.grupos ?? [], x.img]
  const pa = new Map(borrador.platos.map(x => [x.p.uid, x])), pp = new Map(publicada.platos.map(x => [x.p.uid, x]))
  for (const [u, x] of pa) {
    const p = pp.get(u)
    if (p ? !igual(ver(x), ver(p)) : !catNueva(x.p.categoria_uid)) n++
  }
  for (const [u, p] of pp) if (!pa.has(u) && !catSacada(p.p.categoria_uid)) n++

  const opciones = (m: FotoCarta['mods'], g: string) => m.mod_opciones.filter(o => o.grupo_uid === g).sort((a, b) => a.orden - b.orden).map(o => [o.uid, o.nombre, o.nombre_en ?? null, o.precio])
  const ga = new Map(borrador.mods.mod_grupos.map(g => [g.uid, g]))
  for (const p of publicada.mods.mod_grupos) {
    const g = ga.get(p.uid)
    if (!g) continue // lo sacaron de los platos: ya cuenta en cada uno
    const v = (x: ModGrupo) => [x.nombre, x.nombre_en ?? null, x.tipo, x.minimo, x.maximo]
    if (!igual([v(g), opciones(borrador.mods, g.uid)], [v(p), opciones(publicada.mods, p.uid)])) n++
  }

  // El orden: solo si hay uno puesto a mano, y entre lo que está en las dos.
  if (borrador.ordenCats) {
    const comunes = (a: FotoCarta, b: Map<string, unknown>) => enOrden(a.categorias.filter(c => b.has(c.uid)), c => c.orden)
    if (!igual(comunes(borrador, cp), comunes(publicada, ca))) n++
  }
  for (const u of ca.keys()) {
    const mios = borrador.platos.filter(x => x.p.categoria_uid === u)
    if (!mios.some(x => x.p.orden > 0)) continue
    const deLaCat = (l: PlatoPublicado[], otros: Map<string, PlatoPublicado>) =>
      enOrden(l.filter(x => x.p.categoria_uid === u && otros.get(x.p.uid)?.p.categoria_uid === u).map(x => ({ uid: x.p.uid, orden: x.p.orden })), x => x.orden)
    if (!igual(deLaCat(borrador.platos, pp), deLaCat(publicada.platos, pa))) n++
  }
  return n
}
