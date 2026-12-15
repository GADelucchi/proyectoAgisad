// Catálogo público de planes: lo usan la landing, el registro y el panel de
// admin. Los límites los hace cumplir el backend (tabla membresia_planes,
// migración 028); si se cambia algo acá hay que cambiarlo también allá.
//
// Los códigos internos (inicial, medio, profesional, empresarial) no cambian:
// solo cambiaron los nombres que se muestran.

export const PLANES = [
  {
    codigo: 'inicial',
    nombre: 'Agenda Inicial',
    precio: '29.999',
    descripcion: 'Para quien arranca con la agenda online',
    cta: 'Probar 30 días gratis',
    destacado: false,
    items: [
      { ok: true, text: 'Agenda online: tus pacientes reservan solos' },
      { ok: true, text: 'Hasta 100 turnos online por mes' },
      { ok: true, text: '1 consultorio' },
      { ok: true, text: 'Comprobante y cancelación por mail al paciente' },
      { ok: true, text: 'Solicitudes de recetas y mensajes' },
      { ok: true, text: 'Reportes y estadísticas' },
      { ok: false, text: 'Recordatorio al paciente el día anterior' },
      { ok: false, text: 'Asistentes' },
    ],
  },
  {
    codigo: 'medio',
    nombre: 'Agenda',
    precio: '49.999',
    descripcion: 'Para consultorios con agenda completa',
    cta: 'Probar 30 días gratis',
    destacado: true,
    items: [
      { ok: true, text: 'Todo lo de Agenda Inicial' },
      { ok: true, text: 'Hasta 350 turnos online por mes' },
      { ok: true, text: 'Hasta 2 consultorios' },
      { ok: true, text: 'Recordatorio al paciente el día anterior' },
      { ok: false, text: 'Asistentes' },
    ],
  },
  {
    codigo: 'profesional',
    nombre: 'Agenda + Equipo',
    precio: '74.999',
    descripcion: 'Para quien trabaja con secretaria o asistentes',
    cta: 'Probar 30 días gratis',
    destacado: false,
    items: [
      { ok: true, text: 'Todo lo de Agenda' },
      { ok: true, text: 'Turnos online sin límite' },
      { ok: true, text: 'Hasta 5 consultorios' },
      { ok: true, text: 'Hasta 2 asistentes' },
      { ok: true, text: 'Soporte prioritario' },
    ],
  },
  {
    codigo: 'empresarial',
    nombre: 'Clínica',
    precio: '119.999',
    descripcion: 'Para clínicas con varios profesionales',
    cta: 'Hablar con ventas →',
    destacado: false,
    items: [
      { ok: true, text: 'Cuenta de gerente para la clínica' },
      { ok: true, text: 'Sumá profesionales a tu clínica' },
      { ok: true, text: 'Reportes por clínica y por profesional' },
      { ok: true, text: 'Turnos online sin límite' },
      { ok: true, text: 'Recordatorio al paciente el día anterior' },
      { ok: true, text: 'Hasta 5 asistentes' },
      { ok: true, text: 'Soporte prioritario' },
    ],
  },
]

export const NOTA_TURNOS_ONLINE =
  'Turnos online: los que reserva el paciente. Los que cargás vos o tu asistente desde la agenda no cuentan.'

const NOMBRES_INTERNOS = {
  espacios: 'Espacios',
  legacy: 'Legacy',
}

/** Nombre visible de un plan a partir de su código ("medio" → "Agenda"). */
export function nombrePlan(codigo) {
  if (!codigo) return ''
  const clave = String(codigo).toLowerCase()
  return PLANES.find((p) => p.codigo === clave)?.nombre || NOMBRES_INTERNOS[clave] || codigo
}

export function planPorCodigo(codigo) {
  return PLANES.find((p) => p.codigo === String(codigo || '').toLowerCase()) || null
}
