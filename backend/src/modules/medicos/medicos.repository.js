const { query, pool } = require('../../db/query')
const { vigenteSql } = require('../membresias/vigencia.sql')
const { HOY_SQL } = require('../../db/fechas.sql')

/**
 * Quién aparece en el buscador público: usuario activo con el email
 * verificado, membresía vigente (propia o cubierta por un gerente) y al menos
 * un consultorio activo. Así el paciente no elige a alguien que después le
 * rechaza el turno con un 402.
 *
 * Solo se aplica al listado. Pedido por id (perfil, wizard, cancelar un turno
 * ya tomado) el profesional se sigue viendo: si no puede tomar turnos, lo
 * corta crearTurno con un mensaje claro.
 */
const VISIBLE_EN_BUSCADOR = `
  u.activo = 1
  AND u.email_verificado = 1
  AND (
    ${vigenteSql('ms')}
    OR EXISTS (
      SELECT 1
      FROM gerente_medico_beneficios gmb
      INNER JOIN gerentes g ON g.id_gerente = gmb.id_gerente
      INNER JOIN membresias mg ON mg.id_membresia = (
        SELECT MAX(id_membresia) FROM membresias WHERE id_usuario = g.id_usuario
      )
      WHERE gmb.id_medico = m.id_medico
        AND gmb.activo = 1
        AND gmb.cubre_membresia = 1
        AND ${vigenteSql('mg')}
    )
  )
  AND EXISTS (
    SELECT 1
    FROM medico_clinicas mcv
    INNER JOIN clinicas cv ON cv.id_clinica = mcv.id_clinica AND cv.activo = 1
    WHERE mcv.id_medico = m.id_medico
      AND mcv.activo = 1
  )`

async function listMedicos({ q, idEspecialidad, idCiudad, idMedico }) {
  const params = {
    idMedico: idMedico || null,
    q: q || null,
    idEspecialidad: idEspecialidad || null,
    idCiudad: idCiudad || null,
  }

  const sqlNewSchema = `
    SELECT
      m.id_medico,
      m.nombre,
      m.apellido,
      m.tratamiento,
      m.matricula,
      m.telefono,
      m.id_ciudad,
      c.nombre AS ciudad,
      e.nombre AS especialidad,
      COALESCE(mp.permite_turnos, 1) AS permite_turnos
    FROM medicos m
    INNER JOIN usuarios u ON u.id_usuario = m.id_usuario
    LEFT JOIN ciudades c ON c.id_ciudad = m.id_ciudad
    LEFT JOIN especialidades e ON e.id_especialidad = m.id_especialidad
    LEFT JOIN (
      SELECT m1.*
      FROM membresias m1
      INNER JOIN (
        SELECT id_usuario, MAX(id_membresia) AS id_membresia
        FROM membresias
        GROUP BY id_usuario
      ) latest ON latest.id_membresia = m1.id_membresia
    ) ms ON ms.id_usuario = u.id_usuario
    LEFT JOIN membresia_planes mp ON mp.id_plan = ms.id_plan OR LOWER(mp.codigo) = LOWER(ms.plan)
    WHERE 1=1
      AND (:idMedico IS NOT NULL OR (${VISIBLE_EN_BUSCADOR}))
      AND (:idMedico IS NULL OR m.id_medico = :idMedico)
      AND (:idEspecialidad IS NULL OR m.id_especialidad = :idEspecialidad)
      AND (:idCiudad IS NULL OR m.id_ciudad = :idCiudad)
      AND (
        :q IS NULL
        OR m.nombre LIKE CONCAT('%', :q, '%')
        OR m.apellido LIKE CONCAT('%', :q, '%')
      )
    ORDER BY m.apellido, m.nombre
  `

  try {
    return await query(sqlNewSchema, params)
  } catch (err) {
    if (err?.code !== 'ER_BAD_FIELD_ERROR') throw err

    const sqlOldSchema = `
      SELECT
        m.id_medico,
        m.nombre,
        m.apellido,
        m.matricula_prov AS matricula,
        m.telefono,
        m.id_ciudad,
        c.nombre AS ciudad,
        NULL AS especialidad,
        COALESCE(mp.permite_turnos, 1) AS permite_turnos
      FROM medicos m
      INNER JOIN usuarios u ON u.id_usuario = m.id_usuario
      LEFT JOIN ciudades c ON c.id_ciudad = m.id_ciudad
      LEFT JOIN (
        SELECT m1.*
        FROM membresias m1
        INNER JOIN (
          SELECT id_usuario, MAX(id_membresia) AS id_membresia
          FROM membresias
          GROUP BY id_usuario
        ) latest ON latest.id_membresia = m1.id_membresia
      ) ms ON ms.id_usuario = u.id_usuario
      LEFT JOIN membresia_planes mp ON mp.id_plan = ms.id_plan OR LOWER(mp.codigo) = LOWER(ms.plan)
      WHERE 1=1
        AND (:idMedico IS NULL OR m.id_medico = :idMedico)
        AND (:idCiudad IS NULL OR m.id_ciudad = :idCiudad)
        AND (
          :q IS NULL
          OR m.nombre LIKE CONCAT('%', :q, '%')
          OR m.apellido LIKE CONCAT('%', :q, '%')
        )
      ORDER BY m.apellido, m.nombre
    `

    return query(sqlOldSchema, params)
  }
}

