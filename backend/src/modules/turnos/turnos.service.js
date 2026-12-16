const HttpError = require('../../utils/httpError')
const turnosRepo = require('./turnos.repository')
const medicosRepo = require('../medicos/medicos.repository')
const { assertMembershipNotExpiredByMedicoId, limiteDelPlan } = require('../membresias/membresias.service')
const acceso = require('../acceso/acceso.service')
const medicosService = require('../medicos/medicos.service')
const { validateTextField, validateDate } = require('../../utils/validators')
const { linkGestion } = require('../reservas/gestion-token')
const notificaciones = require('../notificaciones/notificaciones.service')
const {
  sendTurnoNuevoEmail,
  sendTurnoCanceladoEmail,
  sendTurnoConfirmadoPacienteEmail,
  sendTurnoCanceladoPacienteEmail,
} = require('../../utils/mailer')

const ESTADOS_VALIDOS = new Set([
  'pendiente',
  'confirmado',
  'en_curso',
  'completado',
  'cancelado_paciente',
  'cancelado_clinica',
  'ausente',
])

const ESTADOS_CANCELADOS = new Set(['cancelado_paciente', 'cancelado_clinica'])

function datosMail(resumen) {
  return {
    paciente: {
      nombre: resumen?.paciente_nombre,
      apellido: resumen?.paciente_apellido,
      email: resumen?.paciente_email,
    },
    fecha: resumen?.fecha,
    hora: resumen?.hora,
    horaFin: resumen?.hora_fin,
    clinica: resumen
      ? {
        nombre: resumen.clinica_nombre,
        direccion: resumen.clinica_direccion,
        link: resumen.clinica_link,
        ciudad: resumen.clinica_ciudad,
      }
      : null,
  }
}

function fechaCorta(fecha) {
  const iso = fecha instanceof Date ? fecha.toISOString().slice(0, 10) : String(fecha || '').slice(0, 10)
  const [y, m, d] = iso.split('-')
  return d && m && y ? `${d}/${m}` : iso
}

function horaCorta(hora) {
  return String(hora || '').slice(0, 5)
}

function nombreCorto(resumen) {
  return [resumen?.paciente_nombre, resumen?.paciente_apellido].filter(Boolean).join(' ') || 'Un paciente'
}

function pacienteRecibeMails(resumen) {
  const email = String(resumen?.paciente_email || '')
  // Los pacientes cargados a mano sin email tienen uno de relleno: no se les escribe.
  return Boolean(email) && !email.endsWith('@sin-email.local') && Number(resumen?.paciente_activo ?? 1) === 1
}

/**
 * Avisa la cancelación a las dos puntas: al profesional (si tiene activado el
 * aviso) y al paciente (siempre: si cancela él, es la confirmación; si cancela
 * la clínica, se entera sin tener que entrar a la app).
 * Un mail que falla no corta la cancelación.
 */
async function notificarCancelacion(idTurno, { canceladoPorPaciente }) {
  let resumen
  let medicoInfo
  try {
    resumen = await turnosRepo.findTurnoResumenById(idTurno)
    if (!resumen) return
    medicoInfo = await turnosRepo.findMedicoNotifInfoById(Number(resumen.id_medico))
  } catch (err) {
    console.error('[turnos] no se pudieron leer los datos para avisar la cancelación:', err.message)
    return
  }

  const datos = datosMail(resumen)

  // Campanita: solo cuando cancela el paciente (si cancela la clínica, lo
  // hizo el propio profesional o su asistente).
  if (canceladoPorPaciente) {
    await notificaciones.avisarAgenda({
      idMedico: Number(resumen.id_medico),
      idUsuarioMedico: medicoInfo?.id_usuario,
      tipo: 'cancelacion',
      titulo: `${nombreCorto(resumen)} canceló su turno`,
      cuerpo: `${fechaCorta(resumen.fecha)} ${horaCorta(resumen.hora)} h${resumen.clinica_nombre ? ` · ${resumen.clinica_nombre}` : ''}`,
    })
  }

  if (medicoInfo?.email && Number(medicoInfo.notif_cancelacion)) {
    try {
      await sendTurnoCanceladoEmail({
        to: medicoInfo.email,
        medico: medicoInfo,
        ...datos,
        canceladoPor: canceladoPorPaciente ? 'el paciente' : 'la clínica',
      })
    } catch (err) {
      console.error('[turnos] no se pudo enviar el mail de cancelación al profesional:', err.message)
    }
  }

  if (pacienteRecibeMails(resumen)) {
    try {
      await sendTurnoCanceladoPacienteEmail({
        to: resumen.paciente_email,
        medico: medicoInfo,
        ...datos,
        canceladoPorPaciente,
      })
    } catch (err) {
      console.error('[turnos] no se pudo enviar el mail de cancelación al paciente:', err.message)
    }
  }
}

