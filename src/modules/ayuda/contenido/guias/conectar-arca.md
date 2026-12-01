---
id: conectar-arca
titulo: Conectar con ARCA
tema: arca
roles: dueno
minutos: 8
nueva: si
pantalla: configuracion
ruta: configuracion/facturacion
resumen: El certificado y el punto de venta, para facturar electrónicamente.
ojo: El certificado y su clave quedan guardados solo en esta PC, cifrados. No se mandan a ningún lado.
relacionadas: facturar-empresa, nota-credito
---

1. **Abrí Facturación.** Andá a Configuración → Vender y cobrar → Facturación ARCA y elegí la factura electrónica de ARCA. Se abre el asistente.
2. **CUIT y condición.** Poné el CUIT, la razón social, el domicilio comercial y si sos monotributista o responsable inscripto.
3. **Pedí el certificado.** En «Pedir certificado», tocá «Guardar archivo»: es el pedido que preparó Velora. Tocá «Abrir ARCA», entrá con tu clave fiscal y subí ese archivo donde te dice el asistente. [captura: el paso del pedido de certificado]
4. **Cargá el certificado.** ARCA te da un archivo .crt. Tocá «Cargar certificado» y elegilo.
5. **Autorizá el servicio.** En ARCA, asociá el certificado al servicio de facturación electrónica. El asistente te dice qué escribir.
6. **Elegí el punto de venta.** Creá en ARCA un punto de venta de tipo web services (por ejemplo, el 3) y elegilo en Velora.
7. **Probá y terminá.** Tocá «Probar la conexión». Si sale bien, tocá «Terminar».
