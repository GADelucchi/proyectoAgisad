const { Resend } = require('resend')
const env = require('../config/env')

const API_KEY = env.RESEND_API_KEY || null

function apiKeyValida(value) {
  return typeof value === 'string' && value.startsWith('re_')
}

/**
 * Pista de la key para los logs: nunca la key completa, solo lo justo para
 * saber cuál está cargada si hay más de un entorno.
 */
function pistaKey(value) {
  if (!value) return '(ausente)'
  if (typeof value !== 'string') return '(tipo inválido)'
  return `${value.slice(0, 6)}…${value.slice(-4)} (${value.length} chars)`
}

/**
 * Decide cómo se mandan los mails y deja constancia en el log del arranque.
 *
 * Importante: NO se simula fuera de development. Antes, si faltaba una variable
 * en producción el sistema simulaba en silencio y los mails desaparecían sin
 * ningún error visible. Ahora eso falla ruidosamente.
 */
function resolverModo() {
  const esDesarrollo = env.NODE_ENV === 'development'

  if (esDesarrollo) {
    return { modo: 'simulado', motivo: 'NODE_ENV=development' }
  }

  if (!API_KEY) {
    return {
      modo: 'roto',
      motivo: 'No hay API key: falta RESEND_API_KEY en el entorno',
    }
  }

  if (!apiKeyValida(API_KEY)) {
    return {
      modo: 'roto',
      motivo: `La API key no parece de Resend (debería empezar con "re_"): ${pistaKey(API_KEY)}`,
    }
  }

  if (!env.MAIL_FROM) {
    return { modo: 'roto', motivo: 'Falta MAIL_FROM en el entorno' }
  }

  return { modo: 'resend', motivo: 'API HTTP de Resend' }
}

const { modo, motivo } = resolverModo()

console.log('[mailer] ── configuración de envío ──')
console.log(`[mailer] NODE_ENV        : ${env.NODE_ENV || '(sin definir)'}`)
console.log(`[mailer] modo            : ${modo} (${motivo})`)
console.log(`[mailer] API key         : ${pistaKey(API_KEY)}`)
console.log(`[mailer] MAIL_FROM       : ${env.MAIL_FROM || '(ausente)'}`)
if (modo === 'roto') {
  console.error(`[mailer] ⚠️  LOS MAILS NO SE VAN A ENVIAR: ${motivo}`)
}
console.log('[mailer] ───────────────────────────')

const resend = modo === 'resend' ? new Resend(API_KEY) : null

/**
 * Punto único de envío. Todas las funciones de abajo pasan por acá, así que
 * cualquier mail queda registrado en el log con su resultado.
 */
async function enviar({ from, to, subject, text, replyTo }) {
  const destino = Array.isArray(to) ? to.join(', ') : to

  if (modo === 'simulado') {
    console.log('\n📧  EMAIL SIMULADO (NODE_ENV=development)')
    console.log(`   De:      ${from}`)
    console.log(`   Para:    ${destino}`)
    console.log(`   Asunto:  ${subject}`)
    if (replyTo) console.log(`   Responder a: ${replyTo}`)
    console.log('   ---')
    console.log(text || '')
    console.log('---\n')
    return { id: 'dev-simulated' }
  }

  if (modo === 'roto') {
    console.error(`[mailer] ✖ No se envía "${subject}" a ${destino}: ${motivo}`)
    throw new Error(`Envío de mail no configurado: ${motivo}`)
  }

  console.log(`[mailer] → enviando "${subject}" de ${from} a ${destino}`)

  let data
  let error
  try {
    ({ data, error } = await resend.emails.send({
      from,
      to: Array.isArray(to) ? to : [to],
      subject,
      text,
      ...(replyTo ? { replyTo } : {}),
    }))
  } catch (err) {
    // Error de red/DNS/timeout: nunca llegó a la API.
    console.error(`[mailer] ✖ fallo de red al contactar Resend: ${err.message}`)
    throw err
  }

  // El SDK devuelve el error en el payload en vez de tirar excepción.
  if (error) {
    const detalle = error.message || error.name || JSON.stringify(error)
    console.error(`[mailer] ✖ Resend rechazó "${subject}" para ${destino}: ${detalle}`)
    throw new Error(`Resend rechazó el envío: ${detalle}`)
  }

  console.log(`[mailer] ✔ enviado "${subject}" a ${destino} (id: ${data?.id || 's/id'})`)
  return data
}

