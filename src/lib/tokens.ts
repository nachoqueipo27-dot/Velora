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

  transicion: {
    rapida: '120ms ease',
    normal: '150ms ease-out',
    media:  '200ms ease',
    slide:  '250ms ease-in-out',
    tema:   '300ms ease',
  },
}
