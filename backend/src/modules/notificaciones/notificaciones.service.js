const HttpError = require('../../utils/httpError')
const env = require('../../config/env')
const repo = require('./notificaciones.repository')
const { sendAvisoEmail } = require('../../utils/mailer')

/**
 * Avisos que el profesional puede configurar, en el orden en que se muestran.
 * `mailColumna`: para estos tres, el mail se guarda en la columna de medicos
 * que ya existía (y que usan los mails de turnos y recetas); el resto guarda
 * todo en notificacion_preferencias.
 */
const TIPOS_PROFESIONAL = [
  { tipo: 'turno_nuevo', label: 'Turno nuevo', descripcion: 'Campanita: cuando un paciente reserva online. Mail: cualquier turno nuevo de tu agenda.', mailColumna: 'notif_turno_nuevo' },
  { tipo: 'cancelacion', label: 'Turno cancelado', descripcion: 'Campanita: cuando cancela el paciente. Mail: cualquier cancelación.', mailColumna: 'notif_cancelacion' },
  { tipo: 'receta', label: 'Pedido de receta', descripcion: 'Cuando un paciente pide una receta.', mailColumna: 'enviar_recetas_mail' },
  { tipo: 'mensaje', label: 'Mensaje de un paciente', descripcion: 'Cuando un paciente te escribe.' },
  { tipo: 'plan', label: 'Cambio de plan', descripcion: 'Cuando se aprueba o se rechaza un cambio de plan.' },
  { tipo: 'membresia', label: 'Membresía por vencer', descripcion: '5 días antes de que termine la prueba o venza el pago.' },
  { tipo: 'tope_turnos', label: 'Tope de turnos online', descripcion: 'Al llegar al 80% y al 100% de los turnos online del mes de tu plan.' },
]

const TIPOS_POR_CLAVE = new Map(TIPOS_PROFESIONAL.map((t) => [t.tipo, t]))

function recortar(valor, max) {
  if (valor === null || valor === undefined) return null
  const s = String(valor).replace(/\s+/g, ' ').trim()
  return s.length > max ? `${s.slice(0, max - 1)}…` : s
}

// ── Preferencias ────────────────────────────────────────────────────────

async function preferenciaDe(idUsuario, tipo) {
  try {
    const fila = await repo.findPreferencia({ idUsuario, tipo })
    return {
      campanita: fila ? Boolean(Number(fila.campanita)) : true,
      mail: fila ? Boolean(Number(fila.mail)) : true,
    }
  } catch (err) {
    console.error('[notificaciones] no se pudo leer la preferencia:', err.message)
    return { campanita: true, mail: true }
  }
}

/** Mail de los tipos que no tienen columna en medicos (mensaje, plan, membresía, tope). */
async function quiereMail(idUsuario, tipo) {
  if (!idUsuario) return true
  return (await preferenciaDe(idUsuario, tipo)).mail
}

// ── Envío ───────────────────────────────────────────────────────────────
// Nada de esto corta la acción que lo dispara: un aviso que falla se loguea.

/** Aviso en la campanita de un usuario, si lo tiene activado para ese tipo. */
async function notificar({ idUsuario, tipo, titulo, cuerpo = null, link = null, clave = null, forzar = false }) {
  if (!idUsuario || !tipo || !titulo) return false
  try {
    if (!forzar && !(await preferenciaDe(idUsuario, tipo)).campanita) return false
    return await repo.insertar({
      idUsuario,
      tipo,
      titulo: recortar(titulo, 160),
      cuerpo: recortar(cuerpo, 500),
      link: recortar(link, 255),
      clave: recortar(clave, 120),
    })
  } catch (err) {
    console.error('[notificaciones] no se pudo guardar el aviso:', err.message)
    return false
  }
}

/**
 * Aviso al profesional por los canales que eligió: campanita y/o mail.
 * Solo para los tipos sin mail propio (plan, membresía, tope de turnos).
 * Con `clave`, si la campanita ya tenía ese aviso tampoco se repite el mail.
 */
