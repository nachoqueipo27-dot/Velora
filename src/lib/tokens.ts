// Sistema visual de Velora (rediseño: modo claro + acento terracota + Geist).
// Valores de referencia. En la app los colores viven como variables CSS en `src/index.css`
// (claro en :root, oscuro en .dark) y Tailwind los toma de ahí: si cambiás uno acá, cambialo
// también allá (y en docs/tokens.md). Este archivo sirve para lo que no pasa por CSS (PDF, SVG).

export const tokens = {
  // Colores del logo (desde 3.1.0): fijos, no cambian con el modo oscuro. Ver docs/marca/.
  marca: {
    terracota: '#D9572B', // fondo del ícono, la V sola
    crema:     '#FBF6F1', // la V sobre el ícono
  },

  // Modo claro — principal.
  colores: {
    fondo:           '#F7F5F1', // fondo general de la app
    superficie:      '#FFFFFF', // tarjetas, paneles
    superficieSuave: '#F2EFEA', // filas alternas, inputs deshabilitados
    borde:           '#E3E0D9', // bordes de tarjetas e inputs
    bordeFuerte:     '#D8D4CC', // separadores marcados

    texto:  '#1A1915', // texto principal
    texto2: '#55524B', // texto secundario
    texto3: '#6E6A62', // ayudas, etiquetas

    acento:      '#D9572B', // botón principal, activo en el menú
    acentoHover: '#C24A22', // hover del acento
    acentoTexto: '#8A3214', // texto sobre fondo acento suave
    acentoSuave: '#FBEAE3', // fondos de avisos y seleccionados

    ok:          '#2F7D4F', // cobrado, conectado
    okSuave:     '#E5F2EA',
    alerta:      '#9A5B0B', // stock bajo, pendientes
    alertaSuave: '#F8EDD8',
    error:       '#9E1F3C', // rechazado, faltante
    info:        '#24457A', // datos informativos
  },

  // Modo oscuro cálido (desde 2.0.0). Ok, alerta, error e info: mismos tonos que en claro.
  oscuro: {
    fondo:           '#171613',
    superficie:      '#201E1A',
    superficieSuave: '#2A2823',
    elevado:         '#2A2823', // = superficieSuave (nombre viejo)
    borde:           '#3A3731',
    bordeFuerte:     '#47433C',
    texto:           '#F3F0EA',
    texto2:          '#BDB8AE',
    texto3:          '#8E897F',
    acento:          '#D9572B',
    acentoHover:     '#E66A3F',
    acentoSuave:     '#3A2219',
    acentoTexto:     '#F2A88C',
    okSuave:         '#1B291E',
    alertaSuave:     '#2F2212',
  },

  radios: {
    control:  '10px',  // inputs, botones
    tarjeta:  '14px',  // tarjetas chicas
    panel:    '16px',  // paneles
    pastilla: '999px', // pastillas / badges
  },

  tipografia: {
    // Geist para texto; Geist Mono para montos, códigos de barras, números de venta y cantidades.
    sans: ['Geist', 'system-ui', 'sans-serif'],
    mono: ['Geist Mono', 'ui-monospace', 'monospace'],
    tamanos: {
      cuerpo:   '13px', // texto general
      etiqueta: '11px', // etiquetas en mayúscula (tracking 0.08em)
      seccion:  '14px', // títulos de sección
      titulo:   '16px', // títulos de sección destacados
    },
    pesos: {
      normal:   400,
      medio:    500,
      semibold: 600,
    },
  },

  // Agenda de turnos (39b, AgendaDia.dc.html): la paleta que se elige para cada servicio y cada
  // profesional (se guarda el id con el dato), el rayado de lo que no se puede reservar, el hueco
  // libre y los estados del turno. Fijos: los usan los estilos en línea de la grilla.
  agenda: {
    colores: [
      { id: 'azul',      punto: '#3E6FB0', fondo: '#EAF0F8', borde: '#C9D7EC', texto: '#2D5590' },
      { id: 'terracota', punto: '#D9572B', fondo: '#FBEAE3', borde: '#F1C9B8', texto: '#A8401C' },
      { id: 'verde',     punto: '#2F7D4F', fondo: '#E5F2EA', borde: '#C3E0CE', texto: '#1F5E39' },
      { id: 'violeta',   punto: '#8A5CB8', fondo: '#F1EAF7', borde: '#DCCBEA', texto: '#5E3A85' },
      { id: 'ocre',      punto: '#A8781F', fondo: '#F8F0E0', borde: '#E8D4A8', texto: '#7A5510' },
      { id: 'rosa',      punto: '#B0446B', fondo: '#F7E8EE', borde: '#E9C6D3', texto: '#842F4F' },
      { id: 'pizarra',   punto: '#5B6676', fondo: '#EEF0F3', borde: '#D3D8E0', texto: '#3F4856' },
    ],
    rayado: { a: '#ECE9E3', b: '#F6F4F0' },
    lineas: '#EFECE6',
    libre: { borde: '#E3B5A2', fondo: '#FFF8F5', texto: '#A8401C' },
    ahora: '#D9572B',
    hecho: { fondo: '#F7F6F3', borde: '#E6E2DA' },
    estados: {
      reservado:   { fondo: '#F2EFEA', texto: '#55524B' },
      confirmado:  { fondo: '#EAF0F8', texto: '#2D5590' },
      llego:       { fondo: '#E5F2EA', texto: '#1F5E39' },
      en_atencion: { fondo: '#FBEAE3', texto: '#A8401C' },
      cobrado:     { fondo: '#EFEDE8', texto: '#55524B' },
      no_vino:     { fondo: '#F8E6EA', texto: '#9E1F3C' },
      cancelado:   { fondo: '#F8E6EA', texto: '#9E1F3C' },
    },
  },

  // Plano del salón (53, PlanoSalon.dc.html): el color de cada lugar (barra, cocina, baños…).
  salon: {
    lugares: {
      barra:   { fondo: '#E3D3BE', borde: '#C9B293', texto: '#5A4330' },
      cocina:  { fondo: '#EDE6DC', borde: '#D2C7B8', texto: '#6E6A62' },
      caja:    { fondo: '#F1ECE5', borde: '#D2C7B8', texto: '#6E6A62' },
      banos:   { fondo: '#E6EEF6', borde: '#B9CCE0', texto: '#1F4E7A' },
      entrada: { fondo: 'transparent', borde: '#B8B2A7', texto: '#6E6A62', punteado: true },
      salida:  { fondo: '#EAF3EC', borde: '#7FB892', texto: '#1E6A3C', punteado: true },
      planta:  { fondo: '#E6EDE2', borde: '#BCCDB3', texto: '#4E6146' },
      pared:   { fondo: '#3A3832', borde: '#3A3832', texto: '#FBF6F1' },
      texto:   { fondo: 'transparent', borde: 'transparent', texto: '#3A3832' },
    } as Record<string, { fondo: string; borde: string; texto: string; punteado?: boolean }>,
    puntos: '#D9D1C5', // la cuadrícula del lienzo
    // 54 (QRMesas.dc.html): el estado de cada mesa en el plano.
    estados: {
      libre:   { fondo: '#FFFFFF', borde: '#CFC8BC', texto: '#1A1915', punto: '#B8B2A7' },
      abierta: { fondo: '#FBEDE6', borde: '#E9A27F', texto: '#1A1915', punto: '#D9572B' },
      cuenta:  { fondo: '#FFF3D6', borde: '#E0B04A', texto: '#5C3B00', punto: '#C08A12' },
      llama:   { fondo: '#FBE3DD', borde: '#C8361E', texto: '#8A2412', punto: '#C8361E' },
      // 55 (El salón): pagada online sin la venta registrada, y cerrada hasta que la limpian.
      pagada:  { fondo: '#EAF3EC', borde: '#7FB892', texto: '#1E6A3C', punto: '#1E7A46' },
      limpiar: { fondo: '#F1ECE5', borde: '#B8B2A7', texto: '#6E6A62', punto: '#8A857C' },
    },
  },

  // 58 (ComandasEnVivo.dc.html, Estaciones.dc.html): el cronómetro de cada etapa (a tiempo, amarillo
  // y rojo) y el color de cada estación (de esta PC: Cocina, Barra y los que toman las que se suman).
  cronometro: [
    { fondo: '#EAF3EC', texto: '#1E5A36', borde: '#BFD9C6', barra: '#7FB892' },
    { fondo: '#FFF3D6', texto: '#6B4600', borde: '#E0B04A', barra: '#E0B04A' },
    { fondo: '#C8361E', texto: '#FFFFFF', borde: '#C8361E', barra: '#C8361E' },
  ],
  estaciones: {
    cocina: '#D9572B',
    barra: '#1F4E7A',
    otras: ['#7A5A9C', '#2F7A6B', '#9C6A1F', '#3F6E9C', '#8A3F6B'],
  },

  // Vista previa de un mensaje de WhatsApp (42b, Ayuda → Soporte): los colores de WhatsApp, fijos.
  whatsapp: { fondo: '#ECE5DD', burbuja: '#DCF8C6', texto: '#1A1915' },

  transicion: {
    rapida: '120ms ease',
    normal: '150ms ease-out',
    media:  '200ms ease',
    slide:  '250ms ease-in-out',
    tema:   '300ms ease',
  },
}
