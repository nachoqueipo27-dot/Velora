import { useEffect } from 'react'
import { create } from 'zustand'
import { getDb } from '../../db'
import { formatearPesos } from '../dinero'
import { leerInfoCajas } from '../miCaja'
import { rolDeFabrica } from '../roles'
import { useAuthGlobalStore } from '../../store/authGlobalStore'
import { useNegocioStore, type HorarioLocal } from '../../store/negocioStore'

// Plantillas de los avisos por WhatsApp (39): un texto editable por tipo de aviso, con variables
// entre llaves ({cliente}, {negocio}…), y un interruptor por tipo. Se guardan en `configuracion`
// (clave avisos_whatsapp, JSON): lo que no se tocó queda con el texto original.

export type TipoAviso =
  | 'ot_lista' | 'ot_estado' | 'presupuesto' | 'presupuesto_vence' | 'turno' | 'saldo' | 'pedido_proveedor' | 'garantia'
  // 39c: agenda de turnos.
  | 'turno_nuevo' | 'cumpleanos' | 'te_extranamos' | 'lugar_libre' | 'paquete_vence'
  // 42c: fidelidad (todos juntos respetan el máximo de avisos de fidelidad por clienta).
  | 'fid_ritmo' | 'fid_falta_uno' | 'fid_premio' | 'fid_extranamos' | 'fid_cumple' | 'fid_nivel'

export interface DefAviso {
  id: TipoAviso
  nombre: string
  /** Cuándo se ofrece (la línea de ayuda de Configuración). */
  cuando: string
  /** Lo que queda en las comunicaciones del cliente: "WhatsApp · OT lista para retirar". */
  resumen: string
  texto: string
  activo: boolean
  /** Aparece en la bandeja "Para avisar hoy" (los otros, solo donde pasa). */
  bandeja: boolean
  /** Variables que tienen dato en este aviso. */
  variables: Variable[]
}

export type Variable =
  | 'cliente' | 'negocio' | 'numero' | 'equipo' | 'estado' | 'monto' | 'saldo' | 'fecha' | 'hora'
  | 'direccion' | 'horario' | 'link_resena' | 'vence' | 'detalle'
  | 'servicio' | 'profesional' | 'cupon' | 'sesiones' | 'paquete'
  | 'nombre' | 'faltan' | 'premio' | 'nivel' | 'tiempo'

/** Cómo se escribe cada una en el texto (con tilde y eñe, como la ve el usuario) y qué pone. */
export const VARIABLES: { id: Variable; escrita: string; ayuda: string }[] = [
  { id: 'cliente', escrita: '{cliente}', ayuda: 'Nombre del cliente (o del proveedor)' },
  { id: 'negocio', escrita: '{negocio}', ayuda: 'Nombre del negocio' },
  { id: 'numero', escrita: '{numero}', ayuda: 'Número de la orden, del presupuesto o del pedido' },
  { id: 'equipo', escrita: '{equipo}', ayuda: 'Lo que dejó el cliente (el trabajo de la OT)' },
  { id: 'estado', escrita: '{estado}', ayuda: 'Estado de la OT' },
  { id: 'monto', escrita: '{monto}', ayuda: 'Total de la orden o del presupuesto' },
  { id: 'saldo', escrita: '{saldo}', ayuda: 'Lo que debe en total (sin el detalle)' },
  { id: 'fecha', escrita: '{fecha}', ayuda: 'Fecha del turno' },
  { id: 'hora', escrita: '{hora}', ayuda: 'Hora del turno' },
  { id: 'direccion', escrita: '{dirección}', ayuda: 'Dirección del local de esta PC' },
  { id: 'horario', escrita: '{horario}', ayuda: 'Días y horario del local' },
  { id: 'link_resena', escrita: '{link_reseña}', ayuda: 'Link para dejar una reseña' },
  { id: 'vence', escrita: '{vence}', ayuda: 'Hasta cuándo vale el presupuesto o la garantía' },
  { id: 'detalle', escrita: '{detalle}', ayuda: 'Lo que se pide, renglón por renglón' },
  { id: 'servicio', escrita: '{servicio}', ayuda: 'Los servicios del turno' },
  { id: 'profesional', escrita: '{profesional}', ayuda: 'Quién atiende el turno' },
  { id: 'cupon', escrita: '{cupon}', ayuda: 'El código del cupón de regalo (se genera al mandarlo)' },
  { id: 'sesiones', escrita: '{sesiones}', ayuda: 'Las sesiones que le quedan del paquete' },
  { id: 'paquete', escrita: '{paquete}', ayuda: 'El nombre del paquete' },
  // 42c: fidelidad.
  { id: 'nombre', escrita: '{nombre}', ayuda: 'El nombre de la clienta (sin el apellido)' },
  { id: 'faltan', escrita: '{faltan}', ayuda: 'Lo que le falta para el premio ("1 corte")' },
  { id: 'premio', escrita: '{premio}', ayuda: 'El premio ("el corte gratis", "20 % en el servicio que quieras")' },
  { id: 'nivel', escrita: '{nivel}', ayuda: 'El nivel nuevo (Plata, Oro)' },
  { id: 'tiempo', escrita: '{tiempo}', ayuda: 'Cuánto pasó desde su última visita ("un mes")' },
]

