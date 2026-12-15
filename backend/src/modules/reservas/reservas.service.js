const crypto = require('crypto')
const bcrypt = require('bcryptjs')
const HttpError = require('../../utils/httpError')
const env = require('../../config/env')
const {
  validateDNI,
  validateName,
  validateEmail,
  validatePhoneNumber,
  validatePassword,
  validateDate,
  validateTextField,
} = require('../../utils/validators')
const { sendCodigoReservaEmail } = require('../../utils/mailer')
const repo = require('./reservas.repository')
const { slugValido, asignarSlug, SLUG_MIN, SLUG_MAX } = require('./slug')
const { firmarGestion, leerGestion } = require('./gestion-token')
const pacientesRepo = require('../pacientes/pacientes.repository')
const acceso = require('../acceso/acceso.service')
const medicosService = require('../medicos/medicos.service')
const turnosService = require('../turnos/turnos.service')
const authService = require('../auth/auth.service')

/**
 * Link de reservas propio: agisad.ar/reservar/<slug>. El paciente elige el
 * turno, carga sus datos y confirma su email con un código; recién ahí se
 * reserva. Si el DNI ya existe nunca se muestran sus datos: el código va al
 * email que ya tiene la cuenta (se muestra enmascarado).
 */

const MINUTOS_CODIGO = 10
const MAX_INTENTOS = 5
const MAX_CODIGOS_EMAIL = 3 // cada 15 minutos
const MAX_CODIGOS_DNI = 5 // cada 15 minutos
const EMAIL_RELLENO = '@sin-email.local'
const ESTADOS_CANCELABLES = new Set(['pendiente', 'confirmado'])

const NO_DISPONIBLE = 'Este profesional no está tomando turnos online'
const CODIGO_INVALIDO = 'El código venció o no es válido. Pedí uno nuevo.'
const LINK_INVALIDO = 'El link no es válido o venció.'

function esRelleno(email) {
  return String(email || '').endsWith(EMAIL_RELLENO)
}

/** "ana.paz@gmail.com" → "a***z@gmail.com". */
function enmascararEmail(email) {
  const [usuario, dominio] = String(email || '').split('@')
  if (!usuario || !dominio) return ''
  const visible = usuario.length <= 2 ? usuario[0] : `${usuario[0]}***${usuario[usuario.length - 1]}`
  return `${usuario.length <= 2 ? `${visible}***` : visible}@${dominio}`
}

function hashCodigo(token, codigo) {
  return crypto.createHash('sha256').update(`${token}:${codigo}`).digest('hex')
}

function iguales(a, b) {
  const x = Buffer.from(String(a))
  const y = Buffer.from(String(b))
  return x.length === y.length && crypto.timingSafeEqual(x, y)
}

function nombreProfesional(m) {
  return [m?.tratamiento, m?.nombre, m?.apellido].filter(Boolean).join(' ')
}

function fechaLarga(iso) {
  const [y, mes, d] = String(iso || '').split('-')
  return y && mes && d ? `${d}/${mes}/${y}` : iso
}

async function medicoDisponible(slugRaw) {
  const slug = String(slugRaw || '').trim().toLowerCase()
  if (!slugValido(slug)) throw new HttpError(404, NO_DISPONIBLE)
  const medico = await repo.findMedicoBySlug(slug)
  if (!medico || !Number(medico.visible) || !Number(medico.permite_turnos)) {
    throw new HttpError(404, NO_DISPONIBLE)
  }
  return medico
}

// ── Página pública ──────────────────────────────────────────────────────

async function getPerfil({ slug }) {
  const medico = await medicoDisponible(slug)
  const tyc = await pacientesRepo.findActiveTycByMedico(medico.id_medico)
  return {
    id_medico: medico.id_medico,
    slug: medico.slug,
    nombre: medico.nombre,
    apellido: medico.apellido,
    tratamiento: medico.tratamiento,
    nombre_completo: nombreProfesional(medico),
    especialidad: medico.especialidad,
    ciudad: medico.ciudad,
    bio: medico.bio,
    foto_url: medico.foto_url,
    tyc: tyc ? { id_tyc: tyc.id_tyc, texto: tyc.texto } : null,
  }
}

