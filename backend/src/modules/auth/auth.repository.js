const { query } = require('../../db/query')
const { vigenteCaseSql } = require('../membresias/vigencia.sql')

async function findUserByEmail(email) {
  const rows = await query(
    `SELECT
       u.id_usuario,
       u.id_rol,
       u.username,
       u.email,
       u.password_hash,
       u.email_verificado,
       u.activo,
       u.guia_inicio_pendiente,
       r.nombre AS rol,
       ms.id_membresia,
       ms.es_trial,
       ms.fecha_inicio_trial,
       ms.fecha_fin_trial,
      COALESCE(mp_fallback.codigo, mp.codigo, ms.plan) AS plan_codigo,
       ms.estado AS membresia_estado,
       ms.pagado_hasta AS membresia_pagado_hasta,
       ${vigenteCaseSql('ms')} AS membresia_activa_vigente,
      COALESCE(mp_fallback.nombre, mp.nombre, ms.plan) AS plan_nombre,
      COALESCE(mp_fallback.permite_turnos, mp.permite_turnos, 1) AS permite_turnos,
      COALESCE(mp_fallback.permite_asistentes, mp.permite_asistentes, 1) AS permite_asistentes,
      COALESCE(mp_fallback.limite_asistentes, mp.limite_asistentes) AS limite_asistentes,
      COALESCE(mp_fallback.permite_publicar_consultorio, mp.permite_publicar_consultorio, 0) AS permite_publicar_consultorio,
      COALESCE(mp_fallback.limite_turnos_mes, mp.limite_turnos_mes) AS limite_turnos_mes,
      COALESCE(mp_fallback.limite_consultorios, mp.limite_consultorios) AS limite_consultorios,
      COALESCE(mp_fallback.permite_recordatorios, mp.permite_recordatorios, 0) AS permite_recordatorios,
       COALESCE(
         CONCAT(p.nombre, ' ', p.apellido),
         CONCAT(m.nombre, ' ', m.apellido),
         CONCAT(g.nombre, ' ', g.apellido),
         CONCAT(a.nombre, ' ', a.apellido),
         CONCAT(pr.nombre, ' ', pr.apellido),
         u.username
       ) AS nombre
     FROM usuarios u
     INNER JOIN roles r ON r.id_rol = u.id_rol
     LEFT JOIN pacientes p ON p.id_usuario = u.id_usuario
     LEFT JOIN medicos m ON m.id_usuario = u.id_usuario
     LEFT JOIN gerentes g ON g.id_usuario = u.id_usuario
     LEFT JOIN asistentes a ON a.id_usuario = u.id_usuario
     LEFT JOIN propietarios pr ON pr.id_usuario = u.id_usuario
     LEFT JOIN (
       SELECT m1.*
       FROM membresias m1
       INNER JOIN (
         SELECT id_usuario, MAX(id_membresia) AS id_membresia
         FROM membresias
         GROUP BY id_usuario
       ) latest ON latest.id_membresia = m1.id_membresia
     ) ms ON ms.id_usuario = u.id_usuario
     LEFT JOIN membresia_planes mp
       ON mp.id_plan = ms.id_plan
     LEFT JOIN membresia_planes mp_fallback
       ON LOWER(mp_fallback.codigo) = LOWER(ms.plan)
     WHERE u.email = :email
     LIMIT 1`,
    { email }
  )
  return rows[0] || null
}

