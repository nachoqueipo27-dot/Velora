# Mapa: qué comparte cada local (prompt 46 · Fase 0)

Cada **dispositivo** tiene siempre lo suyo: su caja, su cierre y sus ventas del día (alcance
`dispositivo`, como desde 3.8.0). Lo que se elige es qué comparte un **local** con los demás. Las
cajas de un mismo local comparten todo: la configuración es por local, no por PC.

## Cómo se separa (regla general)

Se sigue el precedente de los turnos (39d): **todo sigue viajando a todas las PCs y cada consulta
filtra por local**. No se copia ni se borra ninguna fila al cambiar lo que se comparte, así que ir
y volver no duplica ni pierde nada (prueba 4).

- `locales_compartir (local_ref, modulo, compartido)`, alcance `licencia`, clave natural
  `(local_ref, modulo)`. Sin fila vale el valor por defecto del módulo, que es **como funciona hoy**.
  (La columna se llama `local_ref` porque `local_id` es de la sincronización y no viaja.)
- `lib/compartir.ts` → `filtroModulo(modulo, alias, pantalla?)`: la condición SQL de las filas que
  ve el local que se mira. El dueño con "Todos los locales" ve todo (`1`). Con 1 PC, `1`.
- Cada fila dice de qué local es con `local_origen` (ya existía en OT, presupuestos, turnos y
  tareas; se suma a `clientes`).

## Módulo → tablas → cómo se separa

| Módulo | Tablas | Por defecto (hoy) | Se puede separar | Cómo |
|---|---|---|---|---|
| Productos y precios | categorias, productos, productos_codigos, conjunto_componentes, historial_precios, listas_precio, precios_lista, listas_precios_snapshot, promociones, cupones | Compartido | **No: siempre compartido** | Ver choques 1 y 2 |
| Inventario y stock | movimientos_stock (dispositivo, con `local_id`), stock_locales (en cada PC), traspasos_stock, ingresos_stock, lotes | **Separado** (37: cada local cuenta el suyo) | Sí | Los movimientos ya tienen su local. "Compartido" = el stock de un local es la suma de los movimientos de **todos los locales que comparten stock** (un pozo común). No se copia nada: solo cambia la cuenta. |
| Clientes y fidelidad | clientes (+ fichas_tecnicas, consentimientos, fotos_cliente, log_comunicaciones, saldo_clientes, por_cobrar, cobros_deuda, fidelidad_* que cuelgan del cliente) | Compartido | Sí | `clientes.local_origen`: NULL = del grupo que comparte; un local separado sella los clientes que crea con su local. Un local separado ve los suyos **y los que ya atendió** (ventas, turnos, OT o presupuestos en ese local). Lo demás cuelga del cliente y lo sigue. |
| Turnos y agenda | citas, cita_servicios, senas_turno, lista_espera, agenda_bloqueos (recursos_agenda, paquetes, agenda_descansos quedan de la licencia) | **Separado** (39d: cada local ve sus turnos) | Sí | `citas.local_origen` (ya existe). "Compartido" = la agenda muestra los turnos de todos los locales que comparten. |
| Presupuestos | presupuestos, items_presupuesto | Compartido | Sí | `presupuestos.local_origen` (ya existe, 39). Separado = el listado muestra los de su local. |
| Órdenes de trabajo | ordenes_trabajo, ot_notas, ot_etiquetas, garantias | Compartido | Sí | `ordenes_trabajo.local_origen` (ya existe, 39). Las garantías siguen a su OT. |
| Tareas | tareas | **Separado** (45: cada local las suyas) | Sí | `tareas.local_origen` (ya existe). "Compartido" = una lista para los locales que comparten. |
| Proveedores y recepción | proveedores, ordenes_compra, items_orden_compra, recepciones, por_pagar, pagos_proveedor | Compartido | **No: siempre compartido** | Ver choque 3 |
| Empleados y usuarios | empleados, roles, permisos, permisos_accion, horarios_fijos, asignacion_turnos, ausencias, horas_extras (+ usuarios de velora_master) | Compartido | **No: siempre compartido** | Ver choque 4 |

Filas sin local (cargadas con 1 PC o antes de multi-local): en OT, presupuestos, turnos y tareas
**se ven en todos los locales** (como desde 39). En clientes, NULL es "del grupo que comparte": un
local independiente nuevo no ve los clientes de los demás.

## Choques

1. **Claves naturales que dejarían de ser únicas.** `productos_codigos.codigo`, `categorias.nombre` y
   `cupones.codigo` son claves naturales de la sincronización: si llega una fila con otro uid y el
   mismo código, se adopta la que ya existe. Con dos catálogos separados, el mismo código de barras
   en los dos se fundiría en uno solo al sincronizar (un local terminaría vendiendo el producto del
   otro). Para separar catálogos habría que cambiar esas claves (código + local) en todas las PCs a
   la vez, y las PCs con versiones viejas seguirían fundiéndolos. **Productos y precios queda
   siempre compartido.**
2. **Referencias cruzadas desde productos.** El stock (por local desde 37), las ventas, las
   recepciones, los servicios de la agenda, los paquetes, las recetas (conjuntos) y las listas de
   precios apuntan al producto. Separar el catálogo con copias partiría la historia (ventas viejas
   apuntando al original, ventas nuevas a la copia) y el stock de cada local. Mismo motivo.
3. **Proveedores.** "Qué pedir" sale del catálogo compartido y del último proveedor de cada
   producto; las cuentas a pagar y los pagos son de Finanzas, con su propio local (3.9.0,
   `local_gasto`). Separar proveedores con el catálogo compartido mezclaría pedidos de un local con
   proveedores que el otro no ve. **Siempre compartido.**
4. **Empleados y usuarios.** El DNI y el PIN son de la licencia (`usuarios_master` viaja a todas las
   PCs y el servidor verifica el PIN del dueño con esa tabla); el dueño tiene que poder entrar en
   todas. Roles y permisos son claves naturales. Lo que ve cada empleado ya está limitado a su local
   (alcance de 3.9.0). **Siempre compartido.**
5. **Una venta de un local separado que apunta a un cliente compartido.** No se rompe: la fila del
   cliente sigue existiendo en todas las PCs (solo se filtra en las listas). Por eso un local que se
   separa sigue viendo los clientes que ya atendió, con su historia, su saldo y sus deudas intactos:
   no se copian (una copia dejaría el saldo, las deudas y la ficha en el original).
6. **Stock de cada local (37, `stock_locales`).** `stock_locales` sigue guardando lo de cada local.
   La caché `productos.stock` de cada PC pasa a ser la suma de los locales que comparten stock con el
   suyo (o solo el suyo). Al cambiar lo que se comparte se rehace la caché; los movimientos no se
   tocan. Un ajuste ("queda en 10") deja en 10 el stock común. Los traspasos entre dos locales que
   comparten stock no cambian el total.
7. **Juntar al volver a compartir.** Como no se copian filas, al volver a compartir no hay nada que
   fundir: lo que el local cargó mientras estaba separado pasa a verse en los demás. Si en ese
   tiempo los dos locales cargaron al mismo cliente, quedan las dos fichas: el resumen previo
   avisa cuántos clientes tienen el mismo documento o teléfono para revisarlos.

## PCs con versiones viejas

Una PC con una versión anterior a la 46 no conoce `locales_compartir` ni `clientes.local_origen`
(la sincronización descarta tablas y columnas que no conoce): ve todo como antes, sin filtrar.
Conviene que todas las PCs de la licencia tengan la misma versión antes de separar módulos.