async function findDisponibilidadByMedicoClinicaDia({ idMedico, idClinica, diaSemana }) {
  const sql = `
    SELECT id_disponibilidad,
           DATE_FORMAT(hora_inicio, '%H:%i') AS hora_inicio,
           DATE_FORMAT(hora_fin, '%H:%i') AS hora_fin,
           duracion_turno
    FROM medico_disponibilidad
    WHERE id_medico = :idMedico
      AND id_clinica = :idClinica
      AND dia_semana = :diaSemana
      AND activo = 1
    ORDER BY hora_inicio
  `

  return query(sql, {
    idMedico,
    idClinica,
    diaSemana,
  })
}

/** Franjas semanales de todos los días, para calcular un rango de fechas. */
async function findDisponibilidadByMedicoClinica({ idMedico, idClinica }) {
  return query(
    `SELECT id_disponibilidad,
            dia_semana,
            DATE_FORMAT(hora_inicio, '%H:%i') AS hora_inicio,
            DATE_FORMAT(hora_fin, '%H:%i') AS hora_fin,
            duracion_turno
     FROM medico_disponibilidad
     WHERE id_medico = :idMedico
       AND id_clinica = :idClinica
       AND activo = 1
     ORDER BY dia_semana, hora_inicio`,
    { idMedico, idClinica }
  )
}

async function findExtraDisponibilidadByMedicoClinicaRango({ idMedico, idClinica, desde, hasta }) {
  return query(
    `SELECT
       id_excepcion,
       DATE_FORMAT(fecha, '%Y-%m-%d') AS fecha,
       DATE_FORMAT(hora_inicio, '%H:%i') AS hora_inicio,
       DATE_FORMAT(hora_fin, '%H:%i') AS hora_fin
     FROM medico_disponibilidad_excepciones
     WHERE id_medico = :idMedico
       AND id_clinica = :idClinica
       AND fecha BETWEEN :desde AND :hasta
       AND tipo = 'extra'
     ORDER BY fecha, hora_inicio`,
    { idMedico, idClinica, desde, hasta }
  )
}

async function findExtraDisponibilidadByMedicoClinicaFecha({ idMedico, idClinica, fecha }) {
  return query(
    `SELECT
       id_excepcion,
       DATE_FORMAT(hora_inicio, '%H:%i') AS hora_inicio,
       DATE_FORMAT(hora_fin, '%H:%i') AS hora_fin
     FROM medico_disponibilidad_excepciones
     WHERE id_medico = :idMedico
       AND id_clinica = :idClinica
       AND fecha = :fecha
       AND tipo = 'extra'
     ORDER BY hora_inicio`,
    { idMedico, idClinica, fecha }
  )
}

async function findTurnosTomados({ idMedico, fecha }) {
  return query(
    `SELECT DATE_FORMAT(hora_inicio, '%H:%i') AS hora,
            DATE_FORMAT(hora_fin, '%H:%i') AS hora_fin,
            motivo AS motivo_consulta
     FROM turnos
     WHERE id_medico = :idMedico
       AND fecha = :fecha
       AND estado NOT IN ('cancelado', 'cancelado_paciente', 'cancelado_clinica')`,
    { idMedico, fecha }
  )
}

