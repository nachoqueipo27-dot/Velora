// Capturas de las guías de la Ayuda (44). Las saca `npm run capturas` (solo desarrollo) con la base de
// demostración "Almacén y Peluquería La Esquina" y las guarda en ../capturas/<guia>-<paso>.webp.
// En la guía, el paso lleva "[captura: lo que se ve]": ese texto es el alt de la imagen.
//
// Cada entrada dice: guía y paso, a qué pantalla ir, qué preparar (abrir un diálogo, elegir un
// cliente…), qué recortar (la pantalla entera o el contenedor de un data-ayuda) y qué marcar (un
// data-ayuda). Si un elemento no tiene data-ayuda, se le agrega en su pantalla.
// Este archivo lo usa solo el modo capturas: no entra en el build de release.
import * as XLSX from 'xlsx'
import { usePosStore } from '../../../store/posStore'
import { useInventarioStore } from '../../../store/inventarioStore'
import { useEtiquetasStore } from '../../../store/etiquetasStore'
import { getDb } from '../../../db'
import { useCajaStore } from '../../../store/cajaStore'
import { useAuthGlobalStore } from '../../../store/authGlobalStore'
import { aperturaDelDia } from '../../../lib/caja/apertura'
import { esperadoDelDia } from '../../../lib/caja/cierre'
import { listarCuentas } from '../../../lib/finanzas/cuentas'
import { marcarUsoProtegido } from '../../../lib/seguridad'

/** data-ayuda="…", o un selector CSS, o un texto visible (botón, pestaña, fila…). */
export type Objetivo = string | { css: string; n?: number } | { texto: string; en?: string; rol?: 'cualquiera' }

export interface Herramientas {
  /** 'modulo' o 'modulo/seccion' (como «Llevarme ahí»). */
  ir: (ruta: string) => Promise<void>
  clic: (o: Objetivo) => Promise<void>
  escribir: (o: Objetivo, valor: string) => Promise<void>
  tecla: (key: string, mod?: { ctrlKey?: boolean; shiftKey?: boolean }) => Promise<void>
  esperar: (o: Objetivo, ms?: number) => Promise<HTMLElement>
  /** Lo trae a la vista (sin tocarlo). */
  ver: (o: Objetivo) => Promise<void>
  pausa: (ms: number) => Promise<void>
  quieto: () => Promise<void>
  /** El próximo «Elegir el archivo» devuelve esta planilla (el diálogo de Windows no se puede tocar). */
  archivo: (nombre: string, bytes: Uint8Array) => void
}

export interface Captura {
  guia: string
  /** Número del paso (desde 1), el que lleva [captura: …]. */
  paso: number
  ruta: string
  /** Con qué usuario: la dueña (por defecto) o el cajero. */
  usuario?: 'duena' | 'cajero'
  preparar?: (h: Herramientas) => Promise<void>
  /** 'pantalla' (por defecto) o el data-ayuda del contenedor a recortar (con 24 px de margen). */
  recorte?: 'pantalla' | string
  /** data-ayuda del elemento a marcar con el rectángulo terracota. */
  resaltar?: string
}

/** Usuarios de la base de demostración (scripts/capturas/demo.ts). */
export const USUARIOS = {
  duena: { dni: '20111222', nombre: 'Lucía Ferraro' },
  cajero: { dni: '35111222', nombre: 'Tomás Benítez' },
} as const

export const idCaptura = (c: Pick<Captura, 'guia' | 'paso'>) => `${c.guia}-${c.paso}`

// ── Ayudas para preparar ────────────────────────────────────────────────────

