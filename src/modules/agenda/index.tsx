import { AgendaTurnos } from './turnos/AgendaTurnos'

// Agenda (39b): la de turnos, con 5 vistas (Día por profesional, Semana, Línea de tiempo, Mes y
// Lista). 39e: se ve siempre; sin profesionales, los turnos y las citas de antes (con su OT) van
// en la columna "Sin profesional" y se cargan con solo un título, como las citas de siempre.
const Agenda = () => <AgendaTurnos />

export default Agenda