async function findTurnosTomadosRango({ idMedico, desde, hasta }) {
  return query(
    `SELECT DATE_FORMAT(fecha, '%Y-%m-%d') AS fecha,
            DATE_FORMAT(hora_inicio, '%H:%i') AS hora,
            DATE_FORMAT(hora_fin, '%H:%i') AS hora_fin,
            motivo AS motivo_consulta
     FROM turnos
     WHERE id_medico = :idMedico
       AND fecha BETWEEN :desde AND :hasta
       AND estado NOT IN ('cancelado', 'cancelado_paciente', 'cancelado_clinica')`,
    { idMedico, desde, hasta }
  )
}

async function findTurnosFuturosByMedico(idMedico) {
  return query(
    `SELECT t.id_turno,
            DATE_FORMAT(t.fecha, '%d/%m/%Y') AS fecha,
            DATE_FORMAT(t.fecha, '%Y-%m-%d') AS fecha_iso,
            DATE_FORMAT(t.hora_inicio, '%H:%i') AS hora,
            DATE_FORMAT(t.hora_fin, '%H:%i') AS hora_fin,
            t.id_clinica,
            c.nombre AS clinica_nombre,
            p.nombre AS paciente_nombre,
            p.apellido AS paciente_apellido
     FROM turnos t
     INNER JOIN pacientes p ON p.id_paciente = t.id_paciente
     LEFT JOIN clinicas c ON c.id_clinica = t.id_clinica
     WHERE t.id_medico = :idMedico
       AND t.fecha >= ${HOY_SQL}
       AND t.estado IN ('pendiente', 'confirmado', 'en_curso')
     ORDER BY t.fecha, t.hora_inicio`,
    { idMedico }
  )
}

async function findMedicoIdByUserId(idUsuario) {
  const rows = await query(
    `SELECT id_medico
     FROM medicos
     WHERE id_usuario = :idUsuario
     LIMIT 1`,
    { idUsuario }
  )
  return rows[0]?.id_medico || null
}

async function findActiveTycByMedico(idMedico) {
  const rows = await query(
    `SELECT id_tyc, id_medico, version, texto, activo, creado_en
     FROM medico_tyc
     WHERE id_medico = :idMedico
       AND activo = 1
     ORDER BY version DESC
     LIMIT 1`,
    { idMedico }
  )
  return rows[0] || null
}

async function findClinicaCompartida(idClinica) {
  const rows = await query(
    `SELECT id_clinica, compartido FROM clinicas WHERE id_clinica = :idClinica LIMIT 1`,
    { idClinica }
  )
  return rows[0] || null
}

async function findTurnosConfigByMedico(idMedico) {
  const configRows = await query(
    `SELECT id_medico,
            duracion_turno_estandar,
            creado_en,
            actualizado_en
     FROM medico_turnos_config
     WHERE id_medico = :idMedico
     LIMIT 1`,
    { idMedico }
  )

  const tiposRows = await query(
    `SELECT id_tipo_turno,
            nombre,
            duracion_minutos,
            activo,
            notificar_nuevo,
            creado_en,
            actualizado_en
     FROM medico_tipos_turno
     WHERE id_medico = :idMedico
       AND activo = 1
     ORDER BY id_tipo_turno ASC`,
    { idMedico }
  )

  return {
    config: configRows[0] || null,
    tipos: tiposRows,
  }
}