const idProducto = (nombre: string) => useInventarioStore.getState().productos.find(p => p.nombre === nombre)?.id
async function cargarVenta(nombres: string[]) {
  await useInventarioStore.getState().cargarProductos()
  const pos = usePosStore.getState()
  pos.limpiarCarrito()
  for (const n of nombres) {
    const id = idProducto(n)
    if (!id) throw new Error(`no está el producto ${n}`)
    const p = useInventarioStore.getState().productos.find(x => x.id === id)!
    if (p.unidadMedida === 'kilogramo') pos.sumarProducto(p, 0.35)
    else await pos.agregarProducto(id, p.tipo)
  }
}
async function clientePorNombre(nombre: string) {
  const db = await getDb()
  const [c] = await db.select<{ id: number; nombre: string }[]>('SELECT id, nombre FROM clientes WHERE nombre = ?', [nombre])
  if (!c) throw new Error(`no está el cliente ${nombre}`)
  return c
}
/** Lo que la caja de hoy espera por medio (centavos), con las mismas cuentas que el cierre. */
async function esperadoHoy() {
  await useCajaStore.getState().cargarCajaHoy()
  const caja = (await listarCuentas()).find(c => c.tipo === 'efectivo')?.id ?? null
  return esperadoDelDia(useCajaStore.getState().resumenHoy!, await aperturaDelDia(), caja)
}
const pesos = (centavos: number) => (centavos / 100).toFixed(2).replace('.', ',')
/** El conteo del cierre: todo justo menos el efectivo, al que le faltan $ 500. */
async function contarCaja(h: Herramientas) {
  const e = await esperadoHoy()
  await h.escribir({ css: '[data-ayuda="conteo-caja"] input' }, pesos(e.efectivo - 50000))
  await h.escribir({ css: '[data-ayuda="conteo-caja"] .grid input', n: 0 }, pesos(e.mercadopago))
  await h.escribir({ css: '[data-ayuda="conteo-caja"] .grid input', n: 1 }, pesos(e.transferencia))
  await h.escribir({ css: '[data-ayuda="conteo-caja"] .grid input', n: 2 }, pesos(e.tarjeta))
}

/** Documentos → Emitidos: la última factura («Facturas y notas» y «Ver» en la primera). */
async function abrirFactura(h: Herramientas) {
  await h.escribir({ css: 'select', n: 0 }, 'factura')
  await h.clic({ texto: 'Ver', en: '[data-ayuda="lista-emitidos"]' })
}

/** Planilla inventada (xlsx) para los importadores. */
function planilla(filas: (string | number)[][]): Uint8Array {
  const libro = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(filas), 'Hoja1')
  return new Uint8Array(XLSX.write(libro, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer)
}

// ── La lista ────────────────────────────────────────────────────────────────