// ── Remitente y asunto ────────────────────────────────────────────────────
//
// Todos los mails salen de MAIL_FROM (un único remitente del dominio
// verificado en Resend). Lo que cambia es el prefijo del asunto, para que se
// pueda filtrar en la bandeja: [Turno], [Receta], [Mensaje] o [Notificación].

const CATEGORIAS = {
  turno: 'Turno',
  receta: 'Receta',
  mensaje: 'Mensaje',
  notificacion: 'Notificación',
}

function remitente() {
  const from = String(env.MAIL_FROM || '').trim()
  if (!from || from.includes('<')) return from
  return `Agisad <${from}>`
}

function unaLinea(value) {
  return String(value ?? '').replace(/[\r\n]+/g, ' ').trim()
}

function asunto(categoria, texto) {
  const prefijo = CATEGORIAS[categoria]
  if (!prefijo) throw new Error(`Categoría de mail desconocida: ${categoria}`)
  return `[${prefijo}] ${unaLinea(texto)}`
}

function emailValido(value) {
  return typeof value === 'string' && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value.trim())
}

/**
 * "Dra. Ana Pérez" si el profesional cargó cómo quiere que lo nombren; si no,
 * solo el nombre. Antes se ponía siempre "Dr./Dra.", que no le corresponde a
 * una licenciada en nutrición o en psicología.
 */
function nombreProfesional(medico) {
  const partes = [medico?.tratamiento, medico?.nombre, medico?.apellido]
    .map((p) => unaLinea(p))
    .filter(Boolean)
  return partes.join(' ') || 'el profesional'
}

function nombrePersona(persona) {
  return [persona?.nombre, persona?.apellido].map((p) => unaLinea(p)).filter(Boolean).join(' ')
}

/** "Texto — Ana Paz", o solo "Texto" si no hay nombre. */
function conNombre(textoAsunto, persona) {
  const nombre = nombrePersona(persona)
  return nombre ? `${textoAsunto} — ${nombre}` : textoAsunto
}

function rangoHorario(hora, horaFin) {
  return horaFin ? `${hora} a ${horaFin} h` : `${hora} h`
}

/**
 * Dónde es el turno, para el mail del paciente: dirección o link si es virtual.
 */
function lineasLugar(clinica) {
  if (!clinica) return []
  const lineas = []
  if (clinica.nombre) lineas.push(`Consultorio: ${unaLinea(clinica.nombre)}`)
  if (clinica.direccion) {
    const ciudad = clinica.ciudad ? `, ${unaLinea(clinica.ciudad)}` : ''
    lineas.push(`Dirección: ${unaLinea(clinica.direccion)}${ciudad}`)
  }
  if (clinica.link) lineas.push(`Link de la consulta: ${unaLinea(clinica.link)}`)
  return lineas
}

function linkCancelar(idMedico) {
  return `${env.FRONTEND_URL}/paciente/cancelar/${Number(idMedico)}`
}

function texto(lineas) {
  return lineas.filter((line) => line !== null && line !== undefined).join('\n')
}

async function enviarMail({ categoria, to, subject, text, replyTo }) {
  return enviar({
    from: remitente(),
    to,
    subject: asunto(categoria, subject),
    text,
    replyTo: emailValido(replyTo) ? replyTo.trim() : undefined,
  })
}

// ── Notificaciones de cuenta ─────────────────────────────────────────────

/**
 * Envía el correo de recuperación de contraseña.
 * @param {{ to: string, token: string }} params
 */
async function sendPasswordResetEmail({ to, token }) {
  const link = `${env.FRONTEND_URL}/nueva-password/${token}`

  await enviarMail({
    categoria: 'notificacion',
    to,
    subject: 'Recuperación de contraseña',
    text: texto([
      'Recibimos una solicitud para restablecer la contraseña de tu cuenta en Agisad.',
      '',
      'Hacé clic en el siguiente enlace para crear una nueva contraseña:',
      link,
      '',
      'El enlace expira en 1 hora.',
      '',
      'Si no solicitaste este cambio, podés ignorar este mensaje.',
      '',
      '— Agisad',
    ]),
  })
}

