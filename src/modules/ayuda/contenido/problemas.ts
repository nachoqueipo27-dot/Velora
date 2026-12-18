import type { Problema } from '../../../lib/ayuda/buscar'

// "Algo no anda" (42b): cada problema con sus chequeos, de a uno. Las pruebas (`prueba`) llaman a
// funciones reales de Velora (modules/ayuda/Problemas.tsx). Un chequeo sin prueba va sin botón.

export type IdPrueba = 'ticket' | 'impresora' | 'transferencia' | 'cola-arca' | 'ficha-cliente' | 'sincronizar' | 'dispositivos' | 'lector'

export interface Chequeo { titulo: string; texto: string; prueba?: IdPrueba; boton?: string }
export interface ProblemaAyuda extends Problema { opcion: string; chequeos: Chequeo[] }

export const PROBLEMAS: ProblemaAyuda[] = [
  {
    id: 'impresora', titulo: 'La impresora no imprime', opcion: 'La impresora no imprime',
    resumen: 'Ticket en blanco, no sale nada o sale cortado.', palabras: 'ticket ticketera térmica papel blanco imprimir',
    chequeos: [
      { titulo: '¿Está prendida y con papel?', texto: 'La luz verde tiene que estar fija. Si titila, abrí la tapa y fijate el rollo.' },
      { titulo: '¿El papel está del lado correcto?', texto: 'El papel térmico se imprime de un solo lado. Si sale en blanco, dale vuelta al rollo.', prueba: 'ticket', boton: 'Imprimir ticket de prueba' },
      { titulo: 'Velora busca la impresora', texto: 'Revisa que Windows la vea y que sea la elegida en Configuración → Ticket e impresora.', prueba: 'impresora', boton: 'Buscar la impresora' },
      { titulo: 'Apagala y prendela', texto: 'Si quedaron tickets trabados, apagá la impresora 10 segundos. Si sigue igual, reiniciá la PC. No se pierde ninguna venta.' },
    ],
  },
  {
    id: 'transferencia', titulo: 'No llega la transferencia', opcion: 'No llega la transferencia',
    resumen: 'El cliente dice que transfirió y Velora no lo ve.', palabras: 'alias mercado pago banco cobro pago transferí',
    chequeos: [
      { titulo: '¿Pasaron más de 5 minutos?', texto: 'A veces el banco tarda en avisar.' },
      { titulo: 'Velora revisa Mercado Pago', texto: 'Busca las transferencias que entraron en la última hora.', prueba: 'transferencia', boton: 'Buscar ahora' },
      { titulo: '¿El cliente mandó al alias correcto?', texto: 'Mostrale el alias de la pantalla de cobro o de la pantalla externa.' },
    ],
  },
  {
    id: 'arca', titulo: 'ARCA rechazó la factura', opcion: 'ARCA rechazó la factura',
    resumen: 'Una factura o nota de crédito quedó rechazada o en cola.', palabras: 'factura rechazada cae nota credito cola afip error',
    chequeos: [
      { titulo: 'Leer el motivo', texto: 'Está en el comprobante, en Documentos → Emitidos (filtro «En cola de ARCA»).', prueba: 'cola-arca', boton: 'Ver la cola de ARCA' },
      { titulo: 'Completar el dato del cliente', texto: 'Muchas veces falta la condición frente al IVA o el CUIT en la ficha del cliente.', prueba: 'ficha-cliente', boton: 'Abrir la ficha' },
      { titulo: 'Reintentar la factura', texto: 'En el comprobante, tocá «Reintentar». Velora la vuelve a mandar con el mismo número.' },
    ],
  },
  {
    id: 'sync', titulo: 'Una PC no sincroniza', opcion: 'Una PC no sincroniza',
    resumen: 'Los datos no aparecen en la otra caja o en el otro local.', palabras: 'sincronizar nube local caja datos otra computadora',
    chequeos: [
      { titulo: '¿Tiene internet esa PC?', texto: 'Mirá el ícono de la nube, arriba a la derecha.' },
      { titulo: 'Forzar la sincronización', texto: 'Velora manda y trae todo lo pendiente.', prueba: 'sincronizar', boton: 'Sincronizar ahora' },
      { titulo: '¿La licencia de esa PC está activa?', texto: 'Revisalo en Configuración → Locales y computadoras.', prueba: 'dispositivos', boton: 'Abrir Locales y computadoras' },
    ],
  },
  {
    id: 'lector', titulo: 'El lector de códigos no lee', opcion: 'El lector de códigos no lee',
    resumen: 'Escaneás y no pasa nada, o aparece otro producto.', palabras: 'escaner escáner lector código barras pistola',
    chequeos: [
      { titulo: '¿Está conectado?', texto: 'Al enchufarlo hace un pitido.' },
      { titulo: 'Probar el lector', texto: 'Escaneá cualquier código en el cuadro de prueba. Si no lo toma, abrí «Registro del lector» y copialo para mandarlo a soporte.', prueba: 'lector', boton: 'Abrir prueba' },
      { titulo: 'Revisar las opciones del lector', texto: 'Están en Configuración → Mi negocio → Pantalla y sonido. Si el código queda escrito en el buscador en vez de sumarse (lector lento o PC vieja), prendé «Lector o PC lenta».' },
    ],
  },
  {
    id: 'pedidos-catalogo', modulos: ['tienda', 'mayor'], titulo: 'No me llegan los pedidos del catálogo', opcion: 'No me llegan los pedidos del catálogo',
    resumen: 'Un cliente dice que pidió y el pedido no aparece en Velora.', palabras: 'pedido online catálogo carrito mayorista whatsapp no llega aviso',
    chequeos: [
      { titulo: '¿El catálogo está activo?', texto: 'En Configuración → Online → Tienda online, el interruptor de arriba tiene que estar prendido (o el de Catálogo mayorista, si el pedido es de un comercio).' },
      { titulo: '¿Esta PC tiene internet?', texto: 'Velora trae los pedidos cada minuto mientras está abierta. Mirá el ícono de la nube, arriba a la derecha.' },
      { titulo: 'Abrí los pedidos', texto: 'Al entrar a Tienda online (o Pedidos online, en gastronomía) desde el menú, Velora los busca en el momento. Si hay un problema, lo ves en una franja arriba de la lista.' },
      { titulo: '¿El cliente terminó de pagar?', texto: 'Los pedidos con Mercado Pago llegan cuando el pago se aprueba. Si el cliente cerró la página antes de pagar, el pedido no entra.' },
    ],
  },
  {
    id: 'sonido-mesas', modulos: ['carta'], titulo: 'No suenan los pedidos de las mesas', opcion: 'No suenan los pedidos de las mesas',
    resumen: 'Una mesa pidió o llamó al mozo desde el QR y Velora no sonó.', palabras: 'mesa qr carta ronda mozo llamar sonido timbre salón cocina comanda',
    chequeos: [
      { titulo: '¿La carta online está activa?', texto: 'En Configuración → Gastronomía → Carta QR, «Publicar» tiene que estar prendido. Con la carta apagada, las mesas no pueden pedir.' },
      { titulo: '¿Está prendido «Salón con mesas»?', texto: 'En Configuración → Gastronomía → General. Sin ese modo, Velora no trae lo de las mesas.' },
      { titulo: '¿Esta PC tiene internet?', texto: 'Velora trae lo de las mesas al instante y, por las dudas, cada minuto (cada 20 segundos con El salón o Comandas en vivo abiertos). Mirá el ícono de la nube, arriba a la derecha.' },
      { titulo: '¿Se escucha la PC?', texto: 'Subí el volumen de Windows y de los parlantes, y fijate que no estén en silencio. Es el mismo sonido de los pedidos online.' },
      { titulo: 'Abrí El salón', texto: 'Al entrar a Salón desde el menú, Velora busca lo nuevo en el momento. Si hay un problema para traerlo, lo dice arriba del plano.' },
    ],
  },
]