function validarTurno(turno) {
  if (!turno || typeof turno !== 'object') throw new HttpError(400, 'Elegí un turno')
  const idClinica = Number(turno.id_clinica)
  if (!Number.isInteger(idClinica) || idClinica <= 0) throw new HttpError(400, 'Elegí un consultorio')
  const fecha = validateDate(turno.fecha, 'La fecha')
  const hora = String(turno.hora || '').trim()
  if (!/^\d{2}:\d{2}(:\d{2})?$/.test(hora)) throw new HttpError(400, 'Elegí un horario')
  const entero = (v) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null)
  return {
    id_clinica: idClinica,
    fecha,
    hora: hora.slice(0, 5),
    id_disponibilidad: entero(turno.id_disponibilidad),
    id_tipo_turno: entero(turno.id_tipo_turno),
    duracion_minutos: entero(turno.duracion_minutos),
    motivo_consulta: validateTextField(turno.motivo_consulta, 500, 'El motivo de consulta', false),
  }
}

function validarPaciente(p) {
  if (!p || typeof p !== 'object') throw new HttpError(400, 'Completá tus datos')
  if (!p.acepta_tyc) {
    throw new HttpError(400, 'Tenés que aceptar los términos y condiciones y la política de privacidad')
  }
  return {
    dni: validateDNI(p.dni),
    nombre: validateName(p.nombre, 'El nombre'),
    apellido: validateName(p.apellido, 'El apellido'),
    email: validateEmail(p.email).toLowerCase(),
    telefono: validatePhoneNumber(p.telefono, true),
  }
}

/**
 * A qué email va el código, según si el DNI ya tiene cuenta.
 * Nunca devuelve datos de la cuenta existente, solo el email enmascarado.
 */
async function resolverDestino({ dni, email }) {
  const existente = await pacientesRepo.findPacienteByDni(dni)
  if (existente) {
    const usuario = await repo.findUsuarioPaciente(existente.id_usuario)
    if (!usuario || !Number(usuario.activo)) {
      throw new HttpError(409, 'No podemos reservar con ese DNI. Comunicate con el profesional.')
    }
    if (!esRelleno(usuario.email)) {
      return { destino: usuario.email, registrado: true }
    }
    // Cargado a mano por el profesional, sin email: usa el que escribió.
    const otro = await repo.findUsuarioByEmail(email)
    if (otro && Number(otro.id_usuario) !== Number(usuario.id_usuario)) {
      throw new HttpError(409, 'Ese email ya está registrado con otro DNI. Iniciá sesión o usá otro email.')
    }
    return { destino: email, registrado: false }
  }

  const otro = await repo.findUsuarioByEmail(email)
  if (otro) {
    throw new HttpError(409, 'Ese email ya está registrado con otro DNI. Iniciá sesión o usá otro email.')
  }
  return { destino: email, registrado: false }
}

