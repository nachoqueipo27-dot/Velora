import plugin from 'tailwindcss/plugin'

// Los colores salen de variables CSS (src/index.css): claro en :root, oscuro cálido en .dark.
const v = (nombre) => `rgb(var(--${nombre}) / <alpha-value>)`

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}',
  ],
  theme: {
    extend: {
      // Sistema visual del rediseño — valores en src/index.css y src/lib/tokens.ts (mantener sincronizado).
      fontFamily: {
        sans: ['Geist', 'system-ui', 'sans-serif'],
        mono: ['"Geist Mono"', 'ui-monospace', 'monospace'],
      },
      fontSize: {
        'cuerpo':   '13px',                                // texto general
        'etiqueta': ['11px', { letterSpacing: '0.08em' }], // etiquetas en mayúscula
        'seccion':  '14px',                                // títulos de sección
        'titulo':   '16px',                                // títulos de sección destacados
      },
      colors: {
        // Tokens (claro / oscuro según el tema, por variables CSS)
        'fondo':            v('fondo'),
        'superficie':       v('superficie'),
        'superficie-suave': v('superficie-suave'),
        'borde':            v('borde'),
        'borde-fuerte':     v('borde-fuerte'),
        // text-texto, text-texto-2, text-texto-3
        'texto': {
          DEFAULT: v('texto'),
          2:       v('texto-2'),
          3:       v('texto-3'),
        },
        // bg-acento, hover:bg-acento-hover, text-acento-texto, bg-acento-suave
        'acento': {
          DEFAULT: v('acento'),
          hover:   v('acento-hover'),
          texto:   v('acento-texto'),
          suave:   v('acento-suave'),
        },
        'ok':     { DEFAULT: v('ok'), suave: v('ok-suave') },
        'alerta': { DEFAULT: v('alerta'), suave: v('alerta-suave') },
        'error':  v('error'),
        'info':   v('info'),

        // Valores fijos del modo oscuro cálido, para las pantallas que todavía usan dark:… a mano.
        // Las pantallas con tokens no los necesitan (ya cambian solas con el tema).
        'oscuro': {
          fondo:      '#171613',
          superficie: '#201E1A',
          elevado:    '#2A2823',
          borde:      '#3A3731',
          texto:      '#F3F0EA',
          'texto-2':  '#BDB8AE',
          'texto-3':  '#8E897F',
        },

        // ALIAS VIEJOS → tokens nuevos (en uso en pantallas; no borrar hasta migrarlas)
        'aviso-fondo': v('acento-suave'),
        'aviso-texto': v('acento-texto'),
      },
      borderRadius: {
        // Tokens nuevos
        'control':  '10px',  // inputs, botones
        'tarjeta':  '14px',  // tarjetas chicas
        'panel':    '16px',  // paneles
        'pastilla': '999px', // pastillas
        // ALIAS VIEJOS → tokens nuevos (muy usados en pantallas)
        'input': '10px', // = control
        'card':  '14px', // = tarjeta
        'modal': '16px', // = panel
      },
      transitionDuration: {
        '120': '120ms',
        '150': '150ms',
        '200': '200ms',
        '250': '250ms',
        '300': '300ms',
      },
    },
  },
  plugins: [
    // Variant `light:` — se activa cuando el <html> tiene la clase `light`.
    // Necesario porque Tailwind solo provee `dark:` de fábrica con darkMode:'class'.
    plugin(function ({ addVariant }) {
      addVariant('light', '.light &')
    }),
  ],
}
