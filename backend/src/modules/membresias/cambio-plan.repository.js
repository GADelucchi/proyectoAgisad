const { query, pool } = require('../../db/query')

const COLUMNAS_PLAN = `id_plan, codigo, nombre, precio_mensual, permite_turnos, permite_asistentes,
  limite_asistentes, limite_turnos_mes, limite_consultorios, permite_recordatorios`

/** Planes del catálogo con esos códigos, en el orden pedido. */
async function listarPlanes(codigos) {
  if (!Array.isArray(codigos) || codigos.length === 0) return []
  const params = Object.fromEntries(codigos.map((c, i) => [`c${i}`, c]))
  const placeholders = codigos.map((_, i) => `:c${i}`).join(', ')
  const rows = await query(
    `SELECT ${COLUMNAS_PLAN} FROM membresia_planes WHERE LOWER(codigo) IN (${placeholders})`,
    params
  )
  const orden = new Map(codigos.map((c, i) => [c, i]))
  return rows.sort((a, b) => orden.get(String(a.codigo).toLowerCase()) - orden.get(String(b.codigo).toLowerCase()))
}

async function findPlanByCodigo(codigo) {
  const rows = await query(
    `SELECT ${COLUMNAS_PLAN} FROM membresia_planes WHERE LOWER(codigo) = :codigo LIMIT 1`,
    { codigo: String(codigo || '').toLowerCase() }
  )
  return rows[0] || null
}

const SELECT_CAMBIO = `
  SELECT
    mc.id_cambio,
    mc.id_usuario,
    mc.id_membresia,
    mc.plan_actual,
    mc.plan_nuevo,
    mc.id_plan_nuevo,
    mc.estado,
    mc.motivo_rechazo,
    mc.creado_en,
    mc.resuelto_en,
    u.email,
    m.id_medico,
    m.nombre,
    m.apellido,
    m.tratamiento,
    pa.nombre AS plan_actual_nombre,
    pn.nombre AS plan_nuevo_nombre,
    pn.precio_mensual AS plan_nuevo_precio
  FROM membresia_cambios mc
  INNER JOIN usuarios u ON u.id_usuario = mc.id_usuario
  LEFT JOIN medicos m ON m.id_usuario = mc.id_usuario
  LEFT JOIN membresia_planes pa ON LOWER(pa.codigo) = LOWER(mc.plan_actual)
  INNER JOIN membresia_planes pn ON pn.id_plan = mc.id_plan_nuevo`

async function findPendienteByUsuario(idUsuario) {
  const rows = await query(
    `${SELECT_CAMBIO}
     WHERE mc.id_usuario = :idUsuario AND mc.estado = 'pendiente'
     LIMIT 1`,
    { idUsuario }
  )
  return rows[0] || null
}

async function findCambioById(idCambio) {
  const rows = await query(`${SELECT_CAMBIO} WHERE mc.id_cambio = :idCambio LIMIT 1`, { idCambio })
  return rows[0] || null
}

/** Pedidos para el admin: por defecto los pendientes; 'todos' trae los últimos 100. */
async function listarCambios({ estado = 'pendiente' } = {}) {
  if (estado === 'todos') {
    return query(`${SELECT_CAMBIO} ORDER BY mc.creado_en DESC, mc.id_cambio DESC LIMIT 100`)
  }
  return query(
    `${SELECT_CAMBIO} WHERE mc.estado = :estado ORDER BY mc.creado_en ASC, mc.id_cambio ASC LIMIT 100`,
    { estado }
  )
}

/** Crea el pedido. Con otro pendiente del mismo usuario MySQL responde ER_DUP_ENTRY. */
async function insertarCambio({ idUsuario, idMembresia, planActual, planNuevo, idPlanNuevo }) {
  const result = await query(
    `INSERT INTO membresia_cambios (id_usuario, id_membresia, plan_actual, plan_nuevo, id_plan_nuevo, estado)
     VALUES (:idUsuario, :idMembresia, :planActual, :planNuevo, :idPlanNuevo, 'pendiente')`,
    { idUsuario, idMembresia, planActual, planNuevo, idPlanNuevo }
  )
  return result.insertId
}

async function cancelarPendiente(idUsuario) {
  const result = await query(
    `UPDATE membresia_cambios
     SET estado = 'cancelado', resuelto_en = NOW(), resuelto_por = :idUsuario
     WHERE id_usuario = :idUsuario AND estado = 'pendiente'`,
    { idUsuario }
  )
  return Number(result?.affectedRows || 0) > 0
}

async function rechazarCambio({ idCambio, motivo, resueltoPor }) {
  const result = await query(
    `UPDATE membresia_cambios
     SET estado = 'rechazado', motivo_rechazo = :motivo, resuelto_en = NOW(), resuelto_por = :resueltoPor
     WHERE id_cambio = :idCambio AND estado = 'pendiente'`,
    { idCambio, motivo, resueltoPor }
  )
  return Number(result?.affectedRows || 0) > 0
}

/**
 * Pasa la membresía actual del usuario al plan nuevo y deja el pedido como
 * `estadoFinal`, todo en una transacción:
 *  - 'aprobado': pedido pendiente que aprueba el admin (idCambio),
 *  - 'aplicado': cambio inmediato durante la prueba gratis (se crea el registro).
 * Cambian el plan y el monto mensual; las fechas (prueba, pagado hasta) quedan igual.
 * Devuelve el id del pedido, o null si el pendiente ya no estaba pendiente.
 */
async function aplicarCambio({ idCambio = null, idUsuario, plan, planActual = null, estadoFinal, resueltoPor }) {
  const conn = await pool.getConnection()
  try {
    await conn.beginTransaction()

    const [membresias] = await conn.execute(
      `SELECT id_membresia FROM membresias WHERE id_usuario = ? ORDER BY id_membresia DESC LIMIT 1 FOR UPDATE`,
      [idUsuario]
    )
    const idMembresia = membresias[0]?.id_membresia
    if (!idMembresia) {
      await conn.rollback()
      return null
    }

    let id = idCambio
    if (idCambio) {
      const [upd] = await conn.execute(
        `UPDATE membresia_cambios
         SET estado = ?, resuelto_en = NOW(), resuelto_por = ?
         WHERE id_cambio = ? AND estado = 'pendiente'`,
        [estadoFinal, resueltoPor, idCambio]
      )
      if (!upd.affectedRows) {
        await conn.rollback()
        return null
      }
    } else {
      const [ins] = await conn.execute(
        `INSERT INTO membresia_cambios
           (id_usuario, id_membresia, plan_actual, plan_nuevo, id_plan_nuevo, estado, resuelto_en, resuelto_por)
         VALUES (?, ?, ?, ?, ?, ?, NOW(), ?)`,
        [idUsuario, idMembresia, planActual, plan.codigo, plan.id_plan, estadoFinal, resueltoPor]
      )
      id = ins.insertId
    }

    await conn.execute(
      `UPDATE membresias SET id_plan = ?, plan = ?, monto_mensual = ? WHERE id_membresia = ?`,
      [plan.id_plan, plan.codigo, plan.precio_mensual ?? null, idMembresia]
    )

    await conn.commit()
    return id
  } catch (err) {
    await conn.rollback()
    throw err
  } finally {
    conn.release()
  }
}

module.exports = {
  listarPlanes,
  findPlanByCodigo,
  findPendienteByUsuario,
  findCambioById,
  listarCambios,
  insertarCambio,
  cancelarPendiente,
  rechazarCambio,
  aplicarCambio,
}
