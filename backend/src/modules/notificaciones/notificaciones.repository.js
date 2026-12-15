const { query } = require('../../db/query')
const { HOY_SQL } = require('../../db/fechas.sql')
const { vigenteSql } = require('../membresias/vigencia.sql')

/** INSERT IGNORE: si ya existe un aviso con la misma clave para ese usuario, no se repite. */
async function insertar({ idUsuario, tipo, titulo, cuerpo = null, link = null, clave = null, oculta = false }) {
  const result = await query(
    `INSERT IGNORE INTO notificaciones (id_usuario, tipo, titulo, cuerpo, link, clave, oculta, leida_en)
     VALUES (:idUsuario, :tipo, :titulo, :cuerpo, :link, :clave, :oculta, ${oculta ? 'NOW()' : 'NULL'})`,
    { idUsuario, tipo, titulo, cuerpo, link, clave, oculta: oculta ? 1 : 0 }
  )
  return Number(result?.affectedRows || 0) > 0
}

async function listar(idUsuario, limite = 30) {
  // LIMIT va inline: con sentencias preparadas MySQL 8 rechaza el parámetro.
  const n = Math.min(Math.max(Number.parseInt(limite, 10) || 30, 1), 100)
  return query(
    `SELECT id_notificacion, tipo, titulo, cuerpo, link, leida_en, creado_en
     FROM notificaciones
     WHERE id_usuario = :idUsuario AND oculta = 0
     ORDER BY creado_en DESC, id_notificacion DESC
     LIMIT ${n}`,
    { idUsuario }
  )
}

async function contarNoLeidas(idUsuario) {
  const rows = await query(
    `SELECT COUNT(*) AS total FROM notificaciones WHERE id_usuario = :idUsuario AND oculta = 0 AND leida_en IS NULL`,
    { idUsuario }
  )
  return Number(rows[0]?.total || 0)
}

async function marcarLeida({ idUsuario, idNotificacion }) {
  const result = await query(
    `UPDATE notificaciones SET leida_en = COALESCE(leida_en, NOW())
     WHERE id_notificacion = :idNotificacion AND id_usuario = :idUsuario AND oculta = 0`,
    { idUsuario, idNotificacion }
  )
  return Number(result?.affectedRows || 0) > 0
}

async function marcarTodas(idUsuario) {
  const result = await query(
    `UPDATE notificaciones SET leida_en = NOW() WHERE id_usuario = :idUsuario AND leida_en IS NULL`,
    { idUsuario }
  )
  return Number(result?.affectedRows || 0)
}

/** Limpieza: los avisos leídos de más de `dias` días. */
async function borrarLeidasViejas(dias = 90) {
  const n = Math.max(Number.parseInt(dias, 10) || 90, 1)
  const result = await query(
    `DELETE FROM notificaciones WHERE leida_en IS NOT NULL AND creado_en < NOW() - INTERVAL ${n} DAY`
  )
  return Number(result?.affectedRows || 0)
}

async function listarPreferencias(idUsuario) {
  return query(
    `SELECT tipo, campanita, mail FROM notificacion_preferencias WHERE id_usuario = :idUsuario`,
    { idUsuario }
  )
}

async function findPreferencia({ idUsuario, tipo }) {
  const rows = await query(
    `SELECT campanita, mail FROM notificacion_preferencias WHERE id_usuario = :idUsuario AND tipo = :tipo LIMIT 1`,
    { idUsuario, tipo }
  )
  return rows[0] || null
}

async function guardarPreferencia({ idUsuario, tipo, campanita, mail }) {
  await query(
    `INSERT INTO notificacion_preferencias (id_usuario, tipo, campanita, mail)
     VALUES (:idUsuario, :tipo, :campanita, :mail)
     ON DUPLICATE KEY UPDATE campanita = VALUES(campanita), mail = VALUES(mail)`,
    { idUsuario, tipo, campanita: campanita ? 1 : 0, mail: mail ? 1 : 0 }
  )
}

async function listarAdmins() {
  return query(
    `SELECT u.id_usuario
     FROM usuarios u
     INNER JOIN roles r ON r.id_rol = u.id_rol
     WHERE r.nombre = 'admin' AND u.activo = 1`
  )
}