const DEL_NEGOCIO: Variable[] = ['negocio', 'direccion', 'horario', 'link_resena']

export const AVISOS: DefAviso[] = [
  {
    id: 'ot_lista', nombre: 'OT lista para retirar', resumen: 'OT lista para retirar', activo: true, bandeja: true,
    cuando: 'Cuando una orden de trabajo pasa a Finalizado: el botón «Avisar por WhatsApp» y, si no se mandó, en «Para avisar hoy».',
    texto: 'Hola {cliente}, ya podés pasar a retirar tu {equipo} (orden {numero}). Te esperamos de {horario}. Saludos, {negocio}.',
    variables: ['cliente', 'equipo', 'numero', 'monto', 'estado', ...DEL_NEGOCIO],
  },
  {
    id: 'ot_estado', nombre: 'OT: cambio de estado', resumen: 'Novedades de la OT', activo: true, bandeja: false,
    cuando: 'En la orden de trabajo, para contarle al cliente en qué estado está y el total de la reparación.',
    texto: 'Hola {cliente}, te cuento que la orden {numero} de tu {equipo} pasó a «{estado}». El total de la reparación es {monto}. Saludos, {negocio}.',
    variables: ['cliente', 'equipo', 'numero', 'monto', 'estado', ...DEL_NEGOCIO],
  },
  {
    id: 'presupuesto', nombre: 'Presupuesto enviado', resumen: 'Presupuesto enviado', activo: true, bandeja: false,
    cuando: 'Al enviar un presupuesto. WhatsApp no deja adjuntar por link: el PDF queda en Descargas para arrastrarlo al chat.',
    texto: 'Hola {cliente}, te paso el presupuesto {numero} por {monto}, válido hasta el {vence}. Cualquier consulta, escribinos. Saludos, {negocio}.',
    variables: ['cliente', 'numero', 'monto', 'vence', ...DEL_NEGOCIO],
  },
  {
    id: 'presupuesto_vence', nombre: 'Presupuesto por vencer', resumen: 'Presupuesto por vencer', activo: true, bandeja: true,
    cuando: 'Dos días antes de que venza un presupuesto enviado que sigue sin respuesta, en «Para avisar hoy».',
    texto: 'Hola {cliente}, te recuerdo que el presupuesto {numero} por {monto} vence el {vence}. ¿Lo pudiste ver? Saludos, {negocio}.',
    variables: ['cliente', 'numero', 'monto', 'vence', ...DEL_NEGOCIO],
  },
  {
    id: 'turno', nombre: 'Recordatorio de turno', resumen: 'Recordatorio de turno', activo: true, bandeja: true,
    cuando: 'El día anterior a una cita de la Agenda con un cliente, en «Para avisar hoy» y en la cita.',
    texto: 'Hola {cliente}, te recordamos tu turno de mañana {fecha} a las {hora}. Si no podés venir, avisanos. Saludos, {negocio}.',
    variables: ['cliente', 'fecha', 'hora', ...DEL_NEGOCIO],
  },
  {
    id: 'saldo', nombre: 'Saldo en cuenta corriente', resumen: 'Saldo pendiente', activo: true, bandeja: true,
    cuando: 'Cuando un cliente debe hace más de los días de abajo, como mucho un aviso cada esos días. Solo va el total, nunca el detalle.',
    texto: 'Hola {cliente}, te escribimos para recordarte que tenés un saldo pendiente de {saldo}. Cuando puedas, pasá o avisanos. Saludos, {negocio}.',
    variables: ['cliente', 'saldo', ...DEL_NEGOCIO],
  },
  {
    id: 'pedido_proveedor', nombre: 'Pedido al proveedor', resumen: 'Pedido al proveedor', activo: true, bandeja: false,
    cuando: 'Al enviar una orden de compra: el detalle de lo que se pide, en texto.',
    texto: 'Hola {cliente}, te paso el pedido {numero}:\n{detalle}\n¡Gracias! {negocio}.',
    variables: ['cliente', 'numero', 'detalle', ...DEL_NEGOCIO],
  },
  {
    id: 'garantia', nombre: 'Garantía por vencer', resumen: 'Garantía por vencer', activo: false, bandeja: true,
    cuando: 'Quince días antes de que venza la garantía de una orden entregada, en «Para avisar hoy». Apagado de fábrica.',
    texto: 'Hola {cliente}, te avisamos que la garantía de tu {equipo} vence el {vence}. Si notás algo, traelo antes de esa fecha. Saludos, {negocio}.',
    variables: ['cliente', 'equipo', 'numero', 'vence', ...DEL_NEGOCIO],
  },
  // 39c: agenda de turnos.
  {
    id: 'turno_nuevo', nombre: 'Confirmación de turno nuevo', resumen: 'Confirmación del turno', activo: true, bandeja: true,
    cuando: 'Al dar un turno («Guardar y avisar por WhatsApp» y la vista Lista) y, si no se mandó, en «Para avisar hoy». Es distinto del recordatorio del día anterior.',
    texto: 'Hola {cliente}, te esperamos el {fecha} a las {hora} para {servicio} con {profesional}. Saludos, {negocio}.',
    variables: ['cliente', 'fecha', 'hora', 'servicio', 'profesional', ...DEL_NEGOCIO],
  },
  {
    id: 'cumpleanos', nombre: 'Cumpleaños', resumen: 'Saludo de cumpleaños', activo: false, bandeja: true,
    cuando: 'El día del cumpleaños del cliente (si lo tiene cargado), en «Para avisar hoy». Con el cupón de regalo de abajo, si lo activás. Apagado de fábrica.',
    texto: '¡Feliz cumpleaños, {cliente}! Te regalamos un descuento en tu próxima visita con el código {cupon}. Saludos, {negocio}.',
    variables: ['cliente', 'cupon', ...DEL_NEGOCIO],
  },
  {
    id: 'te_extranamos', nombre: 'Hace tiempo que no venís', resumen: 'Hace tiempo que no viene', activo: true, bandeja: true,
    cuando: 'Cuando un cliente pasa 1,5 veces lo que suele tardar en volver y no tiene turno, en «Para avisar hoy». Como mucho un aviso cada 60 días.',
    texto: 'Hola {cliente}, ¡hace un tiempo que no te vemos! Cuando quieras te damos un turno. Saludos, {negocio}.',
    variables: ['cliente', 'servicio', 'profesional', ...DEL_NEGOCIO],
  },
  {
    id: 'lugar_libre', nombre: 'Hay un lugar libre', resumen: 'Se liberó un lugar', activo: true, bandeja: true,
    cuando: 'A quien está en la lista de espera, cuando se libera un horario que le sirve («Darle el turno y avisarle» en la vista Día y en «Para avisar hoy»).',
    texto: 'Hola {cliente}, se liberó un lugar el {fecha} a las {hora} para {servicio} con {profesional}. ¿Te sirve? Respondenos y te lo confirmamos. Saludos, {negocio}.',
    variables: ['cliente', 'fecha', 'hora', 'servicio', 'profesional', ...DEL_NEGOCIO],
  },
  {
    id: 'paquete_vence', nombre: 'Paquete por vencer', resumen: 'Paquete por vencer', activo: true, bandeja: true,
    cuando: 'Quince días antes de que venza un paquete al que le quedan sesiones, en «Para avisar hoy».',
    texto: 'Hola {cliente}, te quedan {sesiones} de tu paquete {paquete}, que vence el {vence}. ¿Te damos un turno? Saludos, {negocio}.',
    variables: ['cliente', 'sesiones', 'paquete', 'vence', ...DEL_NEGOCIO],
  },
  // 42c: fidelidad. Sin link para reservar: el texto invita a responder. Como mucho los avisos de
  // fidelidad por clienta de Configuración → Fidelidad (todos juntos), y solo a las que aceptan avisos.
  {
    id: 'fid_ritmo', nombre: 'Volvé cuando te toca', resumen: 'Volvé cuando te toca', activo: true, bandeja: true,
    cuando: 'Según el ritmo de cada clienta: cuando se cumple la fecha en que suele volver y no tiene turno, en «Para avisar hoy».',
    texto: '¡Hola {nombre}! Ya pasó {tiempo} de tu último {servicio}. ¿Querés que te reserve turno? Respondé este mensaje.',
    variables: ['nombre', 'cliente', 'servicio', 'tiempo', ...DEL_NEGOCIO],
  },
  {
    id: 'fid_falta_uno', nombre: 'Te falta 1', resumen: 'Le falta 1 para el premio', activo: true, bandeja: true,
    cuando: 'Cuando le queda un sello para el premio: al día siguiente de la visita, en «Para avisar hoy» (premios con «Avisarle por WhatsApp»).',
    texto: '¡Hola {nombre}! Te falta {faltan} para {premio}. 🎁 Gracias por volver.',
    variables: ['nombre', 'cliente', 'servicio', 'faltan', 'premio', ...DEL_NEGOCIO],
  },
  {
    id: 'fid_premio', nombre: 'Ganaste un premio', resumen: 'Ganó un premio', activo: true, bandeja: true,
    cuando: 'Cuando completa la tarjeta, en el momento, en «Para avisar hoy» (premios con «Avisarle por WhatsApp»).',
    texto: '¡{nombre}, completaste tu tarjeta! Tu próxima visita tiene premio: {premio}. 🎁 Respondé este mensaje y te reservamos turno.',
    variables: ['nombre', 'cliente', 'servicio', 'premio', ...DEL_NEGOCIO],
  },
  {
    id: 'fid_extranamos', nombre: 'Te extrañamos', resumen: 'Te extrañamos', activo: true, bandeja: true,
    cuando: 'Clientas en riesgo: al pasar a «en riesgo» (se atrasaron más de lo que suelen tardar), en «Para avisar hoy». Reemplaza a «Hace tiempo que no venís» para esa clienta.',
    texto: '¡Hola {nombre}! Hace un tiempo que no te vemos y te extrañamos. Si querés un turno, respondé este mensaje.',
    variables: ['nombre', 'cliente', 'servicio', 'tiempo', ...DEL_NEGOCIO],
  },
  {
    id: 'fid_cumple', nombre: 'Feliz cumpleaños (con regalo)', resumen: 'Cumpleaños con regalo', activo: true, bandeja: true,
    cuando: 'Con el regalo de cumpleaños activo: el día del cumpleaños, en «Para avisar hoy». Reemplaza al saludo de cumpleaños para esa clienta.',
    texto: '¡Feliz cumple, {nombre}! 🎂 {premio}',
    variables: ['nombre', 'cliente', 'premio', ...DEL_NEGOCIO],
  },
  {
    id: 'fid_nivel', nombre: 'Subiste de nivel', resumen: 'Subió de nivel', activo: false, bandeja: true,
    cuando: 'Cuando pasa a un nivel más alto (Plata, Oro), en «Para avisar hoy». Apagado de fábrica.',
    texto: '¡Felicitaciones, {nombre}! Subiste a nivel {nivel}: {premio}. Gracias por elegirnos.',
    variables: ['nombre', 'cliente', 'nivel', 'premio', ...DEL_NEGOCIO],
  },
]