async function upsertTurnosConfigByMedico({ idMedico, duracionTurnoEstandar, tiposTurno }) {
  const conn = await pool.getConnection()
  try {
    await conn.beginTransaction()

    await conn.execute(
      `INSERT INTO medico_turnos_config (id_medico, duracion_turno_estandar)
       VALUES (?, ?)
       ON DUPLICATE KEY UPDATE duracion_turno_estandar = VALUES(duracion_turno_estandar)`,
      [idMedico, duracionTurnoEstandar]
    )

    // Actualiza por id los tipos existentes (preserva el id_tipo_turno, del que
    // dependen los turnos ya agendados y su preferencia de notificación) e
    // inserta los nuevos. Lo que no viene en la lista se desactiva.
    const idsConservados = []

    for (const tipo of tiposTurno) {
      let actualizado = false

      if (tipo.idTipoTurno) {
        const [result] = await conn.execute(
          `UPDATE medico_tipos_turno
           SET nombre = ?, duracion_minutos = ?, notificar_nuevo = ?, activo = 1
           WHERE id_tipo_turno = ? AND id_medico = ?`,
          [tipo.nombre, tipo.duracion, tipo.notificarNuevo ? 1 : 0, tipo.idTipoTurno, idMedico]
        )
        if (result.affectedRows > 0) {
          idsConservados.push(Number(tipo.idTipoTurno))
          actualizado = true
        }
      }

      if (!actualizado) {
        const [insertResult] = await conn.execute(
          `INSERT INTO medico_tipos_turno (id_medico, nombre, duracion_minutos, notificar_nuevo, activo)
           VALUES (?, ?, ?, ?, 1)`,
          [idMedico, tipo.nombre, tipo.duracion, tipo.notificarNuevo ? 1 : 0]
        )
        idsConservados.push(insertResult.insertId)
      }
    }

    if (idsConservados.length > 0) {
      await conn.execute(
        `UPDATE medico_tipos_turno
         SET activo = 0
         WHERE id_medico = ? AND id_tipo_turno NOT IN (${idsConservados.map(() => '?').join(',')})`,
        [idMedico, ...idsConservados]
      )
    } else {
      await conn.execute(`UPDATE medico_tipos_turno SET activo = 0 WHERE id_medico = ?`, [idMedico])
    }

    await conn.commit()
  } catch (err) {
    await conn.rollback()
    throw err
  } finally {
    conn.release()
  }
}

async function deactivateTycByMedico(idMedico) {
  await query(
    `UPDATE medico_tyc
     SET activo = 0
     WHERE id_medico = :idMedico
       AND activo = 1`,
    { idMedico }
  )
}

async function insertMedicoTyc({ idMedico, version, texto }) {
  const result = await query(
    `INSERT INTO medico_tyc (id_medico, version, texto, activo)
     VALUES (:idMedico, :version, :texto, 1)`,
    { idMedico, version, texto }
  )

  const rows = await query(
    `SELECT id_tyc, id_medico, version, texto, activo, creado_en
     FROM medico_tyc
     WHERE id_tyc = :idTyc
     LIMIT 1`,
    { idTyc: result.insertId }
  )
  return rows[0] || null
}

async function listClinicasByMedico(idMedico) {
  const clinics = await query(
    `SELECT
       c.id_clinica,
       c.nombre,
       c.direccion,
       c.link,
       ci.nombre AS ciudad
     FROM medico_clinicas mc
     INNER JOIN clinicas c ON c.id_clinica = mc.id_clinica
     LEFT JOIN ciudades ci ON ci.id_ciudad = c.id_ciudad
     WHERE mc.id_medico = :idMedico
       AND mc.activo = 1
     ORDER BY c.nombre`,
    { idMedico }
  )

  const disponibilidad = await query(
    `SELECT
       id_clinica,
       dia_semana,
       DATE_FORMAT(hora_inicio, '%H:%i') AS hora_inicio,
       DATE_FORMAT(hora_fin, '%H:%i') AS hora_fin
     FROM medico_disponibilidad
     WHERE id_medico = :idMedico
       AND activo = 1
     ORDER BY id_clinica, dia_semana, hora_inicio`,
    { idMedico }
  )

  const disponibilidadUnica = await query(
    `SELECT
       id_clinica,
       DATE_FORMAT(fecha, '%Y-%m-%d') AS fecha,
       DATE_FORMAT(hora_inicio, '%H:%i') AS hora_inicio,
       DATE_FORMAT(hora_fin, '%H:%i') AS hora_fin
     FROM medico_disponibilidad_excepciones
     WHERE id_medico = :idMedico
       AND tipo = 'extra'
     ORDER BY id_clinica, fecha, hora_inicio`,
    { idMedico }
  )

  return { clinics, disponibilidad, disponibilidadUnica }
}

async function findMedicoByUserId(idUsuario) {
  const rows = await query(
    `SELECT id_medico, id_ciudad
     FROM medicos
     WHERE id_usuario = :idUsuario
     LIMIT 1`,
    { idUsuario }
  )
  return rows[0] || null
}