async function sendVerificacionEmailCodigo({ to, codigo }) {
  await enviarMail({
    categoria: 'notificacion',
    to,
    subject: 'Verificá tu email',
    text: texto([
      'Bienvenido a Agisad.',
      '',
      'Tu código de verificación es:',
      '',
      `   ${codigo}`,
      '',
      'Ingresalo en la pantalla de verificación para activar tu cuenta.',
      'El código expira en 15 minutos.',
      '',
      'Si no creaste una cuenta en Agisad, podés ignorar este mensaje.',
      '',
      '— Agisad',
    ]),
  })
}

async function sendInvitacionMedicoEmail({ to, gerente, clinica, link }) {
  const quien = nombrePersona(gerente)
  await enviarMail({
    categoria: 'notificacion',
    to,
    subject: `${quien} te invitó a sumarte a Agisad`,
    text: texto([
      `${quien} te invitó a atender en "${unaLinea(clinica.nombre)}" a través de Agisad.`,
      '',
      'Hacé clic en el siguiente enlace para aceptar la invitación:',
      link,
      '',
      'El enlace es personal, de un solo uso, y expira en 7 días.',
      '',
      '— Agisad',
    ]),
  })
}

async function sendSolicitudConsultorioEmail({ to, medico, consultorio, mensaje }) {
  await enviarMail({
    categoria: 'notificacion',
    to,
    subject: `Solicitud para usar "${consultorio.nombre}"`,
    replyTo: medico?.email,
    text: texto([
      `${nombreProfesional(medico)} solicitó vincularse a tu consultorio "${unaLinea(consultorio.nombre)}".`,
      '',
      mensaje ? `Mensaje: ${mensaje}` : null,
      mensaje ? '' : null,
      'Entrá a Agisad para aceptar o rechazar la solicitud.',
      '',
      '— Agisad',
    ]),
  })
}

async function sendSolicitudResueltaEmail({ to, consultorio, aprobada, motivo }) {
  await enviarMail({
    categoria: 'notificacion',
    to,
    subject: aprobada
      ? `Solicitud aprobada: ${consultorio.nombre}`
      : `Solicitud rechazada: ${consultorio.nombre}`,
    text: texto([
      aprobada
        ? `Tu solicitud para usar el consultorio "${unaLinea(consultorio.nombre)}" fue aprobada.`
        : `Tu solicitud para usar el consultorio "${unaLinea(consultorio.nombre)}" fue rechazada.`,
      '',
      aprobada
        ? 'Ya podés ver sus horarios disponibles y agendar desde tu panel.'
        : (motivo ? `Motivo: ${motivo}` : null),
      '',
      '— Agisad',
    ]),
  })
}

// ── Recetas y mensajes (al profesional; "Responder" le escribe al paciente) ─

async function sendRecetaSolicitudEmail({ to, medico, paciente, tipo, items }) {
  const urgente = tipo === 'urgente'
  const tipoLabel = urgente ? 'Urgente (24 h)' : 'Estándar (7 días)'
  const itemsText = items
    .map((item, idx) => `${idx + 1}. ${item.medicamento}${item.dosis ? ` — ${item.dosis}` : ''}`)
    .join('\n')

  await enviarMail({
    categoria: 'receta',
    to,
    subject: conNombre(`Solicitud ${urgente ? 'urgente' : 'estándar'}`, paciente),
    replyTo: paciente?.email,
    text: texto([
      `Nueva solicitud de receta para ${nombreProfesional(medico)}.`,
      '',
      `Paciente: ${nombrePersona(paciente)}`,
      `DNI paciente: ${paciente.dni || 'N/D'}`,
      `Email paciente: ${paciente.email || 'N/D'}`,
      `Obra social: ${paciente.obra_social || 'Particular / Sin cobertura'}`,
      `Nro afiliado: ${paciente.nro_obra_social || 'N/D'}`,
      `Tipo de receta: ${tipoLabel}`,
      '',
      'Detalle solicitado:',
      itemsText,
      '',
      'Podés responderle al paciente respondiendo este mail.',
      '',
      '— Agisad',
    ]),
  })
}