/**
 * Avisos de un turno nuevo. Al profesional, si tiene activado el aviso general
 * o el del tipo de turno (antes el del tipo pisaba al general: con el general
 * prendido y el tipo apagado no llegaba nada). Al paciente, siempre: es su
 * comprobante, con dónde es y cómo cancelar.
 */
async function notificarTurnoNuevo(idTurno, { idMedico, tipoTurnoInfo, origen = 'agenda' }) {
  let resumen
  let medicoInfo
  try {
    resumen = await turnosRepo.findTurnoResumenById(idTurno)
    medicoInfo = await turnosRepo.findMedicoNotifInfoById(idMedico)
  } catch (err) {
    console.error('[turnos] no se pudieron leer los datos para avisar el turno nuevo:', err.message)
    return
  }
  if (!resumen) return

  const datos = datosMail(resumen)
  const tipoNombre = tipoTurnoInfo?.nombre || resumen.tipo_turno_nombre || null

  // Campanita: solo las reservas online (lo que se carga desde la agenda ya
  // lo vio quien lo cargó).
  if (origen === 'paciente') {
    await notificaciones.avisarAgenda({
      idMedico,
      idUsuarioMedico: medicoInfo?.id_usuario,
      tipo: 'turno_nuevo',
      titulo: `Turno nuevo: ${nombreCorto(resumen)}`,
      cuerpo: `${fechaCorta(resumen.fecha)} ${horaCorta(resumen.hora)} h${tipoNombre ? ` · ${tipoNombre}` : ''}${resumen.clinica_nombre ? ` · ${resumen.clinica_nombre}` : ''}`,
    })
  }
  const debeNotificarMedico = Boolean(Number(medicoInfo?.notif_turno_nuevo)) ||
    Boolean(Number(tipoTurnoInfo?.notificar_nuevo))

  if (medicoInfo?.email && debeNotificarMedico) {
    try {
      await sendTurnoNuevoEmail({ to: medicoInfo.email, medico: medicoInfo, ...datos, tipoNombre })
    } catch (err) {
      console.error('[turnos] no se pudo enviar el mail de turno nuevo al profesional:', err.message)
    }
  }

  if (pacienteRecibeMails(resumen)) {
    try {
      await sendTurnoConfirmadoPacienteEmail({
        to: resumen.paciente_email,
        medico: medicoInfo,
        ...datos,
        tipoNombre,
        linkGestion: linkGestion(idTurno),
      })
    } catch (err) {
      console.error('[turnos] no se pudo enviar el comprobante del turno al paciente:', err.message)
    }
  }
}

/**
 * Corta la reserva online si el profesional ya usó los turnos del mes de su
 * plan. Solo aplica cuando reserva el paciente: el profesional y su asistente
 * pueden seguir cargando turnos desde la agenda.
 */
async function assertCupoTurnosDelMes({ membership, idMedico, fecha }) {
  const limite = limiteDelPlan(membership, 'limite_turnos_mes')
  if (limite === null) return

  const usados = await turnosRepo.countTurnosPacienteDelMes({ idMedico, fecha })
  if (usados >= limite) {
    throw new HttpError(
      403,
      'El profesional no tiene más turnos online disponibles este mes. Probá con otra fecha o contactalo directamente.',
      { code: 'LIMITE_TURNOS_MES' }
    )
  }
}

/**
 * Avisa al profesional cuando las reservas online del mes llegan al 80% y al
 * 100% del tope de su plan. La clave (umbral + mes) evita repetir el aviso.
 */
