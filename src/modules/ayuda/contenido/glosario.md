# En palabras simples

Cada palabra: "## Palabra", después "tema:" (caja, cobros, arca, turnos, stock, locales, documentos, general), "donde:" (dónde se ve en Velora), "modulos:" (opcional: solo se ve con alguno prendido) y el texto.

## CAE
tema: arca
donde: cada factura, abajo
El número que da ARCA para decir que una factura es válida. Sin CAE, la factura no vale.

## Punto de venta
tema: arca
donde: Configuración → Vender y cobrar → Facturación ARCA
El número que va adelante de cada factura (0003-…). En Velora cada caja tiene el suyo.

## Nota de crédito
tema: arca
donde: Documentos, Devoluciones
Un comprobante que anula o descuenta una factura ya hecha.

## Nota de débito
tema: arca
donde: Documentos → Emitidos
Un comprobante que suma un recargo a una factura ya hecha.

## Condición frente al IVA
tema: arca
donde: ficha del cliente
Si el cliente es consumidor final, monotributista o responsable inscripto. Define qué factura le corresponde.

## Factura A, B y C
tema: arca
donde: el punto de venta y Documentos
La A es de un responsable inscripto a otro (o a una empresa). La B, de un responsable inscripto a un consumidor final. La C la hacen los monotributistas a cualquiera.

## Monotributo
tema: arca
donde: Reportes → Facturación ARCA
El régimen simple de impuestos: pagás una cuota fija por mes según cuánto facturás. Velora te avisa si te acercás al tope de tu categoría.

## Certificado
tema: arca
donde: Configuración → Vender y cobrar → Facturación ARCA
El archivo que te da ARCA para que Velora pueda facturar a tu nombre. Queda guardado solo en esta PC.

## Cola de ARCA
tema: arca
donde: Documentos, Inicio
Las facturas que esperan para salir porque no había internet o ARCA no respondía. Se mandan solas cuando vuelve la conexión.

## Libro IVA
tema: arca
donde: Documentos → Para el contador
La lista de todo lo que facturaste y compraste en el mes, en el formato que pide ARCA. Es para el contador.

## Arqueo
tema: caja
donde: Caja
Contar la plata que hay en el cajón y compararla con lo que dice Velora.

## Cierre ciego
tema: caja
donde: Caja → Cerrar
El cajero cuenta sin ver cuánto debería haber. Así el control es más justo.

## Fondo
tema: caja
donde: Caja → Abrir caja y Cierre de caja
La plata con la que arranca la caja para dar vuelto. Al cerrar, decidís cuánto queda para mañana.

## Venta en espera
tema: caja
donde: Punto de venta
Una venta a medias que guardás para atender a otro cliente y retomarla después.

## Saldo a favor
tema: caja
donde: ficha del cliente, Devoluciones
Plata que el cliente tiene a su favor en el comercio y usa en su próxima compra.

## Cuenta corriente
tema: caja
donde: ficha del cliente, Finanzas
Lo que el cliente te debe por compras que se llevó sin pagar.

## Alias
tema: cobros
donde: Configuración → Vender y cobrar → Formas de cobro
El nombre fácil de tu cuenta para que te transfieran (por ejemplo, lucia.peluqueria). Velora lo usa para ver si entró la transferencia.

## Transferencia a otro banco
tema: cobros
donde: Configuración → Vender y cobrar → Formas de cobro
Una segunda cuenta para que te transfieran, de un banco al que Velora no se conecta. Velora le muestra el alias y el CBU al cliente y el cajero confirma que entró mirando la app del banco.

## QR
tema: cobros
donde: Punto de venta
El cuadradito que el cliente escanea con el celular para pagar. Velora confirma el pago sola.

## Seña
tema: turnos
donde: Agenda → Nuevo turno
modulos: agenda
Una parte del precio que el cliente paga antes para reservar el turno.

## Comisión
tema: turnos
donde: Reportes → Turnos
modulos: agenda
Lo que gana cada profesional por los servicios que hizo.

## Paquete de sesiones
tema: turnos
donde: Productos y precios → Paquetes
modulos: agenda
Varias sesiones de un servicio que el cliente compra juntas, más baratas. Se descuentan una por turno.

## Hueco libre
tema: turnos
donde: Agenda
modulos: agenda
Un horario sin turnos en el que el profesional trabaja. Tocalo para cargar un turno.

## Stock mínimo
tema: stock
donde: ficha del producto
modulos: stock
La cantidad debajo de la cual el producto aparece como crítico y Velora te avisa que hay que pedir.

## Conjunto
tema: stock
donde: Productos y precios → Conjuntos
modulos: stock
Un producto armado con otros (por ejemplo, un combo). No tiene stock propio: se descuentan sus partes.

## Remito
tema: stock
donde: Proveedores, Documentos
El papel que acompaña la mercadería: dice qué se entregó, sin precios de factura.

## Orden de compra
tema: stock
donde: Proveedores
modulos: prov
El pedido que le hacés a un proveedor. Cuando llega la mercadería, se recibe contra esa orden.

## Sincronizar
tema: locales
donde: arriba, el ícono de la nube
Que todas las PC tengan los mismos datos. Velora lo hace sola cada pocos segundos.

## Transferencia entre locales
tema: locales
donde: Productos y precios → Todos los locales
modulos: stock
Mandar mercadería de un local a otro sin venderla.

## Orden de trabajo
tema: general
donde: Órdenes de trabajo
modulos: ot
Un trabajo para un cliente (un arreglo, un pedido especial) que avanza por estados hasta que se entrega.

## Presupuesto
tema: general
donde: Presupuestos, Documentos
modulos: pres
Lo que le cotizás a un cliente antes de hacer el trabajo. Cuando lo aprueba, pasa a orden.

## PIN
tema: general
donde: la pantalla de entrada
Tu número secreto de 4 a 6 cifras para entrar a Velora y autorizar.

## SKU
tema: stock
donde: ficha del producto, el buscador
Un código propio del comercio para cada producto, para encontrarlo rápido aunque no tenga código de barras.

## Ritmo
tema: turnos
donde: Clientes, la ficha de la clienta (Fidelidad)
modulos: fide
Cada cuánto viene una clienta: lo que suele tardar entre una visita y otra (mirando sus últimas 12). Con eso Velora sabe si viene a su ritmo, si se está atrasando (en riesgo) o si no volvió (perdida).

## Tarjeta de sellos
tema: turnos
donde: Configuración → Clientes y turnos → Fidelidad, el cobro
modulos: fide
Cada vez que la clienta se hace ese servicio suma un sello; al completar la tarjeta, el siguiente tiene premio (por ejemplo, el corte gratis).

## Lista de precios
tema: stock
donde: Productos y precios → Precios → Listas, y la venta
modulos: listas
Otros precios para el mismo producto (por ejemplo Mayorista, 15 % menos). Minorista es el precio de siempre.
