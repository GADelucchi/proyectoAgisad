const { query } = require('../../db/query')
const { HOY_SQL } = require('../../db/fechas.sql')

const CANCELADOS = `('cancelado', 'cancelado_paciente', 'cancelado_clinica')`
const ATENDIDOS = `('completado', 'realizado')`
const MINUTOS = 'TIMESTAMPDIFF(MINUTE, t.hora_inicio, t.hora_fin)'

// Agrupación de la serie temporal. La clave sale siempre como YYYY-MM-DD
// (el lunes de la semana, o el día 1 del mes) para que el service pueda
// completar los huecos sin depender de cómo mysql2 serializa las fechas.
const BUCKET_SQL = {
  dia: `DATE_FORMAT(t.fecha, '%Y-%m-%d')`,
  semana: `DATE_FORMAT(DATE_SUB(t.fecha, INTERVAL WEEKDAY(t.fecha) DAY), '%Y-%m-%d')`,
  mes: `DATE_FORMAT(t.fecha, '%Y-%m-01')`,
}

/**
 * Qué turnos entran en el reporte.
 * - médico: los suyos, en todos sus consultorios.
 * - gerente: los de sus clínicas activas, de cualquier médico que atienda ahí;
 *   opcionalmente filtrados por una clínica o un médico.
 */
function alcanceSql(alcance) {
  if (alcance?.tipo === 'medico') {
    return { sql: 't.id_medico = :idMedico', params: { idMedico: alcance.idMedico } }
  }

  if (alcance?.tipo === 'gerente') {
    const partes = [
      `t.id_clinica IN (
        SELECT gc.id_clinica FROM gerente_clinicas gc
        WHERE gc.id_gerente = :idGerente AND gc.activo = 1
      )`,
    ]
    const params = { idGerente: alcance.idGerente }
    if (alcance.idClinica) {
      partes.push('t.id_clinica = :idClinica')
      params.idClinica = alcance.idClinica
    }
    if (alcance.idMedico) {
      partes.push('t.id_medico = :idMedico')
      params.idMedico = alcance.idMedico
    }
    return { sql: partes.join(' AND '), params }
  }

  throw new Error('Alcance de reporte inválido')
}

function enPeriodo(alcance, { desde, hasta }) {
  const { sql, params } = alcanceSql(alcance)
  return {
    where: `${sql} AND t.fecha BETWEEN :desde AND :hasta`,
    params: { ...params, desde, hasta },
  }
}

/** Turnos por estado, origen y si la fecha ya pasó: base de todos los totales. */
async function resumenPorEstado({ alcance, desde, hasta }) {
  const { where, params } = enPeriodo(alcance, { desde, hasta })
  return query(
    `SELECT t.estado,
            t.origen,
            (t.fecha < ${HOY_SQL}) AS pasado,
            COUNT(*) AS turnos,
            COALESCE(SUM(${MINUTOS}), 0) AS minutos
     FROM turnos t
     WHERE ${where}
     GROUP BY t.estado, t.origen, pasado`,
    params
  )
}

async function serie({ alcance, desde, hasta, agrupacion }) {
  const bucket = BUCKET_SQL[agrupacion]
  if (!bucket) throw new Error('Agrupación inválida')
  const { where, params } = enPeriodo(alcance, { desde, hasta })
  return query(
    `SELECT ${bucket} AS periodo,
            SUM(t.estado NOT IN ${CANCELADOS}) AS turnos,
            SUM(t.estado IN ${CANCELADOS}) AS cancelados
     FROM turnos t
     WHERE ${where}
     GROUP BY periodo
     ORDER BY periodo`,
    params
  )
}

async function porTipoTurno({ alcance, desde, hasta }) {
  const { where, params } = enPeriodo(alcance, { desde, hasta })
  return query(
    `SELECT t.id_tipo_turno,
            COALESCE(tt.nombre, 'Sin tipo') AS nombre,
            SUM(t.estado NOT IN ${CANCELADOS}) AS turnos,
            SUM(t.estado IN ${ATENDIDOS}) AS atendidos,
            SUM(t.estado = 'ausente') AS ausentes,
            SUM(t.estado IN ${CANCELADOS}) AS cancelados
     FROM turnos t
     LEFT JOIN medico_tipos_turno tt ON tt.id_tipo_turno = t.id_tipo_turno
     WHERE ${where}
     GROUP BY t.id_tipo_turno, tt.nombre
     ORDER BY turnos DESC, nombre`,
    params
  )
}

async function porConsultorio({ alcance, desde, hasta }) {
  const { where, params } = enPeriodo(alcance, { desde, hasta })
  return query(
    `SELECT t.id_clinica,
            c.nombre,
            SUM(t.estado NOT IN ${CANCELADOS}) AS turnos,
            SUM(t.estado IN ${ATENDIDOS}) AS atendidos,
            SUM(t.estado = 'ausente') AS ausentes,
            SUM(t.estado IN ${CANCELADOS}) AS cancelados,
            ROUND(COALESCE(SUM(CASE WHEN t.estado NOT IN ${CANCELADOS} THEN ${MINUTOS} END), 0) / 60, 1) AS horas
     FROM turnos t
     INNER JOIN clinicas c ON c.id_clinica = t.id_clinica
     WHERE ${where}
     GROUP BY t.id_clinica, c.nombre
     ORDER BY turnos DESC, c.nombre`,
    params
  )
}