/** Asistentes que ven la agenda del médico (no bloqueados, activos). */
async function listarAsistentesDeAgenda(idMedico) {
  return query(
    `SELECT DISTINCT a.id_usuario
     FROM asistente_permisos ap
     INNER JOIN asistentes a ON a.id_asistente = ap.id_asistente
     INNER JOIN usuarios u ON u.id_usuario = a.id_usuario
     WHERE ap.id_medico = :idMedico
       AND ap.agenda = 1
       AND ap.bloqueado = 0
       AND a.activo = 1
       AND u.activo = 1`,
    { idMedico }
  )
}

async function findMedicoAviso(idMedico) {
  const rows = await query(
    `SELECT m.id_medico, m.id_usuario, m.nombre, m.apellido, m.tratamiento, u.email,
            COALESCE(m.notif_turno_nuevo, 1) AS notif_turno_nuevo,
            COALESCE(m.notif_cancelacion, 1) AS notif_cancelacion,
            COALESCE(m.enviar_recetas_mail, 1) AS enviar_recetas_mail
     FROM medicos m
     INNER JOIN usuarios u ON u.id_usuario = m.id_usuario
     WHERE m.id_medico = :idMedico
     LIMIT 1`,
    { idMedico }
  )
  return rows[0] || null
}

async function findMedicoAvisoByUserId(idUsuario) {
  const rows = await query(`SELECT id_medico FROM medicos WHERE id_usuario = :idUsuario LIMIT 1`, { idUsuario })
  return rows[0] ? findMedicoAviso(rows[0].id_medico) : null
}

async function actualizarMailMedico({ idMedico, notifTurnoNuevo, notifCancelacion, enviarRecetasMail }) {
  await query(
    `UPDATE medicos
     SET notif_turno_nuevo = :notifTurnoNuevo,
         notif_cancelacion = :notifCancelacion,
         enviar_recetas_mail = :enviarRecetasMail
     WHERE id_medico = :idMedico`,
    {
      idMedico,
      notifTurnoNuevo: notifTurnoNuevo ? 1 : 0,
      notifCancelacion: notifCancelacion ? 1 : 0,
      enviarRecetasMail: enviarRecetasMail ? 1 : 0,
    }
  )
}

/**
 * Cuentas profesionales (médico, gerente, dueño de consultorio) cuya
 * membresía propia vigente vence entre hoy y dentro de `dias` días.
 * Vence: fin de la prueba si es de prueba; si no, pagado_hasta.
 */
async function membresiasPorVencer(dias = 5) {
  const n = Math.max(Number.parseInt(dias, 10) || 5, 0)
  return query(
    `SELECT u.id_usuario, u.email, r.nombre AS rol, m.es_trial,
            DATE_FORMAT(CASE WHEN m.es_trial = 1 THEN m.fecha_fin_trial ELSE m.pagado_hasta END, '%Y-%m-%d') AS vence
     FROM membresias m
     INNER JOIN usuarios u ON u.id_usuario = m.id_usuario AND u.activo = 1
     INNER JOIN roles r ON r.id_rol = u.id_rol AND r.nombre IN ('medico', 'gerente', 'propietario')
     WHERE m.id_membresia = (SELECT MAX(m2.id_membresia) FROM membresias m2 WHERE m2.id_usuario = m.id_usuario)
       AND ${vigenteSql('m')}
       AND (CASE WHEN m.es_trial = 1 THEN m.fecha_fin_trial ELSE m.pagado_hasta END)
           BETWEEN ${HOY_SQL} AND ${HOY_SQL} + INTERVAL ${n} DAY`
  )
}

module.exports = {
  insertar,
  listar,
  contarNoLeidas,
  marcarLeida,
  marcarTodas,
  borrarLeidasViejas,
  listarPreferencias,
  findPreferencia,
  guardarPreferencia,
  listarAdmins,
  listarAsistentesDeAgenda,
  findMedicoAviso,
  findMedicoAvisoByUserId,
  actualizarMailMedico,
  membresiasPorVencer,
}
