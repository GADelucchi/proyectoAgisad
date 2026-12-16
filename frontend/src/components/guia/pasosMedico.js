/**
 * Recorrido de primera vez del panel profesional.
 * - target: valor de data-guia del elemento a resaltar (sin target: tarjeta centrada).
 * - tab: pestaña del panel que se abre antes de mostrar el paso.
 * - soloConTurnos: se saltea si el plan no incluye turnos.
 * - fijo: el elemento no se mueve con el scroll (ej. la barra de arriba).
 * Los nombres entre comillas son los que se ven en pantalla.
 */
export const PASOS_MEDICO = [
  {
    id: 'bienvenida',
    titulo: '¡Te damos la bienvenida a Agisad!',
    texto: 'En un minuto te mostramos dónde está cada cosa y qué conviene configurar primero. Podés salir cuando quieras y volver a verlo con "Ver recorrido".',
  },
  {
    id: 'pestanas',
    target: 'pestanas',
    titulo: 'Tu panel',
    texto: 'Todo se organiza en estas pestañas: Agenda (por día, semana o mes), Recetas, Configuración, Pacientes, Historial y Reportes.',
  },
  {
    id: 'consultorios',
    tab: 'configuracion',
    target: 'consultorios',
    soloConTurnos: true,
    titulo: 'Paso 1: tu consultorio y tus horarios',
    texto: 'Tocá "Agregar consultorio": presencial o virtual, los días y el horario en que atendés. Sin un consultorio no aparecés en el buscador ni tu link muestra turnos.',
  },
  {
    id: 'tipos-turno',
    tab: 'configuracion',
    target: 'tipos-turno',
    soloConTurnos: true,
    titulo: 'Paso 2: duración y tipos de turno',
    texto: 'Ya vienen "Seguimiento" (30 min) y "Primera vez" (60 min). Cambiá la duración, sumá otros con "Agregar tipo" y tocá "Guardar configuracion".',
  },
  {
    id: 'link-reservas',
    tab: 'configuracion',
    target: 'link-reservas',
    soloConTurnos: true,
    titulo: 'Paso 3: tu link de reservas',
    texto: 'Copialo y compartilo por WhatsApp, Instagram o tu web. Tus pacientes sacan turno sin crearse una cuenta: lo confirman con un código que les llega por mail.',
  },
  {
    id: 'notificaciones',
    tab: 'configuracion',
    target: 'notificaciones',
    titulo: 'Paso 4: cómo te llegan los avisos',
    texto: 'Para cada aviso elegís si te llega a la campanita, al mail o a los dos. De entrada están todos prendidos.',
  },
  {
    id: 'membresia',
    tab: 'configuracion',
    target: 'membresia',
    titulo: 'Tu plan',
    texto: 'Arrancás con 30 días de prueba gratis. Con "Cambiar plan" pasás a otro: durante la prueba el cambio es inmediato; con el plan pago lo aprueba la administración.',
  },
  {
    id: 'campanita',
    target: 'campanita',
    fijo: true,
    titulo: 'La campanita',
    texto: 'Acá te llegan los turnos nuevos, las cancelaciones, los pedidos de receta y los mensajes. El número muestra cuántos te faltan leer.',
  },
  {
    id: 'agenda',
    tab: 'agenda',
    target: 'contenido',
    soloConTurnos: true,
    titulo: 'Tu agenda',
    texto: 'Arranca en el día: en un horario libre tocá "+ Agendar" o "Bloquear", y en cada turno marcás "Asistio", "No asistio" o "Cancelar". Arriba a la derecha pasás a Semana (franjas de colores por horario) o a Mes (cuántos turnos tenés cada día).',
  },
  {
    id: 'final',
    tab: 'configuracion',
    target: 'ver-recorrido',
    titulo: '¡Listo!',
    texto: 'Empezá por el paso 1: cargá tu consultorio acá abajo. Si querés repasar algo, el recorrido queda en este botón.',
  },
]

/** Los pasos que aplican al plan del profesional. */
export function pasosParaMedico({ permiteTurnos }) {
  return PASOS_MEDICO.filter((p) => !p.soloConTurnos || permiteTurnos)
}
