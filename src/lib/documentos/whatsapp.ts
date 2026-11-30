import { getDb } from '../../db'
import { abrirWhatsApp, linkSinNumero, linkWhatsApp, anotarEnFicha } from '../whatsapp'
import { formatearPesos } from '../dinero'
import { useNegocioStore } from '../../store/negocioStore'
import { bytesDe, type DocArmado } from './generar'
import { copiarArchivo, guardarEnCarpeta } from './archivos'
import { registrarEventoDoc } from './eventos'
import type { ClaseDoc, DocEmitido } from './emitidos'

// Mandar un documento por WhatsApp (42b). Velora usa links wa.me (39), que NO pueden adjuntar
// archivos. Entonces:
//  1. el PDF se guarda en Documentos\Velora\Enviados;
//  2. se copia al portapapeles COMO ARCHIVO (CF_HDROP), así se pega con Ctrl V en el chat;
//  3. se abre el chat con el mensaje (la persona pega el PDF y aprieta Enviar).
// El modelo del mensaje se puede editar y guardar por tipo de documento.

const CLAVE = 'documentos_mensajes'

export const MENSAJE_FABRICA: Record<ClaseDoc, string> = {
  factura: '¡Hola {cliente}! Te mandamos tu {documento} de {negocio} por {total}. ¡Gracias por tu compra!',
  nc: 'Hola {cliente}, te mandamos la {documento} de {negocio} por {total}.',
  presupuesto: '¡Hola {cliente}! Te mandamos el presupuesto de {negocio} por {total}. Cualquier duda, escribinos.',
  ot: 'Hola {cliente}, te mandamos la orden de trabajo {numero} de {negocio}.',
  remito: 'Hola {cliente}, te mandamos el remito {numero} de {negocio}.',
  recibo: 'Hola {cliente}, te mandamos el recibo de tu pago de {total}. ¡Gracias!',
  otros: 'Hola {cliente}, te mandamos el documento de {negocio}.',
  ticket: '¡Hola {cliente}! Te mandamos el ticket de tu compra en {negocio} por {total}. ¡Gracias!',
}

async function leerModelos(): Promise<Partial<Record<ClaseDoc, string>>> {
  const db = await getDb()
  const [f] = await db.select<{ valor: string }[]>('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE])
  try { return f ? JSON.parse(f.valor) : {} } catch { return {} }
}

export async function modeloDe(clase: ClaseDoc): Promise<string> {
  return (await leerModelos())[clase] ?? MENSAJE_FABRICA[clase]
}

/** "Usar este mensaje para las próximas": guarda el modelo del tipo (con el nombre del cliente cambiado por {cliente}). */
export async function guardarModelo(clase: ClaseDoc, texto: string, doc: DocEmitido): Promise<void> {
  const negocio = useNegocioStore.getState().datos.nombreNegocio
  let modelo = texto
  const primerNombre = doc.para.split(/\s+/)[0]
  if (primerNombre && primerNombre.length > 2) modelo = modelo.split(primerNombre).join('{cliente}')
  if (negocio) modelo = modelo.split(negocio).join('{negocio}')
  if (doc.importe !== null) modelo = modelo.split(formatearPesos(Math.abs(doc.importe))).join('{total}')
  modelo = modelo.split(doc.numero).join('{numero}')
  const db = await getDb()
  const todos = { ...(await leerModelos()), [clase]: modelo }
  await db.execute('INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor', [CLAVE, JSON.stringify(todos)])
}

/** El mensaje listo para este documento. */
export function completarMensaje(modelo: string, doc: DocEmitido): string {
  const negocio = useNegocioStore.getState().datos.nombreNegocio || 'el comercio'
  const cliente = /consumidor final|sin cliente/i.test(doc.para) ? '' : doc.para.split(/\s+/)[0]
  return modelo
    .split('{cliente}').join(cliente)
    .split('{negocio}').join(negocio)
    .split('{total}').join(doc.importe !== null ? formatearPesos(Math.abs(doc.importe)) : '')
    .split('{numero}').join(doc.numero)
    .split('{documento}').join(`${doc.nombre.toLowerCase()} ${doc.numero}`)
    .replace(/¡Hola !/, '¡Hola!').replace(/Hola ,/, 'Hola,').replace(/\s{2,}/g, ' ').trim()
}

export interface ResultadoEnvio { ruta: string; copiado: boolean }

/** Guarda el PDF, lo deja en el portapapeles y abre el chat. */
export async function enviarDocumento(doc: DocEmitido, armado: DocArmado, telefono: string | null, mensaje: string): Promise<ResultadoEnvio> {
  const ruta = await guardarEnCarpeta('Enviados', armado.archivo, await bytesDe(armado.elemento))
  const copiado = await copiarArchivo(ruta)
  const link = (telefono ? linkWhatsApp(telefono, mensaje) : null) ?? linkSinNumero(mensaje)
  await abrirWhatsApp(link)
  await registrarEventoDoc(doc.tipo, doc.id, 'enviado_whatsapp', telefono ? `A ${telefono}` : 'Sin número (se eligió en WhatsApp)')
  void anotarEnFicha(doc.clienteId, `${doc.nombre} ${doc.numero}`)
  return { ruta, copiado }
}