async function findMedicoMailConfigByUserId(idUsuario) {
  const rows = await query(
    `SELECT
       m.id_medico,
       COALESCE(m.enviar_recetas_mail, 1) AS enviar_recetas_mail,
       COALESCE(m.notif_turno_nuevo, 1) AS notif_turno_nuevo,
       COALESCE(m.notif_cancelacion, 1) AS notif_cancelacion
     FROM medicos m
     WHERE m.id_usuario = :idUsuario
     LIMIT 1`,
    { idUsuario }
  )
  return rows[0] || null
}

async function updateMedicoMailConfig({ idMedico, enviarRecetasMail, notifTurnoNuevo, notifCancelacion }) {
  await query(
    `UPDATE medicos
     SET enviar_recetas_mail = :enviarRecetasMail,
         notif_turno_nuevo = :notifTurnoNuevo,
         notif_cancelacion = :notifCancelacion
     WHERE id_medico = :idMedico`,
    {
      idMedico,
      enviarRecetasMail: enviarRecetasMail ? 1 : 0,
      notifTurnoNuevo: notifTurnoNuevo ? 1 : 0,
      notifCancelacion: notifCancelacion ? 1 : 0,
    }
  )
}

async function listRecetaSolicitudesByMedico(idMedico) {
  return query(
    `SELECT
       rs.id_solicitud,
       rs.id_paciente,
       rs.tipo,
       rs.estado,
       rs.items_json,
       rs.enviado_a_email,
       DATE_FORMAT(rs.creado_en, '%Y-%m-%d %H:%i:%s') AS creado_en_iso,
       p.nombre AS paciente_nombre,
       p.apellido AS paciente_apellido,
       p.dni AS paciente_dni,
       p.telefono AS paciente_telefono,
       u.email AS paciente_email
     FROM receta_solicitudes rs
     INNER JOIN pacientes p ON p.id_paciente = rs.id_paciente
     INNER JOIN usuarios u ON u.id_usuario = p.id_usuario
     WHERE rs.id_medico = :idMedico
     ORDER BY rs.creado_en DESC, rs.id_solicitud DESC`,
    { idMedico }
  )
}

async function updateRecetaSolicitudEstadoByMedico({ idMedico, idSolicitud, estado }) {
  const result = await query(
    `UPDATE receta_solicitudes
     SET estado = :estado
     WHERE id_solicitud = :idSolicitud
       AND id_medico = :idMedico`,
    { idMedico, idSolicitud, estado }
  )

  return Number(result?.affectedRows || 0) > 0
}

async function findAnyCityId() {
  const rows = await query(
    `SELECT id_ciudad
     FROM ciudades
     ORDER BY id_ciudad
     LIMIT 1`
  )
  return rows[0]?.id_ciudad || null
}

async function ensureMedicoHasClinica({ idMedico, idClinica }) {
  const rows = await query(
    `SELECT 1 AS ok
     FROM medico_clinicas
     WHERE id_medico = :idMedico
       AND id_clinica = :idClinica
       AND activo = 1
     LIMIT 1`,
    { idMedico, idClinica }
  )
  return Boolean(rows[0])
}

/**
 * Consultorios propios y activos del médico, para el límite del plan.
 * No cuentan los que alquila (es_propietario=0) ni los de una clínica de un
 * gerente: esos los paga otro.
 */
async function countConsultoriosPropiosActivos(idMedico) {
  const rows = await query(
    `SELECT COUNT(*) AS total
     FROM medico_clinicas mc
     INNER JOIN clinicas c ON c.id_clinica = mc.id_clinica AND c.activo = 1
     WHERE mc.id_medico = :idMedico
       AND mc.activo = 1
       AND mc.es_propietario = 1
       AND NOT EXISTS (
         SELECT 1 FROM gerente_clinicas gc WHERE gc.id_clinica = mc.id_clinica
       )`,
    { idMedico }
  )
  return Number(rows[0]?.total || 0)
}