async function pedirCodigo({ slug, turno: rawTurno, paciente: rawPaciente, id_tyc: idTyc, ip }) {
  const medico = await medicoDisponible(slug)
  const turno = validarTurno(rawTurno)
  const paciente = validarPaciente(rawPaciente)

  const tyc = await pacientesRepo.findActiveTycByMedico(medico.id_medico)
  if (tyc && Number(idTyc) !== Number(tyc.id_tyc)) {
    throw new HttpError(400, `Tenés que aceptar los términos de ${nombreProfesional(medico)}`)
  }

  // Antes de mandar el código: que el horario exista y siga libre.
  if (!(await acceso.medicoAtiendeEnClinica({ idMedico: medico.id_medico, idClinica: turno.id_clinica }))) {
    throw new HttpError(400, 'El consultorio indicado no corresponde al profesional')
  }
  await medicosService.verificarHorarioDisponible({
    idMedico: medico.id_medico,
    idClinica: turno.id_clinica,
    fecha: turno.fecha,
    hora: turno.hora,
    duracionMinutos: turno.duracion_minutos,
    permitirPasado: false,
  })

  const { destino, registrado } = await resolverDestino(paciente)

  const recientes = await repo.contarCodigosRecientes({ email: destino, dni: paciente.dni, minutos: 15 })
  if (recientes.porEmail >= MAX_CODIGOS_EMAIL || recientes.porDni >= MAX_CODIGOS_DNI) {
    throw new HttpError(429, 'Pediste varios códigos seguidos. Esperá unos minutos y volvé a intentar.')
  }

  const token = crypto.randomBytes(16).toString('hex')
  const codigo = String(crypto.randomInt(0, 1000000)).padStart(6, '0')
  await repo.insertarCodigo({
    token,
    idMedico: medico.id_medico,
    email: destino,
    dni: paciente.dni,
    codigoHash: hashCodigo(token, codigo),
    payload: { turno, paciente, id_tyc: tyc?.id_tyc || null },
    ip,
    minutosVigencia: MINUTOS_CODIGO,
  })

  try {
    await sendCodigoReservaEmail({
      to: destino,
      codigo,
      medico,
      fecha: fechaLarga(turno.fecha),
      hora: turno.hora,
    })
  } catch (err) {
    console.error('[reservas] no se pudo enviar el código:', err.message)
    throw new HttpError(502, 'No pudimos enviarte el código. Revisá el email y volvé a intentar.')
  }

  return {
    token,
    email_destino: enmascararEmail(destino),
    // true: el DNI ya tenía cuenta y el código fue al email de esa cuenta.
    email_registrado: registrado,
    vence_en_minutos: MINUTOS_CODIGO,
  }
}

/** Paciente de la reserva: el del DNI (completando su email si no tenía) o uno nuevo. */
async function pacienteParaReserva(fila) {
  const { paciente } = fila.payload
  const existente = await pacientesRepo.findPacienteByDni(paciente.dni)
  if (existente) {
    const usuario = await repo.findUsuarioPaciente(existente.id_usuario)
    if (!usuario || !Number(usuario.activo)) {
      throw new HttpError(409, 'No podemos reservar con ese DNI. Comunicate con el profesional.')
    }
    if (esRelleno(usuario.email)) {
      try {
        await repo.actualizarEmailDeRelleno({ idUsuario: usuario.id_usuario, email: fila.email })
      } catch (err) {
        if (err?.code === 'ER_DUP_ENTRY') {
          throw new HttpError(409, 'Ese email ya está registrado con otro DNI. Iniciá sesión o usá otro email.')
        }
        throw err
      }
    } else if (String(usuario.email).toLowerCase() !== String(fila.email).toLowerCase()) {
      throw new HttpError(409, CODIGO_INVALIDO)
    }
    return { idUsuario: usuario.id_usuario, idPaciente: existente.id_paciente }
  }

  const creado = await authService.registerPaciente({
    email: fila.email,
    // No la conoce nadie: para entrar usa "Crear mi cuenta" u "Olvidé mi contraseña".
    password: `${crypto.randomBytes(16).toString('hex')}Aa1`,
    dni: paciente.dni,
    nombre: paciente.nombre,
    apellido: paciente.apellido,
    telefono: paciente.telefono,
    acepta_tyc: true,
  }, { requireAceptaTyc: true, autoVerificarEmail: true })
  await repo.marcarPasswordPendiente(creado.id_usuario)
  const nuevo = await pacientesRepo.findPacienteByUserId(creado.id_usuario)
  return { idUsuario: creado.id_usuario, idPaciente: nuevo?.id_paciente }
}