async function avisarTopeTurnos({ membership, idMedico, fecha }) {
  const limite = limiteDelPlan(membership, 'limite_turnos_mes')
  if (!limite) return
  try {
    const usados = await turnosRepo.countTurnosPacienteDelMes({ idMedico, fecha })
    const umbral = usados >= limite ? 100 : usados >= Math.ceil(limite * 0.8) ? 80 : null
    if (!umbral) return
    const medico = await turnosRepo.findMedicoNotifInfoById(idMedico)
    const mes = String(fecha).slice(0, 7)
    const titulo = umbral === 100
      ? 'Llegaste al tope de turnos online del mes'
      : 'Usaste el 80% de los turnos online del mes'
    const cuerpo = umbral === 100
      ? `Usaste ${usados} de ${limite}. Los pacientes no pueden reservar online hasta el mes que viene; vos podés seguir cargando turnos desde la agenda. Para más turnos, cambiá de plan.`
      : `Usaste ${usados} de ${limite} turnos online de tu plan este mes.`
    await notificaciones.avisarProfesional({
      idUsuario: medico?.id_usuario,
      email: medico?.email,
      tipo: 'tope_turnos',
      titulo,
      cuerpo,
      link: '/medico?tab=configuracion',
      clave: `tope${umbral}:${mes}`,
    })
  } catch (err) {
    console.error('[turnos] no se pudo revisar el tope de turnos del mes:', err.message)
  }
}

async function crearTurno(input, authUser) {
  const required = ['id_clinica', 'fecha', 'hora']
  for (const field of required) {
    if (!input[field]) {
      throw new HttpError(400, `Falta el campo obligatorio: ${field}`)
    }
  }
  validateDate(input.fecha, 'La fecha')

  // El paciente puede pedir turno con cualquier médico. El resto agenda en
  // nombre de un médico y tiene que tener acceso a su agenda: el médico solo
  // en la propia (sin importar lo que mande el body), el asistente en la de
  // un médico que lo vinculó y sin estar bloqueado.
  let idMedico = input.id_medico ? Number(input.id_medico) : null
  if (authUser?.rol !== 'paciente') {
    idMedico = await acceso.resolverMedicoAccesible({
      idMedico: authUser?.rol === 'medico' ? null : idMedico,
      requesterIdUsuario: authUser?.idUsuario,
      requesterRol: authUser?.rol,
      permiso: 'agenda',
    })
  }

  if (!idMedico) {
    throw new HttpError(400, 'Falta el campo obligatorio: id_medico')
  }

  let idPaciente = input.id_paciente ? Number(input.id_paciente) : null
  if (authUser?.rol === 'paciente') {
    idPaciente = await turnosRepo.findPacienteIdByUserId(authUser.idUsuario)
  }

  if (!idPaciente) {
    throw new HttpError(400, 'id_paciente invalido')
  }

  const puedeTomarTurnos = await turnosRepo.medicoPermiteTurnos(idMedico)
  if (puedeTomarTurnos === null) {
    throw new HttpError(404, 'Medico no encontrado')
  }
  if (!puedeTomarTurnos) {
    throw new HttpError(403, 'El medico seleccionado no tiene habilitado el modulo de turnos')
  }

  // Validar que el médico tenga membresía activa
  const membership = await assertMembershipNotExpiredByMedicoId(idMedico, 'No es posible agendar turnos')
  const esPaciente = authUser?.rol === 'paciente'

  if (!(await acceso.medicoAtiendeEnClinica({ idMedico, idClinica: Number(input.id_clinica) }))) {
    throw new HttpError(400, 'El consultorio indicado no corresponde al médico')
  }

  // En un consultorio alquilado, además del médico tiene que estar al día el
  // dueño del espacio: si se le venció la membresía o dio de baja el adicional,
  // no se toman reservas nuevas (las ya agendadas no se tocan).
  const clinicaCompartida = await medicosRepo.findClinicaCompartida(Number(input.id_clinica))
  if (clinicaCompartida?.compartido) {
    const { isConsultorioOperativo } = require('../consultorios/consultorios.repository')
    const operativo = await isConsultorioOperativo(Number(input.id_clinica))
    if (!operativo) {
      throw new HttpError(
        403,
        'El consultorio no está disponible en este momento. Consultá con quien lo administra.',
        { code: 'CONSULTORIO_NO_OPERATIVO' }
      )
    }
  }

  // Validar motivo_consulta si se proporciona
  const validatedMotivo = validateTextField(input.motivo_consulta, 500, 'El motivo de consulta', false)

  let tipoTurnoInfo = null
  if (input.id_tipo_turno) {
    tipoTurnoInfo = await turnosRepo.findTipoTurnoById(Number(input.id_tipo_turno), idMedico)
    if (!tipoTurnoInfo) {
      throw new HttpError(400, 'Tipo de turno invalido')
    }
  }

  // El turno tiene que entrar en la agenda: horario de la grilla, libre y
  // terminando dentro del horario de atención. Si no viene la duración, manda
  // la del tipo de turno y, si tampoco hay tipo, la estándar del médico.
  const { duracionMinutos } = await medicosService.verificarHorarioDisponible({
    idMedico,
    idClinica: Number(input.id_clinica),
    fecha: input.fecha,
    hora: input.hora,
    duracionMinutos: Number(input.duracion_minutos) || Number(tipoTurnoInfo?.duracion_minutos) || null,
    // El paciente no puede reservar un horario que ya pasó. El profesional sí
    // puede cargarlo (ej. registrar una consulta que se atendió sin turno).
    permitirPasado: !esPaciente,
  })

  if (esPaciente) {
    await assertCupoTurnosDelMes({ membership, idMedico, fecha: input.fecha })
  }

  try {
    const idTurno = await turnosRepo.insertTurno({
      idPaciente,
      idMedico,
      idClinica: Number(input.id_clinica),
      idTipoTurno: tipoTurnoInfo?.id_tipo_turno || null,
      idDisponibilidad: input.id_disponibilidad ? Number(input.id_disponibilidad) : null,
      fecha: input.fecha,
      hora: input.hora,
      motivoConsulta: validatedMotivo,
      duracionMinutos,
      modificadoPor: authUser?.idUsuario || null,
      origen: esPaciente ? 'paciente' : 'agenda',
    })

    await notificarTurnoNuevo(idTurno, { idMedico, tipoTurnoInfo, origen: esPaciente ? 'paciente' : 'agenda' })
    if (esPaciente) {
      await avisarTopeTurnos({ membership, idMedico, fecha: input.fecha })
    }

    return {
      id_turno: idTurno,
      estado: 'pendiente',
    }
  } catch (err) {
    if (err && err.code === 'ER_DUP_ENTRY') {
      throw new HttpError(409, 'Ese horario ya fue tomado por otro turno')
    }
    if (err && err.code === 'TURNO_OVERLAP') {
      throw new HttpError(409, 'Ese horario se superpone con otro turno existente')
    }
    throw err
  }
}