export const DEF: Record<TipoAviso, DefAviso> = Object.fromEntries(AVISOS.map(a => [a.id, a])) as Record<TipoAviso, DefAviso>

// ── Configuración ───────────────────────────────────────────────────────────

export const CLAVE_AVISOS_WHATSAPP = 'avisos_whatsapp'

export interface ConfigAvisos {
  /** Texto de cada tipo que se cambió (los que no están, el original). */
  textos: Partial<Record<TipoAviso, string>>
  /** Interruptor de cada tipo que se cambió. */
  activos: Partial<Record<TipoAviso, boolean>>
  /** Saldo: días de deuda para avisar y entre un aviso y otro. */
  diasSaldo: number
  /** 39c, cumpleaños: % del cupón de regalo (0 = sin cupón); vale 30 días. */
  cuponCumplePct: number
}

export const AVISOS_POR_DEFECTO: ConfigAvisos = { textos: {}, activos: {}, diasSaldo: 30, cuponCumplePct: 0 }

export const textoDe = (c: ConfigAvisos, t: TipoAviso) => c.textos[t] ?? DEF[t].texto
export const estaActivo = (c: ConfigAvisos, t: TipoAviso) => c.activos[t] ?? DEF[t].activo

export async function leerConfigAvisos(): Promise<ConfigAvisos> {
  const db = await getDb()
  const f = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE_AVISOS_WHATSAPP])
  try {
    const v = f[0] ? JSON.parse(f[0].valor) : {}
    return {
      textos: typeof v.textos === 'object' && v.textos ? v.textos : {},
      activos: typeof v.activos === 'object' && v.activos ? v.activos : {},
      diasSaldo: Number.isInteger(v.diasSaldo) && v.diasSaldo >= 1 && v.diasSaldo <= 365 ? v.diasSaldo : AVISOS_POR_DEFECTO.diasSaldo,
      cuponCumplePct: Number.isFinite(v.cuponCumplePct) && v.cuponCumplePct >= 0 && v.cuponCumplePct <= 50 ? v.cuponCumplePct : 0,
    }
  } catch { return AVISOS_POR_DEFECTO }
}