async function avisarProfesional({ idUsuario, email, tipo, titulo, cuerpo = null, link = null, clave = null, lineasMail = null }) {
  if (!idUsuario) return
  const pref = await preferenciaDe(idUsuario, tipo)

  let nuevo = true
  if (pref.campanita) {
    nuevo = await notificar({ idUsuario, tipo, titulo, cuerpo, link, clave, forzar: true })
  } else if (clave && pref.mail) {
    // Sin campanita igual se guarda una marca oculta de "ya avisado", para
    // no mandar el mismo mail cada vez que corre el job.
    try {
      nuevo = await repo.insertar({ idUsuario, tipo, titulo: recortar(titulo, 160), clave: recortar(clave, 120), oculta: true })
    } catch (err) {
      console.error('[notificaciones] no se pudo registrar el aviso por mail:', err.message)
      nuevo = false
    }
  }

  if (pref.mail && email && nuevo) {
    try {
      await sendAvisoEmail({ to: email, titulo, lineas: lineasMail || (cuerpo ? [cuerpo] : []), link })
    } catch (err) {
      console.error('[notificaciones] no se pudo enviar el aviso por mail:', err.message)
    }
  }
}

/** Aviso de agenda: al médico (según su campanita) y a sus asistentes con acceso a la agenda. */
async function avisarAgenda({ idMedico, idUsuarioMedico, tipo, titulo, cuerpo = null, linkMedico = '/medico?tab=agenda' }) {
  if (idUsuarioMedico) {
    await notificar({ idUsuario: idUsuarioMedico, tipo, titulo, cuerpo, link: linkMedico })
  }
  let asistentes = []
  try {
    asistentes = await repo.listarAsistentesDeAgenda(idMedico)
  } catch (err) {
    console.error('[notificaciones] no se pudieron leer los asistentes:', err.message)
  }
  for (const a of asistentes) {
    await notificar({ idUsuario: a.id_usuario, tipo, titulo, cuerpo, link: '/asistente', forzar: true })
  }
}

/**
 * Aviso al administrador: campanita de cada admin activo y mail a
 * ADMIN_NOTIF_EMAIL (si está configurado).
 */
async function avisarAdmins({ tipo, titulo, cuerpo = null, link = '/admin', clave = null, lineasMail = null }) {
  let admins = []
  try {
    admins = await repo.listarAdmins()
  } catch (err) {
    console.error('[notificaciones] no se pudieron leer los administradores:', err.message)
  }
  for (const a of admins) {
    await notificar({ idUsuario: a.id_usuario, tipo, titulo, cuerpo, link, clave, forzar: true })
  }

  if (env.ADMIN_NOTIF_EMAIL) {
    try {
      await sendAvisoEmail({ to: env.ADMIN_NOTIF_EMAIL, titulo, lineas: lineasMail || (cuerpo ? [cuerpo] : []), link })
    } catch (err) {
      console.error('[notificaciones] no se pudo enviar el aviso al administrador:', err.message)
    }
  }
}

const NOMBRES_PLAN = {
  inicial: 'Agenda Inicial',
  medio: 'Agenda',
  profesional: 'Agenda + Equipo',
  empresarial: 'Clínica',
  espacios: 'Espacios',
}

const ROLES_CUENTA = {
  medico: 'Profesional',
  gerente: 'Gerente de clínica',
  propietario: 'Dueño de consultorios',
}

function nombrePlan(codigo) {
  return NOMBRES_PLAN[String(codigo || '').toLowerCase()] || codigo || 'sin plan'
}

/** Aviso al administrador de una cuenta profesional nueva (empieza la prueba de 30 días). */
async function avisarCuentaNueva({ rol, nombre, apellido, email, plan, especialidad = null, ciudad = null, provincia = null, clinica = null }) {
  const quien = [nombre, apellido].filter(Boolean).join(' ')
  const tipoCuenta = ROLES_CUENTA[rol] || rol
  const lugar = [ciudad, provincia].filter(Boolean).join(', ')
  const lineasMail = [
    `${tipoCuenta}: ${quien}`,
    especialidad ? `Especialidad: ${especialidad}` : null,
    clinica ? `Clínica: ${clinica}` : null,
    `Plan elegido: ${nombrePlan(plan)}`,
    `Mail: ${email}`,
    lugar ? `Ciudad: ${lugar}` : null,
    'Empieza con 30 días de prueba gratis.',
  ].filter(Boolean)

  await avisarAdmins({
    tipo: 'cuenta_nueva',
    titulo: `Nueva cuenta: ${quien} (${tipoCuenta.toLowerCase()})`,
    cuerpo: [especialidad, nombrePlan(plan), lugar].filter(Boolean).join(' · '),
    link: '/admin',
    lineasMail,
  })
}