async function createClinicaWithDisponibilidad({ idMedico, idCiudad, nombre, direccion, link, tipo, rangosSemanales, rangosUnicos }) {
  const conn = await pool.getConnection()
  try {
    await conn.beginTransaction()

    const isVirtual = String(tipo || '').toLowerCase() === 'virtual'
    const direccionClinica = isVirtual ? null : (direccion || null)
    const linkClinica = isVirtual ? (link || direccion || null) : (link || null)

    const [insertClinica] = await conn.execute(
      `INSERT INTO clinicas (nombre, id_ciudad, direccion, link)
       VALUES (?, ?, ?, ?)`,
      [nombre, idCiudad, direccionClinica, linkClinica]
    )

    const idClinica = insertClinica.insertId

    await conn.execute(
      `INSERT INTO medico_clinicas (id_medico, id_clinica, activo)
       VALUES (?, ?, 1)
       ON DUPLICATE KEY UPDATE activo = 1`,
      [idMedico, idClinica]
    )

    for (const r of rangosSemanales) {
      await conn.execute(
        `INSERT INTO medico_disponibilidad
           (id_medico, id_clinica, dia_semana, hora_inicio, hora_fin, duracion_turno, activo)
         VALUES (?, ?, ?, ?, ?, ?, 1)`,
        [idMedico, idClinica, r.diaSemana, r.inicio, r.fin, r.duracion]
      )
    }

    for (const r of rangosUnicos) {
      await conn.execute(
        `INSERT INTO medico_disponibilidad_excepciones
           (id_medico, id_clinica, fecha, hora_inicio, hora_fin, tipo, motivo)
         VALUES (?, ?, ?, ?, ?, 'extra', ?)`,
        [idMedico, idClinica, r.fecha, r.inicio, r.fin, 'Agenda unica']
      )
    }

    await conn.commit()
    return { id_clinica: idClinica, tipo }
  } catch (err) {
    await conn.rollback()
    throw err
  } finally {
    conn.release()
  }
}

async function updateClinicaWithDisponibilidad({ idMedico, idClinica, nombre, direccion, link, tipo, rangosSemanales, rangosUnicos }) {
  const conn = await pool.getConnection()
  try {
    await conn.beginTransaction()

    const isVirtual = String(tipo || '').toLowerCase() === 'virtual'
    const direccionClinica = isVirtual ? null : (direccion || null)
    const linkClinica = isVirtual ? (link || direccion || null) : (link || null)

    await conn.execute(
      `UPDATE clinicas
       SET nombre = ?, direccion = ?, link = ?
       WHERE id_clinica = ?`,
      [nombre, direccionClinica, linkClinica, idClinica]
    )

    await conn.execute(
      `UPDATE medico_disponibilidad
       SET activo = 0
       WHERE id_medico = ? AND id_clinica = ?`,
      [idMedico, idClinica]
    )

    for (const r of rangosSemanales) {
      await conn.execute(
        `INSERT INTO medico_disponibilidad
           (id_medico, id_clinica, dia_semana, hora_inicio, hora_fin, duracion_turno, activo)
         VALUES (?, ?, ?, ?, ?, ?, 1)`,
        [idMedico, idClinica, r.diaSemana, r.inicio, r.fin, r.duracion]
      )
    }

    await conn.execute(
      `DELETE FROM medico_disponibilidad_excepciones
       WHERE id_medico = ?
         AND id_clinica = ?
         AND tipo = 'extra'`,
      [idMedico, idClinica]
    )

    for (const r of rangosUnicos) {
      await conn.execute(
        `INSERT INTO medico_disponibilidad_excepciones
           (id_medico, id_clinica, fecha, hora_inicio, hora_fin, tipo, motivo)
         VALUES (?, ?, ?, ?, ?, 'extra', ?)`,
        [idMedico, idClinica, r.fecha, r.inicio, r.fin, 'Agenda unica']
      )
    }

    await conn.commit()
  } catch (err) {
    await conn.rollback()
    throw err
  } finally {
    conn.release()
  }
}

async function deleteClinicaByMedico({ idMedico, idClinica }) {
  await query(
    `UPDATE medico_clinicas
     SET activo = 0
     WHERE id_medico = :idMedico
       AND id_clinica = :idClinica`,
    { idMedico, idClinica }
  )

  await query(
    `UPDATE medico_disponibilidad
     SET activo = 0
     WHERE id_medico = :idMedico
       AND id_clinica = :idClinica`,
    { idMedico, idClinica }
  )
}

