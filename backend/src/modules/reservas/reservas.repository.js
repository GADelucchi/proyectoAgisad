const { query } = require('../../db/query')
const { VISIBLE_EN_BUSCADOR } = require('../medicos/medicos.repository')
const { AHORA_SQL } = require('../../db/fechas.sql')

const JOINS_MEDICO = `
  FROM medicos m
  INNER JOIN usuarios u ON u.id_usuario = m.id_usuario
  LEFT JOIN ciudades c ON c.id_ciudad = m.id_ciudad
  LEFT JOIN especialidades e ON e.id_especialidad = m.id_especialidad
  LEFT JOIN membresias ms ON ms.id_membresia = (
    SELECT MAX(id_membresia) FROM membresias WHERE id_usuario = u.id_usuario
  )
  LEFT JOIN membresia_planes mp ON mp.id_plan = ms.id_plan`

/**
 * Profesional del link de reservas. `visible` usa la misma regla que el
 * buscador (cuenta activa y verificada, membresía vigente propia o de su
 * clínica, al menos un consultorio activo).
 */
async function findMedicoBySlug(slug) {
  const rows = await query(
    `SELECT
       m.id_medico,
       m.id_usuario,
       m.slug,
       m.nombre,
       m.apellido,
       m.tratamiento,
       m.bio,
       m.foto_url,
       c.nombre AS ciudad,
       e.nombre AS especialidad,
       COALESCE(mp.permite_turnos, 1) AS permite_turnos,
       CASE WHEN ${VISIBLE_EN_BUSCADOR} THEN 1 ELSE 0 END AS visible
     ${JOINS_MEDICO}
     WHERE m.slug = :slug
     LIMIT 1`,
    { slug }
  )
  return rows[0] || null
}

async function findSlugByUserId(idUsuario) {
  const rows = await query(
    `SELECT id_medico, slug, nombre, apellido FROM medicos WHERE id_usuario = :idUsuario LIMIT 1`,
    { idUsuario }
  )
  return rows[0] || null
}

/** Slugs que empiezan con `base` (para elegir base, base-2, base-3...). */
async function listSlugsParecidos(base) {
  const rows = await query(
    `SELECT slug FROM medicos WHERE slug = :base OR slug LIKE CONCAT(:base, '-%')`,
    { base }
  )
  return rows.map((r) => r.slug)
}

/** Guarda el slug. Con uno repetido MySQL responde ER_DUP_ENTRY. */
async function updateSlug({ idMedico, slug }) {
  const result = await query(
    `UPDATE medicos SET slug = :slug WHERE id_medico = :idMedico`,
    { idMedico, slug }
  )
  return Number(result?.affectedRows || 0) > 0
}

async function listMedicosSinSlug(limite = 500) {
  const n = Math.min(Math.max(Number.parseInt(limite, 10) || 500, 1), 5000)
  return query(`SELECT id_medico, nombre, apellido FROM medicos WHERE slug IS NULL ORDER BY id_medico LIMIT ${n}`)
}

// ── Códigos de confirmación ─────────────────────────────────────────────

/** Códigos pedidos para ese email o DNI en los últimos `minutos` (límite de envíos). */
async function contarCodigosRecientes({ email, dni, minutos }) {
  const rows = await query(
    `SELECT
       SUM(email = :email) AS por_email,
       SUM(dni = :dni) AS por_dni
     FROM reserva_codigos
     WHERE creado_en >= NOW() - INTERVAL ${Number.parseInt(minutos, 10) || 15} MINUTE
       AND (email = :email OR dni = :dni)`,
    { email, dni }
  )
  return { porEmail: Number(rows[0]?.por_email || 0), porDni: Number(rows[0]?.por_dni || 0) }
}

async function insertarCodigo({ token, idMedico, email, dni, codigoHash, payload, ip, minutosVigencia }) {
  await query(
    `INSERT INTO reserva_codigos (token, id_medico, email, dni, codigo_hash, payload, ip, expira_en)
     VALUES (:token, :idMedico, :email, :dni, :codigoHash, :payload, :ip,
             NOW() + INTERVAL ${Number.parseInt(minutosVigencia, 10) || 10} MINUTE)`,
    { token, idMedico, email, dni, codigoHash, payload: JSON.stringify(payload), ip: ip || null }
  )
}

async function findCodigo(token) {
  const rows = await query(
    `SELECT id_reserva_codigo, token, id_medico, email, dni, codigo_hash, payload, intentos, usado_en,
            expira_en < NOW() AS vencido
     FROM reserva_codigos
     WHERE token = :token
     LIMIT 1`,
    { token }
  )
  const fila = rows[0]
  if (!fila) return null
  return {
    ...fila,
    payload: typeof fila.payload === 'string' ? JSON.parse(fila.payload) : fila.payload,
  }
}

async function sumarIntento(idReservaCodigo) {
  await query(
    `UPDATE reserva_codigos SET intentos = intentos + 1 WHERE id_reserva_codigo = :id`,
    { id: idReservaCodigo }
  )
}