async function sendPacienteMensajeEmail({ to, medico, paciente, asunto: asuntoMensaje, mensaje }) {
  await enviarMail({
    categoria: 'mensaje',
    to,
    subject: conNombre(asuntoMensaje, paciente),
    replyTo: paciente?.email,
    text: texto([
      `Nuevo mensaje para ${nombreProfesional(medico)}.`,
      '',
      `Paciente: ${nombrePersona(paciente)}`,
      `DNI paciente: ${paciente.dni || 'N/D'}`,
      `Email paciente: ${paciente.email || 'N/D'}`,
      `Obra social: ${paciente.obra_social || 'Particular / Sin cobertura'}`,
      `Nro afiliado: ${paciente.nro_obra_social || 'N/D'}`,
      '',
      `Asunto: ${asuntoMensaje}`,
      'Mensaje:',
      mensaje,
      '',
      'Podés responderle al paciente respondiendo este mail.',
      '',
      '— Agisad',
    ]),
  })
}

// ── Turnos: al profesional ───────────────────────────────────────────────

async function sendTurnoNuevoEmail({ to, medico, paciente, fecha, hora, horaFin, tipoNombre, clinica }) {
  await enviarMail({
    categoria: 'turno',
    to,
    subject: conNombre(`Nuevo turno ${fecha} ${hora} h`, paciente),
    replyTo: paciente?.email,
    text: texto([
      `Se agendó un nuevo turno con ${nombreProfesional(medico)}.`,
      '',
      nombrePersona(paciente) ? `Paciente: ${nombrePersona(paciente)}` : null,
      `Fecha: ${fecha}`,
      `Horario: ${rangoHorario(hora, horaFin)}`,
      clinica?.nombre ? `Consultorio: ${unaLinea(clinica.nombre)}` : null,
      tipoNombre ? `Tipo de turno: ${tipoNombre}` : null,
      '',
      '— Agisad',
    ]),
  })
}

async function sendTurnoCanceladoEmail({ to, medico, paciente, fecha, hora, horaFin, canceladoPor }) {
  await enviarMail({
    categoria: 'turno',
    to,
    subject: conNombre(`Turno cancelado ${fecha} ${hora} h`, paciente),
    replyTo: paciente?.email,
    text: texto([
      `Se canceló un turno con ${nombreProfesional(medico)}.`,
      '',
      `Paciente: ${nombrePersona(paciente)}`,
      `Fecha: ${fecha}`,
      `Horario: ${rangoHorario(hora, horaFin)}`,
      canceladoPor ? `Cancelado por: ${canceladoPor}` : null,
      '',
      '— Agisad',
    ]),
  })
}

// ── Turnos: al paciente ("Responder" le escribe al profesional) ──────────

/**
 * Cómo cancelar, en los mails del paciente: con el link firmado del turno
 * (no hace falta iniciar sesión) o, si no lo hay, la pantalla de cancelar.
 */
function lineasCancelar(medico, linkGestion) {
  return linkGestion
    ? ['Para ver o cancelar tu turno (no hace falta iniciar sesión):', linkGestion]
    : ['Si no vas a poder asistir, cancelalo para liberar el horario:', linkCancelar(medico?.id_medico)]
}

async function sendTurnoConfirmadoPacienteEmail({ to, medico, paciente, fecha, hora, horaFin, clinica, tipoNombre, linkGestion = null }) {
  const profesional = nombreProfesional(medico)
  await enviarMail({
    categoria: 'turno',
    to,
    subject: `Turno reservado con ${profesional}, ${fecha} ${hora} h`,
    replyTo: medico?.email,
    text: texto([
      `Hola ${unaLinea(paciente?.nombre)}, tu turno quedó reservado.`,
      '',
      `Profesional: ${profesional}`,
      `Fecha: ${fecha}`,
      `Horario: ${rangoHorario(hora, horaFin)}`,
      tipoNombre ? `Tipo de turno: ${tipoNombre}` : null,
      ...lineasLugar(clinica),
      '',
      ...lineasCancelar(medico, linkGestion),
      '',
      'Para consultas sobre el turno, respondé este mail y le llega al profesional.',
      '',
      '— Agisad',
    ]),
  })
}