/** La configuración leída (para saber en cada pantalla si un aviso está activo). */
export const useConfigAvisosStore = create<{ cfg: ConfigAvisos; listo: boolean; cargar: () => Promise<ConfigAvisos> }>(set => ({
  cfg: AVISOS_POR_DEFECTO, listo: false,
  cargar: async () => { const cfg = await leerConfigAvisos(); set({ cfg, listo: true }); return cfg },
}))

/** ¿Ese aviso está prendido en Configuración? (para mostrar o no su botón) */
export function useAvisoActivo(tipo: TipoAviso): boolean {
  const { cfg, listo, cargar } = useConfigAvisosStore()
  useEffect(() => { if (!listo) cargar().catch(e => console.error('avisos: config', e)) }, [listo, cargar])
  return estaActivo(cfg, tipo)
}

/** ¿Quien usa Velora puede editar las plantillas? El dueño, un Admin o un Encargado. */
export async function puedeEditarPlantillas(): Promise<boolean> {
  const u = useAuthGlobalStore.getState().usuario
  if (!u) return false
  if (u.esAdminGeneral) return true
  const db = await getDb()
  const f = await db.select<{ nombre: string; es_admin: number | null }[]>(
    u.empleadoId !== null ? 'SELECT r.nombre, r.es_admin FROM empleados e JOIN roles r ON r.id = e.rol_id WHERE e.id = ?' : 'SELECT nombre, es_admin FROM roles WHERE nombre = ?',
    [u.empleadoId ?? u.rol])
  return !!f[0] && (f[0].es_admin === 1 || rolDeFabrica(f[0].nombre) === 'encargado')
}