/** Marca el código como usado. Solo uno de dos pedidos simultáneos lo logra. */
async function tomarCodigo(idReservaCodigo) {
  const result = await query(
    `UPDATE reserva_codigos SET usado_en = NOW()
     WHERE id_reserva_codigo = :id AND usado_en IS NULL AND expira_en >= NOW()`,
    { id: idReservaCodigo }
  )
  return Number(result?.affectedRows || 0) > 0
}

/** Si la reserva falló después de tomar el código, se libera para reintentar. */
async function liberarCodigo(idReservaCodigo) {
  await query(
    `UPDATE reserva_codigos SET usado_en = NULL WHERE id_reserva_codigo = :id`,
    { id: idReservaCodigo }
  )
}

async function borrarCodigosViejos() {
  const result = await query(`DELETE FROM reserva_codigos WHERE expira_en < NOW() - INTERVAL 1 DAY`)
  return Number(result?.affectedRows || 0)
}

// ── Paciente y cuenta ───────────────────────────────────────────────────

async function findUsuarioPaciente(idUsuario) {
  const rows = await query(
    `SELECT u.id_usuario, u.email, u.password_definida, u.activo, p.id_paciente, p.nombre, p.apellido, p.dni
     FROM usuarios u
     INNER JOIN pacientes p ON p.id_usuario = u.id_usuario
     WHERE u.id_usuario = :idUsuario
     LIMIT 1`,
    { idUsuario }
  )
  return rows[0] || null
}

async function findUsuarioByEmail(email) {
  const rows = await query(
    `SELECT u.id_usuario, p.dni
     FROM usuarios u
     LEFT JOIN pacientes p ON p.id_usuario = u.id_usuario
     WHERE u.email = :email
     LIMIT 1`,
    { email }
  )
  return rows[0] || null
}

/** Reemplaza el email de relleno por el que el paciente confirmó con el código. */
async function actualizarEmailDeRelleno({ idUsuario, email }) {
  const result = await query(
    `UPDATE usuarios SET email = :email, email_verificado = 1
     WHERE id_usuario = :idUsuario AND email LIKE '%@sin-email.local'`,
    { idUsuario, email }
  )
  return Number(result?.affectedRows || 0) > 0
}

async function marcarPasswordPendiente(idUsuario) {
  await query(`UPDATE usuarios SET password_definida = 0 WHERE id_usuario = :idUsuario`, { idUsuario })
}

/** "Crear mi cuenta": solo si todavía no eligió contraseña. */
async function definirPassword({ idUsuario, passwordHash }) {
  const result = await query(
    `UPDATE usuarios SET password_hash = :passwordHash, password_definida = 1, email_verificado = 1
     WHERE id_usuario = :idUsuario AND password_definida = 0`,
    { idUsuario, passwordHash }
  )
  return Number(result?.affectedRows || 0) > 0
}

/** Turno para la pantalla "Tu turno" (link firmado). */
async function findTurnoGestion(idTurno) {
  const rows = await query(
    `SELECT
       t.id_turno,
       t.id_medico,
       t.estado,
       DATE_FORMAT(t.fecha, '%Y-%m-%d') AS fecha,
       DATE_FORMAT(t.hora_inicio, '%H:%i') AS hora,
       DATE_FORMAT(t.hora_fin, '%H:%i') AS hora_fin,
       TIMESTAMP(t.fecha, t.hora_inicio) > ${AHORA_SQL} AS futuro,
       tt.nombre AS tipo_turno,
       cl.nombre AS clinica_nombre,
       cl.direccion AS clinica_direccion,
       cl.link AS clinica_link,
       ci.nombre AS clinica_ciudad,
       m.nombre AS medico_nombre,
       m.apellido AS medico_apellido,
       m.tratamiento AS medico_tratamiento,
       m.slug AS medico_slug,
       p.id_usuario AS paciente_id_usuario,
       p.nombre AS paciente_nombre,
       u.email AS paciente_email,
       u.password_definida
     FROM turnos t
     INNER JOIN medicos m ON m.id_medico = t.id_medico
     INNER JOIN pacientes p ON p.id_paciente = t.id_paciente
     INNER JOIN usuarios u ON u.id_usuario = p.id_usuario
     LEFT JOIN clinicas cl ON cl.id_clinica = t.id_clinica
     LEFT JOIN ciudades ci ON ci.id_ciudad = cl.id_ciudad
     LEFT JOIN medico_tipos_turno tt ON tt.id_tipo_turno = t.id_tipo_turno
     WHERE t.id_turno = :idTurno
     LIMIT 1`,
    { idTurno }
  )
  return rows[0] || null
}

module.exports = {
  findMedicoBySlug,
  findSlugByUserId,
  listSlugsParecidos,
  updateSlug,
  listMedicosSinSlug,
  contarCodigosRecientes,
  insertarCodigo,
  findCodigo,
  sumarIntento,
  tomarCodigo,
  liberarCodigo,
  borrarCodigosViejos,
  findUsuarioPaciente,
  findUsuarioByEmail,
  actualizarEmailDeRelleno,
  marcarPasswordPendiente,
  definirPassword,
  findTurnoGestion,
}
