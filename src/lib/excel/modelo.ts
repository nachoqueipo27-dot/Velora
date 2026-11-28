import { save } from '@tauri-apps/plugin-dialog'
import { writeFile } from '@tauri-apps/plugin-fs'
import { armarLibro, type HojaNueva } from './leer'
import type { TipoImportacion } from './campos'

// Planilla modelo para importar (desde 3.4.0): las columnas recomendadas y dos filas de ejemplo.
// Los títulos son los que reconoce la importación (y los mismos que usa Exportar a Excel).

/** Guarda el .xlsx donde elija el usuario. false si canceló. */
export async function guardarXlsx(nombre: string, hojas: HojaNueva[]): Promise<boolean> {
  const ruta = await save({ defaultPath: nombre, filters: [{ name: 'Excel', extensions: ['xlsx'] }] })
  if (!ruta) return false
  await writeFile(ruta, armarLibro(hojas))
  return true
}

export const COLUMNAS_PRODUCTOS = (conCosto: boolean): HojaNueva['columnas'] => [
  { titulo: 'Nombre', ancho: 36 },
  { titulo: 'Código de barras', ancho: 16, formato: 'texto' },
  { titulo: 'SKU', ancho: 12, formato: 'texto' },
  { titulo: 'Categoría', ancho: 16 },
  { titulo: 'Precio', ancho: 14, formato: 'pesos' },
  ...(conCosto ? [{ titulo: 'Costo', ancho: 14, formato: 'pesos' as const }] : []),
  { titulo: 'Stock', ancho: 10, formato: 'cantidad' },
  { titulo: 'Stock mínimo', ancho: 13, formato: 'cantidad' },
  { titulo: 'Unidad', ancho: 11 },
  { titulo: 'Descripción', ancho: 30 },
]

export const COLUMNAS_CLIENTES: HojaNueva['columnas'] = [
  { titulo: 'Nombre', ancho: 30 }, { titulo: 'DNI o CUIT', ancho: 14, formato: 'texto' }, { titulo: 'Teléfono', ancho: 16, formato: 'texto' },
  { titulo: 'Email', ancho: 26 }, { titulo: 'Dirección', ancho: 30 }, { titulo: 'Categoría', ancho: 14 }, { titulo: 'Notas', ancho: 30 },
]

export const COLUMNAS_PROVEEDORES: HojaNueva['columnas'] = [
  { titulo: 'Nombre', ancho: 30 }, { titulo: 'Rubro', ancho: 16 }, { titulo: 'Contacto', ancho: 20 }, { titulo: 'Teléfono', ancho: 16, formato: 'texto' },
  { titulo: 'Email', ancho: 26 }, { titulo: 'Dirección', ancho: 30 }, { titulo: 'Plazo de pago', ancho: 13, formato: 'cantidad' }, { titulo: 'Notas', ancho: 30 },
]

export function descargarPlanillaModelo(tipo: TipoImportacion): Promise<boolean> {
  if (tipo === 'productos') {
    return guardarXlsx('planilla_modelo_productos.xlsx', [{
      nombre: 'Productos', columnas: COLUMNAS_PRODUCTOS(true),
      filas: [
        ['Yerba mate 1 kg', '7790070012340', 'YER-1', 'Almacén', 4200, 3100, 24, 6, 'Unidad', ''],
        ['Queso cremoso', '', 'QUE-CR', 'Fiambrería', 9800.5, 7200, 3.5, 1, 'Kilogramo', 'Por kilo, al corte'],
      ],
    }])
  }
  if (tipo === 'clientes') {
    return guardarXlsx('planilla_modelo_clientes.xlsx', [{
      nombre: 'Clientes', columnas: COLUMNAS_CLIENTES,
      filas: [
        ['María Gómez', '27123456789', '11 5555-1234', 'maria@ejemplo.com', 'Av. Siempreviva 742', 'General', ''],
        ['Taller El Tornillo', '30712345678', '11 4444-9876', '', 'Calle 12 N° 345', 'Mayorista', 'Paga a fin de mes'],
      ],
    }])
  }
  return guardarXlsx('planilla_modelo_proveedores.xlsx', [{
    nombre: 'Proveedores', columnas: COLUMNAS_PROVEEDORES,
    filas: [
      ['Distribuidora Norte', 'Almacén', 'Jorge', '11 4000-1111', 'pedidos@ejemplo.com', 'Ruta 8 km 40', 30, ''],
      ['Lácteos del Sur', 'Lácteos', 'Ana', '11 4000-2222', '', '', 0, 'Entrega martes y viernes'],
    ],
  }])
}