async function listBloqueosByMedico({ idMedico, idClinica = null }) {
  return query(
    `SELECT
       e.id_excepcion,
       e.id_clinica,
       c.nombre AS clinica_nombre,
       DATE_FORMAT(e.fecha, '%Y-%m-%d') AS fecha,
       DATE_FORMAT(e.hora_inicio, '%H:%i') AS hora_inicio,
       DATE_FORMAT(e.hora_fin, '%H:%i') AS hora_fin,
       e.tipo,
       e.motivo
     FROM medico_disponibilidad_excepciones e
     INNER JOIN clinicas c ON c.id_clinica = e.id_clinica
     WHERE e.id_medico = :idMedico
       AND e.tipo = 'bloqueo'
       AND (:idClinica IS NULL OR e.id_clinica = :idClinica)
     ORDER BY e.fecha DESC, e.hora_inicio`,
    { idMedico, idClinica }
  )
}

async function createBloqueo({ idMedico, idClinica, fecha, horaInicio = null, horaFin = null, motivo = null }) {
  const result = await query(
    `INSERT INTO medico_disponibilidad_excepciones
       (id_medico, id_clinica, fecha, hora_inicio, hora_fin, tipo, motivo)
     VALUES (:idMedico, :idClinica, :fecha, :horaInicio, :horaFin, 'bloqueo', :motivo)`,
    { idMedico, idClinica, fecha, horaInicio, horaFin, motivo }
  )

  const rows = await query(
    `SELECT id_excepcion
     FROM medico_disponibilidad_excepciones
     WHERE id_excepcion = :idExcepcion
     LIMIT 1`,
    { idExcepcion: result.insertId }
  )

  return rows[0] || null
}

async function findBloqueoById(idExcepcion) {
  const rows = await query(
    `SELECT id_excepcion, id_medico, id_clinica
     FROM medico_disponibilidad_excepciones
     WHERE id_excepcion = :idExcepcion
       AND tipo = 'bloqueo'
     LIMIT 1`,
    { idExcepcion }
  )
  return rows[0] || null
}

async function updateBloqueo({ idExcepcion, idClinica, fecha, horaInicio = null, horaFin = null, motivo = null }) {
  await query(
    `UPDATE medico_disponibilidad_excepciones
     SET id_clinica = :idClinica,
         fecha = :fecha,
         hora_inicio = :horaInicio,
         hora_fin = :horaFin,
         motivo = :motivo
     WHERE id_excepcion = :idExcepcion
       AND tipo = 'bloqueo'`,
    { idExcepcion, idClinica, fecha, horaInicio, horaFin, motivo }
  )
}

async function deleteBloqueo(idExcepcion) {
  await query(
    `DELETE FROM medico_disponibilidad_excepciones
     WHERE id_excepcion = :idExcepcion
       AND tipo = 'bloqueo'`,
    { idExcepcion }
  )
}

module.exports = {
  VISIBLE_EN_BUSCADOR,
  listMedicos,
  findDisponibilidadByMedicoClinicaDia,
  findExtraDisponibilidadByMedicoClinicaFecha,
  findDisponibilidadByMedicoClinica,
  findExtraDisponibilidadByMedicoClinicaRango,
  findTurnosTomadosRango,
  findTurnosTomados,
  findTurnosFuturosByMedico,
  findMedicoIdByUserId,
  findActiveTycByMedico,
  findTurnosConfigByMedico,
  findClinicaCompartida,
  upsertTurnosConfigByMedico,
  deactivateTycByMedico,
  insertMedicoTyc,
  listClinicasByMedico,
  findMedicoByUserId,
  findMedicoMailConfigByUserId,
  updateMedicoMailConfig,
  listRecetaSolicitudesByMedico,
  updateRecetaSolicitudEstadoByMedico,
  findAnyCityId,
  ensureMedicoHasClinica,
  countConsultoriosPropiosActivos,
  createClinicaWithDisponibilidad,
  updateClinicaWithDisponibilidad,
  deleteClinicaByMedico,
  listBloqueosByMedico,
  createBloqueo,
  findBloqueoById,
  updateBloqueo,
  deleteBloqueo,
}
