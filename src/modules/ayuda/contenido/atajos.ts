// Atajos de teclado (42b): solo los que existen de verdad (hooks/useAtajosGlobales.ts,
// lib/pantallaCompleta.ts, BotonRefrescar y el ? de Ayuda). La Agenda no tiene atajos propios.

export interface GrupoAtajos { titulo: string; atajos: { teclas: string; texto: string }[] }

export const ATAJOS: GrupoAtajos[] = [
  {
    titulo: 'En todo Velora',
    atajos: [
      { teclas: 'Ctrl K', texto: 'Buscar en todo Velora (también en la Ayuda)' },
      { teclas: 'F1', texto: 'Ayuda de esta pantalla' },
      { teclas: 'F2', texto: 'Ir al punto de venta' },
      { teclas: 'F4', texto: 'Cargar un gasto' },
      { teclas: 'F5', texto: 'Actualizar datos (también Ctrl R)' },
      { teclas: 'F12', texto: 'Pantalla completa (entrar y salir)' },
      { teclas: 'Ctrl L', texto: 'Bloquear la pantalla' },
      { teclas: 'Esc', texto: 'Cerrar o volver' },
    ],
  },
  {
    titulo: 'Punto de venta',
    atajos: [
      { teclas: 'F2', texto: 'Cobrar' },
      { teclas: 'F8', texto: 'Poner la venta en espera' },
    ],
  },
]