async function cambiarEstado(idTurno, estadoNuevo, authUser, motivo) {
  if (!ESTADOS_VALIDOS.has(estadoNuevo)) {
    throw new HttpError(400, 'Estado de turno invalido')
  }

  const turno = await turnosRepo.findTurnoById(Number(idTurno))
  if (!turno) {
    throw new HttpError(404, 'Turno no encontrado')
  }

  await acceso.resolverMedicoAccesible({
    idMedico: turno.id_medico,
    requesterIdUsuario: authUser?.idUsuario,
    requesterRol: authUser?.rol,
    permiso: 'agenda',
  })

  const updated = await turnosRepo.updateTurnoEstado({
    idTurno: Number(idTurno),
    estadoNuevo,
    modificadoPor: authUser?.idUsuario || null,
    motivo: motivo || null,
  })

  if (!updated) {
    throw new HttpError(404, 'Turno no encontrado')
  }

  if (ESTADOS_CANCELADOS.has(estadoNuevo) && !ESTADOS_CANCELADOS.has(turno.estado)) {
    await notificarCancelacion(Number(idTurno), {
      canceladoPorPaciente: estadoNuevo === 'cancelado_paciente',
    })
  }

  return {
    id_turno: updated.id_turno,
    estado: updated.estado,
  }
}

async function listarPorMedico({ idMedico, desde, hasta, requesterIdUsuario, requesterRol }) {
  if (!desde || !hasta) {
    throw new HttpError(400, 'desde y hasta son obligatorios')
  }

  // Leer la agenda: un asistente bloqueado la puede ver; un gerente, la de sus médicos.
  const resolvedIdMedico = await acceso.resolverMedicoAccesible({
    idMedico,
    requesterIdUsuario,
    requesterRol,
    permiso: 'agenda',
    permitirBloqueado: true,
  })

  // Si quien solicita es el médico, validar que tenga membresía activa
  if (requesterRol === 'medico') {
    await assertMembershipNotExpiredByMedicoId(resolvedIdMedico, 'No es posible ver los turnos')
  }

  return turnosRepo.listTurnosByMedicoRange({ idMedico: resolvedIdMedico, desde, hasta })
}