/** WEEKDAY: 0 = lunes … 6 = domingo. Solo turnos no cancelados. */
async function porDiaSemana({ alcance, desde, hasta }) {
  const { where, params } = enPeriodo(alcance, { desde, hasta })
  return query(
    `SELECT WEEKDAY(t.fecha) AS dia, COUNT(*) AS turnos
     FROM turnos t
     WHERE ${where} AND t.estado NOT IN ${CANCELADOS}
     GROUP BY dia
     ORDER BY dia`,
    params
  )
}

async function porHora({ alcance, desde, hasta }) {
  const { where, params } = enPeriodo(alcance, { desde, hasta })
  return query(
    `SELECT HOUR(t.hora_inicio) AS hora, COUNT(*) AS turnos
     FROM turnos t
     WHERE ${where} AND t.estado NOT IN ${CANCELADOS}
     GROUP BY hora
     ORDER BY hora`,
    params
  )
}

/**
 * Pacientes distintos con algún turno no cancelado en el período, y cuántos
 * de ellos son nuevos: su primer turno (dentro del mismo alcance) cae en el
 * período. Mira la historia hasta `hasta` en un solo recorrido.
 */
async function pacientes({ alcance, desde, hasta }) {
  const { sql, params } = alcanceSql(alcance)
  const rows = await query(
    `SELECT COUNT(*) AS unicos,
            COALESCE(SUM(p.primera >= :desde), 0) AS nuevos
     FROM (
       SELECT t.id_paciente,
              MIN(t.fecha) AS primera,
              SUM(t.fecha >= :desde) AS en_periodo
       FROM turnos t
       WHERE ${sql}
         AND t.fecha <= :hasta
         AND t.estado NOT IN ${CANCELADOS}
       GROUP BY t.id_paciente
     ) p
     WHERE p.en_periodo > 0`,
    { ...params, desde, hasta }
  )
  return rows[0] || { unicos: 0, nuevos: 0 }
}

/** Solo para el reporte del gerente: el desglose por profesional. */
async function porMedico({ alcance, desde, hasta }) {
  const { where, params } = enPeriodo(alcance, { desde, hasta })
  return query(
    `SELECT t.id_medico,
            m.nombre,
            m.apellido,
            SUM(t.estado NOT IN ${CANCELADOS}) AS turnos,
            SUM(t.estado IN ${ATENDIDOS}) AS atendidos,
            SUM(t.estado = 'ausente') AS ausentes,
            SUM(t.estado IN ${CANCELADOS}) AS cancelados,
            ROUND(COALESCE(SUM(CASE WHEN t.estado NOT IN ${CANCELADOS} THEN ${MINUTOS} END), 0) / 60, 1) AS horas,
            COUNT(DISTINCT CASE WHEN t.estado NOT IN ${CANCELADOS} THEN t.id_paciente END) AS pacientes
     FROM turnos t
     INNER JOIN medicos m ON m.id_medico = t.id_medico
     WHERE ${where}
     GROUP BY t.id_medico, m.nombre, m.apellido
     ORDER BY turnos DESC, m.apellido, m.nombre`,
    params
  )
}

/** Médicos que atienden o atendieron en las clínicas del gerente (para el filtro). */
async function listMedicosDeGerente(idGerente) {
  return query(
    `SELECT DISTINCT m.id_medico, m.nombre, m.apellido
     FROM medico_clinicas mc
     INNER JOIN gerente_clinicas gc ON gc.id_clinica = mc.id_clinica AND gc.activo = 1
     INNER JOIN medicos m ON m.id_medico = mc.id_medico
     WHERE gc.id_gerente = :idGerente
     ORDER BY m.apellido, m.nombre`,
    { idGerente }
  )
}

async function recetasPorEstado({ idMedico, desde, hasta }) {
  return query(
    `SELECT rs.tipo, rs.estado, COUNT(*) AS total
     FROM receta_solicitudes rs
     WHERE rs.id_medico = :idMedico
       AND DATE(rs.creado_en) BETWEEN :desde AND :hasta
     GROUP BY rs.tipo, rs.estado`,
    { idMedico, desde, hasta }
  )
}

async function mensajesPorEstado({ idMedico, desde, hasta }) {
  return query(
    `SELECT ms.estado, COUNT(*) AS total
     FROM mensaje_solicitudes ms
     WHERE ms.id_medico = :idMedico
       AND DATE(ms.creado_en) BETWEEN :desde AND :hasta
     GROUP BY ms.estado`,
    { idMedico, desde, hasta }
  )
}

module.exports = {
  alcanceSql,
  resumenPorEstado,
  serie,
  porTipoTurno,
  porConsultorio,
  porDiaSemana,
  porHora,
  pacientes,
  porMedico,
  listMedicosDeGerente,
  recetasPorEstado,
  mensajesPorEstado,
}
