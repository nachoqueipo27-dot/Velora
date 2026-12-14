export type OnboardingPaso = 1 | 2 | 3 | 4

export interface Subfuncion {
  id: string
  label: string
}

export interface FuncionDisponible {
  id: string
  label: string
  subfunciones: Subfuncion[]
}

export const FUNCIONES_DISPONIBLES: FuncionDisponible[] = [
  {
    id: 'clientes',
    label: 'Clientes',
    subfunciones: [
      { id: 'clientes.historial', label: 'Historial de OTs' },
      { id: 'clientes.log', label: 'Log de comunicaciones' },
    ],
  },
  {
    id: 'empleados',
    label: 'Empleados',
    subfunciones: [
      { id: 'empleados.historial', label: 'Historial de OTs asignadas' },
      { id: 'empleados.metricas', label: 'Métricas de rendimiento' },
      { id: 'empleados.horario', label: 'Control horario' },
      { id: 'empleados.ausencias', label: 'Faltas y vacaciones' },
    ],
  },
  {
    id: 'inventario',
    label: 'Inventario',
    subfunciones: [
      { id: 'inventario.simples', label: 'Productos simples' },
      { id: 'inventario.conjuntos', label: 'Conjuntos de productos' },
      { id: 'inventario.rotacion', label: 'Reporte de rotación' },
      { id: 'inventario.rentabilidad', label: 'Informe de rentabilidad' },
    ],
  },
  {
    id: 'proveedores',
    label: 'Proveedores y Compras',
    subfunciones: [
      { id: 'proveedores.registro', label: 'Registro de proveedores' },
      { id: 'proveedores.ordenes', label: 'Órdenes de compra' },
      { id: 'proveedores.recepcion', label: 'Recepción de mercadería' },
    ],
  },
  {
    id: 'lista-precios',
    label: 'Lista de Precios',
    subfunciones: [
      { id: 'lista-precios.actualizacion', label: 'Actualización por porcentaje' },
      { id: 'lista-precios.historial', label: 'Historial de listas' },
    ],
  },
  {
    id: 'presupuestos',
    label: 'Presupuestos',
    subfunciones: [],
  },
  {
    id: 'ordenes-trabajo',
    label: 'Órdenes de Trabajo',
    subfunciones: [
      { id: 'ot.recurrentes', label: 'OTs Recurrentes' },
      { id: 'ot.plantillas', label: 'Plantillas de OTs' },
      { id: 'ot.duplicar', label: 'Duplicar OT' },
      { id: 'ot.garantias', label: 'Gestión de Garantías' },
    ],
  },
  {
    id: 'agenda',
    label: 'Agenda',
    subfunciones: [],
  },
  {
    id: 'punto-venta',
    label: 'Punto de Venta',
    subfunciones: [],
  },
  {
    id: 'caja-diaria',
    label: 'Caja Diaria',
    subfunciones: [
      { id: 'caja.gastos', label: 'Gastos operativos' },
      { id: 'caja.cierre-mes', label: 'Cierre de mes' },
    ],
  },
  {
    id: 'devoluciones',
    label: 'Gestión de Devoluciones',
    subfunciones: [],
  },
  {
    id: 'documentos',
    label: 'Documentos',
    subfunciones: [
      { id: 'pdfs.presupuesto', label: 'Presupuesto' },
      { id: 'pdfs.remito', label: 'Remito' },
      { id: 'pdfs.recibo', label: 'Recibo de pago' },
    ],
  },
  {
    id: 'codigos-barras',
    label: 'Códigos de Barras',
    subfunciones: [],
  },
  // 53: restaurantes, bares y cafeterías (Configuración → Gastronomía). Viene apagada.
  {
    id: 'gastronomia',
    label: 'Gastronomía',
    subfunciones: [],
  },
]

/** Funciones que vienen apagadas: no entran en "todas" (ni en el valor por defecto). */
export const APAGADAS_DE_FABRICA = new Set(['gastronomia'])

/** ¿Está prendida? Las apagadas de fábrica solo si se eligieron (null = el valor por defecto). */
export const funcionPrendida = (habilitadas: string[] | null | undefined, id: string): boolean =>
  habilitadas ? habilitadas.includes(id) : !APAGADAS_DE_FABRICA.has(id)

/** "Activar todas": las de siempre, y las apagadas de fábrica que ya estaban prendidas. */
export const activarTodas = (actuales: string[]): string[] => [...TODOS_LOS_IDS, ...actuales.filter(id => APAGADAS_DE_FABRICA.has(id))]

// Todos los ids (módulos + subfunciones) — usado para "Activar todas" y default. Sin las que vienen
// apagadas (Gastronomía).
export const TODOS_LOS_IDS: string[] = FUNCIONES_DISPONIBLES.filter(f => !APAGADAS_DE_FABRICA.has(f.id)).flatMap(f => [
  f.id,
  ...f.subfunciones.map(s => s.id),
])

// Props compartidas por cada paso del onboarding.
export interface PasoProps {
  onNext: () => void
  onBack?: () => void
}

/** Qué hace cada módulo (la línea de ayuda de Funciones y del paso de funciones del onboarding). */
export const DESCRIPCION_FUNCION: Record<string, string> = {
  'clientes': 'Fichas de clientes con deudas, saldo a favor e historial de compras.',
  'empleados': 'El equipo, sus horarios, horas extra y ausencias.',
  'inventario': 'Productos, stock, códigos, etiquetas y lotes.',
  'proveedores': 'Proveedores, órdenes de compra y recepción de mercadería.',
  'lista-precios': 'Cambiar precios uno por uno o por porcentaje, con historial.',
  'presupuestos': 'Armar, enviar y aprobar presupuestos.',
  'ordenes-trabajo': 'Reparaciones, instalaciones o servicios con su seguimiento.',
  'agenda': 'Citas y turnos con clientes, por día, semana o mes.',
  'punto-venta': 'Vender en el mostrador escaneando o buscando productos.',
  'caja-diaria': 'Cobros, gastos y cierre de la caja de cada día.',
  'devoluciones': 'Devoluciones y cambios de productos, con su plata y su stock.',
  'documentos': 'Ver y mandar los documentos emitidos, su diseño y lo del contador.',
  'codigos-barras': 'Usar lector de códigos para vender, recibir y cargar stock.',
  'gastronomia': 'Para restaurantes, bares y cafeterías: el plano del salón con sus mesas y su QR, los mozos y las opciones de los platos (punto, guarnición, agregados). Viene apagada.',
}