export async function guardarConfigAvisos(c: ConfigAvisos): Promise<void> {
  if (!(await puedeEditarPlantillas())) throw new Error('Las plantillas las edita el dueño o el encargado.')
  const limpio: ConfigAvisos = { textos: {}, activos: {}, diasSaldo: Math.min(365, Math.max(1, Math.round(c.diasSaldo) || 30)), cuponCumplePct: Math.min(50, Math.max(0, Math.round(c.cuponCumplePct ?? 0))) }
  for (const a of AVISOS) {
    const t = c.textos[a.id]
    if (typeof t === 'string' && t.trim() && t !== a.texto) limpio.textos[a.id] = t
    if (typeof c.activos[a.id] === 'boolean' && c.activos[a.id] !== a.activo) limpio.activos[a.id] = c.activos[a.id]
  }
  const db = await getDb()
  await db.execute('INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor',
    [CLAVE_AVISOS_WHATSAPP, JSON.stringify(limpio)])
  useConfigAvisosStore.setState({ cfg: limpio, listo: true })
}

// ── Completar el texto ──────────────────────────────────────────────────────

export type Valores = Partial<Record<Variable, string>>

/** "dirección" → "direccion", "link_reseña" → "link_resena". */
const clave = (s: string) => s.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ñ/g, 'n')
const CONOCIDAS = new Set<string>(VARIABLES.map(v => v.id))