/**
 * Bloqueos de horario del médico, para que la agenda de un asistente o gerente
 * los muestre igual que la del médico (si no, aparecerían como libres).
 */
async function listarBloqueosPorMedico({ idMedico, requesterIdUsuario, requesterRol }) {
  const resolvedIdMedico = await acceso.resolverMedicoAccesible({
    idMedico,
    requesterIdUsuario,
    requesterRol,
    permiso: 'agenda',
    permitirBloqueado: true,
  })

  return medicosRepo.listBloqueosByMedico({ idMedico: resolvedIdMedico, idClinica: null })
}

async function listarHistorialPorMedico({ idMedico, desde, hasta, requesterIdUsuario, requesterRol }) {
  if (!desde || !hasta) {
    throw new HttpError(400, 'desde y hasta son obligatorios')
  }

  // Leer la agenda: un asistente bloqueado la puede ver; un gerente, la de sus médicos.
  const resolvedIdMedico = await acceso.resolverMedicoAccesible({
    idMedico,
    requesterIdUsuario,
    requesterRol,
    permiso: 'agenda',
    permitirBloqueado: true,
  })

  // Si quien solicita es el médico, validar que tenga membresía activa
  if (requesterRol === 'medico') {
    await assertMembershipNotExpiredByMedicoId(resolvedIdMedico, 'No es posible ver el historial de turnos')
  }

  return turnosRepo.listHistorialByMedicoRange({ idMedico: resolvedIdMedico, desde, hasta })
}

async function listarPorPaciente({ idMedico, requesterIdUsuario, requesterRol }) {
  if (requesterRol !== 'paciente') {
    throw new HttpError(403, 'Solo pacientes pueden listar sus turnos')
  }

  const idPaciente = await turnosRepo.findPacienteIdByUserId(requesterIdUsuario)
  if (!idPaciente) {
    throw new HttpError(404, 'Paciente no encontrado')
  }

  return turnosRepo.listTurnosByPaciente({
    idPaciente,
    idMedico: idMedico ? Number(idMedico) : null,
  })
}

async function cancelarPorPaciente({ idTurno, motivo, requesterIdUsuario, requesterRol }) {
  if (requesterRol !== 'paciente') {
    throw new HttpError(403, 'Solo pacientes pueden cancelar turnos propios')
  }

  const idPaciente = await turnosRepo.findPacienteIdByUserId(requesterIdUsuario)
  if (!idPaciente) {
    throw new HttpError(404, 'Paciente no encontrado')
  }

  const turno = await turnosRepo.findTurnoById(Number(idTurno))
  if (!turno) {
    throw new HttpError(404, 'Turno no encontrado')
  }

  if (Number(turno.id_paciente) !== Number(idPaciente)) {
    throw new HttpError(403, 'Solo podés cancelar turnos propios')
  }

  const puedeTomarTurnos = await turnosRepo.medicoPermiteTurnos(Number(turno.id_medico))
  if (puedeTomarTurnos === false) {
    throw new HttpError(403, 'El medico seleccionado no tiene habilitado el modulo de turnos')
  }

  const updated = await turnosRepo.updateTurnoEstado({
    idTurno: Number(idTurno),
    estadoNuevo: 'cancelado_paciente',
    modificadoPor: requesterIdUsuario,
    motivo: motivo || 'Cancelado por paciente',
  })

  if (!updated) {
    throw new HttpError(404, 'Turno no encontrado')
  }

  // Si ya estaba cancelado no se repiten los avisos.
  if (!ESTADOS_CANCELADOS.has(turno.estado)) {
    await notificarCancelacion(Number(idTurno), { canceladoPorPaciente: true })
  }

  return {
    id_turno: updated.id_turno,
    estado: updated.estado,
  }
}

module.exports = {
  crearTurno,
  cambiarEstado,
  listarPorMedico,
  listarHistorialPorMedico,
  listarBloqueosPorMedico,
  listarPorPaciente,
  cancelarPorPaciente,
}