async function sendTurnoCanceladoPacienteEmail({ to, medico, paciente, fecha, hora, horaFin, canceladoPorPaciente }) {
  const profesional = nombreProfesional(medico)
  await enviarMail({
    categoria: 'turno',
    to,
    subject: canceladoPorPaciente
      ? `Cancelaste tu turno del ${fecha} ${hora} h`
      : `Tu turno del ${fecha} ${hora} h fue cancelado`,
    replyTo: medico?.email,
    text: texto([
      canceladoPorPaciente
        ? `Hola ${unaLinea(paciente?.nombre)}, confirmamos que cancelaste tu turno.`
        : `Hola ${unaLinea(paciente?.nombre)}, ${profesional} canceló tu turno.`,
      '',
      `Profesional: ${profesional}`,
      `Fecha: ${fecha}`,
      `Horario: ${rangoHorario(hora, horaFin)}`,
      '',
      canceladoPorPaciente
        ? 'Si fue un error, podés volver a reservar desde Agisad.'
        : 'Podés reservar otro horario desde Agisad o responder este mail para consultarle al profesional.',
      `${env.FRONTEND_URL}/paciente/panel`,
      '',
      '— Agisad',
    ]),
  })
}

async function sendTurnoRecordatorioEmail({ to, medico, paciente, fecha, hora, horaFin, clinica, linkGestion = null }) {
  const profesional = nombreProfesional(medico)
  await enviarMail({
    categoria: 'turno',
    to,
    subject: `Recordatorio: mañana ${hora} h con ${profesional}`,
    replyTo: medico?.email,
    text: texto([
      `Hola ${unaLinea(paciente?.nombre)}, te recordamos tu turno de mañana.`,
      '',
      `Profesional: ${profesional}`,
      `Fecha: ${fecha}`,
      `Horario: ${rangoHorario(hora, horaFin)}`,
      ...lineasLugar(clinica),
      '',
      ...lineasCancelar(medico, linkGestion),
      '',
      '— Agisad',
    ]),
  })
}

// ── Reserva sin cuenta (link de reservas) ─────────────────────────────

/** Código de 6 dígitos para confirmar el email antes de reservar sin cuenta. */
async function sendCodigoReservaEmail({ to, codigo, medico, fecha, hora }) {
  const profesional = nombreProfesional(medico)
  await enviarMail({
    categoria: 'turno',
    to,
    subject: `Tu código para reservar: ${codigo}`,
    text: texto([
      `Tu código para confirmar el turno con ${profesional} es:`,
      '',
      `    ${codigo}`,
      '',
      fecha && hora ? `Turno: ${fecha} a las ${hora} h` : null,
      'El código vence en 10 minutos. Hasta que lo ingreses, el turno no queda reservado.',
      '',
      'Si no pediste este turno, ignorá este mail.',
      '',
      '— Agisad',
    ]),
  })
}

// ── Avisos genéricos (campanita + mail) ────────────────────────────────

/**
 * Aviso corto: el mismo texto que la campanita, por mail. Lo usan los avisos
 * al administrador y los del profesional que no tienen un mail propio
 * (cambio de plan, membresía por vencer, tope de turnos).
 * `link` es una ruta del frontend ("/medico?tab=configuracion") o una URL.
 */
async function sendAvisoEmail({ to, titulo, lineas = [], link = null, categoria = 'notificacion' }) {
  const url = link ? (/^https?:\/\//.test(link) ? link : `${env.FRONTEND_URL}${link}`) : null
  await enviarMail({
    categoria,
    to,
    subject: titulo,
    text: texto([
      unaLinea(titulo),
      '',
      ...lineas,
      ...(url ? ['', `Ver en Agisad: ${url}`] : []),
      '',
      '— Agisad',
    ]),
  })
}

module.exports = {
  sendPasswordResetEmail,
  sendSolicitudConsultorioEmail,
  sendSolicitudResueltaEmail,
  sendRecetaSolicitudEmail,
  sendPacienteMensajeEmail,
  sendInvitacionMedicoEmail,
  sendVerificacionEmailCodigo,
  sendTurnoNuevoEmail,
  sendTurnoCanceladoEmail,
  sendTurnoConfirmadoPacienteEmail,
  sendTurnoCanceladoPacienteEmail,
  sendTurnoRecordatorioEmail,
  sendAvisoEmail,
  sendCodigoReservaEmail,
  // Para tests
  _internals: { asunto, remitente, nombreProfesional, emailValido },
}