/** El texto con los datos. Una variable sin dato queda vacía; una que no existe, como se escribió. */
export function completar(plantilla: string, valores: Valores): string {
  return plantilla
    .replace(/\{([^{}\n]{1,30})\}/g, (todo, nombre: string) => {
      const k = clave(nombre)
      return CONOCIDAS.has(k) ? (valores[k as Variable] ?? '') : todo
    })
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+([.,;:!?)])/g, '$1')
    .trim()
}

/** Las {variables} del texto que Velora no conoce (para avisar en la vista previa). */
export function variablesDesconocidas(plantilla: string): string[] {
  return [...plantilla.matchAll(/\{([^{}\n]{1,30})\}/g)].map(m => m[0]).filter(v => !CONOCIDAS.has(clave(v.slice(1, -1))))
}

// ── Datos del negocio y formatos ────────────────────────────────────────────

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const hora = (h: string) => { const [hh, mm] = h.split(':'); return `${Number(hh)}${mm && mm !== '00' ? `:${mm}` : ''}` }

/** "lunes a sábado de 9 a 18 h" (para "Te esperamos de {horario}"). */
export function textoHorario(h: HorarioLocal | null | undefined): string {
  if (!h?.dias?.length) return ''
  // Lunes primero, domingo al final.
  const orden = [...new Set(h.dias)].map(d => (d === 0 ? 7 : d)).sort((a, b) => a - b)
  const nombre = (d: number) => DIAS[d % 7]
  const seguidos = orden.every((d, i) => i === 0 || d === orden[i - 1] + 1)
  const dias = orden.length === 1 ? nombre(orden[0])
    : seguidos ? `${nombre(orden[0])} a ${nombre(orden[orden.length - 1])}`
      : `${orden.slice(0, -1).map(nombre).join(', ')} y ${nombre(orden[orden.length - 1])}`
  return `${dias} de ${hora(h.desde)} a ${hora(h.hasta)} h`
}

export const fechaCorta = (d: Date) => d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })
export const fechaConDia = (d: Date) => `${DIAS[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}`
export const horaCorta = (d: Date) => d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })
export const pesos = (centavos: number) => formatearPesos(centavos, { sinCentavosSiCero: true })

/** Nombre, dirección (la del local de esta PC con multi-local, si la tiene), horario y reseñas. */
export async function valoresDelNegocio(): Promise<Valores> {
  const d = useNegocioStore.getState().datos
  let direccion = d.direccion?.trim() ?? ''
  try {
    const info = await leerInfoCajas()
    const local = info.locales.find(l => l.id === info.localId)
    if (local?.direccion?.trim()) direccion = local.direccion.trim()
  } catch { /* sin datos de los locales */ }
  return { negocio: d.nombreNegocio?.trim() || 'el negocio', direccion, horario: textoHorario(d.horario), link_resena: d.linkResenas?.trim() ?? '' }
}