export const CAPTURAS: Captura[] = [
  {
    guia: 'abrir-cerrar-caja', paso: 4, ruta: 'caja-diaria/cierre',
    preparar: async h => { await contarCaja(h); await h.ver('confirmar-conteo') },
    resaltar: 'confirmar-conteo',
  },
  {
    guia: 'abrir-cerrar-caja', paso: 5, ruta: 'caja-diaria/cierre',
    preparar: async h => {
      await contarCaja(h)
      await h.clic('confirmar-conteo')
      await h.escribir({ css: 'input[placeholder^="Ej.: se dio mal"]' }, 'Se dio mal un vuelto a la mañana')
      await h.ver('diferencias-caja')
    },
    resaltar: 'diferencias-caja',
  },
  {
    guia: 'aumentar-precios', paso: 3, ruta: 'inventario/precios',
    preparar: async h => {
      await h.clic({ texto: 'Actualizar por porcentaje' })
      await h.escribir({ css: '[data-ayuda="aumento-porcentaje"] input[placeholder="12"]' }, '8')
    },
    resaltar: 'aumento-vista-previa',
  },
  {
    guia: 'avisos-whatsapp', paso: 2, ruta: 'configuracion/avisos',
  },
  {
    guia: 'cargar-gasto', paso: 2, ruta: 'caja-diaria',
    preparar: async h => {
      await h.clic({ texto: 'Registrar gasto' })
      await h.escribir({ css: '[role="dialog"] select', n: 0 }, 'Insumos')
      await h.escribir({ css: '[role="dialog"] textarea' }, 'Rollos de papel para la balanza')
      await h.escribir({ css: '[role="dialog"] input[type="number"]' }, '6800')
    },
  },
  {
    guia: 'cargar-producto', paso: 2, ruta: 'inventario',
    preparar: async h => {
      await h.clic({ texto: 'Nuevo producto' })
      await h.escribir({ css: '[role="dialog"] input', n: 0 }, 'Mermelada de durazno 454 g')
      const [almacen] = await (await getDb()).select<{ id: number }[]>(`SELECT id FROM categorias WHERE nombre = 'Almacén'`)
      await h.escribir({ css: '[role="dialog"] select', n: 0 }, String(almacen.id))
      await h.escribir({ css: '[role="dialog"] input', n: 1 }, '2350')
      await h.escribir({ css: '[role="dialog"] input', n: 2 }, '1610')
    },
  },
  {
    guia: 'clientas-que-vuelven', paso: 2, ruta: 'clientes',
    preparar: async h => { await h.clic({ texto: 'En riesgo', en: '[data-ayuda="estados-clientas"]', rol: 'cualquiera' }) },
    resaltar: 'estados-clientas',
  },
  {
    guia: 'cobrar-qr', paso: 3, ruta: 'punto-venta', usuario: 'cajero',
    preparar: async h => {
      await cargarVenta(['Yerba mate 1 kg', 'Dulce de leche 400 g', 'Galletitas de agua 300 g'])
      await h.escribir('forma-pago', 'qr')
      await h.clic('boton-cobrar')
      await h.clic({ texto: 'Mostrar el QR' })
    },
  },
  {
    guia: 'cobrar-transferencia', paso: 2, ruta: 'punto-venta', usuario: 'cajero',
    preparar: async h => {
      await cargarVenta(['Shampoo nutritivo 400 ml', 'Acondicionador 400 ml'])
      await h.escribir('forma-pago', 'transferencia')
      await h.clic('boton-cobrar')
      await h.clic({ texto: 'Esperar la transferencia' })
    },
  },
  {
    guia: 'conectar-arca', paso: 3, ruta: 'configuracion/facturacion',
    preparar: async h => {
      await h.clic({ texto: 'Cambiar datos' })
      await h.clic({ texto: 'Pedir certificado', en: 'ol[aria-label="Pasos"]' })
      await h.clic({ texto: 'Generar el pedido' })
      await h.esperar({ texto: 'Guardar archivo' }, 20000)
      await h.pausa(4500) // que se vaya el aviso «Pedido nuevo generado»
    },
    resaltar: 'pedido-certificado',
  },
  {
    guia: 'conectar-impresora', paso: 6, ruta: 'configuracion/ticket',
    resaltar: 'vista-previa-ticket',
  },
  {
    guia: 'conectar-mercado-pago', paso: 3, ruta: 'configuracion/cobro',
    resaltar: 'mp-conexion',
  },
  {
    guia: 'crear-usuarios', paso: 2, ruta: 'configuracion/usuarios',
    preparar: async h => {
      await h.clic({ texto: 'Nuevo usuario' })
      await h.escribir({ css: '[role="dialog"] input', n: 0 }, 'Micaela Romero')
      await h.escribir({ css: '[role="dialog"] input', n: 1 }, '38222333')
      const [cajero] = await (await getDb()).select<{ id: number }[]>(`SELECT id FROM roles WHERE nombre = 'Cajero'`)
      await h.escribir({ css: '[role="dialog"] select', n: 0 }, String(cajero.id))
    },
  },
  {
    guia: 'crear-premio', paso: 2, ruta: 'configuracion/fidelidad',
    preparar: async h => {
      await h.clic('crear-premio')
      const [corte] = await (await getDb()).select<{ id: number }[]>(`SELECT id FROM productos WHERE nombre = 'Brushing' AND tipo = 'servicio'`)
      await h.escribir({ css: '[data-ayuda="editor-premio"] select', n: 1 }, String(corte.id))
    },
    recorte: 'editor-premio', resaltar: 'tipo-premio',
  },
  {
    guia: 'devolver-venta', paso: 3, ruta: 'devoluciones',
    preparar: async h => {
      // Una venta de hoy, sin cliente, con 3 o más productos por unidad (no por kg).
      const [v] = await (await getDb()).select<{ numero: number }[]>(
        `SELECT v.numero FROM ventas_pos v WHERE v.dispositivo_uid = 'caja-centro-1' AND v.cliente_id IS NULL
           AND (SELECT COUNT(*) FROM items_venta_pos i JOIN productos p ON p.id = i.producto_id WHERE i.venta_id = v.id AND i.tipo_item = 'simple' AND p.unidad_medida = 'unidad') >= 3
           AND NOT EXISTS (SELECT 1 FROM items_venta_pos i JOIN productos p ON p.id = i.producto_id WHERE i.venta_id = v.id AND p.unidad_medida <> 'unidad')
         ORDER BY v.fecha DESC LIMIT 1`)
      if (!v) throw new Error('no hay una venta con 3 productos por unidad')
      await h.clic({ texto: 'Nueva devolución' })
      await h.escribir({ css: 'input[placeholder^="Número de venta"]' }, String(v.numero))
      await h.clic({ texto: 'Buscar' })
      // Devuelve solo el primero: los demás quedan sin marcar.
      const casillas = () => [...document.querySelectorAll<HTMLInputElement>('input[aria-label^="Devolver "]')]
      await h.esperar({ css: 'input[aria-label^="Devolver "]' })
      for (const [i, c] of casillas().entries()) if ((i === 0) !== c.checked) { c.click(); await h.quieto() }
      await h.escribir({ css: '[role="dialog"] select', n: 0 }, 'Producto defectuoso')
    },
  },
  {
    guia: 'entrar-dni-pin', paso: 1, ruta: 'punto-venta', usuario: 'cajero',
    preparar: async h => {
      useAuthGlobalStore.getState().bloquear()
      await h.pausa(300)
      await h.escribir({ css: 'input[inputmode="numeric"]', n: 0 }, USUARIOS.cajero.dni)
    },
    resaltar: 'dni-entrada',
  },
  {
    guia: 'facturar-empresa', paso: 4, ruta: 'clientes',
    preparar: async h => {
      await h.clic({ texto: 'Almacén Don Pedro SRL', rol: 'cualquiera' })
      await h.clic({ css: 'button[aria-expanded]', n: 0 }) // la compra de ayer, la primera del historial
      await h.clic({ texto: 'Emitir factura' })
    },
  },
  {
    guia: 'hacer-presupuesto', paso: 2, ruta: 'presupuestos',
    preparar: async h => {
      await h.clic({ texto: 'Nuevo presupuesto' })
      await h.escribir({ css: '[role="dialog"] input[aria-label="Cliente"]' }, 'Hernán')
      await h.clic({ texto: 'Hernán Cejas', en: '[role="listbox"]' })
      await h.escribir({ css: '[role="dialog"] input[placeholder^="Ej.:"]' }, 'Fiambres para el sábado')
      for (const p of ['Jamón cocido', 'Queso de máquina', 'Salame milán']) {
        await h.escribir({ css: '[role="dialog"] input[aria-label="Buscar producto"]' }, p.split(' ')[0])
        const opcion = [...document.querySelectorAll<HTMLElement>('[role="dialog"] [role="option"]')].find(b => b.innerText.includes(p))
        if (opcion) { opcion.click(); await h.quieto() }
      }
      await h.escribir({ css: '[role="dialog"] input[aria-label="Buscar producto"]' }, '')
    },
  },
  {
    guia: 'hacer-venta', paso: 2, ruta: 'punto-venta', usuario: 'cajero',
    preparar: async () => { await cargarVenta(['Yerba mate 1 kg', 'Queso cremoso', 'Gaseosa cola 2,25 L', 'Lavandina 1 L']) },
  },
  {
    guia: 'hacer-venta', paso: 6, ruta: 'punto-venta', usuario: 'cajero',
    preparar: async h => {
      await cargarVenta(['Yerba mate 1 kg', 'Queso cremoso', 'Gaseosa cola 2,25 L', 'Lavandina 1 L'])
      usePosStore.setState({ ultimoAgregado: null })
      await h.clic('boton-cobrar')
      await h.escribir({ css: '[role="dialog"] input', n: 0 }, '20000')
    },
  },
  {
    guia: 'importar-excel', paso: 4, ruta: 'inventario/importar',
    preparar: async h => {
      h.archivo('lista-proveedor.xlsx', planilla([
        ['Descripción', 'Código', 'Precio de lista', 'Costo', 'Cantidad'],
        ['Mermelada de durazno 454 g', '2900000000502', 2350, 1610, 18], ['Picadillo de carne 90 g', '2900000000519', 980, 640, 40],
        ['Pan rallado 500 g', '2900000000526', 1290, 860, 22], ['Polenta instantánea 500 g', '2900000000533', 1150, 760, 25],
        ['Arvejas en lata 300 g', '2900000000540', 890, 590, 30], ['Té en saquitos x25', '2900000000557', 1450, 980, 16],
      ]))
      await h.clic({ texto: 'Elegir el archivo' })
      if (!document.querySelector('select[aria-label^="Dato de la columna"]')) await h.clic({ texto: 'Elegir archivo' })
      await h.clic({ texto: 'Siguiente' })
      await h.esperar({ css: 'select[aria-label^="Dato de la columna"]' })
    },
  },
  {
    guia: 'importar-historial', paso: 2, ruta: 'configuracion/fidelidad',
    preparar: async h => {
      h.archivo('turnos-2025.xlsx', planilla([
        ['Fecha', 'Clienta', 'Celular', 'Servicio', 'Atendió', 'Total'],
        ['15/03/2025', 'Ana Belén Ríos', '11 5555-0101', 'corte', 'Carla', 9800], ['22/03/2025', 'Marina Costa', '11 5555-0102', 'Color raíz', 'Sofi', 24000],
        ['05/04/2025', 'Julieta Ferrer', '11 5555-0103', 'Corte + brushing', 'Carla', 15000], ['12/04/2025', 'Ana Belén Ríos', '11 5555-0101', 'Corte', 'Carla', 9800],
        ['19/04/2025', 'Paula Andrade', '11 5555-0104', 'Manicuria', 'Valen', 8000], ['26/04/2025', 'Florencia Vidal', '11 5555-0105', 'mechas', 'Carla', 32000],
      ]))
      await h.clic('importar-historial')
      await h.clic({ texto: 'Elegir archivos' })
      await h.clic({ texto: 'Siguiente' })
    },
  },
  {
    guia: 'imprimir-etiquetas', paso: 3, ruta: 'inventario/etiquetas',
    preparar: async h => {
      await useInventarioStore.getState().cargarProductos()
      await useEtiquetasStore.getState().guardarPrefs({ formato: 'a4_24', incluirPrecio: true })
      useEtiquetasStore.getState().pedirEtiquetas(['Yerba mate 1 kg', 'Café molido 250 g', 'Dulce de leche 400 g', 'Fernet 750 ml', 'Detergente 750 ml']
        .map(n => ({ productoId: idProducto(n)!, copias: 4 })), 'etiquetas')
      await h.ir('inventario/etiquetas')
      await h.clic({ texto: 'Elegir hoja' })
    },
  },
  {
    guia: 'listas-precio', paso: 1, ruta: 'inventario/precios',
    preparar: async h => {
      await h.clic({ texto: 'Listas' })
      await h.clic({ texto: 'Nueva lista' })
      await h.escribir({ css: '[role="dialog"] input', n: 0 }, 'Revendedores')
      await h.escribir({ css: '[role="dialog"] input', n: 1 }, '-8')
    },
  },
  {
    guia: 'mes-contador', paso: 2, ruta: 'documentos/contador',
  },
  {
    guia: 'nota-credito', paso: 1, ruta: 'documentos/emitidos',
    preparar: async h => { await abrirFactura(h) },
  },
  {
    guia: 'nota-credito', paso: 3, ruta: 'documentos/emitidos',
    preparar: async h => { await abrirFactura(h); await h.clic({ texto: 'Hacer nota de crédito', en: '[data-ayuda="hacer-nota-credito"]' }) },
  },
  {
    guia: 'orden-trabajo', paso: 2, ruta: 'ordenes-trabajo',
    preparar: async h => {
      await h.clic({ texto: 'Nueva orden' })
      await h.escribir({ css: 'input[aria-label="Cliente"]' }, 'Romina')
      await h.clic({ texto: 'Romina Salas', en: '[role="listbox"]' })
      await h.escribir({ css: 'input[aria-label="Buscar producto"]' }, 'Queso de m')
      await h.clic({ texto: 'Queso de máquina', en: '[role="listbox"]' })
      await h.escribir({ css: 'textarea' }, 'Fetear 2 kg bien finito para sándwiches; retira el viernes a la tarde')
    },
  },
  {
    guia: 'recibir-mercaderia', paso: 2, ruta: 'proveedores/ordenes',
    preparar: async h => { await h.clic({ texto: 'Retomar' }) },
  },
  {
    guia: 'reenviar-whatsapp', paso: 2, ruta: 'documentos/emitidos',
    preparar: async h => { await abrirFactura(h); await h.clic({ texto: 'Enviar por WhatsApp' }) },
  },
  {
    guia: 'turno-con-sena', paso: 2, ruta: 'agenda',
    preparar: async h => {
      await h.clic('nuevo-turno')
      await h.escribir({ css: '[data-ayuda="turno-cliente"] input' }, 'Marina')
      await h.clic({ texto: 'Marina Costa', en: '[role="listbox"]' })
      const [color] = await (await getDb()).select<{ id: number }[]>(`SELECT id FROM productos WHERE nombre = 'Color' AND tipo = 'servicio'`)
      await h.escribir('turno-servicio', String(color.id))
      const [carla] = await (await getDb()).select<{ id: number }[]>(`SELECT id FROM empleados WHERE nombre = 'Carla Medina'`)
      await h.escribir('turno-profesional', String(carla.id))
    },
  },
  {
    guia: 'usar-premio', paso: 2, ruta: 'punto-venta', usuario: 'cajero',
    preparar: async () => {
      await cargarVenta([])
      const c = await clientePorNombre('Paula Andrade')
      await usePosStore.getState().setCliente(c)
      const [corte] = await (await getDb()).select<{ id: number }[]>(`SELECT id FROM productos WHERE nombre = 'Corte' AND tipo = 'servicio'`)
      await usePosStore.getState().agregarProducto(corte.id, 'servicio')
      usePosStore.setState({ ultimoAgregado: null })
    },
    resaltar: 'fidelidad-cobro',
  },
  {
    guia: 'usar-inicio', paso: 1, ruta: 'dashboard',
  },
  {
    guia: 'vender-paquete', paso: 1, ruta: 'inventario/paquetes',
    preparar: async h => {
      await h.clic({ texto: 'Nuevo paquete' })
      const [esmaltado] = await (await getDb()).select<{ id: number }[]>(`SELECT id FROM productos WHERE nombre = 'Esmaltado semipermanente' AND tipo = 'servicio'`)
      await h.escribir({ css: '[role="dialog"] select[aria-label="Servicio"]' }, String(esmaltado.id))
      await h.escribir({ css: '[role="dialog"] select[aria-label^="Sesiones de"]' }, '4')
      await h.escribir({ css: '[role="dialog"] input', n: 0 }, 'Manos lindas x4')
    },
  },
  {
    guia: 'venta-en-espera', paso: 4, ruta: 'punto-venta', usuario: 'cajero',
    preparar: async () => { await cargarVenta(['Agua mineral 2 L', 'Lavandina 1 L']); usePosStore.setState({ ultimoAgregado: null }) },
    resaltar: 'ventas-en-espera',
  },
  {
    guia: 'ver-comisiones', paso: 3, ruta: 'reportes',
    preparar: async h => {
      // Como si Lucía hubiera puesto su contraseña recién (Reportes pide la «doble llave»).
      for (const m of ['reportes', 'reportes:todos']) marcarUsoProtegido(USUARIOS.duena.dni, m)
      await h.ir('dashboard')
      await h.ir('reportes')
      // La tarjeta «Turnos» y su «Ver».
      const tarjeta = [...document.querySelectorAll<HTMLElement>('main *')].reverse()
        .find(el => el.innerText.includes('Asistencia, ocupación') && el.querySelector('button'))
      if (!tarjeta) throw new Error('no está la tarjeta Turnos')
      tarjeta.querySelector('button')!.click()
      await h.quieto()
      await h.ver('comisiones-profesionales')
    },
    resaltar: 'comisiones-profesionales',
  },
]