async function confirmar({ slug, token, codigo, ip }) {
  const medico = await medicoDisponible(slug)
  const codigoLimpio = String(codigo || '').replace(/\D/g, '')
  if (!/^[a-f0-9]{32}$/.test(String(token || '')) || codigoLimpio.length !== 6) {
    throw new HttpError(400, 'Ingresá el código de 6 números que te mandamos por mail')
  }

  const fila = await repo.findCodigo(token)
  if (!fila || Number(fila.id_medico) !== Number(medico.id_medico)) throw new HttpError(400, CODIGO_INVALIDO)
  if (fila.usado_en) throw new HttpError(409, 'Este código ya se usó.')
  if (Number(fila.vencido)) throw new HttpError(400, CODIGO_INVALIDO)
  if (Number(fila.intentos) >= MAX_INTENTOS) {
    throw new HttpError(429, 'Demasiados intentos. Pedí un código nuevo.')
  }
  if (!iguales(fila.codigo_hash, hashCodigo(token, codigoLimpio))) {
    await repo.sumarIntento(fila.id_reserva_codigo)
    throw new HttpError(400, 'El código no es correcto.')
  }
  if (!(await repo.tomarCodigo(fila.id_reserva_codigo))) {
    throw new HttpError(409, 'Este código ya se usó.')
  }

  let idTurno
  let idUsuario
  try {
    const p = await pacienteParaReserva(fila)
    idUsuario = p.idUsuario
    if (fila.payload.id_tyc && p.idPaciente) {
      await pacientesRepo.insertPacienteTycAceptacion({
        idPaciente: p.idPaciente,
        idMedico: medico.id_medico,
        idTyc: fila.payload.id_tyc,
        ip,
      })
    }
    const creado = await turnosService.crearTurno(
      { ...fila.payload.turno, id_medico: medico.id_medico },
      { rol: 'paciente', idUsuario }
    )
    idTurno = creado.id_turno
  } catch (err) {
    try {
      await repo.liberarCodigo(fila.id_reserva_codigo)
    } catch (e) {
      console.error('[reservas] no se pudo liberar el código:', e.message)
    }
    throw err
  }

  return {
    id_turno: idTurno,
    gestion_token: firmarGestion(idTurno),
    ...(await resumenTurno(idTurno)),
  }
}

// ── "Tu turno" (link firmado del mail) ──────────────────────────────────

function mapTurno(t) {
  return {
    id_turno: t.id_turno,
    estado: t.estado,
    fecha: t.fecha,
    hora: t.hora,
    hora_fin: t.hora_fin,
    tipo_turno: t.tipo_turno,
    profesional: nombreProfesional({ tratamiento: t.medico_tratamiento, nombre: t.medico_nombre, apellido: t.medico_apellido }),
    link_reservas: t.medico_slug ? `/reservar/${t.medico_slug}` : null,
    consultorio: {
      nombre: t.clinica_nombre,
      direccion: t.clinica_direccion,
      ciudad: t.clinica_ciudad,
      link: t.clinica_link,
    },
    puede_cancelar: Boolean(Number(t.futuro)) && ESTADOS_CANCELABLES.has(t.estado),
    paciente_nombre: t.paciente_nombre,
  }
}

async function resumenTurno(idTurno) {
  const t = await repo.findTurnoGestion(idTurno)
  if (!t) throw new HttpError(404, 'Turno no encontrado')
  return {
    turno: mapTurno(t),
    cuenta: {
      // false: se creó al reservar y todavía no eligió contraseña.
      tiene_password: Boolean(Number(t.password_definida)),
      email: enmascararEmail(t.paciente_email),
    },
  }
}

async function turnoDelToken(token) {
  const idTurno = leerGestion(token)
  if (!idTurno) throw new HttpError(404, LINK_INVALIDO)
  const t = await repo.findTurnoGestion(idTurno)
  if (!t) throw new HttpError(404, LINK_INVALIDO)
  return t
}