// ── Campanita (API) ─────────────────────────────────────────────────────

async function listarMias({ requesterIdUsuario, limite }) {
  const [items, noLeidas] = await Promise.all([
    repo.listar(requesterIdUsuario, limite),
    repo.contarNoLeidas(requesterIdUsuario),
  ])
  return { no_leidas: noLeidas, items }
}

async function contarMias({ requesterIdUsuario }) {
  return { no_leidas: await repo.contarNoLeidas(requesterIdUsuario) }
}

async function marcarLeida({ requesterIdUsuario, idNotificacion }) {
  const id = Number(idNotificacion)
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Notificación inválida')
  const ok = await repo.marcarLeida({ idUsuario: requesterIdUsuario, idNotificacion: id })
  if (!ok) throw new HttpError(404, 'Notificación no encontrada')
  return { ok: true }
}

async function marcarTodas({ requesterIdUsuario }) {
  return { marcadas: await repo.marcarTodas(requesterIdUsuario) }
}

// ── Preferencias (API, solo profesionales) ──────────────────────────────

async function medicoDelUsuario(requesterIdUsuario, requesterRol) {
  if (requesterRol !== 'medico') {
    throw new HttpError(403, 'Solo los profesionales configuran sus avisos')
  }
  const medico = await repo.findMedicoAvisoByUserId(requesterIdUsuario)
  if (!medico) throw new HttpError(404, 'Profesional no encontrado')
  return medico
}

async function getPreferencias({ requesterIdUsuario, requesterRol }) {
  const medico = await medicoDelUsuario(requesterIdUsuario, requesterRol)
  const guardadas = new Map((await repo.listarPreferencias(requesterIdUsuario)).map((p) => [p.tipo, p]))

  return TIPOS_PROFESIONAL.map(({ tipo, label, descripcion, mailColumna }) => {
    const fila = guardadas.get(tipo)
    return {
      tipo,
      label,
      descripcion,
      campanita: fila ? Boolean(Number(fila.campanita)) : true,
      mail: mailColumna ? Boolean(Number(medico[mailColumna])) : (fila ? Boolean(Number(fila.mail)) : true),
    }
  })
}

async function guardarPreferencias({ requesterIdUsuario, requesterRol, preferencias }) {
  const medico = await medicoDelUsuario(requesterIdUsuario, requesterRol)
  if (!Array.isArray(preferencias)) {
    throw new HttpError(400, 'Faltan las preferencias')
  }

  const actuales = new Map((await getPreferencias({ requesterIdUsuario, requesterRol })).map((p) => [p.tipo, p]))
  for (const p of preferencias) {
    if (!TIPOS_POR_CLAVE.has(p?.tipo)) {
      throw new HttpError(400, `Tipo de aviso desconocido: ${p?.tipo}`)
    }
    actuales.set(p.tipo, { ...actuales.get(p.tipo), campanita: Boolean(p.campanita), mail: Boolean(p.mail) })
  }

  for (const { tipo, mailColumna } of TIPOS_PROFESIONAL) {
    const p = actuales.get(tipo)
    await repo.guardarPreferencia({ idUsuario: requesterIdUsuario, tipo, campanita: p.campanita, mail: mailColumna ? true : p.mail })
  }

  await repo.actualizarMailMedico({
    idMedico: medico.id_medico,
    notifTurnoNuevo: actuales.get('turno_nuevo').mail,
    notifCancelacion: actuales.get('cancelacion').mail,
    enviarRecetasMail: actuales.get('receta').mail,
  })

  return getPreferencias({ requesterIdUsuario, requesterRol })
}

module.exports = {
  TIPOS_PROFESIONAL,
  notificar,
  quiereMail,
  avisarProfesional,
  avisarAgenda,
  avisarAdmins,
  avisarCuentaNueva,
  nombrePlan,
  listarMias,
  contarMias,
  marcarLeida,
  marcarTodas,
  getPreferencias,
  guardarPreferencias,
}
