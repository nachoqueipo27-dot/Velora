# Tokens del rediseño — consulta rápida

Los colores son **variables CSS** en `src/index.css` (claro en `:root`, oscuro en `.dark`) y Tailwind
las usa (`bg-fondo` → `rgb(var(--fondo))`, admite opacidad: `bg-acento/30`). Así cada pantalla hecha
con tokens funciona en los dos temas sin escribir nada doble. Valores de referencia en `src/lib/tokens.ts`
(si cambiás uno, cambiá los tres: index.css, tokens.ts y este archivo).
Referencia visual: `docs/diseno/*.dc.html`.

## Marca (logo, fijos)

No cambian con el modo oscuro: el ícono es siempre el mismo. Están en `tokens.marca` (tokens.ts) y los usa
`src/components/marca/Logo.tsx`. Fuentes del logo: `docs/marca/` (referencia: `docs/diseno/Logo.dc.html`).

| Token | Valor | Uso |
|---|---|---|
| marca.terracota | `#D9572B` | fondo del ícono, la V sola |
| marca.crema | `#FBF6F1` | la V sobre el ícono |

## Colores (modo claro, principal)

| Token | Valor | Clase Tailwind | Uso |
|---|---|---|---|
| fondo | `#F7F5F1` | `bg-fondo` | fondo general de la app |
| superficie | `#FFFFFF` | `bg-superficie` | tarjetas, paneles |
| superficie-suave | `#F2EFEA` | `bg-superficie-suave` | filas alternas, inputs deshabilitados |
| borde | `#E3E0D9` | `border-borde` | bordes de tarjetas e inputs |
| borde-fuerte | `#D8D4CC` | `border-borde-fuerte` | separadores marcados |
| texto | `#1A1915` | `text-texto` | texto principal |
| texto-2 | `#55524B` | `text-texto-2` | texto secundario |
| texto-3 | `#6E6A62` | `text-texto-3` | ayudas, etiquetas |
| acento | `#D9572B` | `bg-acento` | botón principal, activo en el menú |
| acento-hover | `#C24A22` | `hover:bg-acento-hover` | hover del acento |
| acento-texto | `#8A3214` | `text-acento-texto` | texto sobre fondo acento suave |
| acento-suave | `#FBEAE3` | `bg-acento-suave` | fondos de avisos y seleccionados |
| ok / ok-suave | `#2F7D4F` / `#E5F2EA` | `text-ok` / `bg-ok-suave` | cobrado, conectado |
| alerta / alerta-suave | `#9A5B0B` / `#F8EDD8` | `text-alerta` / `bg-alerta-suave` | stock bajo, pendientes |
| error | `#9E1F3C` | `text-error` | rechazado, faltante |
| info | `#24457A` | `text-info` | datos informativos |

## Modo oscuro cálido (desde 2.0.0)

Las mismas clases cambian solas con el tema (clase `dark` en `<html>`):

| Token | Oscuro |
|---|---|
| fondo | `#171613` |
| superficie | `#201E1A` |
| superficie-suave | `#2A2823` |
| borde / borde-fuerte | `#3A3731` / `#47433C` |
| texto / texto-2 / texto-3 | `#F3F0EA` / `#BDB8AE` / `#8E897F` |
| acento / acento-hover | `#D9572B` / `#E66A3F` |
| acento-suave / acento-texto | `#3A2219` / `#F2A88C` |
| ok-suave / alerta-suave | `#1B291E` / `#2F2212` |
| ok, alerta, error, info | mismos tonos que en claro |

`oscuro-*` (`bg-oscuro-fondo`, etc.) quedan con estos valores fijos para las pantallas viejas que los usan con `dark:`.

## Radios

| Token | Valor | Clase | Uso |
|---|---|---|---|
| control | 10px | `rounded-control` | inputs, botones |
| tarjeta | 14px | `rounded-tarjeta` | tarjetas chicas |
| panel | 16px | `rounded-panel` | paneles |
| pastilla | 999px | `rounded-pastilla` | pastillas |

## Tipografía

- `font-sans` = **Geist** (texto). Es la fuente por defecto de toda la app.
- `font-mono` = **Geist Mono**: montos, códigos de barras, números de venta y cantidades.
- Las dos vienen empaquetadas (`@fontsource/geist`, `@fontsource/geist-mono`): no dependen de internet.

| Tamaño | Valor | Clase | Uso |
|---|---|---|---|
| cuerpo | 13px | `text-cuerpo` | texto general (también es el tamaño base del `body`) |
| etiqueta | 11px, tracking 0.08em | `text-etiqueta uppercase` | etiquetas en mayúscula |
| seccion | 14px | `text-seccion` | títulos de sección |
| titulo | 16px | `text-titulo` | títulos de sección destacados |

## Plano del salón (53, fijos)

En `tokens.salon.lugares` (src/lib/tokens.ts): el fondo, el borde y el texto de cada lugar del plano
(barra, cocina, caja, baños, entrada, salida, plantas, pared y texto), y `tokens.salon.puntos` para la
cuadrícula. Son los de `docs/diseno/PlanoSalon.dc.html` y no cambian con el modo oscuro.

Desde el 54, `tokens.salon.estados`: el fondo, el borde, el texto y el punto de cada mesa según su
estado (libre, abierta, pidió la cuenta, llama al mozo), los de `docs/diseno/QRMesas.dc.html`.
Desde el 55 suma `pagada` (verde: la mesa pagó todo desde el celular y falta registrar la venta) y
`limpiar` (gris: se cerró y falta limpiarla), con los verdes y grises de la paleta del plano. La mesa
que llama al mozo titila con `.animate-llama` (src/index.css; con "Reducir animaciones" no titila).

## Alias viejos (temporales)

Siguen funcionando para no tocar pantallas. Al migrar cada pantalla, reemplazalos por el token nuevo.

| Clase vieja | Apunta a | Valor |
|---|---|---|
| `rounded-input` | control | 10px (antes 8px) |
| `rounded-card` | tarjeta | 14px (antes 10px) |
| `rounded-modal` | panel | 16px (antes 14px) |
| `bg-aviso-fondo` | acento-suave | `#FBEAE3` |
| `text-aviso-texto` | acento-texto | `#8A3214` |