async function findUserById(idUsuario) {
  const rows = await query(
    `SELECT
       u.id_usuario,
       u.id_rol,
       u.username,
       u.email,
       u.password_hash,
       u.email_verificado,
       u.activo,
       u.guia_inicio_pendiente,
       r.nombre AS rol,
       ms.id_membresia,
       ms.es_trial,
       ms.fecha_inicio_trial,
       ms.fecha_fin_trial,
      COALESCE(mp_fallback.codigo, mp.codigo, ms.plan) AS plan_codigo,
       ms.estado AS membresia_estado,
       ms.pagado_hasta AS membresia_pagado_hasta,
       ${vigenteCaseSql('ms')} AS membresia_activa_vigente,
      COALESCE(mp_fallback.nombre, mp.nombre, ms.plan) AS plan_nombre,
      COALESCE(mp_fallback.permite_turnos, mp.permite_turnos, 1) AS permite_turnos,
      COALESCE(mp_fallback.permite_asistentes, mp.permite_asistentes, 1) AS permite_asistentes,
      COALESCE(mp_fallback.limite_asistentes, mp.limite_asistentes) AS limite_asistentes,
      COALESCE(mp_fallback.permite_publicar_consultorio, mp.permite_publicar_consultorio, 0) AS permite_publicar_consultorio,
      COALESCE(mp_fallback.limite_turnos_mes, mp.limite_turnos_mes) AS limite_turnos_mes,
      COALESCE(mp_fallback.limite_consultorios, mp.limite_consultorios) AS limite_consultorios,
      COALESCE(mp_fallback.permite_recordatorios, mp.permite_recordatorios, 0) AS permite_recordatorios,
       COALESCE(
         CONCAT(p.nombre, ' ', p.apellido),
         CONCAT(m.nombre, ' ', m.apellido),
         CONCAT(g.nombre, ' ', g.apellido),
         CONCAT(a.nombre, ' ', a.apellido),
         CONCAT(pr.nombre, ' ', pr.apellido),
         u.username
       ) AS nombre
     FROM usuarios u
     INNER JOIN roles r ON r.id_rol = u.id_rol
     LEFT JOIN pacientes p ON p.id_usuario = u.id_usuario
     LEFT JOIN medicos m ON m.id_usuario = u.id_usuario
     LEFT JOIN gerentes g ON g.id_usuario = u.id_usuario
     LEFT JOIN asistentes a ON a.id_usuario = u.id_usuario
     LEFT JOIN propietarios pr ON pr.id_usuario = u.id_usuario
     LEFT JOIN (
       SELECT m1.*
       FROM membresias m1
       INNER JOIN (
         SELECT id_usuario, MAX(id_membresia) AS id_membresia
         FROM membresias
         GROUP BY id_usuario
       ) latest ON latest.id_membresia = m1.id_membresia
     ) ms ON ms.id_usuario = u.id_usuario
     LEFT JOIN membresia_planes mp
       ON mp.id_plan = ms.id_plan
     LEFT JOIN membresia_planes mp_fallback
       ON LOWER(mp_fallback.codigo) = LOWER(ms.plan)
     WHERE u.id_usuario = :idUsuario
     LIMIT 1`,
    { idUsuario }
  )
  return rows[0] || null
}

/** Recorrido de primera vez: 1 = mostrarlo al entrar, 0 = ya lo vio o lo salteó. */
async function setGuiaInicioPendiente(idUsuario, pendiente) {
  await query(
    'UPDATE usuarios SET guia_inicio_pendiente = :pendiente WHERE id_usuario = :idUsuario',
    { idUsuario, pendiente: pendiente ? 1 : 0 },
  )
}

async function findRoleIdByName(roleName) {
  const rows = await query('SELECT id_rol FROM roles WHERE nombre = :roleName LIMIT 1', { roleName })
  return rows[0]?.id_rol || null
}

async function existsUsername(username) {
  const rows = await query(
    'SELECT 1 AS ok FROM usuarios WHERE username = :username LIMIT 1',
    { username }
  )
  return Boolean(rows[0])
}

async function updateUltimoLogin(idUsuario) {
  await query(
    `UPDATE usuarios
     SET ultimo_login = NOW()
     WHERE id_usuario = :idUsuario`,
    { idUsuario }
  )
}

module.exports = {
  findUserByEmail,
  findUserById,
  findRoleIdByName,
  existsUsername,
  updateUltimoLogin,
  setGuiaInicioPendiente,
}