async function getTurno({ token }) {
  const t = await turnoDelToken(token)
  return resumenTurno(t.id_turno)
}

async function cancelarTurno({ token, motivo }) {
  const t = await turnoDelToken(token)
  if (!mapTurno(t).puede_cancelar) {
    throw new HttpError(409, 'Este turno ya no se puede cancelar.')
  }
  await turnosService.cancelarPorPaciente({
    idTurno: t.id_turno,
    motivo: validateTextField(motivo, 300, 'El motivo', false) || 'Cancelado por el paciente desde el link del mail',
    requesterIdUsuario: t.paciente_id_usuario,
    requesterRol: 'paciente',
  })
  return resumenTurno(t.id_turno)
}

/** "Crear mi cuenta": elige contraseña con los datos que ya dejó al reservar. */
async function crearCuenta({ token, password }) {
  const t = await turnoDelToken(token)
  if (Number(t.password_definida)) {
    throw new HttpError(409, 'Ya tenés una cuenta. Iniciá sesión con tu email y contraseña.')
  }
  const validada = validatePassword(password)
  const ok = await repo.definirPassword({
    idUsuario: t.paciente_id_usuario,
    passwordHash: await bcrypt.hash(validada, 10),
  })
  if (!ok) throw new HttpError(409, 'Ya tenés una cuenta. Iniciá sesión con tu email y contraseña.')
  // El email completo, para iniciar sesión en el momento.
  return { ok: true, email: t.paciente_email }
}

// ── Configuración del profesional ───────────────────────────────────────

function urlReservas(slug) {
  return `${env.FRONTEND_URL}/reservar/${slug}`
}

async function getMiLink({ requesterIdUsuario, requesterRol }) {
  if (requesterRol !== 'medico') throw new HttpError(403, 'Solo los profesionales tienen link de reservas')
  const medico = await repo.findSlugByUserId(requesterIdUsuario)
  if (!medico) throw new HttpError(404, 'Profesional no encontrado')

  let { slug } = medico
  if (!slug) {
    slug = await asignarSlug({ idMedico: medico.id_medico, nombre: medico.nombre, apellido: medico.apellido })
    if (!slug) throw new HttpError(500, 'No se pudo generar tu link de reservas')
  }
  const publico = await repo.findMedicoBySlug(slug)
  return {
    slug,
    url: urlReservas(slug),
    // false: el link existe pero muestra "no está tomando turnos" (sin consultorio activo, membresía vencida...).
    activo: Boolean(Number(publico?.visible)) && Boolean(Number(publico?.permite_turnos)),
  }
}

async function guardarMiLink({ requesterIdUsuario, requesterRol, slug: rawSlug }) {
  if (requesterRol !== 'medico') throw new HttpError(403, 'Solo los profesionales tienen link de reservas')
  const medico = await repo.findSlugByUserId(requesterIdUsuario)
  if (!medico) throw new HttpError(404, 'Profesional no encontrado')

  const slug = String(rawSlug || '').trim().toLowerCase()
  if (!slugValido(slug)) {
    throw new HttpError(400, `El link puede tener letras sin acentos, números y guiones (entre ${SLUG_MIN} y ${SLUG_MAX} caracteres), sin espacios.`)
  }
  if (slug !== medico.slug) {
    try {
      await repo.updateSlug({ idMedico: medico.id_medico, slug })
    } catch (err) {
      if (err?.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'Ese link ya lo usa otro profesional. Probá con otro.')
      throw err
    }
  }
  return getMiLink({ requesterIdUsuario, requesterRol })
}

module.exports = {
  enmascararEmail,
  getPerfil,
  pedirCodigo,
  confirmar,
  getTurno,
  cancelarTurno,
  crearCuenta,
  getMiLink,
  guardarMiLink,
}
